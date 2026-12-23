import { useCallback, useEffect, useMemo } from 'react';
import {
  getLocalizedLanguageLabel,
  getLocalizedVoiceDescription,
  isRtlLocale,
  resolveUiLocale,
  translate,
  type ResolvedUiLocale,
  type TranslationKey,
  type UiLocale,
} from '@shared/i18n';
import type { GeminiVoiceName } from '@shared/types';
import { useAppStore } from '../store/useAppStore';

export function useLocaleHelper(preference: UiLocale) {
  const locale: ResolvedUiLocale = useMemo(
    () => resolveUiLocale(preference),
    [preference]
  );

  const isRtl = useMemo(() => isRtlLocale(locale), [locale]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    }
  }, [locale, isRtl]);

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  );

  const langLabel = useCallback(
    (code: string) => getLocalizedLanguageLabel(code, locale),
    [locale]
  );

  const voiceDesc = useCallback(
    (voiceId: GeminiVoiceName) => getLocalizedVoiceDescription(voiceId, locale),
    [locale]
  );

  return { locale, isRtl, t, langLabel, voiceDesc };
}

export function useI18n() {
  const uiLanguage = useAppStore((s) => s.settings.uiLanguage);
  return useLocaleHelper(uiLanguage);
}
