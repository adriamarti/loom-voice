import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  type AudioOutputChunk,
  type RuntimeState,
  type SavedConversation,
  type TranscriptEntry,
} from '@shared/types';
import type {
  TranslationProvider,
  TranslationProviderCallbacks,
  TranslationSessionConfig,
} from '../../src/main/providers/types';
import {
  SessionManager,
  estimateGeminiAudioCostUsd,
} from '../../src/main/sessionManager';

class MockTranslationProvider implements TranslationProvider {
  readonly id = 'mock' as const;
  callbacks: TranslationProviderCallbacks | null = null;
  lastConfig: TranslationSessionConfig | null = null;
  sentChunks: Uint8Array[] = [];
  pausedCount = 0;
  activityStartCount = 0;
  activityEndCount = 0;
  resetCount = 0;

  async connect(
    config: TranslationSessionConfig,
    callbacks: TranslationProviderCallbacks
  ): Promise<void> {
    this.lastConfig = config;
    this.callbacks = callbacks;
    callbacks.onStatusChange('connecting');
    callbacks.onStatusChange('connected');
  }

  async disconnect(): Promise<void> {
    this.callbacks?.onStatusChange('idle');
  }

  sendAudioChunk(pcm16k: Uint8Array): void {
    this.sentChunks.push(pcm16k);
  }

  notifyAudioPaused(): void {
    this.pausedCount++;
  }

  signalActivityStart(): void {
    this.activityStartCount++;
  }

  signalActivityEnd(): void {
    this.activityEndCount++;
  }

  async resetContext(): Promise<void> {
    this.resetCount++;
  }
}

