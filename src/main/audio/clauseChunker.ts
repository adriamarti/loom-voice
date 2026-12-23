/**
 * Incremental local speech / clause chunker for simultaneous translation.
 *
 * Inspects 16kHz PCM16 Little-Endian chunks (typically 40ms each) and emits
 * micro-turn boundaries (`start`, `end`, `rollover`) so Gemini Live API begins
 * translating while the user is still speaking instead of waiting for the end
 * of a long sentence.
 */

export type ClauseChunkerEvent = 'none' | 'start' | 'end' | 'rollover';

export interface ClauseChunkerConfig {
  /** Minimum RMS [0..1] considered active speech. Default: 0.016 */
  speechThreshold?: number;
  /** Minimum RMS [0..1] considered a soft inter-word dip. Default: 0.011 */
  dipThreshold?: number;
  /** Silence duration (ms) to commit a clause. Default: 260 */
  silenceDurationMs?: number;
  /** Maximum continuous speech duration (ms) before rolling over a clause. Default: 2800 */
  maxClauseMs?: number;
  /** Minimum speech duration (ms) before allowing an early commit. Default: 480 */
  minSpeechMs?: number;
}

const SAMPLE_RATE_16K = 16000;

export function computePcm16Rms(pcm16k: Uint8Array): number {
  const sampleCount = Math.floor(pcm16k.byteLength / 2);
  if (sampleCount === 0) return 0;
  const view = new DataView(pcm16k.buffer, pcm16k.byteOffset, sampleCount * 2);
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const s = view.getInt16(i * 2, true) / 0x8000;
    sumSq += s * s;
  }
  return Math.min(1, Math.sqrt(sumSq / sampleCount));
}

export class ClauseChunker {
  private readonly speechThreshold: number;
  private readonly dipThreshold: number;
  private readonly silenceDurationMs: number;
  private readonly maxClauseMs: number;
  private readonly minSpeechMs: number;

  private speaking = false;
  private speechDurationMs = 0;
  private silenceAccumMs = 0;
  private dipAccumMs = 0;

  constructor(config: ClauseChunkerConfig = {}) {
    this.speechThreshold = config.speechThreshold ?? 0.016;
    this.dipThreshold = config.dipThreshold ?? 0.011;
    this.silenceDurationMs = Math.max(140, config.silenceDurationMs ?? 260);
    this.maxClauseMs = Math.max(1500, config.maxClauseMs ?? 2800);
    this.minSpeechMs = config.minSpeechMs ?? 480;
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  /**
   * Process one incoming 16kHz PCM16 chunk and return any turn boundary event:
   * - `start`: user started speaking -> call `signalActivityStart()`
   * - `end`: user paused -> call `signalActivityEnd()`
   * - `rollover`: continuous speech reached clause window -> call `signalActivityEnd()` then `signalActivityStart()`
   */
  processChunk(pcm16k: Uint8Array): ClauseChunkerEvent {
    const sampleCount = Math.floor(pcm16k.byteLength / 2);
    if (sampleCount === 0) return 'none';

    const chunkMs = (sampleCount / SAMPLE_RATE_16K) * 1000;
    const rms = computePcm16Rms(pcm16k);

    if (!this.speaking) {
      if (rms >= this.speechThreshold) {
        this.speaking = true;
        this.speechDurationMs = chunkMs;
        this.silenceAccumMs = 0;
        this.dipAccumMs = 0;
        return 'start';
      }
      return 'none';
    }

    // Currently inside an active speech clause
    this.speechDurationMs += chunkMs;

    if (rms < this.speechThreshold) {
      this.silenceAccumMs += chunkMs;
      if (rms < this.dipThreshold) {
        this.dipAccumMs += chunkMs;
      } else {
        this.dipAccumMs = 0;
      }

      // 1. Natural micro-pause -> commit clause cleanly
      if (
        this.speechDurationMs >= this.minSpeechMs &&
        this.silenceAccumMs >= this.silenceDurationMs
      ) {
        this.speaking = false;
        this.speechDurationMs = 0;
        this.silenceAccumMs = 0;
        this.dipAccumMs = 0;
        return 'end';
      }

      // 2. Soft inter-word dip near the clause window (75% of maxClauseMs) -> smooth rollover
      if (
        this.speechDurationMs >= this.maxClauseMs * 0.75 &&
        this.dipAccumMs >= 80
      ) {
        this.speechDurationMs = 0;
        this.silenceAccumMs = 0;
        this.dipAccumMs = 0;
        return 'rollover';
      }
    } else {
      this.silenceAccumMs = 0;
      this.dipAccumMs = 0;
    }

    // 3. Hard ceiling during non-stop speech -> force clause rollover so translation starts immediately
    if (this.speechDurationMs >= this.maxClauseMs) {
      this.speechDurationMs = 0;
      this.silenceAccumMs = 0;
      this.dipAccumMs = 0;
      return 'rollover';
    }

    return 'none';
  }

  /**
   * Resets internal state; returns true if an active clause was open and needs `activityEnd`.
   */
  reset(): boolean {
    const wasSpeaking = this.speaking;
    this.speaking = false;
    this.speechDurationMs = 0;
    this.silenceAccumMs = 0;
    this.dipAccumMs = 0;
    return wasSpeaking;
  }
}
