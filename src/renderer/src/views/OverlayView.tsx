import React, { useEffect, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { Badge, BadgeDot, IconButton, Typography } from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { elevation } from '@floogic/ui/tokens/elevation.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import {
  Languages,
  Mic,
  MicOff,
  PhoneForwarded,
  PhoneIncoming,
  Subtitles,
  Volume2,
  X,
} from 'lucide-react';
import type { UiLocale } from '@shared/i18n';
import type {
  AudioMode,
  IncomingOutputMode,
  RuntimeState,
  TranscriptEntry,
} from '@shared/types';
import { LoomVoiceLogo } from '../components/LoomVoiceLogo';
import { useLocaleHelper } from '../i18n/useI18n';

const styles = stylex.create({
  wrapper: {
    height: '100%',
    padding: spacing.space15,
    display: 'flex',
    flexDirection: 'column',
  },
  hud: {
    flex: 1,
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space15,
    paddingTop: spacing.space2,
    paddingBottom: spacing.space2,
    paddingLeft: spacing.space3,
    paddingRight: spacing.space3,
    borderRadius: shape.radiusLg,
    backgroundColor: colors.backgroundOverlay,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
    boxShadow: elevation.elev3,
    overflow: 'hidden',
  },
  topBar: {
    flexShrink: 0,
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
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'flex-start',
    gap: spacing.space15,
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
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  selfLineCard: {
    backgroundColor: colors.fillBrandWeak,
    borderColor: colors.strokeBrandWeak,
    borderLeftWidth: '3px',
    borderLeftColor: colors.strokeBrandStrong,
  },
  remoteLineCard: {
    backgroundColor: colors.fillInformationWeak,
    borderColor: colors.strokeInformationWeak,
    borderLeftWidth: '3px',
    borderLeftColor: colors.strokeInformationStrong,
  },
  cardLabelRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space2,
  },
  cardLabelLeft: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.space1,
    color: colors.textInformation,
  },
  remoteLabelText: {
    color: colors.textInformation,
  },
  selfIconWrap: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.space1,
    color: colors.textBrand,
  },
});