describe('SessionManager integration flow', () => {
  it('streams audio in translate mode and pauses transmission during bypass/mute', async () => {
    const provider = new MockTranslationProvider();
    const states: RuntimeState[] = [];
    const outputs: AudioOutputChunk[] = [];
    const transcripts: TranscriptEntry[] = [];

    const manager = new SessionManager(provider, {
      onStateChanged: (s) => states.push(s),
      onAudioOutput: (chunk) => outputs.push(chunk),
      onTranscript: (t) => transcripts.push(t),
    });

    await manager.connect({ ...DEFAULT_APP_SETTINGS, vadMode: 'auto' });
    expect(manager.getState().status).toBe('connected');
    expect(provider.lastConfig?.allowBargeIn).toBe(false);

    // Send input audio while translating
    manager.handleInputAudioChunk(new Uint8Array(1280));
    expect(provider.sentChunks).toHaveLength(1);

    // Receive output audio + dual transcripts
    provider.callbacks?.onAudioOutput({ pcm: new Uint8Array(2400), sampleRate: 24000 });
    expect(outputs).toHaveLength(1);

    provider.callbacks?.onTranscript({ direction: 'input', text: 'Hola ', isFinal: false });
    provider.callbacks?.onTranscript({ direction: 'input', text: 'equipo', isFinal: true });
    provider.callbacks?.onTranscript({ direction: 'output', text: 'Hello team', isFinal: true });

    const history = manager.getTranscriptHistory();
    expect(history).toHaveLength(2);
    expect(history[0].text).toBe('Hola equipo');
    expect(history[1].text).toBe('Hello team');

    // Toggle Bypass: stops forwarding audio to Gemini and suppresses Gemini playback
    manager.toggleBypass();
    expect(manager.getState().mode).toBe('bypass');
    expect(provider.pausedCount).toBe(1);

    manager.handleInputAudioChunk(new Uint8Array(1280));
    expect(provider.sentChunks).toHaveLength(1);

    provider.callbacks?.onAudioOutput({ pcm: new Uint8Array(2400), sampleRate: 24000 });
    expect(outputs).toHaveLength(1);

    // Back to translate + Push-to-Talk signals
    manager.toggleBypass();
    expect(manager.getState().mode).toBe('translate');
    manager.startPushToTalk();
    expect(manager.getState().pttActive).toBe(true);
    expect(provider.activityStartCount).toBe(1);

    manager.endPushToTalk();
    expect(manager.getState().pttActive).toBe(false);
    expect(provider.activityEndCount).toBe(1);

    // Reset context
    await manager.resetContext();
    expect(provider.resetCount).toBe(1);

    // Hot-reconfigure language mid-call without dropping session metrics
    const originalStartedAt = manager.getState().metrics.startedAt;
    await manager.reconfigure({
      ...DEFAULT_APP_SETTINGS,
      vadMode: 'auto',
      sourceLanguage: 'en',
      targetLanguage: 'es',
    });
    expect(manager.getState().status).toBe('connected');
    expect(manager.getState().metrics.startedAt).toBe(originalStartedAt);
    expect(provider.lastConfig?.sourceLanguage).toBe('en');
    expect(provider.lastConfig?.targetLanguage).toBe('es');

    // Disconnect
    await manager.disconnect();
    expect(manager.getState().status).toBe('idle');
    expect(states.length).toBeGreaterThan(3);
  });

  it('supports bidirectional incoming call translation in audio or text-only mode', async () => {
    const outboundProvider = new MockTranslationProvider();
    const inboundProvider = new MockTranslationProvider();
    const outboundAudio: AudioOutputChunk[] = [];
    const incomingAudio: AudioOutputChunk[] = [];
    const transcripts: TranscriptEntry[] = [];

    const manager = new SessionManager(
      outboundProvider,
      {
        onStateChanged: () => {},
        onAudioOutput: (chunk) => outboundAudio.push(chunk),
        onIncomingAudioOutput: (chunk) => incomingAudio.push(chunk),
        onTranscript: (entry) => transcripts.push(entry),
      },
      inboundProvider
    );

    const baseSettings = {
      ...DEFAULT_APP_SETTINGS,
      vadMode: 'push_to_talk' as const,
      sourceLanguage: 'es',
      targetLanguage: 'en',
      incomingEnabled: true,
      incomingOutputMode: 'audio' as const,
      incomingVoiceName: 'Aoede' as const,
    };

    await manager.connect(baseSettings);
    expect(manager.getState().status).toBe('connected');
    expect(manager.getState().incomingStatus).toBe('connected');

    // Outbound translates es -> en; inbound translates en -> es and never uses push_to_talk
    expect(outboundProvider.lastConfig?.sourceLanguage).toBe('es');
    expect(outboundProvider.lastConfig?.targetLanguage).toBe('en');
    expect(inboundProvider.lastConfig?.sourceLanguage).toBe('en');
    expect(inboundProvider.lastConfig?.targetLanguage).toBe('es');
    expect(inboundProvider.lastConfig?.vadMode).toBe('simultaneous');
    expect(inboundProvider.lastConfig?.voiceName).toBe('Aoede');

    // Muting our own mic does NOT block incoming call audio or incoming translation
    manager.toggleMute();
    expect(manager.getState().mode).toBe('mute');
    manager.handleInputAudioChunk(new Uint8Array(1280));
    expect(outboundProvider.sentChunks).toHaveLength(0);

    manager.handleIncomingAudioChunk(new Uint8Array(1280));
    expect(inboundProvider.sentChunks).toHaveLength(1);

    // Incoming audio plays when incomingOutputMode === 'audio'
    inboundProvider.callbacks?.onAudioOutput({
      pcm: new Uint8Array(2400),
      sampleRate: 24000,
    });
    expect(incomingAudio).toHaveLength(1);

    // Incoming transcripts are tagged with speaker: 'remote' and accurate language
    inboundProvider.callbacks?.onTranscript({
      direction: 'input',
      text: 'Hello everyone',
      isFinal: true,
    });
    inboundProvider.callbacks?.onTranscript({
      direction: 'output',
      text: 'Hola a todos',
      isFinal: true,
    });

    const history = manager.getTranscriptHistory();
    expect(history).toHaveLength(2);
    expect(history[0].speaker).toBe('remote');
    expect(history[0].language).toBe('en');
    expect(history[1].speaker).toBe('remote');
    expect(history[1].language).toBe('es');

    // Switching incomingOutputMode to 'text' hot-reconfigures ONLY inbound to Modality.TEXT
    // so Gemini stops billing audio output tokens, without touching outbound
    const prevOutboundConfig = outboundProvider.lastConfig;
    await manager.reconfigure({ ...baseSettings, incomingOutputMode: 'text' });
    expect(outboundProvider.lastConfig).toBe(prevOutboundConfig);
    expect(inboundProvider.lastConfig?.outputModality).toBe('text');

    // Text-only chunks stream and finalize cleanly on turnComplete (empty final event)
    inboundProvider.callbacks?.onTranscript({
      direction: 'output',
      text: 'Buen ',
      isFinal: false,
    });
    inboundProvider.callbacks?.onTranscript({
      direction: 'output',
      text: 'punto.',
      isFinal: false,
    });
    inboundProvider.callbacks?.onTranscript({
      direction: 'output',
      text: '',
      isFinal: true,
    });

    const updatedHistory = manager.getTranscriptHistory();
    const lastEntry = updatedHistory[updatedHistory.length - 1];
    expect(lastEntry.speaker).toBe('remote');
    expect(lastEntry.text).toBe('Buen punto.');
    expect(lastEntry.isFinal).toBe(true);
    expect(manager.getState().metrics.textOutputChars).toBe('Buen punto.'.length);

    // Even if a fallback audio chunk arrived, audio playback stays suppressed in text mode
    inboundProvider.callbacks?.onAudioOutput({
      pcm: new Uint8Array(2400),
      sampleRate: 24000,
    });
    expect(incomingAudio).toHaveLength(1);

    // Disabling incoming mid-call disconnects inbound without dropping outbound
    await manager.reconfigure({ ...baseSettings, incomingEnabled: false });
    expect(manager.getState().status).toBe('connected');
    expect(manager.getState().incomingStatus).toBe('idle');
    expect(outboundAudio).toHaveLength(0);

    await manager.disconnect();
    expect(manager.getState().status).toBe('idle');
    expect(manager.getState().incomingStatus).toBe('idle');
  });

  it('estimates Gemini audio and text-only output costs accurately', () => {
    // 60 seconds of input (16kHz PCM16) + 60 seconds of output (24kHz PCM16)
    const audioCost = estimateGeminiAudioCostUsd(32000 * 60, 48000 * 60);
    // 1500 input tokens ($0.0045) + 1500 output tokens ($0.018) = $0.0225
    expect(audioCost).toBeCloseTo(0.0225, 4);

    // Same 60s audio input + ~900 chars (~225 tokens) of text-only translation output
    const textOnlyCost = estimateGeminiAudioCostUsd(32000 * 60, 0, 900);
    // 1500 input tokens ($0.0045) + 225 text output tokens ($0.00101) ≈ $0.00551
    expect(textOnlyCost).toBeCloseTo(0.00551, 4);
    expect(textOnlyCost).toBeLessThan(audioCost / 3);
    expect(vi.isMockFunction(estimateGeminiAudioCostUsd)).toBe(false);
  });

  it('auto-saves a conversation once on disconnect with remote source metadata and resets on next call', async () => {
    const outboundProvider = new MockTranslationProvider();
    const inboundProvider = new MockTranslationProvider();
    const endedConversations: SavedConversation[] = [];

    const manager = new SessionManager(
      outboundProvider,
      {
        onStateChanged: () => {},
        onAudioOutput: () => {},
        onTranscript: () => {},
        onConversationEnded: (conv) => endedConversations.push(conv),
        resolveIncomingSourceLabel: (s) =>
          s.incomingTargetAppBundleId === 'us.zoom.xos' ? 'Zoom' : 'All system audio',
      },
      inboundProvider
    );

    await manager.connect({
      ...DEFAULT_APP_SETTINGS,
      sourceLanguage: 'es',
      targetLanguage: 'en',
      incomingEnabled: true,
      incomingTargetAppBundleId: 'us.zoom.xos',
    });

    outboundProvider.callbacks?.onTranscript({
      direction: 'input',
      text: 'Buenos días',
      isFinal: true,
    });
    outboundProvider.callbacks?.onTranscript({
      direction: 'output',
      text: 'Good morning',
      isFinal: true,
    });

    await manager.disconnect();
    expect(endedConversations).toHaveLength(1);
    expect(endedConversations[0].incomingSourceLabel).toBe('Zoom');
    expect(endedConversations[0].entries).toHaveLength(2);

    // Calling disconnect/finalize again does not duplicate the saved conversation
    await manager.disconnect();
    expect(endedConversations).toHaveLength(1);

    // Starting a second call begins with a clean transcript history
    await manager.connect({
      ...DEFAULT_APP_SETTINGS,
      incomingEnabled: false,
    });
    expect(manager.getTranscriptHistory()).toHaveLength(0);
    await manager.disconnect();
    // Empty second call should not be saved
    expect(endedConversations).toHaveLength(1);
  });

  it('splits continuous non-final streaming chunks into separate chronological turns across pauses and speaker switches', async () => {
    vi.useFakeTimers();
    try {
      const outboundProvider = new MockTranslationProvider();
      const inboundProvider = new MockTranslationProvider();
      const manager = new SessionManager(
        outboundProvider,
        {
          onStateChanged: () => {},
          onAudioOutput: () => {},
          onTranscript: () => {},
        },
        inboundProvider
      );

      await manager.connect({
        ...DEFAULT_APP_SETTINGS,
        sourceLanguage: 'es',
        targetLanguage: 'en',
        incomingEnabled: true,
        incomingOutputMode: 'audio',
      });

      // Turn 1: remote speaks (without finished/isFinal=true)
      inboundProvider.callbacks?.onTranscript({
        direction: 'input',
        text: 'Hello everyone',
        isFinal: false,
      });
      inboundProvider.callbacks?.onTranscript({
        direction: 'output',
        text: 'Hola a todos',
        isFinal: false,
      });

      // Pause 2.5s -> remote turn auto-finalizes
      vi.advanceTimersByTime(2500);

      // Turn 2: self responds (without isFinal=true)
      outboundProvider.callbacks?.onTranscript({
        direction: 'input',
        text: 'Hola, qué tal',
        isFinal: false,
      });
      outboundProvider.callbacks?.onTranscript({
        direction: 'output',
        text: 'Hi, how are you',
        isFinal: false,
      });

      // Pause 2.5s -> self turn auto-finalizes
      vi.advanceTimersByTime(2500);

      // Turn 3: remote speaks again -> MUST create a new bubble below Turn 2
      inboundProvider.callbacks?.onTranscript({
        direction: 'input',
        text: 'Ready to start?',
        isFinal: false,
      });
      inboundProvider.callbacks?.onTranscript({
        direction: 'output',
        text: '¿Listos para empezar?',
        isFinal: false,
      });

      const history = manager.getTranscriptHistory();
      expect(history).toHaveLength(6);
      expect(history.map((e) => `${e.speaker}:${e.direction}:${e.text}`)).toEqual([
        'remote:input:Hello everyone',
        'remote:output:Hola a todos',
        'self:input:Hola, qué tal',
        'self:output:Hi, how are you',
        'remote:input:Ready to start?',
        'remote:output:¿Listos para empezar?',
      ]);
      expect(history[0].isFinal).toBe(true);
      expect(history[1].isFinal).toBe(true);
      expect(history[2].isFinal).toBe(true);
      expect(history[3].isFinal).toBe(true);
      expect(history[4].isFinal).toBe(false);
      expect(history[5].isFinal).toBe(false);

      await manager.disconnect();
      // Disconnect finalizes remaining open turns
      expect(manager.getTranscriptHistory()[4].isFinal).toBe(true);
      expect(manager.getTranscriptHistory()[5].isFinal).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
