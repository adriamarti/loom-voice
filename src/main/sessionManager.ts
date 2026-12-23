import {
  isDedicatedTranslateModel,
  resolveLiveModelForModality,
  type AppSettings,
  type AudioMode,
  type AudioOutputChunk,
  type IncomingOutputMode,
  type MicPermissionStatus,
  type RuntimeState,
  type SessionMetrics,
  type SessionStatus,
  type TranscriptEntry,
  type TranscriptSpeaker,
  type VadMode,
} from '@shared/types';
import { ClauseChunker } from './audio/clauseChunker';
import type { TranslationProvider, TranslationSessionConfig } from './providers/types';

/**
 * Estimated Gemini Live token pricing:
 * - Audio input (16kHz PCM16 = 32,000 bytes/s) ≈ 25 tokens/s @ $3 / 1M tokens
 * - Audio output (24kHz PCM16 = 48,000 bytes/s) ≈ 25 tokens/s @ $12 / 1M tokens
 * - Text output (Modality.TEXT) ≈ 1 token / 4 chars @ $4.50 / 1M tokens
 */
export function estimateGeminiAudioCostUsd(
  inputBytes: number,
  outputBytes: number,
  textOutputChars = 0
): number {
  const inputSeconds = inputBytes / 32000;
  const outputSeconds = outputBytes / 48000;
  const inputTokens = inputSeconds * 25;
  const outputTokens = outputSeconds * 25;
  const textOutputTokens = textOutputChars / 4;
  const cost =
    (inputTokens / 1_000_000) * 3 +
    (outputTokens / 1_000_000) * 12 +
    (textOutputTokens / 1_000_000) * 4.5;
  return Number(cost.toFixed(5));
}

export interface SessionManagerListeners {
  onStateChanged: (state: RuntimeState) => void;
  onAudioOutput: (chunk: AudioOutputChunk) => void;
  onIncomingAudioOutput?: (chunk: AudioOutputChunk) => void;
  onTranscript: (entry: TranscriptEntry) => void;
}

type DraftKey = `${TranscriptSpeaker}:${'input' | 'output'}`;

const MAX_TRANSCRIPT_HISTORY = 160;

export class SessionManager {
  private status: SessionStatus = 'idle';
  private statusDetail: string | undefined;
  private incomingStatus: SessionStatus = 'idle';
  private incomingStatusDetail: string | undefined;

  private mode: AudioMode = 'translate';
  private activeVadMode: VadMode = 'simultaneous';
  private clauseChunker: ClauseChunker | null = null;

  private incomingEnabled = false;
  private incomingOutputMode: IncomingOutputMode = 'audio';
  private incomingVadMode: VadMode = 'simultaneous';
  private incomingClauseChunker: ClauseChunker | null = null;

  private activeSourceLanguage = 'es';
  private activeTargetLanguage = 'en';

  private pttActive = false;
  private hasApiKey = false;
  private micPermission: MicPermissionStatus = 'unknown';
  private systemAudioTapSupported = false;
  private systemAudioTapActive = false;
  private systemAudioTapError: string | undefined;
  private overlayVisible = false;

  private metrics: SessionMetrics = {
    startedAt: null,
    audioInputBytes: 0,
    audioOutputBytes: 0,
    textOutputChars: 0,
    reconnectCount: 0,
    estimatedCostUsd: 0,
  };

  private transcriptHistory: TranscriptEntry[] = [];
  private activeDrafts: Record<DraftKey, TranscriptEntry | null> = {
    'self:input': null,
    'self:output': null,
    'remote:input': null,
    'remote:output': null,
  };
  private transcriptSeq = 0;

  private isReconfiguringOutbound = false;
  private isReconfiguringInbound = false;
  private reconfigureTimer: NodeJS.Timeout | null = null;
  private lastOutboundConfigSignature: string | null = null;
  private lastInboundConfigSignature: string | null = null;

  constructor(
    private readonly provider: TranslationProvider,
    private readonly listeners: SessionManagerListeners,
    private readonly inboundProvider?: TranslationProvider
  ) {}

