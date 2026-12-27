import {
  DEFAULT_VIRTUAL_DRIVER_STATUS,
  isDedicatedTranslateModel,
  resolveLiveModelForModality,
  type AppSettings,
  type AudioMode,
  type AudioOutputChunk,
  type IncomingOutputMode,
  type MicPermissionStatus,
  type RuntimeState,
  type SavedConversation,
  type SessionMetrics,
  type SessionStatus,
  type TranscriptEntry,
  type TranscriptSpeaker,
  type VadMode,
  type VirtualDriverStatus,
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
  onConversationEnded?: (conversation: SavedConversation) => void;
  resolveIncomingSourceLabel?: (settings: AppSettings) => string;
}

type DraftKey = `${TranscriptSpeaker}:${'input' | 'output'}`;

const MAX_TRANSCRIPT_HISTORY = 160;
const TURN_PAUSE_FINALIZE_MS = 2200;
const CROSS_SPEAKER_GAP_MS = 1800;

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
  private virtualDriver: VirtualDriverStatus = { ...DEFAULT_VIRTUAL_DRIVER_STATUS };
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
  private turnFinalizeTimers: Record<TranscriptSpeaker, NodeJS.Timeout | null> = {
    self: null,
    remote: null,
  };
  private lastSpeakerActivityAt: Record<TranscriptSpeaker, number> = {
    self: 0,
    remote: 0,
  };
  private transcriptSeq = 0;

  private currentConversationId: string | null = null;
  private currentConversationStartedAt: number | null = null;
  private currentConversationModel = 'gemini-4-live-translate';
  private currentIncomingSourceLabel = '';
  private currentIncomingTargetAppBundleId = '';
  private currentConversationSaved = false;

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
      virtualDriver: { ...this.virtualDriver },
      overlayVisible: this.overlayVisible,
      metrics: { ...this.metrics },
    };
  }

  getTranscriptHistory(): TranscriptEntry[] {
    return [...this.transcriptHistory];
  }

  clearTranscriptHistory(): void {
    this.clearTurnFinalizeTimers();
    this.transcriptHistory = [];
    this.activeDrafts = {
      'self:input': null,
      'self:output': null,
      'remote:input': null,
      'remote:output': null,
    };
    this.lastSpeakerActivityAt = { self: 0, remote: 0 };
    this.currentConversationId = null;
    this.currentConversationStartedAt = null;
    this.currentConversationSaved = false;
  }

  buildCurrentConversationSnapshot(
    settings?: AppSettings,
    incomingSourceLabelOverride?: string
  ): SavedConversation | null {
    if (this.transcriptHistory.length === 0) return null;

    const startedAt =
      this.currentConversationStartedAt ??
      this.metrics.startedAt ??
      this.transcriptHistory[0].timestamp;
    const endedAt = Date.now();
    const durationSec = Math.max(0, Math.round((endedAt - startedAt) / 1000));
    const incomingEnabled = settings ? settings.incomingEnabled : this.incomingEnabled;
    const incomingTargetAppBundleId = settings
      ? settings.incomingTargetAppBundleId
      : this.currentIncomingTargetAppBundleId;
    const incomingSourceLabel =
      incomingSourceLabelOverride ??
      (settings && this.listeners.resolveIncomingSourceLabel
        ? this.listeners.resolveIncomingSourceLabel(settings)
        : this.currentIncomingSourceLabel);

    return {
      id:
        this.currentConversationId ??
        `conv-${startedAt}-${Math.random().toString(36).slice(2, 8)}`,
      startedAt,
      endedAt,
      durationSec,
      sourceLanguage: settings ? settings.sourceLanguage : this.activeSourceLanguage,
      targetLanguage: settings ? settings.targetLanguage : this.activeTargetLanguage,
      incomingEnabled,
      incomingSourceLabel: incomingEnabled ? incomingSourceLabel : '',
      incomingTargetAppBundleId: incomingTargetAppBundleId || undefined,
      model: settings ? settings.geminiModel : this.currentConversationModel,
      estimatedCostUsd: this.metrics.estimatedCostUsd,
      entries: this.transcriptHistory.map((entry) => ({
        ...entry,
        isFinal: true,
      })),
    };
  }

  finalizeCurrentConversation(): SavedConversation | null {
    if (this.currentConversationSaved || this.transcriptHistory.length === 0) {
      return null;
    }
    const snapshot = this.buildCurrentConversationSnapshot();
    if (!snapshot) return null;

    this.currentConversationSaved = true;
    this.listeners.onConversationEnded?.(snapshot);
    return snapshot;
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

  setVirtualDriverStatus(status: VirtualDriverStatus): void {
    this.virtualDriver = { ...status };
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

    // Start a fresh conversation transcript when starting a new call after a previous one
    if (this.currentConversationSaved || this.transcriptHistory.length > 0) {
      this.clearTurnFinalizeTimers();
      this.transcriptHistory = [];
      this.activeDrafts = {
        'self:input': null,
        'self:output': null,
        'remote:input': null,
        'remote:output': null,
      };
      this.lastSpeakerActivityAt = { self: 0, remote: 0 };
    }

    const now = Date.now();
    this.currentConversationId = `conv-${now}-${Math.random().toString(36).slice(2, 8)}`;
    this.currentConversationStartedAt = now;
    this.currentConversationModel = settings.geminiModel;
    this.currentIncomingTargetAppBundleId = settings.incomingTargetAppBundleId;
    this.currentIncomingSourceLabel =
      this.listeners.resolveIncomingSourceLabel?.(settings) ?? '';
    this.currentConversationSaved = false;

    this.incomingEnabled = settings.incomingEnabled;
    this.incomingOutputMode = settings.incomingOutputMode;
    this.activeSourceLanguage = settings.sourceLanguage;
    this.activeTargetLanguage = settings.targetLanguage;

    this.metrics = {
      startedAt: now,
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
    this.currentConversationModel = settings.geminiModel;
    this.currentIncomingTargetAppBundleId = settings.incomingTargetAppBundleId;
    if (this.listeners.resolveIncomingSourceLabel) {
      this.currentIncomingSourceLabel = this.listeners.resolveIncomingSourceLabel(settings);
    }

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
    this.clearTurnFinalizeTimers();
    this.finalizeSpeakerTurn('self');
    this.finalizeSpeakerTurn('remote');
    this.finalizeCurrentConversation();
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
    this.clearTurnFinalizeTimers();
    this.finalizeSpeakerTurn('self');
    this.finalizeSpeakerTurn('remote');
    this.activeDrafts = {
      'self:input': null,
      'self:output': null,
      'remote:input': null,
      'remote:output': null,
    };
    this.lastSpeakerActivityAt = { self: 0, remote: 0 };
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

  private finalizeDraft(draftKey: DraftKey): void {
    const draft = this.activeDrafts[draftKey];
    if (!draft) return;
    draft.isFinal = true;
    this.activeDrafts[draftKey] = null;
    this.listeners.onTranscript({ ...draft });
  }

  private finalizeSpeakerTurn(speaker: TranscriptSpeaker): void {
    const timer = this.turnFinalizeTimers[speaker];
    if (timer) {
      clearTimeout(timer);
      this.turnFinalizeTimers[speaker] = null;
    }
    this.finalizeDraft(`${speaker}:input`);
    this.finalizeDraft(`${speaker}:output`);
  }

  private clearTurnFinalizeTimers(): void {
    for (const speaker of ['self', 'remote'] as const) {
      const timer = this.turnFinalizeTimers[speaker];
      if (timer) {
        clearTimeout(timer);
        this.turnFinalizeTimers[speaker] = null;
      }
    }
  }

  private scheduleSpeakerTurnFinalize(speaker: TranscriptSpeaker): void {
    const existing = this.turnFinalizeTimers[speaker];
    if (existing) {
      clearTimeout(existing);
    }
    this.turnFinalizeTimers[speaker] = setTimeout(() => {
      this.turnFinalizeTimers[speaker] = null;
      this.finalizeSpeakerTurn(speaker);
    }, TURN_PAUSE_FINALIZE_MS);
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

    const now = Date.now();
    const otherSpeaker: TranscriptSpeaker = speaker === 'self' ? 'remote' : 'self';

    // When a speaker starts/continues speaking after a pause, close stale open turns
    // so live streaming models (like gemini-4-live-translate) split into chronological bubbles.
    if (direction === 'input') {
      const sameGap =
        this.lastSpeakerActivityAt[speaker] > 0
          ? now - this.lastSpeakerActivityAt[speaker]
          : 0;
      if (sameGap >= TURN_PAUSE_FINALIZE_MS) {
        this.finalizeSpeakerTurn(speaker);
      }

      const otherGap =
        this.lastSpeakerActivityAt[otherSpeaker] > 0
          ? now - this.lastSpeakerActivityAt[otherSpeaker]
          : 0;
      if (
        (this.activeDrafts[`${otherSpeaker}:input`] ||
          this.activeDrafts[`${otherSpeaker}:output`]) &&
        otherGap >= CROSS_SPEAKER_GAP_MS
      ) {
        this.finalizeSpeakerTurn(otherSpeaker);
      }
    }

    this.lastSpeakerActivityAt[speaker] = now;

    let draft = this.activeDrafts[draftKey];
    if (!draft) {
      draft = {
        id: `${speaker}-${direction}-${now}-${++this.transcriptSeq}`,
        speaker,
        direction,
        text: clean,
        isFinal,
        timestamp: now,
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
      draft.timestamp = now;
      if (isFinal) {
        this.activeDrafts[draftKey] = null;
      }
    }

    this.listeners.onTranscript({ ...draft });

    if (
      this.activeDrafts[`${speaker}:input`] ||
      this.activeDrafts[`${speaker}:output`]
    ) {
      this.scheduleSpeakerTurnFinalize(speaker);
    } else {
      const timer = this.turnFinalizeTimers[speaker];
      if (timer) {
        clearTimeout(timer);
        this.turnFinalizeTimers[speaker] = null;
      }
    }
  }

  private emitState(): void {
    this.listeners.onStateChanged(this.getState());
  }
}
