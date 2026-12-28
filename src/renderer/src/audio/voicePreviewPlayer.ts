import type { GeminiVoiceName } from '@shared/types';

type SinkCapableAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

/**
 * Plays pre-generated bundled voice preview clips (./voices/<voice>.m4a)
 * instantaneously through the user's local speakers/headphones (never the virtual mic).
 */
export class VoicePreviewPlayer {
  private ctx: SinkCapableAudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private readonly rawCache = new Map<string, ArrayBuffer>();

  async playVoice(
    voiceName: Exclude<GeminiVoiceName, 'auto'>,
    localSinkDeviceId?: string,
    onEnded?: () => void
  ): Promise<void> {
    this.stop();

    const key = voiceName.toLowerCase();
    let encoded = this.rawCache.get(key);

    if (!encoded) {
      const url = `./voices/${key}.m4a`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(
          `Muestra "${key}.m4a" no encontrada. Ejecuta GEMINI_API_KEY=... yarn voices:generate para crear los clips locales.`
        );
      }
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        throw new Error(
          `Muestra "${key}.m4a" aún no generada. Ejecuta GEMINI_API_KEY=... yarn voices:generate para crear los clips locales.`
        );
      }
      encoded = await response.arrayBuffer();
      this.rawCache.set(key, encoded);
    }

    const ctx = new AudioContext({ latencyHint: 'interactive' }) as SinkCapableAudioContext;
    this.ctx = ctx;

    if (ctx.setSinkId) {
      try {
        await ctx.setSinkId(localSinkDeviceId || '');
      } catch {
        // Fall back to default macOS speakers/headphones
      }
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // Clone buffer because decodeAudioData detaches the passed ArrayBuffer
    const audioBuffer = await ctx.decodeAudioData(encoded.slice(0));
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);
    this.source = source;

    source.onended = () => {
      if (this.source === source) {
        this.stop();
        onEnded?.();
      }
    };

    source.start();
  }

  stop(): void {
    if (this.source) {
      try {
        this.source.onended = null;
        this.source.stop();
        this.source.disconnect();
      } catch {
        // Ignore if already stopped
      }
      this.source = null;
    }
    if (this.ctx) {
      const toClose = this.ctx;
      this.ctx = null;
      void toClose.close().catch(() => undefined);
    }
  }
}
