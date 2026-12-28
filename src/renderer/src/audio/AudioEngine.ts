import type {
  AppSettings,
  AudioLevels,
  AudioMode,
  IncomingCaptureSource,
  IncomingOutputMode,
  VadMode,
} from '@shared/types';
import {
  GEMINI_OUTPUT_SAMPLE_RATE,
  pcm16BytesToFloat32,
  resampleFloat32Linear,
} from './pcmCodec';
import { CAPTURE_WORKLET_CODE } from './worklets/captureWorkletCode';
import { PLAYBACK_WORKLET_CODE } from './worklets/playbackWorkletCode';

export interface AudioEngineCallbacks {
  onPcmInputChunk: (chunk: Uint8Array) => void;
  onIncomingPcmInputChunk?: (chunk: Uint8Array) => void;
  onLevels: (levels: Partial<AudioLevels>) => void;
  onError: (message: string) => void;
}

type SinkCapableAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

const CROSSFADE_SECONDS = 0.015;

/**
 * Low-latency, clock-accurate dual-channel audio engine using native AudioContext.setSinkId().
 *
 * Outbound Virtual Graph (virtualCtx -> LoomVoice / virtual mic):
 *   micStream -> micSource -> captureWorklet (16kHz PCM16 -> Gemini outbound)
 *                         \-> bypassGain     -> virtualCtx.destination
 *   Gemini outbound PCM -> virtualPlaybackWorklet -> translatedGain -> virtualCtx.destination
 *
 * Outbound Monitor Graph (monitorCtx -> Headphones, optional):
 *   Gemini outbound PCM -> monitorPlaybackWorklet -> monitorGain -> monitorCtx.destination
 *
 * Inbound Call Graph (incomingCtx -> Headphones / speakers, optional):
 *   callStream -> incomingSource -> incomingCaptureWorklet (16kHz PCM16 -> Gemini inbound)
 *                               \-> incomingPassthroughGain -> incomingCtx.destination (optional raw call)
 *   Gemini inbound PCM -> incomingPlaybackWorklet -> incomingTranslatedGain -> incomingCtx.destination
 */
export class AudioEngine {
  private virtualCtx: SinkCapableAudioContext | null = null;
  private monitorCtx: SinkCapableAudioContext | null = null;
  private incomingCtx: SinkCapableAudioContext | null = null;

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private captureNode: AudioWorkletNode | null = null;

  private incomingStream: MediaStream | null = null;
  private incomingSource: MediaStreamAudioSourceNode | null = null;
  private incomingCaptureNode: AudioWorkletNode | null = null;
  private incomingPlaybackNode: AudioWorkletNode | null = null;
  private incomingPassthroughGain: GainNode | null = null;
  private incomingTranslatedGain: GainNode | null = null;
  private incomingOriginalPlaybackNode: AudioWorkletNode | null = null;
  private incomingOriginalGain: GainNode | null = null;

  private virtualPlaybackNode: AudioWorkletNode | null = null;
  private monitorPlaybackNode: AudioWorkletNode | null = null;

  private bypassGain: GainNode | null = null;
  private translatedGain: GainNode | null = null;
  private monitorGain: GainNode | null = null;

  private captureWorkletUrl: string | null = null;
  private playbackWorkletUrl: string | null = null;

  private running = false;
  private mode: AudioMode = 'translate';
  private vadMode: VadMode = 'simultaneous';
  private pttActive = false;
  private sessionConnected = false;
  private incomingSessionConnected = false;

  private monitorEnabled = false;
  private monitorVolume = 0.35;

  private incomingEnabled = false;
  private incomingCaptureSource: IncomingCaptureSource = 'system_audio';
  private incomingOutputMode: IncomingOutputMode = 'audio';
  private incomingVolume = 0.85;
  private incomingDuckingEnabled = true;
  private incomingOriginalVolume = 0.2;
  private incomingPassthroughEnabled = false;
  private incomingPassthroughVolume = 0.35;
  private activeIncomingCaptureSource: IncomingCaptureSource | '' = '';
  private activeIncomingInputDeviceId = '';
  private activeIncomingOutputDeviceId = '';

