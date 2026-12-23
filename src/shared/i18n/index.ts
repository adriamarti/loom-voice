import { SUPPORTED_LANGUAGES, type GeminiVoiceName } from '../types';
import { ar } from './locales/ar';
import { ca } from './locales/ca';
import { de } from './locales/de';
import { en } from './locales/en';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { hi } from './locales/hi';
import { it } from './locales/it';
import { ja } from './locales/ja';
import { pt } from './locales/pt';
import { ru } from './locales/ru';
import { zh } from './locales/zh';
import {
  UI_LOCALE_OPTIONS,
  type ResolvedUiLocale,
  type TranslationDictionary,
  type TranslationKey,
  type UiLocale,
} from './types';

export { UI_LOCALE_OPTIONS };
export type { ResolvedUiLocale, TranslationDictionary, TranslationKey, UiLocale };

const DICTIONARIES: Record<ResolvedUiLocale, TranslationDictionary> = {
  en,
  es,
  ca,
  fr,
  de,
  pt,
  it,
  ru,
  zh,
  hi,
  ja,
  ar,
};

const SUPPORTED_RESOLVED: ResolvedUiLocale[] = [
  'en',
  'es',
  'ca',
  'fr',
  'de',
  'pt',
  'it',
  'ru',
  'zh',
  'hi',
  'ja',
  'ar',
];

const RTL_LOCALES: ReadonlySet<ResolvedUiLocale> = new Set(['ar']);

export function isRtlLocale(locale: ResolvedUiLocale): boolean {
  return RTL_LOCALES.has(locale);
}

export function normalizeUiLocale(raw: string | undefined): UiLocale {
  if (!raw || raw === 'system') return 'system';
  const base = raw.split('-')[0].toLowerCase() as ResolvedUiLocale;
  return SUPPORTED_RESOLVED.includes(base) ? base : 'system';
}

export function resolveUiLocale(
  preference: UiLocale,
  systemLocale?: string
): ResolvedUiLocale {
  if (preference !== 'system' && SUPPORTED_RESOLVED.includes(preference)) {
    return preference;
  }
  const detected =
    systemLocale ||
    (typeof navigator !== 'undefined' ? navigator.language : undefined) ||
    'en';
  const base = detected.split('-')[0].toLowerCase() as ResolvedUiLocale;
  return SUPPORTED_RESOLVED.includes(base) ? base : 'en';
}

export function translate(
  locale: ResolvedUiLocale,
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES.en;
  let template = dict[key] ?? DICTIONARIES.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replaceAll(`{${k}}`, String(v));
    }
  }
  return template;
}

const displayNamesCache = new Map<string, Intl.DisplayNames>();

/**
 * Formats any BCP-47 translation language code in the active UI locale using
 * native Intl.DisplayNames (e.g., 'es' -> 'Spanish' in en, 'Español' in es,
 * 'Espagnol' in fr, 'Spanisch' in de).
 */
export function getLocalizedLanguageLabel(
  code: string,
  locale: ResolvedUiLocale
): string {
  try {
    let dn = displayNamesCache.get(locale);
    if (!dn) {
      dn = new Intl.DisplayNames([locale], { type: 'language' });
      displayNamesCache.set(locale, dn);
    }
    const raw = dn.of(code);
    if (raw) {
      return raw.charAt(0).toUpperCase() + raw.slice(1);
    }
  } catch {
    // Fall back to static table
  }
  return SUPPORTED_LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

export function getLocalizedVoiceDescription(
  voiceId: GeminiVoiceName,
  locale: ResolvedUiLocale
): string {
  const key = `voice.${voiceId}` as TranslationKey;
  return translate(locale, key);
}
