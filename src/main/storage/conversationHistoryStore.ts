import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { SavedConversation } from '@shared/types';

export const MAX_SAVED_CONVERSATIONS = 10;

export class ConversationHistoryStore {
  private readonly filePath: string;
  private cache: SavedConversation[];

  constructor(customPath?: string) {
    this.filePath =
      customPath ?? join(app.getPath('userData'), 'loom-voice-conversations.json');
    this.cache = this.load();
  }

  list(): SavedConversation[] {
    return this.cache.map((item) => ({
      ...item,
      entries: item.entries.map((e) => ({ ...e })),
    }));
  }

  getById(id: string): SavedConversation | undefined {
    const found = this.cache.find((c) => c.id === id);
    if (!found) return undefined;
    return {
      ...found,
      entries: found.entries.map((e) => ({ ...e })),
    };
  }

  saveConversation(conversation: SavedConversation): SavedConversation[] {
    if (!conversation.entries || conversation.entries.length === 0) {
      return this.list();
    }

    const filtered = this.cache.filter((c) => c.id !== conversation.id);
    this.cache = [
      {
        ...conversation,
        entries: conversation.entries.map((e) => ({ ...e })),
      },
      ...filtered,
    ].slice(0, MAX_SAVED_CONVERSATIONS);

    this.persist();
    return this.list();
  }

  deleteConversation(id: string): SavedConversation[] {
    this.cache = this.cache.filter((c) => c.id !== id);
    this.persist();
    return this.list();
  }

  clear(): SavedConversation[] {
    this.cache = [];
    this.persist();
    return [];
  }

  private load(): SavedConversation[] {
    try {
      if (!existsSync(this.filePath)) {
        return [];
      }
      const raw = readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (item): item is SavedConversation =>
            Boolean(item) &&
            typeof item.id === 'string' &&
            Array.isArray(item.entries) &&
            item.entries.length > 0
        )
        .slice(0, MAX_SAVED_CONVERSATIONS);
    } catch {
      return [];
    }
  }

  private persist(): void {
    try {
      const dir = dirname(this.filePath);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      writeFileSync(this.filePath, JSON.stringify(this.cache, null, 2), 'utf-8');
    } catch (err) {
      console.error('[ConversationHistoryStore] Failed to persist conversations:', err);
    }
  }
}