export const OverlayView: React.FC = () => {
  const [runtime, setRuntime] = useState<RuntimeState | null>(null);
  const [uiLanguage, setUiLanguage] = useState<UiLocale>('system');
  const [sourceLanguage, setSourceLanguage] = useState('es');
  const [targetLanguage, setTargetLanguage] = useState('en');
  const [incomingEnabled, setIncomingEnabled] = useState(false);
  const [incomingOutputMode, setIncomingOutputMode] =
    useState<IncomingOutputMode>('audio');

  const [latestSelfInput, setLatestSelfInput] = useState<TranscriptEntry | null>(null);
  const [latestSelfOutput, setLatestSelfOutput] = useState<TranscriptEntry | null>(null);
  const [latestRemoteInput, setLatestRemoteInput] = useState<TranscriptEntry | null>(null);
  const [latestRemoteOutput, setLatestRemoteOutput] = useState<TranscriptEntry | null>(
    null
  );

  const { t, langLabel } = useLocaleHelper(uiLanguage);

  useEffect(() => {
    void window.loomVoice.getState().then(setRuntime);
    void window.loomVoice.getSettings().then((s) => {
      setUiLanguage(s.uiLanguage);
      setSourceLanguage(s.sourceLanguage);
      setTargetLanguage(s.targetLanguage);
      setIncomingEnabled(s.incomingEnabled);
      setIncomingOutputMode(s.incomingOutputMode);
    });
    void window.loomVoice.getTranscriptHistory().then((history) => {
      const reversed = [...history].reverse();
      setLatestSelfInput(
        reversed.find((h) => (h.speaker ?? 'self') === 'self' && h.direction === 'input') ??
          null
      );
      setLatestSelfOutput(
        reversed.find((h) => (h.speaker ?? 'self') === 'self' && h.direction === 'output') ??
          null
      );
      setLatestRemoteInput(
        reversed.find((h) => h.speaker === 'remote' && h.direction === 'input') ?? null
      );
      setLatestRemoteOutput(
        reversed.find((h) => h.speaker === 'remote' && h.direction === 'output') ?? null
      );
    });

    const unsubState = window.loomVoice.onStateChanged(setRuntime);
    const unsubSettings = window.loomVoice.onSettingsChanged((s) => {
      setUiLanguage(s.uiLanguage);
      setSourceLanguage(s.sourceLanguage);
      setTargetLanguage(s.targetLanguage);
      setIncomingEnabled(s.incomingEnabled);
      setIncomingOutputMode(s.incomingOutputMode);
    });
    const unsubTranscript = window.loomVoice.onTranscript((entry) => {
      const speaker = entry.speaker ?? 'self';
      if (speaker === 'remote') {
        if (entry.direction === 'input') {
          setLatestRemoteInput(entry);
        } else {
          setLatestRemoteOutput(entry);
        }
      } else if (entry.direction === 'input') {
        setLatestSelfInput(entry);
      } else {
        setLatestSelfOutput(entry);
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

  const hudProps = stylex.props(styles.hud);
  const topBarProps = stylex.props(styles.topBar);
  const controlsProps = stylex.props(styles.controls);
  const isLiveTranslating = isConnected && mode === 'translate';

  return (
    <div {...stylex.props(styles.wrapper)}>
      <div
        {...hudProps}
        className={[
          hudProps.className,
          'lv-overlay-glass',
          isLiveTranslating ? 'lv-live-accent-bar' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div
          {...topBarProps}
          className={['electron-drag', topBarProps.className].filter(Boolean).join(' ')}
        >
          <div {...stylex.props(styles.leftStatus)}>
            <LoomVoiceLogo size={18} />
            <BadgeDot status={isConnected ? 'online' : 'offline'} />
            <Badge tone={modeBadge.tone}>
              <Badge.Label>{modeBadge.label}</Badge.Label>
            </Badge>
          </div>

          <div
            {...controlsProps}
            className={['electron-no-drag', controlsProps.className]
              .filter(Boolean)
              .join(' ')}
          >
            {incomingEnabled && (
              <IconButton
                aria-label={t('overlay.ariaToggleIncomingAudio')}
                size="small"
                variant={incomingOutputMode === 'audio' ? 'primary' : 'tertiary'}
                onClick={() =>
                  void window.loomVoice.updateSettings({
                    incomingOutputMode: incomingOutputMode === 'audio' ? 'text' : 'audio',
                  })
                }
              >
                {incomingOutputMode === 'audio' ? (
                  <Volume2 size={14} />
                ) : (
                  <Subtitles size={14} />
                )}
              </IconButton>
            )}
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
          {incomingEnabled ? (
            <>
              <div {...stylex.props(styles.lineCard, styles.remoteLineCard)}>
                <div {...stylex.props(styles.cardLabelRow)}>
                  <span {...stylex.props(styles.cardLabelLeft)}>
                    <PhoneIncoming size={12} />
                    <Typography variant="captionSm" stylex={styles.remoteLabelText}>
                      {t('overlay.remoteLabel', { lang: langLabel(sourceLanguage) })}
                    </Typography>
                  </span>
                  <Typography variant="captionSm" color="weak">
                    {incomingOutputMode === 'audio'
                      ? t('overlay.modeAudioShort')
                      : t('overlay.modeTextShort')}
                  </Typography>
                </div>
                <Typography variant="bodySm" color="strong">
                  {latestRemoteOutput?.text ??
                    latestRemoteInput?.text ??
                    t('overlay.waitingRemote')}
                </Typography>
                {latestRemoteOutput && latestRemoteInput && (
                  <Typography variant="captionSm" color="weak">
                    {latestRemoteInput.text}
                  </Typography>
                )}
              </div>

              <div {...stylex.props(styles.lineCard, styles.selfLineCard)}>
                <div {...stylex.props(styles.cardLabelRow)}>
                  <span {...stylex.props(styles.selfIconWrap)}>
                    <Mic size={12} />
                    <Typography variant="captionSm" color="brand">
                      {t('overlay.selfLabel', { lang: langLabel(targetLanguage) })}
                    </Typography>
                  </span>
                </div>
                <Typography variant="bodySm" color="strong">
                  {latestSelfOutput?.text ??
                    latestSelfInput?.text ??
                    t('overlay.waitingTranslation')}
                </Typography>
                {latestSelfOutput && latestSelfInput && (
                  <Typography variant="captionSm" color="weak">
                    {latestSelfInput.text}
                  </Typography>
                )}
              </div>
            </>
          ) : (
            <>
              <div {...stylex.props(styles.lineCard)}>
                <Typography variant="captionSm" color="weak">
                  {t('overlay.youLabel')}
                </Typography>
                <Typography variant="bodySm" color="strong">
                  {latestSelfInput?.text ?? t('overlay.waitingVoice')}
                </Typography>
              </div>

              <div {...stylex.props(styles.lineCard, styles.selfLineCard)}>
                <Typography variant="captionSm" color="brand">
                  {t('overlay.sentLabel')}
                </Typography>
                <Typography variant="bodySm" color="strong">
                  {latestSelfOutput?.text ?? t('overlay.waitingTranslation')}
                </Typography>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
