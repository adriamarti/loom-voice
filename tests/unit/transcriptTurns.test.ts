import { describe, expect, it } from 'vitest';
import { groupTranscriptTurns } from '@shared/transcriptTurns';
import type { TranscriptEntry } from '@shared/types';

describe('groupTranscriptTurns', () => {
  it('pairs self and remote input/output turns even when speech overlaps', () => {
    const entries: TranscriptEntry[] = [
      {
        id: 'self-in-1',
        speaker: 'self',
        direction: 'input',
        text: 'Hola equipo',
        isFinal: true,
        timestamp: 1000,
        language: 'es',
      },
      {
        id: 'remote-in-1',
        speaker: 'remote',
        direction: 'input',
        text: 'Can you share your screen?',
        isFinal: true,
        timestamp: 1500,
        language: 'en',
      },
      {
        id: 'self-out-1',
        speaker: 'self',
        direction: 'output',
        text: 'Hi team',
        isFinal: true,
        timestamp: 1800,
        language: 'en',
      },
      {
        id: 'remote-out-1',
        speaker: 'remote',
        direction: 'output',
        text: '¿Puedes compartir tu pantalla?',
        isFinal: true,
        timestamp: 2100,
        language: 'es',
      },
    ];

    const turns = groupTranscriptTurns(entries);
    expect(turns).toHaveLength(2);

    expect(turns[0].speaker).toBe('self');
    expect(turns[0].original?.text).toBe('Hola equipo');
    expect(turns[0].translated?.text).toBe('Hi team');

    expect(turns[1].speaker).toBe('remote');
    expect(turns[1].original?.text).toBe('Can you share your screen?');
    expect(turns[1].translated?.text).toBe('¿Puedes compartir tu pantalla?');
  });

  it('keeps standalone output transcripts when no input transcription arrived', () => {
    const entries: TranscriptEntry[] = [
      {
        id: 'remote-out-only',
        speaker: 'remote',
        direction: 'output',
        text: 'Perfecto, gracias.',
        isFinal: true,
        timestamp: 3000,
        language: 'es',
      },
    ];

    const turns = groupTranscriptTurns(entries);
    expect(turns).toHaveLength(1);
    expect(turns[0].speaker).toBe('remote');
    expect(turns[0].original).toBeUndefined();
    expect(turns[0].translated?.text).toBe('Perfecto, gracias.');
  });
});
