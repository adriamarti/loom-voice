import { describe, expect, it } from 'vitest';
import { Float32RingBuffer } from '../../src/renderer/src/audio/ringBuffer';

describe('Float32RingBuffer', () => {
  it('waits until prebuffer threshold is reached before emitting audio', () => {
    const rb = new Float32RingBuffer(16, 4);
    const out = new Float32Array(4);

    rb.push(new Float32Array([0.1, 0.2]));
    expect(rb.pull(out)).toBe(0);
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);

    rb.push(new Float32Array([0.3, 0.4]));
    expect(rb.pull(out)).toBe(4);
    expect(out[0]).toBeCloseTo(0.1, 5);
    expect(out[3]).toBeCloseTo(0.4, 5);
  });

  it('pads tail with clean silence on underrun', () => {
    const rb = new Float32RingBuffer(16, 0);
    rb.push(new Float32Array([0.5, -0.5]));

    const out = new Float32Array(4);
    const read = rb.pull(out);
    expect(read).toBe(2);
    expect(out[0]).toBeCloseTo(0.5, 5);
    expect(out[1]).toBeCloseTo(-0.5, 5);
    expect(out[2]).toBe(0);
    expect(out[3]).toBe(0);
  });

  it('drops oldest samples gracefully on overrun', () => {
    const rb = new Float32RingBuffer(4, 0);
    const dropped = rb.push(new Float32Array([1, 2, 3, 4, 5, 6]));
    expect(dropped).toBe(2);
    expect(rb.availableRead).toBe(4);

    const out = new Float32Array(4);
    rb.pull(out);
    expect(Array.from(out)).toEqual([3, 4, 5, 6]);
  });

  it('clears buffer state completely', () => {
    const rb = new Float32RingBuffer(8, 2);
    rb.push(new Float32Array([0.2, 0.4, 0.6]));
    rb.clear();
    expect(rb.availableRead).toBe(0);
    const out = new Float32Array(2);
    expect(rb.pull(out)).toBe(0);
  });
});
