import type { TranscriptEntry, TranscriptSpeaker } from './types';

export interface ConversationTurn {
  id: string;
  speaker: TranscriptSpeaker;
  original?: TranscriptEntry;
  translated?: TranscriptEntry;
  timestamp: number;
  isFinal: boolean;
}

const PAIR_WINDOW_MS = 20_000;

/**
 * Groups raw input/output transcript chunks into conversational turns per speaker,
 * handling interleaved speech gracefully so "you" and "other callers" never mix.
 */
export function groupTranscriptTurns(entries: TranscriptEntry[]): ConversationTurn[] {
  const turns: ConversationTurn[] = [];

  for (const entry of entries) {
    const speaker: TranscriptSpeaker = entry.speaker ?? 'self';

    if (entry.direction === 'input') {
      turns.push({
        id: entry.id,
        speaker,
        original: entry,
        timestamp: entry.timestamp,
        isFinal: entry.isFinal,
      });
      continue;
    }

    // Try to pair an output chunk with the most recent unpaired input of the same speaker
    let paired = false;
    for (let i = turns.length - 1; i >= Math.max(0, turns.length - 6); i--) {
      const candidate = turns[i];
      if (
        candidate.speaker === speaker &&
        candidate.original &&
        !candidate.translated &&
        entry.timestamp - candidate.timestamp <= PAIR_WINDOW_MS
      ) {
        candidate.translated = entry;
        candidate.timestamp = Math.max(candidate.timestamp, entry.timestamp);
        candidate.isFinal = candidate.original.isFinal && entry.isFinal;
        paired = true;
        break;
      }
    }

    if (!paired) {
      turns.push({
        id: entry.id,
        speaker,
        translated: entry,
        timestamp: entry.timestamp,
        isFinal: entry.isFinal,
      });
    }
  }

  return turns;
}
