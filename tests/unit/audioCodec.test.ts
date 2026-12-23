import { describe, expect, it } from 'vitest';
import {
  computeRms,
  downsampleFloat32ToPcm16,
  floatToInt16Sample,
  int16ToFloatSample,
  pcm16BytesToFloat32,
  resampleFloat32Linear,
} from '../../src/renderer/src/audio/pcmCodec';

describe('pcmCodec', () => {
  it('clamps and converts float samples to Int16 accurately', () => {
    expect(floatToInt16Sample(0)).toBe(0);
    expect(floatToInt16Sample(1)).toBe(32767);
    expect(floatToInt16Sample(1.5)).toBe(32767);
    expect(floatToInt16Sample(-1)).toBe(-32768);
    expect(floatToInt16Sample(-2.0)).toBe(-32768);
  });

  it('downsamples 48kHz audio to 16kHz PCM16 Little-Endian with exact byte count', () => {
    // 480 samples @ 48kHz = 10ms => 160 samples @ 16kHz = 320 bytes
    const input = new Float32Array(480);
    for (let i = 0; i < input.length; i++) {
      input[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5;
    }

    const pcm = downsampleFloat32ToPcm16(input, 48000, 16000);
    expect(pcm.byteLength).toBe(320);

    const decoded = pcm16BytesToFloat32(pcm);
    expect(decoded.length).toBe(160);
    expect(computeRms(decoded)).toBeGreaterThan(0.3);
    expect(computeRms(decoded)).toBeLessThan(0.45);
  });

  it('downsamples 44.1kHz audio cleanly without NaN or clipping', () => {
    const input = new Float32Array(441);
    input.fill(0.25);

    const pcm = downsampleFloat32ToPcm16(input, 44100, 16000);
    const decoded = pcm16BytesToFloat32(pcm);

    expect(decoded.length).toBe(160);
    for (const s of decoded) {
      expect(Number.isNaN(s)).toBe(false);
      expect(s).toBeCloseTo(0.25, 2);
    }
  });

  it('upsamples 24kHz audio to 48kHz smoothly via linear interpolation', () => {
    const input = new Float32Array([0, 0.5, 1.0, 0.5]);
    const upsampled = resampleFloat32Linear(input, 24000, 48000);

    expect(upsampled.length).toBe(8);
    expect(upsampled[0]).toBeCloseTo(0, 5);
    expect(upsampled[1]).toBeCloseTo(0.25, 5);
    expect(upsampled[2]).toBeCloseTo(0.5, 5);
  });

  it('round-trips int16 <-> float32 within quantization tolerance', () => {
    const val = -0.625;
    const i16 = floatToInt16Sample(val);
    expect(int16ToFloatSample(i16)).toBeCloseTo(val, 4);
  });
});