  private inputRms = 0;
  private outputRms = 0;
  private incomingInputRms = 0;
  private incomingOutputRms = 0;

  constructor(private readonly callbacks: AudioEngineCallbacks) {}

  get isRunning(): boolean {
    return this.running;
  }

  async start(settings: AppSettings, mode: AudioMode): Promise<void> {
    await this.stop();
    this.mode = mode;
    this.vadMode = settings.vadMode;
    this.monitorEnabled = settings.monitorEnabled;
    this.monitorVolume = settings.monitorVolume;
    this.incomingEnabled = settings.incomingEnabled;
    this.incomingCaptureSource = settings.incomingCaptureSource;
    this.incomingOutputMode = settings.incomingOutputMode;
    this.incomingVolume = settings.incomingVolume;
    this.incomingDuckingEnabled = settings.incomingDuckingEnabled;
    this.incomingOriginalVolume = settings.incomingOriginalVolume;
    this.incomingPassthroughEnabled = settings.incomingPassthroughEnabled;
    this.incomingPassthroughVolume = settings.incomingPassthroughVolume;

    try {
      const constraints: MediaStreamConstraints = {
        audio: {
          deviceId: settings.inputDeviceId ? { exact: settings.inputDeviceId } : undefined,
          echoCancellation: settings.echoCancellation,
          noiseSuppression: settings.noiseSuppression,
          autoGainControl: settings.autoGainControl,
          channelCount: 1,
        },
        video: false,
      };

      this.micStream = await navigator.mediaDevices.getUserMedia(constraints);

      this.captureWorkletUrl = URL.createObjectURL(
        new Blob([CAPTURE_WORKLET_CODE], { type: 'application/javascript' })
      );
      this.playbackWorkletUrl = URL.createObjectURL(
        new Blob([PLAYBACK_WORKLET_CODE], { type: 'application/javascript' })
      );

      // 1. Primary AudioContext locked directly to the virtual output device (LoomVoice)
      this.virtualCtx = new AudioContext({
        latencyHint: 'interactive',
      }) as SinkCapableAudioContext;
      await this.applyContextSinkId(this.virtualCtx, settings.outputDeviceId);
      if (this.virtualCtx.state === 'suspended') {
        await this.virtualCtx.resume();
      }

      await this.virtualCtx.audioWorklet.addModule(this.captureWorkletUrl);
      await this.virtualCtx.audioWorklet.addModule(this.playbackWorkletUrl);

      this.micSource = this.virtualCtx.createMediaStreamSource(this.micStream);
      this.captureNode = new AudioWorkletNode(
        this.virtualCtx,
        'loom-voice-capture-processor'
      );
      this.virtualPlaybackNode = new AudioWorkletNode(
        this.virtualCtx,
        'loom-voice-playback-processor',
        {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        }
      );

      this.bypassGain = this.virtualCtx.createGain();
      this.translatedGain = this.virtualCtx.createGain();

      // Wire mic -> capture (16kHz PCM) & mic -> bypass -> virtualCtx.destination
      this.micSource.connect(this.captureNode);
      this.micSource.connect(this.bypassGain);
      this.bypassGain.connect(this.virtualCtx.destination);

      // Wire translated playback -> virtualCtx.destination
      this.virtualPlaybackNode.connect(this.translatedGain);
      this.translatedGain.connect(this.virtualCtx.destination);

      this.captureNode.port.onmessage = (event) => {
        const msg = event.data;
        if (!msg) return;
        if (typeof msg.rms === 'number') {
          this.inputRms = msg.rms;
          this.emitLevels();
        }
        if (msg.type === 'chunk' && msg.pcm instanceof Uint8Array) {
          if (this.shouldTransmitAudio()) {
            this.callbacks.onPcmInputChunk(msg.pcm);
          }
        }
      };

      this.virtualPlaybackNode.port.onmessage = (event) => {
        const msg = event.data;
        if (msg && msg.type === 'level' && typeof msg.rms === 'number') {
          this.outputRms = msg.rms;
          this.emitLevels();
        }
      };

      // 2. Independent Monitor AudioContext locked to Headphones (prevents clock drift)
      if (settings.monitorEnabled) {
        await this.setupMonitorContext(settings.monitorDeviceId, settings.monitorVolume);
      }

      // 3. Independent Incoming Call AudioContext
      // - In 'system_audio' mode: capture runs natively in Main via Core Audio Process Tap;
      //   we only need incomingCtx here for playing translated incoming voice when mode === 'audio'.
      // - In 'device' mode: incomingCtx handles both device capture and playback.
      if (this.needsIncomingContext(settings)) {
        await this.setupIncomingContext(settings);
      }

      this.applyGains(settings.monitorEnabled, settings.monitorVolume);
      this.applyIncomingGains();
      this.running = true;
    } catch (err) {
      await this.stop();
      const message =
        err instanceof Error ? err.message : 'Error inicializando el motor de audio';
      this.callbacks.onError(message);
      throw err;
    }
  }