  getState(): RuntimeState {
    return {
      status: this.status,
      statusDetail: this.statusDetail,
      incomingStatus: this.incomingStatus,
      incomingStatusDetail: this.incomingStatusDetail,
      mode: this.mode,
      pttActive: this.pttActive,
      hasApiKey: this.hasApiKey,
      micPermission: this.micPermission,
      systemAudioTapSupported: this.systemAudioTapSupported,
      systemAudioTapActive: this.systemAudioTapActive,
      systemAudioTapError: this.systemAudioTapError,
      overlayVisible: this.overlayVisible,
      metrics: { ...this.metrics },
    };
  }

  getTranscriptHistory(): TranscriptEntry[] {
    return [...this.transcriptHistory];
  }

  clearTranscriptHistory(): void {
    this.transcriptHistory = [];
    this.activeDrafts = {
      'self:input': null,
      'self:output': null,
      'remote:input': null,
      'remote:output': null,
    };
  }

  setHasApiKey(hasKey: boolean): void {
    this.hasApiKey = hasKey;
    this.emitState();
  }

  setMicPermission(permission: MicPermissionStatus): void {
    this.micPermission = permission;
    this.emitState();
  }

  setSystemAudioTapSupported(supported: boolean): void {
    this.systemAudioTapSupported = supported;
    this.emitState();
  }

  setSystemAudioTapState(active: boolean, error?: string): void {
    this.systemAudioTapActive = active;
    this.systemAudioTapError = error;
    this.emitState();
  }

  setOverlayVisible(visible: boolean): void {
    this.overlayVisible = visible;
    this.emitState();
  }

  setMode(mode: AudioMode): void {
    if (this.mode === mode) return;
    const wasTranslating = this.mode === 'translate';
    this.mode = mode;

    if (wasTranslating && mode !== 'translate') {
      if (this.activeVadMode === 'simultaneous' && this.clauseChunker?.reset()) {
        this.provider.signalActivityEnd();
      } else {
        this.provider.notifyAudioPaused();
      }
      if (this.pttActive) {
        this.pttActive = false;
        this.provider.signalActivityEnd();
      }
    }

    this.emitState();
  }

  toggleBypass(): AudioMode {
    const next: AudioMode = this.mode === 'bypass' ? 'translate' : 'bypass';
    this.setMode(next);
    return next;
  }

  toggleMute(): AudioMode {
    const next: AudioMode = this.mode === 'mute' ? 'translate' : 'mute';
    this.setMode(next);
    return next;
  }

  startPushToTalk(): void {
    if (this.status !== 'connected' || this.mode !== 'translate') return;
    if (this.pttActive) return;
    this.pttActive = true;
    this.provider.signalActivityStart();
    this.emitState();
  }

  endPushToTalk(): void {
    if (!this.pttActive) return;
    this.pttActive = false;
    this.provider.signalActivityEnd();
    this.emitState();
  }

  async connect(settings: AppSettings): Promise<void> {
    this.clearReconfigureTimer();
    this.incomingEnabled = settings.incomingEnabled;
    this.incomingOutputMode = settings.incomingOutputMode;
    this.activeSourceLanguage = settings.sourceLanguage;
    this.activeTargetLanguage = settings.targetLanguage;

    this.metrics = {
      startedAt: Date.now(),
      audioInputBytes: 0,
      audioOutputBytes: 0,
      textOutputChars: 0,
      reconnectCount: 0,
      estimatedCostUsd: 0,
    };

    const tasks: Promise<void>[] = [this.openOutboundWithSettings(settings)];
    if (settings.incomingEnabled && this.inboundProvider) {
      tasks.push(this.openInboundWithSettings(settings));
    } else {
      this.incomingStatus = 'idle';
      this.incomingStatusDetail = undefined;
      this.lastInboundConfigSignature = null;
    }

    await Promise.all(tasks);
  }

  /**
   * Hot-reloads the active Gemini Live session(s) when language, voice, model, VAD,
   * incoming call translation toggle, or glossary settings change mid-call — preserving
   * session metrics and audio routing without requiring the user to disconnect.
   */
  scheduleReconfigure(settings: AppSettings, debounceMs = 250): void {
    // Switching incoming output between audio & text takes effect immediately with no reconnect
    this.incomingOutputMode = settings.incomingOutputMode;

    if (
      this.status !== 'connected' &&
      this.status !== 'connecting' &&
      this.status !== 'reconnecting'
    ) {
      return;
    }

    if (!this.needsReconfigure(settings)) {
      return;
    }

    this.clearReconfigureTimer();
    this.reconfigureTimer = setTimeout(() => {
      this.reconfigureTimer = null;
      void this.reconfigure(settings);
    }, debounceMs);
  }

