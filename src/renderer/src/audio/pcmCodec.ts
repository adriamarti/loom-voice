/**
 * Pure PCM16 / resampling / RMS helpers used both in unit tests and mirrored
 * inside AudioWorklet processors.
 */

export const TARGET_INPUT_SAMPLE_RATE = 16000;
export const GEMINI_OUTPUT_SAMPLE_RATE = 24000;

/**
 * Clamp a float sample to [-1, 1] and convert to signed 16-bit integer.
 */
export function floatToInt16Sample(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  return clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
}

/**
 * Convert signed 16-bit integer sample to Float32 in [-1, 1].
 */
export function int16ToFloatSample(sample: number): number {
  return sample < 0 ? sample / 0x8000 : sample / 0x7fff;
}

/**
 * Downsample Float32 audio from `inputSampleRate` to `targetSampleRate`
 * using boxcar averaging (anti-aliasing for integer/fractional downsampling)
 * and encode as signed 16-bit PCM Little-Endian bytes.
 */
export function downsampleFloat32ToPcm16(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number = TARGET_INPUT_SAMPLE_RATE
): Uint8Array {
  if (input.length === 0) {
    return new Uint8Array(0);
  }

  if (inputSampleRate === targetSampleRate) {
    const buffer = new ArrayBuffer(input.length * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < input.length; i++) {
      view.setInt16(i * 2, floatToInt16Sample(input[i]), true);
    }
    return new Uint8Array(buffer);
  }

  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.floor(input.length / ratio);
  const buffer = new ArrayBuffer(outputLength * 2);
  const view = new DataView(buffer);

  let offsetBuffer = 0;
  for (let i = 0; i < outputLength; i++) {
    const nextOffsetBuffer = Math.round((i + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let j = offsetBuffer; j < nextOffsetBuffer && j < input.length; j++) {
      accum += input[j];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    view.setInt16(i * 2, floatToInt16Sample(sample), true);
    offsetBuffer = nextOffsetBuffer;
  }

  return new Uint8Array(buffer);
}

/**
 * Decode PCM16 Little-Endian bytes into a Float32Array.
 */
export function pcm16BytesToFloat32(bytes: Uint8Array): Float32Array {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = int16ToFloatSample(view.getInt16(i * 2, true));
  }
  return out;
}

/**
 * Resample Float32 audio from `sourceRate` to `targetRate` via linear interpolation.
 */
export function resampleFloat32Linear(
  input: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (input.length === 0 || sourceRate === targetRate) {
    return input.slice();
  }

  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[Math.min(idx, input.length - 1)];
    const s1 = input[Math.min(idx + 1, input.length - 1)];
    output[i] = s0 + (s1 - s0) * frac;
  }

  return output;
}

/**
 * Compute normalized Root Mean Square (RMS) loudness in [0, 1].
 */
export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
  }
  return Math.min(1, Math.sqrt(sumSq / samples.length));
}