  async stop(): Promise<void> {
    this.running = false;

    this.captureNode?.disconnect();
    this.virtualPlaybackNode?.disconnect();
    this.micSource?.disconnect();
    this.bypassGain?.disconnect();
    this.translatedGain?.disconnect();

    this.captureNode = null;
    this.virtualPlaybackNode = null;
    this.micSource = null;
    this.bypassGain = null;
    this.translatedGain = null;

    await this.teardownMonitorContext();
    await this.teardownIncomingContext();

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }

    if (this.virtualCtx) {
      await this.virtualCtx.close().catch(() => undefined);
      this.virtualCtx = null;
    }

    if (this.captureWorkletUrl) {
      URL.revokeObjectURL(this.captureWorkletUrl);
      this.captureWorkletUrl = null;
    }
    if (this.playbackWorkletUrl) {
      URL.revokeObjectURL(this.playbackWorkletUrl);
      this.playbackWorkletUrl = null;
    }

    this.inputRms = 0;
    this.outputRms = 0;
    this.incomingInputRms = 0;
    this.incomingOutputRms = 0;
    this.emitLevels();
  }

  /**
   * Enqueue outbound translated PCM16 audio bytes from Gemini Live API for exact-clock playback.
   */
  enqueuePcm(pcmBytes: Uint8Array, sourceSampleRate = GEMINI_OUTPUT_SAMPLE_RATE): void {
    if (!this.running || this.mode !== 'translate') return;

    const floatSrc = pcm16BytesToFloat32(pcmBytes);

    if (this.virtualCtx && this.virtualPlaybackNode) {
      const resampledVirtual = resampleFloat32Linear(
        floatSrc,
        sourceSampleRate,
        this.virtualCtx.sampleRate
      );
      this.virtualPlaybackNode.port.postMessage(
        { type: 'samples', samples: resampledVirtual },
        [resampledVirtual.buffer]
      );
    }

    if (this.monitorEnabled && this.monitorCtx && this.monitorPlaybackNode) {
      const resampledMonitor = resampleFloat32Linear(
        floatSrc,
        sourceSampleRate,
        this.monitorCtx.sampleRate
      );
      this.monitorPlaybackNode.port.postMessage(
        { type: 'samples', samples: resampledMonitor },
        [resampledMonitor.buffer]
      );
    }
  }

  /**
   * Enqueue incoming call translated PCM16 audio bytes to play in the user's headphones.
   */
  enqueueIncomingPcm(
    pcmBytes: Uint8Array,
    sourceSampleRate = GEMINI_OUTPUT_SAMPLE_RATE
  ): void {
    if (
      !this.running ||
      !this.incomingEnabled ||
      this.incomingOutputMode !== 'audio' ||
      !this.incomingCtx ||
      !this.incomingPlaybackNode
    ) {
      return;
    }

    const floatSrc = pcm16BytesToFloat32(pcmBytes);
    const resampled = resampleFloat32Linear(
      floatSrc,
      sourceSampleRate,
      this.incomingCtx.sampleRate
    );
    this.incomingPlaybackNode.port.postMessage(
      { type: 'samples', samples: resampled },
      [resampled.buffer]
    );
  }

  enqueueIncomingOriginalPcm(pcmBytes: Uint8Array, sourceSampleRate = 16000): void {
    if (
      !this.running ||
      !this.incomingEnabled ||
      this.incomingCaptureSource !== 'system_audio' ||
      this.incomingOutputMode !== 'audio' ||
      !this.incomingDuckingEnabled ||
      this.incomingOriginalVolume <= 0 ||
      !this.incomingCtx ||
      !this.incomingOriginalPlaybackNode
    ) {
      return;
    }

    const floatSrc = pcm16BytesToFloat32(pcmBytes);
    const resampled = resampleFloat32Linear(
      floatSrc,
      sourceSampleRate,
      this.incomingCtx.sampleRate
    );
    this.incomingOriginalPlaybackNode.port.postMessage(
      { type: 'samples', samples: resampled },
      [resampled.buffer]
    );
  }

  clearPlaybackBuffer(): void {
    this.virtualPlaybackNode?.port.postMessage({ type: 'clear' });
    this.monitorPlaybackNode?.port.postMessage({ type: 'clear' });
  }

  clearIncomingPlaybackBuffer(): void {
    this.incomingPlaybackNode?.port.postMessage({ type: 'clear' });
    this.incomingOriginalPlaybackNode?.port.postMessage({ type: 'clear' });
  }

  setMode(mode: AudioMode, monitorEnabled: boolean, monitorVolume: number): void {
    this.mode = mode;
    this.monitorEnabled = monitorEnabled;
    this.monitorVolume = monitorVolume;
    if (mode !== 'translate') {
      this.clearPlaybackBuffer();
    }
    this.applyGains(monitorEnabled, monitorVolume);
  }

  setSessionConnected(connected: boolean): void {
    this.sessionConnected = connected;
  }

  setIncomingSessionConnected(connected: boolean): void {
    this.incomingSessionConnected = connected;
  }

  setVadState(vadMode: VadMode, pttActive: boolean): void {
    this.vadMode = vadMode;
    this.pttActive = pttActive;
  }

  async updateOutputDevice(outputDeviceId: string): Promise<void> {
    if (this.virtualCtx) {
      await this.applyContextSinkId(this.virtualCtx, outputDeviceId);
    }
  }

  async updateMonitor(
    monitorDeviceId: string,
    monitorEnabled: boolean,
    monitorVolume: number
  ): Promise<void> {
    this.monitorEnabled = monitorEnabled;
    this.monitorVolume = monitorVolume;

    if (!this.running) return;

    if (!monitorEnabled) {
      await this.teardownMonitorContext();
      return;
    }

    if (!this.monitorCtx) {
      await this.setupMonitorContext(monitorDeviceId, monitorVolume);
    } else {
      await this.applyContextSinkId(this.monitorCtx, monitorDeviceId);
    }

    this.applyGains(monitorEnabled, monitorVolume);
  }

  async updateIncoming(settings: AppSettings): Promise<void> {
    this.incomingEnabled = settings.incomingEnabled;
    this.incomingCaptureSource = settings.incomingCaptureSource;
    this.incomingOutputMode = settings.incomingOutputMode;
    this.incomingVolume = settings.incomingVolume;
    this.incomingDuckingEnabled = settings.incomingDuckingEnabled;
    this.incomingOriginalVolume = settings.incomingOriginalVolume;
    this.incomingPassthroughEnabled = settings.incomingPassthroughEnabled;
    this.incomingPassthroughVolume = settings.incomingPassthroughVolume;

    if (!this.running) return;

    if (!this.needsIncomingContext(settings)) {
      await this.teardownIncomingContext();
      return;
    }

    const sourceChanged =
      this.activeIncomingCaptureSource !== settings.incomingCaptureSource;
    const deviceChanged =
      settings.incomingCaptureSource === 'device' &&
      this.activeIncomingInputDeviceId !== settings.incomingInputDeviceId;

    if (!this.incomingCtx || sourceChanged || deviceChanged) {
      await this.setupIncomingContext(settings);
    } else if (this.activeIncomingOutputDeviceId !== settings.incomingOutputDeviceId) {
      this.activeIncomingOutputDeviceId = settings.incomingOutputDeviceId;
      await this.applyContextSinkId(this.incomingCtx, settings.incomingOutputDeviceId);
    }

    if (settings.incomingOutputMode !== 'audio') {
      this.clearIncomingPlaybackBuffer();
    }

    this.applyIncomingGains();
  }

  private needsIncomingContext(settings: AppSettings): boolean {
    if (!settings.incomingEnabled) return false;
    if (settings.incomingCaptureSource === 'system_audio') {
      return settings.incomingOutputMode === 'audio';
    }
    return Boolean(settings.incomingInputDeviceId);
  }

  private async setupMonitorContext(
    monitorDeviceId: string,
    monitorVolume: number
  ): Promise<void> {
    if (!this.playbackWorkletUrl) return;
    await this.teardownMonitorContext();

    this.monitorCtx = new AudioContext({
      latencyHint: 'interactive',
    }) as SinkCapableAudioContext;
    await this.applyContextSinkId(this.monitorCtx, monitorDeviceId);
    if (this.monitorCtx.state === 'suspended') {
      await this.monitorCtx.resume();
    }

    await this.monitorCtx.audioWorklet.addModule(this.playbackWorkletUrl);
    this.monitorPlaybackNode = new AudioWorkletNode(
      this.monitorCtx,
      'loom-voice-playback-processor',
      {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      }
    );
    this.monitorGain = this.monitorCtx.createGain();
    this.monitorGain.gain.value =
      this.mode === 'translate' ? Math.max(0, Math.min(1, monitorVolume)) : 0;

    this.monitorPlaybackNode.connect(this.monitorGain);
    this.monitorGain.connect(this.monitorCtx.destination);
  }

  private async teardownMonitorContext(): Promise<void> {
    this.monitorPlaybackNode?.disconnect();
    this.monitorGain?.disconnect();
    this.monitorPlaybackNode = null;
    this.monitorGain = null;
    if (this.monitorCtx) {
      await this.monitorCtx.close().catch(() => undefined);
      this.monitorCtx = null;
    }
  }

  private async setupIncomingContext(settings: AppSettings): Promise<void> {
    if (!this.captureWorkletUrl || !this.playbackWorkletUrl) return;
    await this.teardownIncomingContext();

    try {
      this.activeIncomingCaptureSource = settings.incomingCaptureSource;
      this.activeIncomingOutputDeviceId = settings.incomingOutputDeviceId;

      this.incomingCtx = new AudioContext({
        latencyHint: 'interactive',
      }) as SinkCapableAudioContext;
      await this.applyContextSinkId(this.incomingCtx, settings.incomingOutputDeviceId);
      if (this.incomingCtx.state === 'suspended') {
        await this.incomingCtx.resume();
      }

      await this.incomingCtx.audioWorklet.addModule(this.playbackWorkletUrl);
      this.incomingPlaybackNode = new AudioWorkletNode(
        this.incomingCtx,
        'loom-voice-playback-processor',
        {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        }
      );

      this.incomingTranslatedGain = this.incomingCtx.createGain();
      this.incomingPlaybackNode.connect(this.incomingTranslatedGain);
      this.incomingTranslatedGain.connect(this.incomingCtx.destination);

      if (settings.incomingCaptureSource === 'system_audio') {
        this.incomingOriginalPlaybackNode = new AudioWorkletNode(
          this.incomingCtx,
          'loom-voice-playback-processor',
          {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          }
        );
        this.incomingOriginalGain = this.incomingCtx.createGain();
        this.incomingOriginalPlaybackNode.connect(this.incomingOriginalGain);
        this.incomingOriginalGain.connect(this.incomingCtx.destination);
      }

      this.incomingPlaybackNode.port.onmessage = (event) => {
        const msg = event.data;
        if (msg && msg.type === 'level' && typeof msg.rms === 'number') {
          this.incomingOutputRms = msg.rms;
          this.emitLevels();
        }
      };

      // Only open a getUserMedia input stream in manual 'device' capture mode.
      // In 'system_audio' mode, capture happens natively via Core Audio Process Tap in Main.
      if (settings.incomingCaptureSource === 'device' && settings.incomingInputDeviceId) {
        const constraints: MediaStreamConstraints = {
          audio: {
            deviceId: { exact: settings.incomingInputDeviceId },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
          },
          video: false,
        };

        this.incomingStream = await navigator.mediaDevices.getUserMedia(constraints);
        this.activeIncomingInputDeviceId = settings.incomingInputDeviceId;

        await this.incomingCtx.audioWorklet.addModule(this.captureWorkletUrl);
        this.incomingSource = this.incomingCtx.createMediaStreamSource(this.incomingStream);
        this.incomingCaptureNode = new AudioWorkletNode(
          this.incomingCtx,
          'loom-voice-capture-processor'
        );
        this.incomingPassthroughGain = this.incomingCtx.createGain();

        this.incomingSource.connect(this.incomingCaptureNode);
        this.incomingSource.connect(this.incomingPassthroughGain);
        this.incomingPassthroughGain.connect(this.incomingCtx.destination);

        this.incomingCaptureNode.port.onmessage = (event) => {
          const msg = event.data;
          if (!msg) return;
          if (typeof msg.rms === 'number') {
            this.incomingInputRms = msg.rms;
            this.emitLevels();
          }
          if (msg.type === 'chunk' && msg.pcm instanceof Uint8Array) {
            if (this.shouldTransmitIncomingAudio()) {
              this.callbacks.onIncomingPcmInputChunk?.(msg.pcm);
            }
          }
        };
      }

      this.applyIncomingGains();
    } catch (err) {
      await this.teardownIncomingContext();
      const msg = err instanceof Error ? err.message : String(err);
      this.callbacks.onError(`No se pudo capturar el audio de la llamada entrante: ${msg}`);
    }
  }

  private async teardownIncomingContext(): Promise<void> {
    this.incomingCaptureNode?.disconnect();
    this.incomingPlaybackNode?.disconnect();
    this.incomingOriginalPlaybackNode?.disconnect();
    this.incomingSource?.disconnect();
    this.incomingPassthroughGain?.disconnect();
    this.incomingTranslatedGain?.disconnect();
    this.incomingOriginalGain?.disconnect();

    this.incomingCaptureNode = null;
    this.incomingPlaybackNode = null;
    this.incomingOriginalPlaybackNode = null;
    this.incomingSource = null;
    this.incomingPassthroughGain = null;
    this.incomingTranslatedGain = null;
    this.incomingOriginalGain = null;
    this.activeIncomingCaptureSource = '';
    this.activeIncomingInputDeviceId = '';
    this.activeIncomingOutputDeviceId = '';

    if (this.incomingStream) {
      for (const track of this.incomingStream.getTracks()) {
        track.stop();
      }
      this.incomingStream = null;
    }

    if (this.incomingCtx) {
      await this.incomingCtx.close().catch(() => undefined);
      this.incomingCtx = null;
    }

    this.incomingInputRms = 0;
    this.incomingOutputRms = 0;
    this.emitLevels();
  }

  private shouldTransmitAudio(): boolean {
    if (!this.sessionConnected) return false;
    if (this.mode !== 'translate') return false;
    if (this.vadMode === 'push_to_talk' && !this.pttActive) return false;
    return true;
  }

  private shouldTransmitIncomingAudio(): boolean {
    if (!this.incomingEnabled) return false;
    if (!this.incomingSessionConnected) return false;
    return true;
  }

  private applyGains(monitorEnabled: boolean, monitorVolume: number): void {
    if (this.virtualCtx && this.bypassGain && this.translatedGain) {
      const now = this.virtualCtx.currentTime;
      const targetBypass = this.mode === 'bypass' ? 1 : 0;
      const targetTranslated = this.mode === 'translate' ? 1 : 0;

      this.bypassGain.gain.cancelScheduledValues(now);
      this.bypassGain.gain.setValueAtTime(this.bypassGain.gain.value, now);
      this.bypassGain.gain.linearRampToValueAtTime(targetBypass, now + CROSSFADE_SECONDS);

      this.translatedGain.gain.cancelScheduledValues(now);
      this.translatedGain.gain.setValueAtTime(this.translatedGain.gain.value, now);
      this.translatedGain.gain.linearRampToValueAtTime(
        targetTranslated,
        now + CROSSFADE_SECONDS
      );
    }

    if (this.monitorCtx && this.monitorGain) {
      const now = this.monitorCtx.currentTime;
      const targetMonitor =
        this.mode === 'translate' && monitorEnabled
          ? Math.max(0, Math.min(1, monitorVolume))
          : 0;
      this.monitorGain.gain.cancelScheduledValues(now);
      this.monitorGain.gain.setValueAtTime(this.monitorGain.gain.value, now);
      this.monitorGain.gain.linearRampToValueAtTime(targetMonitor, now + CROSSFADE_SECONDS);
    }
  }

  private applyIncomingGains(): void {
    if (!this.incomingCtx) return;
    const now = this.incomingCtx.currentTime;

    if (this.incomingTranslatedGain) {
      const targetTranslated =
        this.incomingEnabled && this.incomingOutputMode === 'audio'
          ? Math.max(0, Math.min(1, this.incomingVolume))
          : 0;
      this.incomingTranslatedGain.gain.cancelScheduledValues(now);
      this.incomingTranslatedGain.gain.setValueAtTime(
        this.incomingTranslatedGain.gain.value,
        now
      );
      this.incomingTranslatedGain.gain.linearRampToValueAtTime(
        targetTranslated,
        now + CROSSFADE_SECONDS
      );
    }

    if (this.incomingOriginalGain) {
      const targetOriginal =
        this.incomingEnabled &&
        this.incomingCaptureSource === 'system_audio' &&
        this.incomingOutputMode === 'audio' &&
        this.incomingDuckingEnabled
          ? Math.max(0, Math.min(1, this.incomingOriginalVolume))
          : 0;
      this.incomingOriginalGain.gain.cancelScheduledValues(now);
      this.incomingOriginalGain.gain.setValueAtTime(
        this.incomingOriginalGain.gain.value,
        now
      );
      this.incomingOriginalGain.gain.linearRampToValueAtTime(
        targetOriginal,
        now + CROSSFADE_SECONDS
      );
    }

    if (this.incomingPassthroughGain) {
      const targetPassthrough =
        this.incomingEnabled && this.incomingPassthroughEnabled
          ? Math.max(0, Math.min(1, this.incomingPassthroughVolume))
          : 0;
      this.incomingPassthroughGain.gain.cancelScheduledValues(now);
      this.incomingPassthroughGain.gain.setValueAtTime(
        this.incomingPassthroughGain.gain.value,
        now
      );
      this.incomingPassthroughGain.gain.linearRampToValueAtTime(
        targetPassthrough,
        now + CROSSFADE_SECONDS
      );
    }
  }

  private emitLevels(): void {
    const patch: Partial<AudioLevels> = {
      inputRms: this.inputRms,
      outputRms: this.outputRms,
      incomingOutputRms: this.incomingOutputRms,
    };
    if (this.incomingCaptureSource === 'device' || !this.running) {
      patch.incomingInputRms = this.incomingInputRms;
    }
    this.callbacks.onLevels(patch);
  }

  private async applyContextSinkId(
    ctx: SinkCapableAudioContext,
    deviceId: string
  ): Promise<void> {
    if (!ctx.setSinkId) return;
    try {
      await ctx.setSinkId(deviceId || '');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.callbacks.onError(`No se pudo asignar el dispositivo de salida: ${msg}`);
    }
  }
}
