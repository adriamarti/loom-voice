import {
  ActivityHandling,
  EndSensitivity,
  GoogleGenAI,
  Modality,
  StartSensitivity,
  type GenerationConfig,
  type LiveConnectConfig,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import {
  isDedicatedTranslateModel,
  resolveLiveModelForModality,
} from '@shared/types';
import type { CredentialProvider } from '../../storage/credentialProvider';
import { buildInterpreterSystemPrompt } from '../promptBuilder';
import type {
  TranslationProvider,
  TranslationProviderCallbacks,
  TranslationSessionConfig,
} from '../types';

const MAX_RECONNECT_ATTEMPTS = 5;

export class GeminiLiveProvider implements TranslationProvider {
  readonly id = 'gemini-live' as const;

  private session: Session | null = null;
  private config: TranslationSessionConfig | null = null;
  private callbacks: TranslationProviderCallbacks | null = null;
  private resumptionHandle: string | undefined;
  private intentionalDisconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private isConnecting = false;
  private voiceFallbackUsed = false;
  private textModalityFallbackUsed = false;

  constructor(private readonly credentialProvider: CredentialProvider) {}

  async connect(
    config: TranslationSessionConfig,
    callbacks: TranslationProviderCallbacks
  ): Promise<void> {
    this.config = config;
    this.callbacks = callbacks;
    this.intentionalDisconnect = false;
    this.reconnectAttempts = 0;
    this.voiceFallbackUsed = false;
    this.textModalityFallbackUsed = false;
    this.resumptionHandle = undefined;

    await this.openSession(false);
  }

  async disconnect(): Promise<void> {
    this.intentionalDisconnect = true;
    this.clearReconnectTimer();
    this.resumptionHandle = undefined;

    if (this.session) {
      try {
        this.session.close();
      } catch {
        // Ignore close errors
      }
      this.session = null;
    }

    this.callbacks?.onStatusChange('idle');
  }

  async resetContext(): Promise<void> {
    if (!this.config || !this.callbacks) return;
    const savedConfig = this.config;
    const savedCallbacks = this.callbacks;

    this.intentionalDisconnect = true;
    this.clearReconnectTimer();
    this.resumptionHandle = undefined;

    if (this.session) {
      try {
        this.session.close();
      } catch {
        // Ignore close errors
      }
      this.session = null;
    }

    this.intentionalDisconnect = false;
    this.reconnectAttempts = 0;
    this.config = savedConfig;
    this.callbacks = savedCallbacks;
    await this.openSession(false);
  }

  sendAudioChunk(pcm16k: Uint8Array): void {
    if (!this.session || pcm16k.byteLength === 0) return;
    try {
      const base64 = Buffer.from(
        pcm16k.buffer,
        pcm16k.byteOffset,
        pcm16k.byteLength
      ).toString('base64');
      this.session.sendRealtimeInput({
        audio: {
          data: base64,
          mimeType: 'audio/pcm;rate=16000',
        },
      });
    } catch (err) {
      console.error('[GeminiLiveProvider] sendAudioChunk failed:', err);
    }
  }

  notifyAudioPaused(): void {
    if (!this.session || !this.config) return;
    const effectiveModality = this.config.outputModality ?? 'audio';
    const effectiveModel = resolveLiveModelForModality(
      this.config.model,
      effectiveModality
    );
    if (
      !(effectiveModality === 'audio' && isDedicatedTranslateModel(effectiveModel)) &&
      this.config.vadMode === 'auto'
    ) {
      try {
        this.session.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        // Ignore if session already closed
      }
    }
  }

  signalActivityStart(): void {
    if (!this.session || this.config?.vadMode === 'auto') return;
    try {
      this.session.sendRealtimeInput({ activityStart: {} });
    } catch (err) {
      console.error('[GeminiLiveProvider] activityStart failed:', err);
    }
  }

  signalActivityEnd(): void {
    if (!this.session || this.config?.vadMode === 'auto') return;
    try {
      this.session.sendRealtimeInput({ activityEnd: {} });
    } catch (err) {
      console.error('[GeminiLiveProvider] activityEnd failed:', err);
    }
  }

  private async openSession(isReconnect: boolean): Promise<void> {
    if (this.isConnecting || !this.config || !this.callbacks) return;
    this.isConnecting = true;

    this.callbacks.onStatusChange(
      isReconnect ? 'reconnecting' : 'connecting',
      isReconnect ? 'Reconectando sesión de Gemini Live...' : 'Conectando con Gemini Live API...'
    );

    try {
      const credential = await this.credentialProvider.getCredential();
      if (!credential?.token) {
        this.isConnecting = false;
        this.callbacks.onStatusChange(
          'error',
          'Falta la API Key de Gemini. Configúrala en Ajustes.'
        );
        return;
      }

      const ai = new GoogleGenAI({
        apiKey: credential.token,
        httpOptions: { apiVersion: 'v1beta' },
      });
      const effectiveModality = this.config.outputModality ?? 'audio';
      const effectiveModel = resolveLiveModelForModality(
        this.config.model,
        effectiveModality
      );
      const liveConfig = this.buildLiveConfig(
        this.config,
        effectiveModel,
        effectiveModality
      );

      const session = await ai.live.connect({
        model: effectiveModel,
        config: liveConfig,
        callbacks: {
          onopen: () => {
            this.reconnectAttempts = 0;
            this.callbacks?.onStatusChange('connected');
          },
          onmessage: (message: LiveServerMessage) => {
            this.handleServerMessage(message);
          },
          onerror: (event: ErrorEvent) => {
            const detail = event?.message || 'Error en WebSocket de Gemini Live API';
            console.error('[GeminiLiveProvider] onerror:', detail);
            this.callbacks?.onStatusChange('error', detail);
          },
          onclose: (event: CloseEvent) => {
            const reason = event?.reason || `Código ${event?.code ?? 'desconocido'}`;
            this.session = null;
            if (this.intentionalDisconnect) {
              this.callbacks?.onStatusChange('idle');
              return;
            }
            if (this.tryTextModalityFallback(reason)) {
              return;
            }
            if (this.tryVoiceFallback(reason)) {
              return;
            }
            this.scheduleReconnect(`Conexión cerrada (${reason})`);
          },
        },
      });

      this.session = session;
      this.isConnecting = false;
    } catch (err) {
      this.isConnecting = false;
      const detail = err instanceof Error ? err.message : String(err);
      console.error('[GeminiLiveProvider] connect error:', detail);
      if (this.tryTextModalityFallback(detail)) {
        return;
      }
      if (this.tryVoiceFallback(detail)) {
        return;
      }
      if (isReconnect) {
        this.scheduleReconnect(detail);
      } else {
        this.callbacks.onStatusChange('error', detail);
      }
    }
  }

  /**
   * If a live model rejects TEXT-only responseModality (e.g. error 1007),
   * automatically fall back once to AUDIO modality so the call continues uninterrupted
   * (local playback remains muted by SessionManager/AudioEngine in text-only mode).
   */
  private tryTextModalityFallback(reason: string): boolean {
    if (this.textModalityFallbackUsed || !this.config) return false;
    if ((this.config.outputModality ?? 'audio') !== 'text') return false;

    const isModalityError =
      /modalit|response_?modalit|unsupported|invalid.*argument|not.*support|1007/i.test(
        reason
      );
    if (!isModalityError) return false;

    this.textModalityFallbackUsed = true;
    this.config = { ...this.config, outputModality: 'audio' };
    console.warn(
      `[GeminiLiveProvider] TEXT modality unavailable (${reason}); falling back to AUDIO modality (muted locally).`
    );
    this.callbacks?.onStatusChange(
      'reconnecting',
      'Modo solo texto no disponible en este modelo; reconectando con respaldo automático...'
    );
    void this.openSession(true);
    return true;
  }

  /**
   * If a deprecated/removed preset voice causes a setup error, automatically
   * fall back to a guaranteed safe voice ('auto' for live-translate, 'Kore' otherwise)
   * and retry once so live calls are never blocked.
   */
  private tryVoiceFallback(reason: string): boolean {
    if (this.voiceFallbackUsed || !this.config) return false;
    const isVoiceError = /voice|speech_?config|prebuilt/i.test(reason);
    if (!isVoiceError) return false;

    const fallbackVoice = isDedicatedTranslateModel(this.config.model)
      ? 'auto'
      : (this.config.fallbackVoice ?? 'Kore');
    if (this.config.voiceName === fallbackVoice) return false;

    this.voiceFallbackUsed = true;
    const failedVoice = this.config.voiceName;
    this.config = { ...this.config, voiceName: fallbackVoice };
    console.warn(
      `[GeminiLiveProvider] Voice "${failedVoice}" unavailable (${reason}); falling back to "${fallbackVoice}".`
    );
    this.callbacks?.onStatusChange(
      'reconnecting',
      `Voz "${failedVoice}" no disponible; cambiando automáticamente a "${fallbackVoice}"...`
    );
    void this.openSession(true);
    return true;
  }

  private buildLiveConfig(
    cfg: TranslationSessionConfig,
    effectiveModel: string,
    effectiveModality: 'audio' | 'text'
  ): LiveConnectConfig {
    if (effectiveModality === 'audio' && isDedicatedTranslateModel(effectiveModel)) {
      const targetLangShort = cfg.targetLanguage.split('-')[0].toLowerCase();
      const translateGenConfig: Record<string, unknown> = {
        responseModalities: [Modality.AUDIO],
        translationConfig: {
          targetLanguageCode: targetLangShort,
          echoTargetLanguage: false,
        },
      };

      // Omit speechConfig for instant voice replication of the user's own voice;
      // include prebuiltVoiceConfig only when a fixed preset voice is chosen.
      if (cfg.voiceName && cfg.voiceName !== 'auto') {
        translateGenConfig.speechConfig = {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: cfg.voiceName,
            },
          },
        };
      }

      const config: LiveConnectConfig = {
        generationConfig: translateGenConfig as GenerationConfig,
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      };

      const cleanedGlossary = cfg.glossaryTerms.map((t) => t.trim()).filter(Boolean);
      if (cleanedGlossary.length > 0) {
        config.systemInstruction = [
          'Maintain a natural, professional meeting register.',
          'Preserve exact spelling and pronunciation of these domain terms and proper nouns:',
          ...cleanedGlossary.map((t) => `- ${t}`),
        ].join('\n');
      }

      return config;
    }

    const isTextOnly = effectiveModality === 'text';

    const systemInstruction = buildInterpreterSystemPrompt({
      sourceLanguage: cfg.sourceLanguage,
      targetLanguage: cfg.targetLanguage,
      glossaryTerms: cfg.glossaryTerms,
      simultaneousMode: cfg.vadMode === 'simultaneous',
      textOnly: isTextOnly,
    });

    const usesManualSignals =
      cfg.vadMode === 'push_to_talk' || cfg.vadMode === 'simultaneous';

    const automaticActivityDetection = usesManualSignals
      ? { disabled: true }
      : {
          disabled: false,
          startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
          endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
          prefixPaddingMs: 80,
          silenceDurationMs: cfg.silenceDurationMs,
        };

    const resolvedVoice =
      cfg.voiceName === 'auto' ? (cfg.fallbackVoice ?? 'Kore') : cfg.voiceName;

    const config: LiveConnectConfig = {
      responseModalities: isTextOnly ? [Modality.TEXT] : [Modality.AUDIO],
      systemInstruction,
      ...(isTextOnly
        ? {}
        : {
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: resolvedVoice,
                },
              },
            },
            outputAudioTranscription: {},
          }),
      inputAudioTranscription: {},
      realtimeInputConfig: {
        activityHandling: cfg.allowBargeIn
          ? ActivityHandling.START_OF_ACTIVITY_INTERRUPTS
          : ActivityHandling.NO_INTERRUPTION,
        automaticActivityDetection,
      },
      contextWindowCompression: {
        slidingWindow: {},
      },
      sessionResumption: this.resumptionHandle
        ? { handle: this.resumptionHandle }
        : {},
    };

    // Disable internal thinking tokens on Gemini 2.5 models for minimal latency
    if (effectiveModel.includes('2.5')) {
      config.thinkingConfig = { thinkingBudget: 0 };
    }

    return config;
  }

  private handleServerMessage(message: LiveServerMessage): void {
    if (!this.callbacks) return;

    // 1. Track session resumption handle for seamless long-call reconnects
    if (message.sessionResumptionUpdate) {
      const { resumable, newHandle } = message.sessionResumptionUpdate;
      if (resumable && newHandle) {
        this.resumptionHandle = newHandle;
      }
    }

    // 2. Proactive reconnect when server sends GoAway notice
    if (message.goAway && !this.intentionalDisconnect) {
      this.scheduleReconnect('Renovando sesión por GoAway del servidor...');
    }

    const content = message.serverContent;
    if (!content) return;

    // 3. Interruption notification (when barge-in is enabled)
    if (content.interrupted) {
      this.callbacks.onInterrupted();
    }

    // 4. Dual real-time transcriptions (input & output)
    if (content.inputTranscription?.text) {
      this.callbacks.onTranscript({
        direction: 'input',
        text: content.inputTranscription.text,
        isFinal: Boolean(content.inputTranscription.finished),
      });
    }

    if (content.outputTranscription?.text) {
      this.callbacks.onTranscript({
        direction: 'output',
        text: content.outputTranscription.text,
        isFinal: Boolean(content.outputTranscription.finished),
      });
    }

    // 5. Model turn parts: text output (TEXT modality) & PCM audio output (AUDIO modality)
    const isTextOnly = (this.config?.outputModality ?? 'audio') === 'text';
    const parts = content.modelTurn?.parts;
    if (parts && parts.length > 0) {
      for (const part of parts) {
        if (isTextOnly && part.text && !(part as { thought?: boolean }).thought) {
          this.callbacks.onTranscript({
            direction: 'output',
            text: part.text,
            isFinal: false,
          });
        }

        const inline = part.inlineData;
        if (inline?.data && (!inline.mimeType || inline.mimeType.startsWith('audio/pcm'))) {
          const rateMatch = inline.mimeType?.match(/rate=(\d+)/i);
          const sampleRate = rateMatch ? Number.parseInt(rateMatch[1], 10) : 24000;
          const buf = Buffer.from(inline.data, 'base64');
          const pcm = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
          this.callbacks.onAudioOutput({
            pcm,
            sampleRate: Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 24000,
          });
        }
      }
    }

    // 6. Finalize open input & output transcript bubbles when a turn completes
    const generationComplete = Boolean(
      (content as { generationComplete?: boolean }).generationComplete
    );
    if (content.turnComplete || generationComplete) {
      this.callbacks.onTranscript({
        direction: 'input',
        text: '',
        isFinal: true,
      });
      this.callbacks.onTranscript({
        direction: 'output',
        text: '',
        isFinal: true,
      });
    }
  }

  private scheduleReconnect(reason: string): void {
    if (this.intentionalDisconnect) return;
    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      this.callbacks?.onStatusChange(
        'error',
        `No se pudo reconectar tras ${MAX_RECONNECT_ATTEMPTS} intentos (${reason}).`
      );
      return;
    }

    this.clearReconnectTimer();
    this.reconnectAttempts++;
    const delayMs = Math.min(1000 * Math.pow(2, this.reconnectAttempts - 1), 8000);
    this.callbacks?.onStatusChange(
      'reconnecting',
      `${reason}. Reintento ${this.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}...`
    );

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.callbacks?.onReconnect?.();
      void this.openSession(true);
    }, delayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
