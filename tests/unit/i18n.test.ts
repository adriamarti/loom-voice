import { describe, expect, it } from 'vitest';
import {
  getLocalizedLanguageLabel,
  getLocalizedVoiceDescription,
  isRtlLocale,
  resolveUiLocale,
  translate,
} from '@shared/i18n';
import { ar } from '@shared/i18n/locales/ar';
import { ca } from '@shared/i18n/locales/ca';
import { de } from '@shared/i18n/locales/de';
import { en } from '@shared/i18n/locales/en';
import { es } from '@shared/i18n/locales/es';
import { fr } from '@shared/i18n/locales/fr';
import { hi } from '@shared/i18n/locales/hi';
import { it as itLocale } from '@shared/i18n/locales/it';
import { ja } from '@shared/i18n/locales/ja';
import { pt } from '@shared/i18n/locales/pt';
import { ru } from '@shared/i18n/locales/ru';
import { zh } from '@shared/i18n/locales/zh';

describe('i18n', () => {
  it('keeps 100% key parity across all 12 UI locales', () => {
    const baseKeys = Object.keys(en).sort();
    for (const dict of [es, ca, fr, de, pt, itLocale, ru, zh, hi, ja, ar]) {
      expect(Object.keys(dict).sort()).toEqual(baseKeys);
    }
  });

  it('resolves system locales and falls back to English for unsupported locales', () => {
    expect(resolveUiLocale('system', 'es-ES')).toBe('es');
    expect(resolveUiLocale('system', 'ca-ES')).toBe('ca');
    expect(resolveUiLocale('system', 'fr-FR')).toBe('fr');
    expect(resolveUiLocale('system', 'de-DE')).toBe('de');
    expect(resolveUiLocale('system', 'pt-BR')).toBe('pt');
    expect(resolveUiLocale('system', 'it-IT')).toBe('it');
    expect(resolveUiLocale('system', 'ru-RU')).toBe('ru');
    expect(resolveUiLocale('system', 'zh-CN')).toBe('zh');
    expect(resolveUiLocale('system', 'hi-IN')).toBe('hi');
    expect(resolveUiLocale('system', 'ja-JP')).toBe('ja');
    expect(resolveUiLocale('system', 'ar-SA')).toBe('ar');
    expect(resolveUiLocale('system', 'ko-KR')).toBe('en');
    expect(resolveUiLocale('fr', 'es-ES')).toBe('fr');
  });

  it('detects RTL locales accurately', () => {
    expect(isRtlLocale('ar')).toBe(true);
    expect(isRtlLocale('en')).toBe(false);
    expect(isRtlLocale('es')).toBe(false);
    expect(isRtlLocale('ja')).toBe(false);
  });

  it('interpolates parameters and localizes language names & voices', () => {
    expect(translate('en', 'glossary.count', { count: 4 })).toBe('4 terms');
    expect(translate('es', 'glossary.count', { count: 4 })).toBe('4 términos');
    expect(translate('ja', 'glossary.count', { count: 4 })).toBe('4 件');
    expect(getLocalizedLanguageLabel('es', 'en').toLowerCase()).toContain('spanish');
    expect(getLocalizedLanguageLabel('en', 'es').toLowerCase()).toContain('ingl');
    expect(getLocalizedLanguageLabel('es', 'ja')).toBeTruthy();
    expect(getLocalizedLanguageLabel('es', 'ar')).toBeTruthy();
    expect(getLocalizedVoiceDescription('Kore', 'en')).toBeTruthy();
    expect(getLocalizedVoiceDescription('Kore', 'ar')).toBeTruthy();
  });
});