  async reconfigure(settings: AppSettings): Promise<void> {
    this.incomingOutputMode = settings.incomingOutputMode;

    if (
      this.status !== 'connected' &&
      this.status !== 'connecting' &&
      this.status !== 'reconnecting'
    ) {
      return;
    }

    const outboundChanged =
      this.computeOutboundConfigSignature(settings) !== this.lastOutboundConfigSignature;
    const inboundNeedsConnect =
      Boolean(this.inboundProvider) &&
      settings.incomingEnabled &&
      (this.incomingStatus === 'idle' ||
        this.incomingStatus === 'error' ||
        this.computeInboundConfigSignature(settings) !== this.lastInboundConfigSignature);
    const inboundNeedsDisconnect =
      Boolean(this.inboundProvider) &&
      !settings.incomingEnabled &&
      (this.lastInboundConfigSignature !== null || this.incomingStatus !== 'idle');

    if (!outboundChanged && !inboundNeedsConnect && !inboundNeedsDisconnect) {
      return;
    }

    this.clearReconfigureTimer();
    this.incomingEnabled = settings.incomingEnabled;
    this.activeSourceLanguage = settings.sourceLanguage;
    this.activeTargetLanguage = settings.targetLanguage;

    const tasks: Promise<void>[] = [];

    if (outboundChanged) {
      tasks.push(this.reconfigureOutbound(settings));
    }

    if (inboundNeedsConnect) {
      tasks.push(this.reconfigureInbound(settings));
    } else if (inboundNeedsDisconnect) {
      tasks.push(this.disconnectInbound());
    }

    await Promise.all(tasks);
  }

  async disconnect(): Promise<void> {
    this.clearReconfigureTimer();
    this.isReconfiguringOutbound = false;
    this.isReconfiguringInbound = false;
    this.lastOutboundConfigSignature = null;
    this.lastInboundConfigSignature = null;
    this.pttActive = false;
    this.clauseChunker?.reset();
    this.clauseChunker = null;
    this.incomingClauseChunker?.reset();
    this.incomingClauseChunker = null;

    const tasks: Promise<void>[] = [this.provider.disconnect()];
    if (this.inboundProvider) {
      tasks.push(this.inboundProvider.disconnect());
    }
    await Promise.all(tasks);

    this.status = 'idle';
    this.statusDetail = undefined;
    this.incomingStatus = 'idle';
    this.incomingStatusDetail = undefined;
    this.metrics.startedAt = null;
    this.emitState();
  }

  private async reconfigureOutbound(settings: AppSettings): Promise<void> {
    this.isReconfiguringOutbound = true;
    this.pttActive = false;
    this.activeDrafts['self:input'] = null;
    this.activeDrafts['self:output'] = null;
    this.clauseChunker?.reset();

    this.status = 'reconnecting';
    this.statusDetail = 'Aplicando cambio de idioma / configuración en vivo...';
    this.emitState();

    try {
      await this.provider.disconnect();
      await this.openOutboundWithSettings(settings);
    } finally {
      this.isReconfiguringOutbound = false;
    }
  }

  private async reconfigureInbound(settings: AppSettings): Promise<void> {
    if (!this.inboundProvider) return;
    const wasActive = this.incomingStatus !== 'idle';
    this.isReconfiguringInbound = true;
    this.activeDrafts['remote:input'] = null;
    this.activeDrafts['remote:output'] = null;
    this.incomingClauseChunker?.reset();

    this.incomingStatus = wasActive ? 'reconnecting' : 'connecting';
    this.incomingStatusDetail = wasActive
      ? 'Actualizando traducción de llamada entrante...'
      : 'Conectando traducción de llamada entrante...';
    this.emitState();

    try {
      if (wasActive) {
        await this.inboundProvider.disconnect();
      }
      await this.openInboundWithSettings(settings);
    } finally {
      this.isReconfiguringInbound = false;
    }
  }

