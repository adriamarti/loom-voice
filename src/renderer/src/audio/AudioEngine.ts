import type { AudioLevels, AudioMode, AppSettings, VadMode } from '@shared/types';
import {
  GEMINI_OUTPUT_SAMPLE_RATE,
  pcm16BytesToFloat32,
  resampleFloat32Linear,
} from './pcmCodec';
import { CAPTURE_WORKLET_CODE } from './worklets/captureWorkletCode';
import { PLAYBACK_WORKLET_CODE } from './worklets/playbackWorkletCode';

export interface AudioEngineCallbacks {
  onPcmInputChunk: (chunk: Uint8Array) => void;
  onLevels: (levels: AudioLevels) => void;
  onError: (message: string) => void;
}

type SinkCapableAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

const CROSSFADE_SECONDS = 0.015;

/**
 * Low-latency, clock-accurate audio engine using native AudioContext.setSinkId().
 *
 * Separating the Virtual Output AudioContext (BlackHole 2ch) and the optional
 * Local Monitor AudioContext (Headphones/AirPods) eliminates Chromium's
 * HTMLAudioElement MediaStream catch-up speedups and cross-device clock drift.
 *
 * Virtual Graph (virtualCtx -> BlackHole):
 *   micStream -> micSource -> captureWorklet (16kHz PCM16 -> Gemini)
 *                         \-> bypassGain     -> virtualCtx.destination
 *   Gemini PCM -> virtualPlaybackWorklet -> translatedGain -> virtualCtx.destination
 *
 * Monitor Graph (monitorCtx -> Headphones, independent hardware clock):
 *   Gemini PCM -> monitorPlaybackWorklet -> monitorGain -> monitorCtx.destination
 */
export class AudioEngine {
  private virtualCtx: SinkCapableAudioContext | null = null;
  private monitorCtx: SinkCapableAudioContext | null = null;

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private captureNode: AudioWorkletNode | null = null;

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
  private monitorEnabled = false;
  private monitorVolume = 0.35;

  private inputRms = 0;
  private outputRms = 0;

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

      // 1. Primary AudioContext locked directly to the virtual output device (BlackHole)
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
          this.callbacks.onLevels({ inputRms: this.inputRms, outputRms: this.outputRms });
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
          this.callbacks.onLevels({ inputRms: this.inputRms, outputRms: this.outputRms });
        }
      };

      // 2. Independent Monitor AudioContext locked to Headphones (prevents clock drift)
      if (settings.monitorEnabled) {
        await this.setupMonitorContext(settings.monitorDeviceId, settings.monitorVolume);
      }

      this.applyGains(settings.monitorEnabled, settings.monitorVolume);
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
    this.callbacks.onLevels({ inputRms: 0, outputRms: 0 });
  }

  /**
   * Enqueue incoming PCM16 audio bytes from Gemini Live API for exact-clock playback.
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

  clearPlaybackBuffer(): void {
    this.virtualPlaybackNode?.port.postMessage({ type: 'clear' });
    this.monitorPlaybackNode?.port.postMessage({ type: 'clear' });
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

  private shouldTransmitAudio(): boolean {
    if (!this.sessionConnected) return false;
    if (this.mode !== 'translate') return false;
    if (this.vadMode === 'push_to_talk' && !this.pttActive) return false;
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
