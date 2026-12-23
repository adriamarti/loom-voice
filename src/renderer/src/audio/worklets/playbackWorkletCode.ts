/**
 * Self-contained AudioWorkletProcessor code for click-free streaming playback.
 * Receives Float32 samples already resampled to the AudioContext's sampleRate,
 * buffers them in a circular jitter buffer, and reports output RMS loudness.
 */
export const PLAYBACK_WORKLET_CODE = `
class LoomVoicePlaybackProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // 6 seconds capacity at hardware sampleRate
    this.capacity = Math.max(48000 * 6, sampleRate * 6);
    this.buffer = new Float32Array(this.capacity);
    this.readIndex = 0;
    this.writeIndex = 0;
    this.size = 0;
    // ~50ms prebuffer to absorb network jitter cleanly
    this.prebufferThreshold = Math.floor(sampleRate * 0.05);
    this.prebuffered = false;
    this.levelCounter = 0;
    this.rmsSum = 0;
    this.rmsCount = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'clear') {
        this.readIndex = 0;
        this.writeIndex = 0;
        this.size = 0;
        this.prebuffered = false;
        this.buffer.fill(0);
        return;
      }
      if (msg.type === 'samples' && msg.samples instanceof Float32Array) {
        const samples = msg.samples;
        for (let i = 0; i < samples.length; i++) {
          this.buffer[this.writeIndex] = samples[i];
          this.writeIndex = (this.writeIndex + 1) % this.capacity;
          if (this.size === this.capacity) {
            this.readIndex = (this.readIndex + 1) % this.capacity;
          } else {
            this.size++;
          }
        }
        if (!this.prebuffered && this.size >= this.prebufferThreshold) {
          this.prebuffered = true;
        }
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const ch0 = output[0];

    if (!this.prebuffered) {
      ch0.fill(0);
    } else {
      for (let i = 0; i < ch0.length; i++) {
        if (this.size > 0) {
          const s = this.buffer[this.readIndex];
          this.readIndex = (this.readIndex + 1) % this.capacity;
          this.size--;
          ch0[i] = s;
          this.rmsSum += s * s;
          this.rmsCount++;
        } else {
          ch0[i] = 0;
        }
      }
      if (this.size === 0) {
        this.prebuffered = false;
      }
    }

    // Mirror mono output to stereo channels if present
    for (let c = 1; c < output.length; c++) {
      output[c].set(ch0);
    }

    this.levelCounter++;
    if (this.levelCounter >= 12) {
      const rms = this.rmsCount > 0 ? Math.min(1, Math.sqrt(this.rmsSum / this.rmsCount)) : 0;
      this.port.postMessage({ type: 'level', rms });
      this.rmsSum = 0;
      this.rmsCount = 0;
      this.levelCounter = 0;
    }

    return true;
  }
}

registerProcessor('loom-voice-playback-processor', LoomVoicePlaybackProcessor);
`;