  private async disconnectInbound(): Promise<void> {
    if (!this.inboundProvider) return;
    this.lastInboundConfigSignature = null;
    this.activeDrafts['remote:input'] = null;
    this.activeDrafts['remote:output'] = null;
    this.incomingClauseChunker?.reset();
    this.incomingClauseChunker = null;

    await this.inboundProvider.disconnect();
    this.incomingStatus = 'idle';
    this.incomingStatusDetail = undefined;
    this.emitState();
  }

  private async openOutboundWithSettings(settings: AppSettings): Promise<void> {
    this.activeVadMode = settings.vadMode;
    const dedicatedTranslate = isDedicatedTranslateModel(settings.geminiModel);
    this.clauseChunker =
      !dedicatedTranslate && settings.vadMode === 'simultaneous'
        ? new ClauseChunker({
            silenceDurationMs: settings.silenceDurationMs,
            maxClauseMs: settings.maxClauseMs,
          })
        : null;

    const config: TranslationSessionConfig = {
      model: settings.geminiModel,
      sourceLanguage: settings.sourceLanguage,
      targetLanguage: settings.targetLanguage,
      voiceName: settings.voiceName,
      fallbackVoice: 'Kore',
      outputModality: 'audio',
      glossaryTerms: settings.glossaryTerms,
      vadMode: settings.vadMode,
      allowBargeIn: settings.allowBargeIn,
      silenceDurationMs: settings.silenceDurationMs,
      maxClauseMs: settings.maxClauseMs,
    };

    this.lastOutboundConfigSignature = this.computeOutboundConfigSignature(settings);

    await this.provider.connect(config, {
      onAudioOutput: (chunk) => {
        this.metrics.audioOutputBytes += chunk.pcm.byteLength;
        this.metrics.estimatedCostUsd = estimateGeminiAudioCostUsd(
          this.metrics.audioInputBytes,
          this.metrics.audioOutputBytes,
          this.metrics.textOutputChars
        );
        if (this.mode === 'translate') {
          this.listeners.onAudioOutput(chunk);
        }
      },
      onInterrupted: () => {
        // Renderer handles buffer clearing on mode changes / barge-in
      },
      onTranscript: (evt) => {
        const language =
          evt.direction === 'input'
            ? this.activeSourceLanguage
            : this.activeTargetLanguage;
        this.handleTranscriptChunk('self', evt.direction, evt.text, evt.isFinal, language);
      },
      onStatusChange: (status, detail) => {
        if (this.isReconfiguringOutbound && status === 'idle') {
          return;
        }
        this.status = status;
        this.statusDetail = detail;
        if (status === 'idle') {
          this.pttActive = false;
          this.metrics.startedAt = null;
        }
        this.emitState();
      },
      onReconnect: () => {
        this.metrics.reconnectCount++;
        this.emitState();
      },
    });
  }

