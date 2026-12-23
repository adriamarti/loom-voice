import {
  isDedicatedTranslateModel,
  type AppSettings,
  type AudioMode,
  type AudioOutputChunk,
  type MicPermissionStatus,
  type RuntimeState,
  type SessionMetrics,
  type SessionStatus,
  type TranscriptEntry,
  type VadMode,
} from '@shared/types';
import { ClauseChunker } from './audio/clauseChunker';
import type { TranslationProvider, TranslationSessionConfig } from './providers/types';

/**
 * Estimated Gemini Live audio token pricing:
 * - Audio input (16kHz PCM16 = 32,000 bytes/s) ≈ 25 tokens/s @ $3 / 1M tokens
 * - Audio output (24kHz PCM16 = 48,000 bytes/s) ≈ 25 tokens/s @ $12 / 1M tokens
 */
export function estimateGeminiAudioCostUsd(
  inputBytes: number,
  outputBytes: number
): number {
  const inputSeconds = inputBytes / 32000;
  const outputSeconds = outputBytes / 48000;
  const inputTokens = inputSeconds * 25;
  const outputTokens = outputSeconds * 25;
  const cost = (inputTokens / 1_000_000) * 3 + (outputTokens / 1_000_000) * 12;
  return Number(cost.toFixed(5));
}

export interface SessionManagerListeners {
  onStateChanged: (state: RuntimeState) => void;
  onAudioOutput: (chunk: AudioOutputChunk) => void;
  onTranscript: (entry: TranscriptEntry) => void;
}

const MAX_TRANSCRIPT_HISTORY = 120;

export class SessionManager {
  private status: SessionStatus = 'idle';
  private statusDetail: string | undefined;
  private mode: AudioMode = 'translate';
  private activeVadMode: VadMode = 'simultaneous';
  private clauseChunker: ClauseChunker | null = null;
  private pttActive = false;
  private hasApiKey = false;
  private micPermission: MicPermissionStatus = 'unknown';
  private overlayVisible = false;

  private metrics: SessionMetrics = {
    startedAt: null,
    audioInputBytes: 0,
    audioOutputBytes: 0,
    reconnectCount: 0,
    estimatedCostUsd: 0,
  };

  private transcriptHistory: TranscriptEntry[] = [];
  private activeDrafts: Record<'input' | 'output', TranscriptEntry | null> = {
    input: null,
    output: null,
  };
  private transcriptSeq = 0;
  private isReconfiguring = false;
  private reconfigureTimer: NodeJS.Timeout | null = null;
  private lastConfigSignature: string | null = null;

  constructor(
    private readonly provider: TranslationProvider,
    private readonly listeners: SessionManagerListeners
  ) {}

  getState(): RuntimeState {
    return {
      status: this.status,
      statusDetail: this.statusDetail,
      mode: this.mode,
      pttActive: this.pttActive,
      hasApiKey: this.hasApiKey,
      micPermission: this.micPermission,
      overlayVisible: this.overlayVisible,
      metrics: { ...this.metrics },
    };
  }

  getTranscriptHistory(): TranscriptEntry[] {
    return [...this.transcriptHistory];
  }

  clearTranscriptHistory(): void {
    this.transcriptHistory = [];
    this.activeDrafts = { input: null, output: null };
  }

  setHasApiKey(hasKey: boolean): void {
    this.hasApiKey = hasKey;
    this.emitState();
  }

  setMicPermission(permission: MicPermissionStatus): void {
    this.micPermission = permission;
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
    this.metrics = {
      startedAt: Date.now(),
      audioInputBytes: 0,
      audioOutputBytes: 0,
      reconnectCount: 0,
      estimatedCostUsd: 0,
    };

    await this.openWithSettings(settings);
  }

  /**
   * Hot-reloads the active Gemini Live session when language, voice, model, VAD,
   * or glossary settings change mid-call — preserving session metrics and audio
   * routing without requiring the user to disconnect or leave Meet/Teams.
   */
  scheduleReconfigure(settings: AppSettings, debounceMs = 250): void {
    if (
      this.status !== 'connected' &&
      this.status !== 'connecting' &&
      this.status !== 'reconnecting'
    ) {
      return;
    }

    const nextSig = this.computeConfigSignature(settings);
    if (nextSig === this.lastConfigSignature) {
      return;
    }

    this.clearReconfigureTimer();
    this.reconfigureTimer = setTimeout(() => {
      this.reconfigureTimer = null;
      void this.reconfigure(settings);
    }, debounceMs);
  }

