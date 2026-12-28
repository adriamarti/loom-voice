import React, { useEffect, useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import {
  Badge,
  Button,
  Card,
  Divider,
  IconButton,
  Select,
  Slider,
  Switch,
  TextInput,
  Tooltip,
  Typography,
} from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import {
  AudioWaveform,
  Cpu,
  ExternalLink,
  HelpCircle,
  KeyRound,
  Mic,
  Play,
  Radio,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  GEMINI_LIVE_MODELS,
  GEMINI_VOICES,
  SUPPORTED_LANGUAGES,
  isDedicatedTranslateModel,
  type AppSettings,
  type GeminiVoiceName,
  type VadMode,
} from '@shared/types';
import { VoicePreviewPlayer } from '../audio/voicePreviewPlayer';
import { useI18n } from '../i18n/useI18n';

const styles = stylex.create({
  stack: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space4,
  },
  gridTwo: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: spacing.space4,
  },
  headerRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space3,
    marginBottom: spacing.space3,
  },
  titleGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
  },
  keyRow: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: spacing.space3,
  },
  keyInputWrap: {
    flex: 1,
  },
  providerRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space4,
  },
  providerSelectWrap: {
    minWidth: '280px',
  },
  providerDisabledItem: {
    opacity: 0.55,
    cursor: 'not-allowed',
  },
  noKeyNotice: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space3,
    marginTop: spacing.space3,
    paddingTop: spacing.space2,
    paddingBottom: spacing.space2,
    paddingLeft: spacing.space3,
    paddingRight: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.fillWarningWeak,
  },
  noKeyNoticeText: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space05,
    minWidth: 0,
  },
  noKeyNoticeAction: {
    flexShrink: 0,
  },
  settingBox: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space4,
    padding: spacing.space4,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  settingBoxColumn: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space3,
    padding: spacing.space4,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  settingText: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space1,
  },
  labelWithHelp: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.space15,
  },
  helpTrigger: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
    padding: spacing.space05,
    color: colors.iconNeutral,
    cursor: 'help',
    borderRadius: shape.radiusFull,
  },
  tooltipBody: {
    maxWidth: '280px',
    whiteSpace: 'normal',
  },
  modeGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    gap: spacing.space3,
  },
  modeCard: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: spacing.space2,
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
    backgroundColor: colors.backgroundOverlay,
    cursor: 'pointer',
    textAlign: 'left',
    width: '100%',
  },
  modeCardSelected: {
    borderWidth: borders.medium,
    borderColor: colors.strokeBrandStrong,
    backgroundColor: colors.fillBrandWeak,
  },
  modeCardHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space2,
    width: '100%',
  },
  modeCardTitle: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.space15,
    whiteSpace: 'nowrap',
  },
  sliderGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: spacing.space3,
  },
  sliderSingle: {
    display: 'grid',
    gridTemplateColumns: '1fr',
    gap: spacing.space3,
  },
  dividerSpace: {
    marginTop: spacing.space3,
    marginBottom: spacing.space3,
  },
  voicePreviewBlock: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space2,
    marginTop: spacing.space4,
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  voicePreviewHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space2,
  },
  voiceGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: spacing.space2,
  },
  voiceChip: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space2,
    minWidth: 0,
    overflow: 'hidden',
    paddingTop: spacing.space2,
    paddingBottom: spacing.space2,
    paddingLeft: spacing.space3,
    paddingRight: spacing.space2,
    borderRadius: shape.radiusMd,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
    backgroundColor: colors.backgroundOverlay,
    cursor: 'pointer',
    textAlign: 'left',
  },
  voiceChipSelected: {
    borderColor: colors.strokeBrandStrong,
    backgroundColor: colors.fillBrandWeak,
  },
  voiceChipMeta: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    flex: 1,
  },
  voiceChipDesc: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  vadSection: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space3,
    marginTop: spacing.space3,
  },
});

const HelpTooltip: React.FC<{ content: string; label: string }> = ({ content, label }) => (
  <Tooltip>
    <Tooltip.Trigger asChild>
      <button
        type="button"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        {...stylex.props(styles.helpTrigger)}
      >
        <HelpCircle size={14} />
      </button>
    </Tooltip.Trigger>
    <Tooltip.Content side="top" stylex={styles.tooltipBody}>
      {content}
    </Tooltip.Content>
  </Tooltip>
);

interface GeminiSettingsProps {
  settings: AppSettings;
  hasApiKey: boolean;
  isConnected: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onSaveApiKey: (key: string) => Promise<void>;
  onClearApiKey: () => Promise<void>;
}

