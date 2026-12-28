import React from 'react';
import * as stylex from '@stylexjs/stylex';
import { Button, Card, Select } from '@floogic/ui';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import { BookOpen, ExternalLink, Globe } from 'lucide-react';
import { UI_LOCALE_OPTIONS, type UiLocale } from '@shared/i18n';
import type { AppSettings as AppSettingsModel } from '@shared/types';
import { useI18n } from '../i18n/useI18n';

const styles = stylex.create({
  stack: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space4,
  },
  localeRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space4,
    flexWrap: 'wrap',
  },
  settingText: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space1,
    flex: 1,
    minWidth: '220px',
  },
  titleGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
  },
  localeSelectWrap: {
    minWidth: '220px',
  },
});

export function resolveGuideUrl(locale: string): string {
  return locale === 'es' || locale === 'ca'
    ? 'https://loomvoice.com/guide/'
    : 'https://loomvoice.com/en/guide/';
}

interface AppSettingsProps {
  settings: AppSettingsModel;
  onUpdateSettings: (patch: Partial<AppSettingsModel>) => Promise<void>;
}

export const AppSettings: React.FC<AppSettingsProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const { t, locale } = useI18n();
  const guideUrl = resolveGuideUrl(locale);

  return (
    <div {...stylex.props(styles.stack)}>
      <Card>
        <Card.Content>
          <div {...stylex.props(styles.localeRow)}>
            <div {...stylex.props(styles.settingText)}>
              <div {...stylex.props(styles.titleGroup)}>
                <Globe size={18} />
                <Card.Heading>{t('app.uiLanguageTitle')}</Card.Heading>
              </div>
              <Card.Description>{t('app.uiLanguageDesc')}</Card.Description>
            </div>
            <div {...stylex.props(styles.localeSelectWrap)}>
              <Select
                value={settings.uiLanguage}
                onValueChange={(val) =>
                  void onUpdateSettings({ uiLanguage: val as UiLocale })
                }
              >
                <Select.Label>{t('app.uiLanguageLabel')}</Select.Label>
                <Select.Trigger placeholder="Auto (macOS)" />
                <Select.Content>
                  {UI_LOCALE_OPTIONS.map((opt) => (
                    <Select.Item key={opt.id} value={opt.id}>
                      {opt.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </div>
          </div>
        </Card.Content>
      </Card>

      <Card>
        <Card.Content>
          <div {...stylex.props(styles.localeRow)}>
            <div {...stylex.props(styles.settingText)}>
              <div {...stylex.props(styles.titleGroup)}>
                <BookOpen size={18} />
                <Card.Heading>{t('app.guideTitle')}</Card.Heading>
              </div>
              <Card.Description>{t('app.guideDesc')}</Card.Description>
            </div>
            <Button
              variant="secondary"
              onClick={() => void window.loomVoice.openExternal(guideUrl)}
            >
              <Button.Icon>
                <ExternalLink size={15} />
              </Button.Icon>
              <Button.Label>{t('app.guideOpenBtn')}</Button.Label>
            </Button>
          </div>
        </Card.Content>
      </Card>
    </div>
  );
};