  private async openInboundWithSettings(settings: AppSettings): Promise<void> {
    if (!this.inboundProvider) return;

    // Remote callers are never gated by the local user's push-to-talk button
    const effectiveVadMode: VadMode =
      settings.vadMode === 'push_to_talk' ? 'simultaneous' : settings.vadMode;
    this.incomingVadMode = effectiveVadMode;

    const effectiveInboundModel = resolveLiveModelForModality(
      settings.geminiModel,
      settings.incomingOutputMode
    );
    const dedicatedTranslate =
      settings.incomingOutputMode === 'audio' &&
      isDedicatedTranslateModel(effectiveInboundModel);
    this.incomingClauseChunker =
      !dedicatedTranslate && effectiveVadMode === 'simultaneous'
        ? new ClauseChunker({
            silenceDurationMs: settings.silenceDurationMs,
            maxClauseMs: settings.maxClauseMs,
          })
        : null;

    // Inbound translates FROM the meeting language (targetLanguage) INTO the user's language (sourceLanguage)
    const config: TranslationSessionConfig = {
      model: settings.geminiModel,
      sourceLanguage: settings.targetLanguage,
      targetLanguage: settings.sourceLanguage,
      voiceName: settings.incomingVoiceName,
      fallbackVoice: 'Aoede',
      outputModality: settings.incomingOutputMode,
      glossaryTerms: settings.glossaryTerms,
      vadMode: effectiveVadMode,
      allowBargeIn: settings.allowBargeIn,
      silenceDurationMs: settings.silenceDurationMs,
      maxClauseMs: settings.maxClauseMs,
    };

    this.lastInboundConfigSignature = this.computeInboundConfigSignature(settings);

    await this.inboundProvider.connect(config, {
      onAudioOutput: (chunk) => {
        this.metrics.audioOutputBytes += chunk.pcm.byteLength;
        this.metrics.estimatedCostUsd = estimateGeminiAudioCostUsd(
          this.metrics.audioInputBytes,
          this.metrics.audioOutputBytes,
          this.metrics.textOutputChars
        );
        if (this.incomingEnabled && this.incomingOutputMode === 'audio') {
          this.listeners.onIncomingAudioOutput?.(chunk);
        }
      },
      onInterrupted: () => {
        // Renderer handles buffer clearing on mode changes / barge-in
      },
      onTranscript: (evt) => {
        if (
          evt.direction === 'output' &&
          this.incomingOutputMode === 'text' &&
          evt.text.length > 0
        ) {
          this.metrics.textOutputChars += evt.text.length;
          this.metrics.estimatedCostUsd = estimateGeminiAudioCostUsd(
            this.metrics.audioInputBytes,
            this.metrics.audioOutputBytes,
            this.metrics.textOutputChars
          );
        }
        const language =
          evt.direction === 'input'
            ? this.activeTargetLanguage
            : this.activeSourceLanguage;
        this.handleTranscriptChunk('remote', evt.direction, evt.text, evt.isFinal, language);
      },
      onStatusChange: (status, detail) => {
        if (this.isReconfiguringInbound && status === 'idle') {
          return;
        }
        this.incomingStatus = status;
        this.incomingStatusDetail = detail;
        this.emitState();
      },
      onReconnect: () => {
        this.metrics.reconnectCount++;
        this.emitState();
      },
    });
  }

  private needsReconfigure(settings: AppSettings): boolean {
    if (this.computeOutboundConfigSignature(settings) !== this.lastOutboundConfigSignature) {
      return true;
    }
    if (!this.inboundProvider) return false;
    if (settings.incomingEnabled) {
      return (
        this.incomingStatus === 'idle' ||
        this.incomingStatus === 'error' ||
        this.computeInboundConfigSignature(settings) !== this.lastInboundConfigSignature
      );
    }
    return this.lastInboundConfigSignature !== null || this.incomingStatus !== 'idle';
  }

  private computeOutboundConfigSignature(settings: AppSettings): string {
    return JSON.stringify({
      model: settings.geminiModel,
      sourceLanguage: settings.sourceLanguage,
      targetLanguage: settings.targetLanguage,
      voiceName: settings.voiceName,
      vadMode: settings.vadMode,
      allowBargeIn: settings.allowBargeIn,
      silenceDurationMs: settings.silenceDurationMs,
      maxClauseMs: settings.maxClauseMs,
      glossaryTerms: settings.glossaryTerms,
    });
  }

  private computeInboundConfigSignature(settings: AppSettings): string {
    return JSON.stringify({
      model: settings.geminiModel,
      sourceLanguage: settings.targetLanguage,
      targetLanguage: settings.sourceLanguage,
      voiceName: settings.incomingVoiceName,
      outputModality: settings.incomingOutputMode,
      vadMode: settings.vadMode === 'push_to_talk' ? 'simultaneous' : settings.vadMode,
      allowBargeIn: settings.allowBargeIn,
      silenceDurationMs: settings.silenceDurationMs,
      maxClauseMs: settings.maxClauseMs,
      glossaryTerms: settings.glossaryTerms,
    });
  }

  private clearReconfigureTimer(): void {
    if (this.reconfigureTimer) {
      clearTimeout(this.reconfigureTimer);
      this.reconfigureTimer = null;
    }
  }

  async resetContext(): Promise<void> {
    if (this.status !== 'connected' && this.status !== 'reconnecting') return;
    this.activeDrafts = {
      'self:input': null,
      'self:output': null,
      'remote:input': null,
      'remote:output': null,
    };
    this.clauseChunker?.reset();
    this.incomingClauseChunker?.reset();

    const tasks: Promise<void>[] = [this.provider.resetContext()];
    if (
      this.inboundProvider &&
      (this.incomingStatus === 'connected' || this.incomingStatus === 'reconnecting')
    ) {
      tasks.push(this.inboundProvider.resetContext());
    }
    await Promise.all(tasks);
  }

