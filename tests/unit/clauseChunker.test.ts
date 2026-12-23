import { describe, expect, it } from 'vitest';
import { ClauseChunker } from '../../src/main/audio/clauseChunker';

function makePcm16kChunk(amplitude: number, durationMs = 40): Uint8Array {
  const sampleCount = Math.round((16000 * durationMs) / 1000);
  const buf = new ArrayBuffer(sampleCount * 2);
  const view = new DataView(buf);
  const val = Math.round(Math.max(-1, Math.min(1, amplitude)) * 0x7fff);
  for (let i = 0; i < sampleCount; i++) {
    view.setInt16(i * 2, val, true);
  }
  return new Uint8Array(buf);
}

describe('ClauseChunker', () => {
  it('emits start on speech and end after a brief micro-pause', () => {
    const chunker = new ClauseChunker({
      silenceDurationMs: 240,
      maxClauseMs: 2800,
      minSpeechMs: 400,
    });

    const silence = makePcm16kChunk(0.001, 40);
    const speech = makePcm16kChunk(0.2, 40);

    expect(chunker.processChunk(silence)).toBe('none');
    expect(chunker.processChunk(speech)).toBe('start');

    // 10 more chunks of speech (440ms total)
    for (let i = 0; i < 10; i++) {
      expect(chunker.processChunk(speech)).toBe('none');
    }

    // 5 chunks of silence (200ms) -> still waiting
    for (let i = 0; i < 5; i++) {
      expect(chunker.processChunk(silence)).toBe('none');
    }
    // 6th chunk of silence (240ms) -> commits clause
    expect(chunker.processChunk(silence)).toBe('end');
    expect(chunker.isSpeaking).toBe(false);
  });

  it('emits rollover during continuous non-stop speech so translation starts early', () => {
    const chunker = new ClauseChunker({
      silenceDurationMs: 240,
      maxClauseMs: 2000,
      minSpeechMs: 400,
    });
    const speech = makePcm16kChunk(0.2, 40);

    expect(chunker.processChunk(speech)).toBe('start');

    const events: string[] = [];
    // Feed 50 chunks (2000ms) of continuous non-stop speech
    for (let i = 0; i < 50; i++) {
      const evt = chunker.processChunk(speech);
      if (evt !== 'none') events.push(evt);
    }

    expect(events).toContain('rollover');
    expect(chunker.isSpeaking).toBe(true);
  });
});