export const GeminiSettings: React.FC<GeminiSettingsProps> = ({
  settings,
  hasApiKey,
  isConnected,
  onUpdateSettings,
  onSaveApiKey,
  onClearApiKey,
}) => {
  const { t, langLabel, voiceDesc } = useI18n();

  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const [playingVoice, setPlayingVoice] = useState<GeminiVoiceName | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewPlayerRef = useRef<VoicePreviewPlayer | null>(null);

  useEffect(() => {
    return () => {
      previewPlayerRef.current?.stop();
    };
  }, []);

  const handleToggleVoicePreview = async (voiceId: Exclude<GeminiVoiceName, 'auto'>) => {
    setPreviewError(null);

    if (playingVoice === voiceId) {
      previewPlayerRef.current?.stop();
      setPlayingVoice(null);
      return;
    }

    previewPlayerRef.current?.stop();
    setPlayingVoice(voiceId);

    try {
      if (!previewPlayerRef.current) {
        previewPlayerRef.current = new VoicePreviewPlayer();
      }
      await previewPlayerRef.current.playVoice(
        voiceId,
        settings.monitorDeviceId,
        () => {
          setPlayingVoice((cur) => (cur === voiceId ? null : cur));
        }
      );
    } catch (err) {
      setPlayingVoice(null);
      setPreviewError(
        err instanceof Error ? err.message : t('gemini.voicePreviewError')
      );
    }
  };

  const handleSaveKey = async () => {
    if (!apiKeyDraft.trim()) return;
    setSavingKey(true);
    setKeyFeedback(null);
    try {
      await onSaveApiKey(apiKeyDraft.trim());
      setApiKeyDraft('');
      setKeyFeedback({
        tone: 'success',
        message: t('gemini.keySavedFeedback'),
      });
    } catch (err) {
      setKeyFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : t('gemini.keySaveError'),
      });
    } finally {
      setSavingKey(false);
    }
  };

  const vadOptions: {
    id: VadMode;
    label: string;
    shortDesc: string;
    tooltip: string;
    badge?: string;
  }[] = [
    {
      id: 'simultaneous',
      label: t('vad.simultaneous.label'),
      badge: t('vad.simultaneous.badge'),
      shortDesc: t('vad.simultaneous.short'),
      tooltip: t('vad.simultaneous.tooltip'),
    },
    {
      id: 'auto',
      label: t('vad.auto.label'),
      shortDesc: t('vad.auto.short'),
      tooltip: t('vad.auto.tooltip'),
    },
    {
      id: 'push_to_talk',
      label: t('vad.ptt.label'),
      shortDesc: t('vad.ptt.short'),
      tooltip: t('vad.ptt.tooltip'),
    },
  ];

  return (
    <div {...stylex.props(styles.stack)}>
      <Card>
        <Card.Content>
          <div {...stylex.props(styles.providerRow)}>
            <div {...stylex.props(styles.settingText)}>
              <div {...stylex.props(styles.titleGroup)}>
                <Cpu size={18} />
                <Card.Heading>{t('translator.providerTitle')}</Card.Heading>
              </div>
              <Card.Description>{t('translator.providerDesc')}</Card.Description>
            </div>
            <div {...stylex.props(styles.providerSelectWrap)}>
              <Select value="gemini" onValueChange={() => {}}>
                <Select.Label>{t('translator.providerLabel')}</Select.Label>
                <Select.Trigger />
                <Select.Content>
                  <Select.Item value="gemini">Google Gemini Live</Select.Item>
                  <Select.Item
                    value="openai"
                    disabled
                    stylex={styles.providerDisabledItem}
                  >
                    {`OpenAI Realtime API (${t('translator.comingSoon')})`}
                  </Select.Item>
                  <Select.Item
                    value="deepgram_elevenlabs"
                    disabled
                    stylex={styles.providerDisabledItem}
                  >
                    {`Deepgram + ElevenLabs (${t('translator.comingSoon')})`}
                  </Select.Item>
                  <Select.Item
                    value="azure_speech"
                    disabled
                    stylex={styles.providerDisabledItem}
                  >
                    {`Azure AI Speech (${t('translator.comingSoon')})`}
                  </Select.Item>
                </Select.Content>
              </Select>
            </div>
          </div>
        </Card.Content>
      </Card>

      <Card>
        <Card.Content>
          <div {...stylex.props(styles.headerRow)}>
            <div {...stylex.props(styles.titleGroup)}>
              <KeyRound size={18} />
              <Card.Heading>{t('gemini.credentialsTitle')}</Card.Heading>
            </div>
            <Badge tone={hasApiKey ? 'success' : 'warning'}>
              <Badge.Icon>
                <ShieldCheck size={12} />
              </Badge.Icon>
              <Badge.Label>
                {hasApiKey ? t('gemini.keySaved') : t('gemini.noKey')}
              </Badge.Label>
            </Badge>
          </div>
          <Card.Description>{t('gemini.credentialsDesc')}</Card.Description>

          {!hasApiKey && (
            <div {...stylex.props(styles.noKeyNotice)}>
              <div {...stylex.props(styles.noKeyNoticeText)}>
                <Typography variant="bodySm" color="warning" weight="medium">
                  {t('alert.noApiKey.title')}
                </Typography>
                <Typography variant="bodySm" color="weak">
                  {t('alert.noApiKey.desc')}
                </Typography>
              </div>
              <div {...stylex.props(styles.noKeyNoticeAction)}>
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() =>
                    void window.loomVoice.openExternal(
                      'https://aistudio.google.com/api-keys'
                    )
                  }
                >
                  <Button.Icon>
                    <ExternalLink size={14} />
                  </Button.Icon>
                  <Button.Label>{t('alert.noApiKey.getBtn')}</Button.Label>
                </Button>
              </div>
            </div>
          )}

          <Divider stylex={styles.dividerSpace} />

          <div {...stylex.props(styles.keyRow)}>
            <div {...stylex.props(styles.keyInputWrap)}>
              <TextInput>
                <TextInput.Label>
                  {hasApiKey ? t('gemini.replaceKeyLabel') : t('gemini.keyLabel')}
                </TextInput.Label>
                <TextInput.Field
                  type="password"
                  placeholder="AIzaSy..."
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && apiKeyDraft.trim() && !savingKey) {
                      void handleSaveKey();
                    }
                  }}
                />
              </TextInput>
            </div>
            <Button
              variant="primary"
              tone="neutral"
              disabled={!apiKeyDraft.trim() || savingKey}
              onClick={() => void handleSaveKey()}
            >
              <Button.Label>
                {savingKey ? t('gemini.savingKey') : t('gemini.saveKey')}
              </Button.Label>
            </Button>
            {hasApiKey && (
              <Button
                variant="secondary"
                tone="destructive"
                onClick={() => {
                  setKeyFeedback(null);
                  void onClearApiKey();
                }}
              >
                <Button.Icon>
                  <Trash2 size={14} />
                </Button.Icon>
                <Button.Label>{t('gemini.deleteKey')}</Button.Label>
              </Button>
            )}
          </div>

          {keyFeedback && (
            <div {...stylex.props(styles.vadSection)}>
              <Typography
                variant="bodySm"
                color={keyFeedback.tone === 'success' ? 'success' : 'error'}
              >
                {keyFeedback.message}
              </Typography>
            </div>
          )}
        </Card.Content>
      </Card>

      <Card>
        <Card.Content>
          <div {...stylex.props(styles.headerRow)}>
            <div {...stylex.props(styles.titleGroup)}>
              <Sparkles size={18} />
              <Card.Heading>{t('gemini.modelsTitle')}</Card.Heading>
            </div>
            {isConnected && (
              <Badge tone="success">
                <Badge.Label>{t('gemini.liveAutoApply')}</Badge.Label>
              </Badge>
            )}
          </div>

          <div {...stylex.props(styles.gridTwo)}>
            <Select
              searchable
              value={settings.sourceLanguage}
              onValueChange={(val) => void onUpdateSettings({ sourceLanguage: val })}
            >
              <Select.Label>{t('gemini.sourceLangLabel')}</Select.Label>
              <Select.Trigger placeholder={t('gemini.sourceLangPlaceholder')} />
              <Select.Content>
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <Select.Item key={lang.code} value={lang.code}>
                    {langLabel(lang.code)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>

            <Select
              searchable
              value={settings.targetLanguage}
              onValueChange={(val) => void onUpdateSettings({ targetLanguage: val })}
            >
              <Select.Label>{t('gemini.targetLangLabel')}</Select.Label>
              <Select.Trigger placeholder={t('gemini.targetLangPlaceholder')} />
              <Select.Content>
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <Select.Item key={lang.code} value={lang.code}>
                    {langLabel(lang.code)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>

            <Select
              value={settings.geminiModel}
              onValueChange={(val) => void onUpdateSettings({ geminiModel: val })}
            >
              <Select.Label>{t('gemini.modelLabel')}</Select.Label>
              <Select.Trigger placeholder={t('gemini.modelPlaceholder')} />
              <Select.Content>
                {GEMINI_LIVE_MODELS.map((m) => (
                  <Select.Item key={m.id} value={m.id}>
                    {m.label}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>

            <Select
              value={settings.voiceName}
              onValueChange={(val) =>
                void onUpdateSettings({ voiceName: val as GeminiVoiceName })
              }
            >
              <Select.Label>{t('gemini.voiceLabel')}</Select.Label>
              <Select.Trigger placeholder={t('gemini.voicePlaceholder')} />
              <Select.Content>
                {GEMINI_VOICES.map((v) => (
                  <Select.Item key={v.id} value={v.id}>
                    {v.id} — {voiceDesc(v.id)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>

            <Select
              value={settings.incomingVoiceName}
              onValueChange={(val) =>
                void onUpdateSettings({ incomingVoiceName: val as GeminiVoiceName })
              }
            >
              <Select.Label>{t('gemini.incomingVoiceLabel')}</Select.Label>
              <Select.Trigger placeholder={t('gemini.incomingVoicePlaceholder')} />
              <Select.Content>
                {GEMINI_VOICES.map((v) => (
                  <Select.Item key={v.id} value={v.id}>
                    {v.id} — {voiceDesc(v.id)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </div>

          <div {...stylex.props(styles.voicePreviewBlock)}>
            <div {...stylex.props(styles.voicePreviewHeader)}>
              <span {...stylex.props(styles.labelWithHelp)}>
                <Volume2 size={14} />
                <Typography variant="h6">{t('gemini.voiceSamplesTitle')}</Typography>
                <HelpTooltip
                  label={t('gemini.voiceSamplesTitle')}
                  content={t('gemini.voiceSamplesHelp')}
                />
              </span>
              {settings.voiceName === 'auto' && (
                <Badge tone="neutral">
                  <Badge.Label>{t('gemini.voiceOwnActive')}</Badge.Label>
                </Badge>
              )}
            </div>

            <div {...stylex.props(styles.voiceGrid)}>
              {GEMINI_VOICES.filter(
                (v): v is { id: Exclude<GeminiVoiceName, 'auto'>; description: string } =>
                  v.id !== 'auto'
              ).map((v) => {
                const isSelected = settings.voiceName === v.id;
                const isPlaying = playingVoice === v.id;

                return (
                  <div
                    key={v.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void onUpdateSettings({ voiceName: v.id })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void onUpdateSettings({ voiceName: v.id });
                      }
                    }}
                    {...stylex.props(
                      styles.voiceChip,
                      isSelected && styles.voiceChipSelected
                    )}
                  >
                    <div {...stylex.props(styles.voiceChipMeta)}>
                      <Typography variant="h6" color={isSelected ? 'brand' : 'strong'}>
                        {v.id}
                      </Typography>
                      <Typography
                        variant="captionSm"
                        color="weak"
                        stylex={styles.voiceChipDesc}
                      >
                        {voiceDesc(v.id)}
                      </Typography>
                    </div>
                    <Tooltip>
                      <Tooltip.Trigger asChild>
                        <IconButton
                          aria-label={
                            isPlaying
                              ? t('gemini.voiceStopTooltip')
                              : t('gemini.voicePlayTooltip', { voice: v.id })
                          }
                          size="small"
                          variant={isPlaying ? 'primary' : 'secondary'}
                          tone={isPlaying ? 'brand' : 'neutral'}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleVoicePreview(v.id);
                          }}
                        >
                          {isPlaying ? <Square size={12} /> : <Play size={13} />}
                        </IconButton>
                      </Tooltip.Trigger>
                      <Tooltip.Content side="top">
                        {isPlaying
                          ? t('gemini.voiceStopTooltip')
                          : t('gemini.voicePlayTooltip', { voice: v.id })}
                      </Tooltip.Content>
                    </Tooltip>
                  </div>
                );
              })}
            </div>

            {previewError && (
              <Typography variant="bodySm" color="error">
                {previewError}
              </Typography>
            )}
          </div>
        </Card.Content>
      </Card>

      <Card>
        <Card.Content>
          <div {...stylex.props(styles.headerRow)}>
            <div {...stylex.props(styles.titleGroup)}>
              <SlidersHorizontal size={18} />
              <Card.Heading>{t('vad.title')}</Card.Heading>
            </div>
          </div>

          <div {...stylex.props(styles.vadSection)}>
            {isDedicatedTranslateModel(settings.geminiModel) ? (
              <div {...stylex.props(styles.settingBox)}>
                <div {...stylex.props(styles.settingText)}>
                  <Typography variant="h6">
                    {t('vad.nativeActiveTitle', { model: settings.geminiModel })}
                  </Typography>
                  <Typography variant="bodySm" color="weak">
                    {t('vad.nativeActiveDesc')}
                  </Typography>
                </div>
                <Badge tone="brand">
                  <Badge.Label>{t('vad.nativeBadge')}</Badge.Label>
                </Badge>
              </div>
            ) : (
              <>
                <div {...stylex.props(styles.settingBoxColumn)}>
                  <div {...stylex.props(styles.settingText)}>
                    <Typography variant="h6">{t('vad.modeTitle')}</Typography>
                    <Typography variant="bodySm" color="weak">
                      {t('vad.modeSubtitle')}
                    </Typography>
                  </div>

                  <div {...stylex.props(styles.modeGrid)}>
                    {vadOptions.map((opt) => {
                      const selected = settings.vadMode === opt.id;
                      const Icon =
                        opt.id === 'simultaneous'
                          ? AudioWaveform
                          : opt.id === 'auto'
                            ? Radio
                            : Mic;

                      return (
                        <div
                          key={opt.id}
                          role="radio"
                          tabIndex={0}
                          aria-checked={selected}
                          onClick={() => void onUpdateSettings({ vadMode: opt.id })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void onUpdateSettings({ vadMode: opt.id });
                            }
                          }}
                          {...stylex.props(
                            styles.modeCard,
                            selected && styles.modeCardSelected
                          )}
                        >
                          <div {...stylex.props(styles.modeCardHeader)}>
                            <span {...stylex.props(styles.modeCardTitle)}>
                              <Icon size={15} />
                              <Typography variant="h6" color={selected ? 'brand' : 'strong'}>
                                {opt.label}
                              </Typography>
                            </span>
                            <HelpTooltip label={opt.label} content={opt.tooltip} />
                          </div>

                          <Typography variant="bodySm" color="weak">
                            {opt.shortDesc}
                          </Typography>

                          {opt.badge && (
                            <Badge tone={selected ? 'brand' : 'neutral'}>
                              <Badge.Label>{opt.badge}</Badge.Label>
                            </Badge>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {(settings.vadMode === 'simultaneous' || settings.vadMode === 'auto') && (
                  <div
                    {...stylex.props(
                      settings.vadMode === 'simultaneous'
                        ? styles.sliderGrid
                        : styles.sliderSingle
                    )}
                  >
                    <div {...stylex.props(styles.settingBox)}>
                      <div {...stylex.props(styles.keyInputWrap)}>
                        <Slider
                          label={
                            <span {...stylex.props(styles.labelWithHelp)}>
                              {t('vad.silenceLabel')}
                              <HelpTooltip
                                label={t('vad.silenceLabel')}
                                content={t('vad.silenceTooltip')}
                              />
                            </span>
                          }
                          min={150}
                          max={1000}
                          step={20}
                          value={[settings.silenceDurationMs]}
                          formatValue={(v) => `${v} ms`}
                          onValueChange={([v]) =>
                            void onUpdateSettings({ silenceDurationMs: v })
                          }
                        />
                      </div>
                    </div>

                    {settings.vadMode === 'simultaneous' && (
                      <div {...stylex.props(styles.settingBox)}>
                        <div {...stylex.props(styles.keyInputWrap)}>
                          <Slider
                            label={
                              <span {...stylex.props(styles.labelWithHelp)}>
                                {t('vad.maxClauseLabel')}
                                <HelpTooltip
                                  label={t('vad.maxClauseLabel')}
                                  content={t('vad.maxClauseTooltip')}
                                />
                              </span>
                            }
                            min={1800}
                            max={5000}
                            step={200}
                            value={[settings.maxClauseMs]}
                            formatValue={(v) => `${(v / 1000).toFixed(1)} s`}
                            onValueChange={([v]) =>
                              void onUpdateSettings({ maxClauseMs: v })
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div {...stylex.props(styles.settingBox)}>
                  <div {...stylex.props(styles.settingText)}>
                    <span {...stylex.props(styles.labelWithHelp)}>
                      <Typography variant="h6">{t('vad.bargeInTitle')}</Typography>
                      <HelpTooltip
                        label={t('vad.bargeInTitle')}
                        content={t('vad.bargeInTooltip')}
                      />
                    </span>
                    <Typography variant="bodySm" color="weak">
                      {t('vad.bargeInDesc')}
                    </Typography>
                  </div>
                  <Switch>
                    <Switch.Label>Barge-in</Switch.Label>
                    <Switch.Field
                      checked={settings.allowBargeIn}
                      onCheckedChange={(checked) =>
                        void onUpdateSettings({ allowBargeIn: checked })
                      }
                    />
                  </Switch>
                </div>
              </>
            )}
          </div>
        </Card.Content>
      </Card>
    </div>
  );
};
