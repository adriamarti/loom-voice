import React, { useEffect, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { Badge, BadgeDot, IconButton, Typography } from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { elevation } from '@floogic/ui/tokens/elevation.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import { Languages, MicOff, PhoneForwarded, X } from 'lucide-react';
import type { UiLocale } from '@shared/i18n';
import type { AudioMode, RuntimeState, TranscriptEntry } from '@shared/types';
import { useLocaleHelper } from '../i18n/useI18n';

const styles = stylex.create({
  wrapper: {
    height: '100%',
    padding: spacing.space2,
    display: 'flex',
    flexDirection: 'column',
  },
  hud: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space2,
    padding: spacing.space3,
    borderRadius: shape.radiusLg,
    backgroundColor: colors.backgroundOverlay,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
    boxShadow: elevation.elev3,
    overflow: 'hidden',
  },
  topBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space2,
  },
  leftStatus: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
  },
  controls: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space1,
  },
  lines: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: spacing.space2,
    overflowY: 'auto',
  },
  lineCard: {
    paddingTop: spacing.space15,
    paddingBottom: spacing.space15,
    paddingLeft: spacing.space2,
    paddingRight: spacing.space2,
    borderRadius: shape.radiusSm,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  outputLineCard: {
    backgroundColor: colors.fillBrandWeak,
    borderColor: colors.strokeBrandWeak,
  },
});

export const OverlayView: React.FC = () => {
  const [runtime, setRuntime] = useState<RuntimeState | null>(null);
  const [uiLanguage, setUiLanguage] = useState<UiLocale>('system');
  const [latestInput, setLatestInput] = useState<TranscriptEntry | null>(null);
  const [latestOutput, setLatestOutput] = useState<TranscriptEntry | null>(null);
  const { t } = useLocaleHelper(uiLanguage);

  useEffect(() => {
    void window.loomVoice.getState().then(setRuntime);
    void window.loomVoice.getSettings().then((s) => setUiLanguage(s.uiLanguage));
    void window.loomVoice.getTranscriptHistory().then((history) => {
      const lastIn = [...history].reverse().find((h) => h.direction === 'input') ?? null;
      const lastOut = [...history].reverse().find((h) => h.direction === 'output') ?? null;
      setLatestInput(lastIn);
      setLatestOutput(lastOut);
    });

    const unsubState = window.loomVoice.onStateChanged(setRuntime);
    const unsubSettings = window.loomVoice.onSettingsChanged((s) =>
      setUiLanguage(s.uiLanguage)
    );
    const unsubTranscript = window.loomVoice.onTranscript((entry) => {
      if (entry.direction === 'input') {
        setLatestInput(entry);
      } else {
        setLatestOutput(entry);
      }
    });

    return () => {
      unsubState();
      unsubSettings();
      unsubTranscript();
    };
  }, []);

  const mode: AudioMode = runtime?.mode ?? 'translate';
  const isConnected = runtime?.status === 'connected';

  const modeBadge =
    mode === 'translate'
      ? { tone: 'brand' as const, label: t('overlay.modeTranslating') }
      : mode === 'bypass'
        ? { tone: 'information' as const, label: t('overlay.modeBypass') }
        : { tone: 'error' as const, label: t('overlay.modeMuted') };

  return (
    <div {...stylex.props(styles.wrapper)}>
      <div {...stylex.props(styles.hud)}>
        <div className="electron-drag" {...stylex.props(styles.topBar)}>
          <div {...stylex.props(styles.leftStatus)}>
            <BadgeDot status={isConnected ? 'online' : 'offline'} />
            <Badge tone={modeBadge.tone}>
              <Badge.Label>{modeBadge.label}</Badge.Label>
            </Badge>
          </div>

          <div className="electron-no-drag" {...stylex.props(styles.controls)}>
            <IconButton
              aria-label={t('overlay.ariaTranslate')}
              size="small"
              variant={mode === 'translate' ? 'primary' : 'tertiary'}
              onClick={() => void window.loomVoice.setMode('translate')}
            >
              <Languages size={14} />
            </IconButton>
            <IconButton
              aria-label={t('overlay.ariaBypass')}
              size="small"
              variant={mode === 'bypass' ? 'primary' : 'tertiary'}
              onClick={() =>
                void window.loomVoice.setMode(mode === 'bypass' ? 'translate' : 'bypass')
              }
            >
              <PhoneForwarded size={14} />
            </IconButton>
            <IconButton
              aria-label={t('overlay.ariaMute')}
              size="small"
              variant={mode === 'mute' ? 'primary' : 'tertiary'}
              onClick={() =>
                void window.loomVoice.setMode(mode === 'mute' ? 'translate' : 'mute')
              }
            >
              <MicOff size={14} />
            </IconButton>
            <IconButton
              aria-label={t('overlay.ariaHide')}
              size="small"
              variant="tertiary"
              onClick={() => void window.loomVoice.setOverlayVisible(false)}
            >
              <X size={14} />
            </IconButton>
          </div>
        </div>

        <div {...stylex.props(styles.lines)}>
          <div {...stylex.props(styles.lineCard)}>
            <Typography variant="captionSm" color="weak">
              {t('overlay.youLabel')}
            </Typography>
            <Typography variant="bodySm" color="strong">
              {latestInput?.text ?? t('overlay.waitingVoice')}
            </Typography>
          </div>

          <div {...stylex.props(styles.lineCard, styles.outputLineCard)}>
            <Typography variant="captionSm" color="brand">
              {t('overlay.sentLabel')}
            </Typography>
            <Typography variant="bodyMd" color="strong">
              {latestOutput?.text ?? t('overlay.waitingTranslation')}
            </Typography>
          </div>
        </div>
      </div>
    </div>
  );
};
