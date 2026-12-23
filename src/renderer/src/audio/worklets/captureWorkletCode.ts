/**
 * Self-contained AudioWorkletProcessor code for microphone capture.
 * Downsamples from native AudioContext sampleRate to 16kHz PCM16 Little-Endian
 * in ~40ms chunks (640 samples = 1280 bytes) and reports RMS loudness.
 */
export const CAPTURE_WORKLET_CODE = `
class LoomVoiceCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.chunkSamples = 640; // 40ms @ 16kHz
    this.ratio = sampleRate / this.targetRate;
    this.accumBuffer = new Int16Array(this.chunkSamples);
    this.accumIndex = 0;
    this.fractionalPos = 0;
    this.rmsSum = 0;
    this.rmsCount = 0;
    this.active = true;

    this.port.onmessage = (event) => {
      if (event.data && typeof event.data.active === 'boolean') {
        this.active = event.data.active;
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) {
      return true;
    }

    const channel = input[0];
    for (let i = 0; i < channel.length; i++) {
      const s = channel[i];
      this.rmsSum += s * s;
      this.rmsCount++;
    }

    // Emit downsampled 16kHz PCM16 samples using boxcar averaging
    let pos = this.fractionalPos;
    while (pos < channel.length) {
      const start = Math.floor(pos);
      const nextPos = pos + this.ratio;
      const end = Math.min(channel.length, Math.max(start + 1, Math.floor(nextPos)));
      let sum = 0;
      let cnt = 0;
      for (let j = start; j < end; j++) {
        sum += channel[j];
        cnt++;
      }
      const avg = cnt > 0 ? sum / cnt : 0;
      const clamped = Math.max(-1, Math.min(1, avg));
      this.accumBuffer[this.accumIndex++] =
        clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);

      if (this.accumIndex >= this.chunkSamples) {
        const rms = this.rmsCount > 0 ? Math.min(1, Math.sqrt(this.rmsSum / this.rmsCount)) : 0;
        const payload = new Uint8Array(this.accumBuffer.buffer.slice(0));
        if (this.active) {
          this.port.postMessage({ type: 'chunk', pcm: payload, rms }, [payload.buffer]);
        } else {
          this.port.postMessage({ type: 'level', rms });
        }
        this.accumIndex = 0;
        this.rmsSum = 0;
        this.rmsCount = 0;
      }

      pos = nextPos;
    }
    this.fractionalPos = pos - channel.length;

    return true;
  }
}

registerProcessor('loom-voice-capture-processor', LoomVoiceCaptureProcessor);
`;
