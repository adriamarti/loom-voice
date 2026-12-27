import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { normalizeUiLocale } from '@shared/i18n';
import {
  DEFAULT_APP_SETTINGS,
  normalizeLanguageCode,
  normalizeVoiceName,
  type AppSettings,
} from '@shared/types';

export class SettingsStore {
  private readonly filePath: string;
  private cache: AppSettings;

  constructor(customPath?: string) {
    this.filePath = customPath ?? join(app.getPath('userData'), 'loom-voice-settings.json');
    this.cache = this.load();
  }

  get(): AppSettings {
    return {
      ...this.cache,
      glossaryTerms: [...this.cache.glossaryTerms],
      shortcuts: { ...this.cache.shortcuts },
    };
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this.cache = {
      ...this.cache,
      ...patch,
      shortcuts: patch.shortcuts
        ? { ...this.cache.shortcuts, ...patch.shortcuts }
        : this.cache.shortcuts,
      glossaryTerms: patch.glossaryTerms
        ? patch.glossaryTerms.map((t) => t.trim()).filter(Boolean)
        : this.cache.glossaryTerms,
    };
    this.save();
    return this.get();
  }

  private load(): AppSettings {
    try {
      if (!existsSync(this.filePath)) {
        return { ...DEFAULT_APP_SETTINGS };
      }
      const raw = readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        ...DEFAULT_APP_SETTINGS,
        ...parsed,
        uiLanguage: normalizeUiLocale(parsed.uiLanguage),
        sourceLanguage: normalizeLanguageCode(
          parsed.sourceLanguage,
          DEFAULT_APP_SETTINGS.sourceLanguage
        ),
        targetLanguage: normalizeLanguageCode(
          parsed.targetLanguage,
          DEFAULT_APP_SETTINGS.targetLanguage
        ),
        voiceName: normalizeVoiceName(parsed.voiceName, DEFAULT_APP_SETTINGS.voiceName),
        incomingVoiceName: normalizeVoiceName(
          parsed.incomingVoiceName,
          DEFAULT_APP_SETTINGS.incomingVoiceName
        ),
        incomingOutputMode:
          parsed.incomingOutputMode === 'text' || parsed.incomingOutputMode === 'audio'
            ? parsed.incomingOutputMode
            : DEFAULT_APP_SETTINGS.incomingOutputMode,
        incomingCaptureSource:
          parsed.incomingCaptureSource === 'device' ||
          parsed.incomingCaptureSource === 'system_audio'
            ? parsed.incomingCaptureSource
            : DEFAULT_APP_SETTINGS.incomingCaptureSource,
        incomingTargetAppBundleId:
          typeof parsed.incomingTargetAppBundleId === 'string'
            ? parsed.incomingTargetAppBundleId.trim()
            : DEFAULT_APP_SETTINGS.incomingTargetAppBundleId,
        incomingDuckingEnabled:
          typeof parsed.incomingDuckingEnabled === 'boolean'
            ? parsed.incomingDuckingEnabled
            : DEFAULT_APP_SETTINGS.incomingDuckingEnabled,
        incomingOriginalVolume:
          typeof parsed.incomingOriginalVolume === 'number' &&
          Number.isFinite(parsed.incomingOriginalVolume)
            ? Math.max(0, Math.min(1, parsed.incomingOriginalVolume))
            : DEFAULT_APP_SETTINGS.incomingOriginalVolume,
        shortcuts: {
          ...DEFAULT_APP_SETTINGS.shortcuts,
          ...(parsed.shortcuts ?? {}),
        },
        glossaryTerms: Array.isArray(parsed.glossaryTerms)
          ? parsed.glossaryTerms.filter((t): t is string => typeof t === 'string')
          : [],
      };
    } catch {
      return { ...DEFAULT_APP_SETTINGS };
    }
  }

  private save(): void {
    try {
      const dir = dirname(this.filePath);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      writeFileSync(this.filePath, JSON.stringify(this.cache, null, 2), 'utf-8');
    } catch (err) {
      console.error('[SettingsStore] Failed to persist settings:', err);
    }
  }
}