  handleInputAudioChunk(pcm16k: Uint8Array): void {
    if (this.status !== 'connected' || this.mode !== 'translate') return;
    this.metrics.audioInputBytes += pcm16k.byteLength;
    this.metrics.estimatedCostUsd = estimateGeminiAudioCostUsd(
      this.metrics.audioInputBytes,
      this.metrics.audioOutputBytes,
      this.metrics.textOutputChars
    );

    if (this.activeVadMode === 'simultaneous' && this.clauseChunker) {
      const event = this.clauseChunker.processChunk(pcm16k);
      if (event === 'start') {
        this.provider.signalActivityStart();
        this.provider.sendAudioChunk(pcm16k);
      } else if (event === 'end') {
        this.provider.sendAudioChunk(pcm16k);
        this.provider.signalActivityEnd();
      } else if (event === 'rollover') {
        this.provider.sendAudioChunk(pcm16k);
        this.provider.signalActivityEnd();
        this.provider.signalActivityStart();
      } else if (this.clauseChunker.isSpeaking) {
        this.provider.sendAudioChunk(pcm16k);
      }
      return;
    }

    this.provider.sendAudioChunk(pcm16k);
  }

  handleIncomingAudioChunk(pcm16k: Uint8Array): void {
    if (
      !this.inboundProvider ||
      !this.incomingEnabled ||
      this.incomingStatus !== 'connected'
    ) {
      return;
    }

    this.metrics.audioInputBytes += pcm16k.byteLength;
    this.metrics.estimatedCostUsd = estimateGeminiAudioCostUsd(
      this.metrics.audioInputBytes,
      this.metrics.audioOutputBytes,
      this.metrics.textOutputChars
    );

    if (this.incomingVadMode === 'simultaneous' && this.incomingClauseChunker) {
      const event = this.incomingClauseChunker.processChunk(pcm16k);
      if (event === 'start') {
        this.inboundProvider.signalActivityStart();
        this.inboundProvider.sendAudioChunk(pcm16k);
      } else if (event === 'end') {
        this.inboundProvider.sendAudioChunk(pcm16k);
        this.inboundProvider.signalActivityEnd();
      } else if (event === 'rollover') {
        this.inboundProvider.sendAudioChunk(pcm16k);
        this.inboundProvider.signalActivityEnd();
        this.inboundProvider.signalActivityStart();
      } else if (this.incomingClauseChunker.isSpeaking) {
        this.inboundProvider.sendAudioChunk(pcm16k);
      }
      return;
    }

    this.inboundProvider.sendAudioChunk(pcm16k);
  }

  private handleTranscriptChunk(
    speaker: TranscriptSpeaker,
    direction: 'input' | 'output',
    text: string,
    isFinal: boolean,
    language: string
  ): void {
    const draftKey: DraftKey = `${speaker}:${direction}`;
    const clean = text;
    if (!clean) {
      if (isFinal && this.activeDrafts[draftKey]) {
        const draft = this.activeDrafts[draftKey]!;
        draft.isFinal = true;
        draft.timestamp = Date.now();
        this.activeDrafts[draftKey] = null;
        this.listeners.onTranscript({ ...draft });
      }
      return;
    }

    let draft = this.activeDrafts[draftKey];
    if (!draft) {
      draft = {
        id: `${speaker}-${direction}-${Date.now()}-${++this.transcriptSeq}`,
        speaker,
        direction,
        text: clean,
        isFinal,
        timestamp: Date.now(),
        language,
      };
      this.transcriptHistory.push(draft);
      if (this.transcriptHistory.length > MAX_TRANSCRIPT_HISTORY) {
        this.transcriptHistory.shift();
      }
      this.activeDrafts[draftKey] = isFinal ? null : draft;
    } else {
      draft.text = `${draft.text}${clean}`;
      draft.isFinal = isFinal;
      draft.timestamp = Date.now();
      if (isFinal) {
        this.activeDrafts[draftKey] = null;
      }
    }

    this.listeners.onTranscript({ ...draft });
  }

  private emitState(): void {
    this.listeners.onStateChanged(this.getState());
  }
}
