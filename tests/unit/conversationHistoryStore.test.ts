import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { SavedConversation } from '@shared/types';

vi.mock('electron', () => ({
  app: {
    getPath: () => tmpdir(),
  },
}));

import {
  ConversationHistoryStore,
  MAX_SAVED_CONVERSATIONS,
} from '../../src/main/storage/conversationHistoryStore';

function makeConversation(index: number): SavedConversation {
  const ts = 1700000000000 + index * 60_000;
  return {
    id: `conv-${index}`,
    startedAt: ts,
    endedAt: ts + 45_000,
    durationSec: 45,
    sourceLanguage: 'es',
    targetLanguage: 'en',
    incomingEnabled: true,
    incomingSourceLabel: index % 2 === 0 ? 'Google Chrome' : 'Zoom',
    incomingTargetAppBundleId: index % 2 === 0 ? 'com.google.Chrome' : 'us.zoom.xos',
    model: 'gemini-4-live-translate',
    estimatedCostUsd: 0.0123,
    entries: [
      {
        id: `entry-${index}-1`,
        speaker: 'self',
        direction: 'input',
        text: `Hola llamada ${index}`,
        isFinal: true,
        timestamp: ts + 1000,
        language: 'es',
      },
      {
        id: `entry-${index}-2`,
        speaker: 'self',
        direction: 'output',
        text: `Hello call ${index}`,
        isFinal: true,
        timestamp: ts + 2000,
        language: 'en',
      },
    ],
  };
}

describe('ConversationHistoryStore', () => {
  const tempDirs: string[] = [];

  function createTempStorePath(): string {
    const dir = mkdtempSync(join(tmpdir(), 'loom-voice-history-'));
    tempDirs.push(dir);
    return join(dir, 'conversations.json');
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('keeps at most the last 10 conversations ordered newest first and persists to disk', () => {
    const storePath = createTempStorePath();
    const store = new ConversationHistoryStore(storePath);

    for (let i = 1; i <= 12; i++) {
      store.saveConversation(makeConversation(i));
    }

    const list = store.list();
    expect(list).toHaveLength(MAX_SAVED_CONVERSATIONS);
    expect(MAX_SAVED_CONVERSATIONS).toBe(10);
    expect(list[0].id).toBe('conv-12');
    expect(list[9].id).toBe('conv-3');

    // Reload from disk in a fresh instance
    const reloaded = new ConversationHistoryStore(storePath);
    expect(reloaded.list().map((c) => c.id)).toEqual(list.map((c) => c.id));
    expect(reloaded.getById('conv-12')?.incomingSourceLabel).toBe('Google Chrome');
    expect(reloaded.getById('conv-1')).toBeUndefined();
  });

  it('ignores empty conversations and supports delete & clear', () => {
    const storePath = createTempStorePath();
    const store = new ConversationHistoryStore(storePath);

    const emptyConv = { ...makeConversation(1), entries: [] };
    expect(store.saveConversation(emptyConv)).toHaveLength(0);

    store.saveConversation(makeConversation(1));
    store.saveConversation(makeConversation(2));
    expect(store.list()).toHaveLength(2);

    store.deleteConversation('conv-1');
    expect(store.list().map((c) => c.id)).toEqual(['conv-2']);

    store.clear();
    expect(store.list()).toHaveLength(0);

    const reloaded = new ConversationHistoryStore(storePath);
    expect(reloaded.list()).toHaveLength(0);
  });
});