  async reconfigure(settings: AppSettings): Promise<void> {
    if (
      this.status !== 'connected' &&
      this.status !== 'connecting' &&
      this.status !== 'reconnecting'
    ) {
      return;
    }

    const nextSig = this.computeConfigSignature(settings);
    if (nextSig === this.lastConfigSignature) {
      return;
    }

    this.clearReconfigureTimer();
    this.isReconfiguring = true;
    this.pttActive = false;
    this.activeDrafts = { input: null, output: null };
    this.clauseChunker?.reset();

    this.status = 'reconnecting';
    this.statusDetail = 'Aplicando cambio de idioma / configuración en vivo...';
    this.emitState();

    try {
      await this.provider.disconnect();
      await this.openWithSettings(settings);
    } finally {
      this.isReconfiguring = false;
    }
  }

  async disconnect(): Promise<void> {
    this.clearReconfigureTimer();
    this.isReconfiguring = false;
    this.lastConfigSignature = null;
    this.pttActive = false;
    this.clauseChunker?.reset();
    this.clauseChunker = null;
    await this.provider.disconnect();
    this.status = 'idle';
    this.statusDetail = undefined;
    this.metrics.startedAt = null;
    this.emitState();
  }

  private async openWithSettings(settings: AppSettings): Promise<void> {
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
      glossaryTerms: settings.glossaryTerms,
      vadMode: settings.vadMode,
      allowBargeIn: settings.allowBargeIn,
      silenceDurationMs: settings.silenceDurationMs,
      maxClauseMs: settings.maxClauseMs,
    };

    this.lastConfigSignature = this.computeConfigSignature(settings);

    await this.provider.connect(config, {
      onAudioOutput: (chunk) => {
        this.metrics.audioOutputBytes += chunk.pcm.byteLength;
        this.metrics.estimatedCostUsd = estimateGeminiAudioCostUsd(
          this.metrics.audioInputBytes,
          this.metrics.audioOutputBytes
        );
        if (this.mode === 'translate') {
          this.listeners.onAudioOutput(chunk);
        }
      },
      onInterrupted: () => {
        // Renderer handles buffer clearing on mode changes / barge-in
      },
      onTranscript: (evt) => {
        this.handleTranscriptChunk(evt.direction, evt.text, evt.isFinal);
      },
      onStatusChange: (status, detail) => {
        if (this.isReconfiguring && status === 'idle') {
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

  private computeConfigSignature(settings: AppSettings): string {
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

  private clearReconfigureTimer(): void {
    if (this.reconfigureTimer) {
      clearTimeout(this.reconfigureTimer);
      this.reconfigureTimer = null;
    }
  }

  async resetContext(): Promise<void> {
    if (this.status !== 'connected' && this.status !== 'reconnecting') return;
    this.activeDrafts = { input: null, output: null };
    this.clauseChunker?.reset();
    await this.provider.resetContext();
  }

  handleInputAudioChunk(pcm16k: Uint8Array): void {
    if (this.status !== 'connected' || this.mode !== 'translate') return;
    this.metrics.audioInputBytes += pcm16k.byteLength;
    this.metrics.estimatedCostUsd = estimateGeminiAudioCostUsd(
      this.metrics.audioInputBytes,
      this.metrics.audioOutputBytes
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

  private handleTranscriptChunk(
    direction: 'input' | 'output',
    text: string,
    isFinal: boolean
  ): void {
    const clean = text;
    if (!clean) return;

    let draft = this.activeDrafts[direction];
    if (!draft) {
      draft = {
        id: `${direction}-${Date.now()}-${++this.transcriptSeq}`,
        direction,
        text: clean,
        isFinal,
        timestamp: Date.now(),
      };
      this.transcriptHistory.push(draft);
      if (this.transcriptHistory.length > MAX_TRANSCRIPT_HISTORY) {
        this.transcriptHistory.shift();
      }
      this.activeDrafts[direction] = isFinal ? null : draft;
    } else {
      draft.text = `${draft.text}${clean}`;
      draft.isFinal = isFinal;
      draft.timestamp = Date.now();
      if (isFinal) {
        this.activeDrafts[direction] = null;
      }
    }

    this.listeners.onTranscript({ ...draft });
  }

  private emitState(): void {
    this.listeners.onStateChanged(this.getState());
  }
}
