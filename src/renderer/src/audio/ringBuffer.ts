/**
 * Fixed-capacity circular audio buffer (jitter buffer) for click-free streaming playback.
 * Handles underruns with clean silence and overruns by advancing the read pointer.
 */
export class Float32RingBuffer {
  private readonly buffer: Float32Array;
  private readonly capacity: number;
  private readIndex = 0;
  private writeIndex = 0;
  private size = 0;
  private prebuffered = false;
  private readonly prebufferThreshold: number;

  constructor(capacitySamples: number, prebufferSamples = 0) {
    if (capacitySamples <= 0) {
      throw new Error('Ring buffer capacity must be positive');
    }
    this.capacity = capacitySamples;
    this.buffer = new Float32Array(capacitySamples);
    this.prebufferThreshold = Math.min(prebufferSamples, capacitySamples);
    this.prebuffered = this.prebufferThreshold === 0;
  }

  get availableRead(): number {
    return this.size;
  }

  get availableWrite(): number {
    return this.capacity - this.size;
  }

  /**
   * Push Float32 samples into the ring buffer.
   * Returns number of samples overwritten if an overrun occurred.
   */
  push(samples: Float32Array): number {
    let dropped = 0;
    for (let i = 0; i < samples.length; i++) {
      this.buffer[this.writeIndex] = samples[i];
      this.writeIndex = (this.writeIndex + 1) % this.capacity;
      if (this.size === this.capacity) {
        this.readIndex = (this.readIndex + 1) % this.capacity;
        dropped++;
      } else {
        this.size++;
      }
    }

    if (!this.prebuffered && this.size >= this.prebufferThreshold) {
      this.prebuffered = true;
    }

    return dropped;
  }

  /**
   * Pull samples into `output`. Fills remaining tail with 0 (silence) on underrun.
   * Returns actual number of audio samples read (excluding silence padding).
   */
  pull(output: Float32Array): number {
    if (!this.prebuffered) {
      output.fill(0);
      return 0;
    }

    let readCount = 0;
    for (let i = 0; i < output.length; i++) {
      if (this.size > 0) {
        output[i] = this.buffer[this.readIndex];
        this.readIndex = (this.readIndex + 1) % this.capacity;
        this.size--;
        readCount++;
      } else {
        output[i] = 0;
      }
    }

    if (this.size === 0 && this.prebufferThreshold > 0) {
      this.prebuffered = false;
    }

    return readCount;
  }

  clear(): void {
    this.readIndex = 0;
    this.writeIndex = 0;
    this.size = 0;
    this.prebuffered = this.prebufferThreshold === 0;
    this.buffer.fill(0);
  }
}
