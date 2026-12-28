import React from 'react';
import * as stylex from '@stylexjs/stylex';
import {
  Alert,
  Badge,
  Button,
  Card,
  Divider,
  IconButton,
  Progress,
  SegmentedControl,
  Select,
  Slider,
  Switch,
  Typography,
} from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  Download,
  Headphones,
  Info,
  Laptop,
  Mic,
  PhoneIncoming,
  RefreshCw,
  Speaker,
  Subtitles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  AppSettings,
  AudioDeviceInfo,
  AudioLevels,
  CapturableAppInfo,
  IncomingCaptureSource,
  IncomingOutputMode,
  VirtualDriverStatus,
} from '@shared/types';
import { isSameVirtualAudioBus } from '../audio/DeviceManager';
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
  cardHeaderRow: {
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
  meterBlock: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space15,
    marginTop: spacing.space3,
  },
  meterHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  switchGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: spacing.space3,
    marginTop: spacing.space3,
  },
  switchItem: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
    backgroundColor: colors.backgroundSunken,
  },
  dividerSpace: {
    marginTop: spacing.space3,
    marginBottom: spacing.space3,
  },
  monitorRow: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: spacing.space4,
    alignItems: 'end',
    marginTop: spacing.space3,
  },
  modeFieldWrap: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space2,
  },
  passthroughBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space3,
    marginTop: spacing.space3,
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  passthroughHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space3,
  },
  passthroughText: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space05,
  },
  loopbackAlertWrap: {
    marginTop: spacing.space3,
  },
  alertIcon: {
    height: '29px',
    marginTop: 0,
  },
  systemTapInfoBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space15,
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.fillInformationWeak,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeInformationWeak,
  },
  systemTapAppRow: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: spacing.space2,
  },
  systemTapAppSelectWrap: {
    flex: 1,
    minWidth: 0,
  },
  systemTapHint: {
    marginTop: spacing.space15,
  },
  sourceRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.space3,
    marginBottom: spacing.space3,
  },
  cardActions: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
  },
  driverErrorText: {
    marginTop: spacing.space15,
  },
});

interface AudioDeviceSelectorProps {
  settings: AppSettings;
  inputDevices: AudioDeviceInfo[];
  outputDevices: AudioDeviceInfo[];
  capturableApps: CapturableAppInfo[];
  hasVirtualOutput: boolean;
  systemAudioTapSupported: boolean;
  systemAudioTapError?: string;
  virtualDriver: VirtualDriverStatus;
  levels: AudioLevels;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRefreshDevices: () => Promise<void>;
  onRefreshApps: () => Promise<void>;
  onInstallDriver: () => Promise<void>;
  onUninstallDriver: () => Promise<void>;
}

export const AudioDeviceSelector: React.FC<AudioDeviceSelectorProps> = ({
  settings,
  inputDevices,
  outputDevices,
  capturableApps,
  hasVirtualOutput,
  systemAudioTapSupported,
  systemAudioTapError,
  virtualDriver,
  levels,
  onUpdateSettings,
  onRefreshDevices,
  onRefreshApps,
  onInstallDriver,
  onUninstallDriver,
}) => {
  const { t } = useI18n();
  const inputPct = Math.min(100, Math.round(levels.inputRms * 260));
  const outputPct = Math.min(100, Math.round(levels.outputRms * 260));
  const incomingInputPct = Math.min(100, Math.round(levels.incomingInputRms * 260));
  const incomingOutputPct = Math.min(100, Math.round(levels.incomingOutputRms * 260));

  const selectedOutboundOutput = outputDevices.find(
    (d) => d.deviceId === settings.outputDeviceId
  );
  const selectedIncomingInput = inputDevices.find(
    (d) => d.deviceId === settings.incomingInputDeviceId
  );
  const isSystemAudioMode = settings.incomingCaptureSource === 'system_audio';
  const hasLoopbackRisk =
    settings.incomingEnabled &&
    !isSystemAudioMode &&
    isSameVirtualAudioBus(selectedIncomingInput, selectedOutboundOutput);

  return (
    <div {...stylex.props(styles.stack)}>
      {virtualDriver.supported && (!virtualDriver.installed || virtualDriver.needsUpdate) && (
        <Alert tone="brand" layout="horizontal">
          <Alert.Icon stylex={styles.alertIcon}>
            <Download size={18} />
          </Alert.Icon>
          <Alert.Content>
            <Alert.Heading>
              {virtualDriver.needsUpdate
                ? t('driver.updateTitle')
                : t('driver.installTitle')}
            </Alert.Heading>
            <Alert.Description>
              {t('driver.installDesc')}
              {virtualDriver.error && (
                <div {...stylex.props(styles.driverErrorText)}>
                  <Typography variant="bodySm" color="error">
                    {virtualDriver.error}
                  </Typography>
                </div>
              )}
            </Alert.Description>
            <Alert.Actions>
              <Button
                variant="primary"
                tone="brand"
                size="small"
                disabled={virtualDriver.installing}
                onClick={() => void onInstallDriver()}
              >
                <Button.Icon>
                  <Download size={14} />
                </Button.Icon>
                <Button.Label>
                  {virtualDriver.installing
                    ? t('driver.installing')
                    : virtualDriver.needsUpdate
                      ? t('driver.updateBtn')
                      : t('driver.installBtn')}
                </Button.Label>
              </Button>
              <Button
                variant="secondary"
                size="small"
                disabled={virtualDriver.installing}
                onClick={() => void onRefreshDevices()}
              >
                <Button.Icon>
                  <RefreshCw size={14} />
                </Button.Icon>
                <Button.Label>{t('alert.noVirtual.rescan')}</Button.Label>
              </Button>
            </Alert.Actions>
          </Alert.Content>
        </Alert>
      )}

      {!virtualDriver.supported && !hasVirtualOutput && (
        <Alert tone="information" layout="horizontal">
          <Alert.Icon stylex={styles.alertIcon}>
            <Info size={18} />
          </Alert.Icon>
          <Alert.Content>
            <Alert.Heading>{t('alert.noVirtual.title')}</Alert.Heading>
            <Alert.Description>{t('alert.noVirtual.desc')}</Alert.Description>
            <Alert.Actions>
              <Button
                variant="secondary"
                size="small"
                onClick={() => void onRefreshDevices()}
              >
                <Button.Icon>
                  <RefreshCw size={14} />
                </Button.Icon>
                <Button.Label>{t('alert.noVirtual.rescan')}</Button.Label>
              </Button>
            </Alert.Actions>
          </Alert.Content>
        </Alert>
      )}

      {/* Card 1: Outbound (Your Voice -> Meeting) */}
      <Card>
        <Card.Content>
          <div {...stylex.props(styles.cardHeaderRow)}>
            <div {...stylex.props(styles.titleGroup)}>
              <Mic size={18} />
              <Card.Heading>{t('audio.routingTitle')}</Card.Heading>
              {virtualDriver.installed && (
                <Badge tone="success">
                  <Badge.Icon>
                    <CheckCircle2 size={12} />
                  </Badge.Icon>
                  <Badge.Label>{t('driver.installedBadge')}</Badge.Label>
                </Badge>
              )}
            </div>
            <div {...stylex.props(styles.cardActions)}>
              {virtualDriver.installed && (
                <Button
                  variant="tertiary"
                  size="small"
                  disabled={virtualDriver.installing}
                  onClick={() => void onUninstallDriver()}
                >
                  <Button.Icon>
                    <Trash2 size={14} />
                  </Button.Icon>
                  <Button.Label>{t('driver.uninstallBtn')}</Button.Label>
                </Button>
              )}
              <Button
                variant="tertiary"
                size="small"
                onClick={() => void onRefreshDevices()}
              >
                <Button.Icon>
                  <RefreshCw size={14} />
                </Button.Icon>
                <Button.Label>{t('audio.refreshList')}</Button.Label>
              </Button>
            </div>
          </div>

          <div {...stylex.props(styles.gridTwo)}>
            <div>
              <Select
                value={settings.inputDeviceId || undefined}
                onValueChange={(val) => void onUpdateSettings({ inputDeviceId: val })}
              >
                <Select.Label>{t('audio.inputLabel')}</Select.Label>
                <Select.Trigger placeholder={t('audio.inputPlaceholder')} />
                <Select.Content>
                  {inputDevices.map((d) => (
                    <Select.Item key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>

              <div {...stylex.props(styles.meterBlock)}>
                <div {...stylex.props(styles.meterHeader)}>
                  <Typography variant="captionMd" color="weak">
                    {t('audio.inputLevel')}
                  </Typography>
                  <Typography variant="captionMd" color="weak">
                    {inputPct}%
                  </Typography>
                </div>
                <Progress value={inputPct} />
              </div>
            </div>

            <div>
              <Select
                value={settings.outputDeviceId || undefined}
                onValueChange={(val) => void onUpdateSettings({ outputDeviceId: val })}
              >
                <Select.Label>{t('audio.outputLabel')}</Select.Label>
                <Select.Trigger placeholder={t('audio.outputPlaceholder')} />
                <Select.Content>
                  {outputDevices.map((d) => (
                    <Select.Item key={d.deviceId} value={d.deviceId}>
                      {d.isLoomVoiceVirtual ? `★ ${d.label}` : d.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>

              <div {...stylex.props(styles.meterBlock)}>
                <div {...stylex.props(styles.meterHeader)}>
                  <Typography variant="captionMd" color="weak">
                    {t('audio.outputLevel')}
                  </Typography>
                  <Typography variant="captionMd" color="weak">
                    {outputPct}%
                  </Typography>
                </div>
                <Progress value={outputPct} />
              </div>
            </div>
          </div>

          <div {...stylex.props(styles.switchGrid)}>
            <div {...stylex.props(styles.switchItem)}>
              <Switch>
                <Switch.Label>{t('audio.echoCancellation')}</Switch.Label>
                <Switch.Field
                  checked={settings.echoCancellation}
                  onCheckedChange={(checked) =>
                    void onUpdateSettings({ echoCancellation: checked })
                  }
                />
              </Switch>
            </div>
            <div {...stylex.props(styles.switchItem)}>
              <Switch>
                <Switch.Label>{t('audio.noiseSuppression')}</Switch.Label>
                <Switch.Field
                  checked={settings.noiseSuppression}
                  onCheckedChange={(checked) =>
                    void onUpdateSettings({ noiseSuppression: checked })
                  }
                />
              </Switch>
            </div>
            <div {...stylex.props(styles.switchItem)}>
              <Switch>
                <Switch.Label>{t('audio.autoGain')}</Switch.Label>
                <Switch.Field
                  checked={settings.autoGainControl}
                  onCheckedChange={(checked) =>
                    void onUpdateSettings({ autoGainControl: checked })
                  }
                />
              </Switch>
            </div>
          </div>
        </Card.Content>
      </Card>

      {/* Card 2: Inbound (Incoming Call -> You, Audio or Text-Only) */}
      <Card>
        <Card.Content>
          <div {...stylex.props(styles.cardHeaderRow)}>
            <div {...stylex.props(styles.titleGroup)}>
              <PhoneIncoming size={18} />
              <Card.Heading>{t('audio.incomingTitle')}</Card.Heading>
              {settings.incomingEnabled && (
                <Badge tone="information">
                  <Badge.Label>
                    {settings.incomingOutputMode === 'audio'
                      ? t('audio.incomingModeAudio')
                      : t('audio.incomingModeText')}
                  </Badge.Label>
                </Badge>
              )}
            </div>
            <Switch>
              <Switch.Label>{t('audio.incomingEnable')}</Switch.Label>
              <Switch.Field
                checked={settings.incomingEnabled}
                onCheckedChange={(checked) =>
                  void onUpdateSettings({ incomingEnabled: checked })
                }
              />
            </Switch>
          </div>
          <Card.Description>{t('audio.incomingDesc')}</Card.Description>

          {hasLoopbackRisk && selectedIncomingInput && (
            <div {...stylex.props(styles.loopbackAlertWrap)}>
              <Alert tone="warning" layout="horizontal">
                <Alert.Icon stylex={styles.alertIcon}>
                  <AlertTriangle size={18} />
                </Alert.Icon>
                <Alert.Content>
                  <Alert.Heading>{t('audio.incomingLoopbackTitle')}</Alert.Heading>
                  <Alert.Description>
                    {t('audio.incomingLoopbackDesc', {
                      device: selectedIncomingInput.label,
                    })}
                  </Alert.Description>
                </Alert.Content>
              </Alert>
            </div>
          )}

          <Divider stylex={styles.dividerSpace} />

          <div {...stylex.props(styles.sourceRow)}>
            <Typography variant="bodySm" color="strong" weight="medium">
              {t('audio.incomingSourceLabel')}
            </Typography>
            <SegmentedControl
              value={settings.incomingCaptureSource}
              onValueChange={(val) =>
                void onUpdateSettings({
                  incomingCaptureSource: val as IncomingCaptureSource,
                })
              }
            >
              <SegmentedControl.Item
                value="system_audio"
                disabled={!settings.incomingEnabled || !systemAudioTapSupported}
              >
                <SegmentedControl.Icon>
                  <Laptop size={14} />
                </SegmentedControl.Icon>
                <SegmentedControl.Label>
                  {t('audio.incomingSourceSystem')}
                </SegmentedControl.Label>
              </SegmentedControl.Item>
              <SegmentedControl.Item value="device" disabled={!settings.incomingEnabled}>
                <SegmentedControl.Icon>
                  <Cable size={14} />
                </SegmentedControl.Icon>
                <SegmentedControl.Label>
                  {t('audio.incomingSourceDevice')}
                </SegmentedControl.Label>
              </SegmentedControl.Item>
            </SegmentedControl>
          </div>

          {systemAudioTapError && isSystemAudioMode && (
            <div {...stylex.props(styles.loopbackAlertWrap)}>
              <Alert tone="error" layout="horizontal">
                <Alert.Icon stylex={styles.alertIcon}>
                  <AlertTriangle size={18} />
                </Alert.Icon>
                <Alert.Content>
                  <Alert.Heading>{t('alert.error.title')}</Alert.Heading>
                  <Alert.Description>{systemAudioTapError}</Alert.Description>
                  <Alert.Actions>
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={() => void window.loomVoice.openAudioCaptureSettings()}
                    >
                      <Button.Label>{t('audio.openPrivacySettings')}</Button.Label>
                    </Button>
                  </Alert.Actions>
                </Alert.Content>
              </Alert>
            </div>
          )}

          <div {...stylex.props(styles.gridTwo)}>
            <div>
              {isSystemAudioMode ? (
                <div>
                  <div {...stylex.props(styles.systemTapAppRow)}>
                    <div {...stylex.props(styles.systemTapAppSelectWrap)}>
                      <Select
                        value={settings.incomingTargetAppBundleId || '__all__'}
                        onValueChange={(val) =>
                          void onUpdateSettings({
                            incomingTargetAppBundleId: val === '__all__' ? '' : val,
                          })
                        }
                        disabled={!settings.incomingEnabled || !systemAudioTapSupported}
                      >
                        <Select.Label>{t('incoming.targetAppLabel')}</Select.Label>
                        <Select.Trigger placeholder={t('incoming.targetAppAll')} />
                        <Select.Content>
                          <Select.Item value="__all__">
                            {t('incoming.targetAppAll')}
                          </Select.Item>
                          {settings.incomingTargetAppBundleId &&
                            !capturableApps.some(
                              (a) => a.bundleId === settings.incomingTargetAppBundleId
                            ) && (
                              <Select.Item value={settings.incomingTargetAppBundleId}>
                                {settings.incomingTargetAppBundleId}
                              </Select.Item>
                            )}
                          {capturableApps.map((app) => (
                            <Select.Item key={app.bundleId} value={app.bundleId}>
                              {app.isPlayingAudio ? `● ${app.name}` : app.name}
                            </Select.Item>
                          ))}
                        </Select.Content>
                      </Select>
                    </div>
                    <IconButton
                      aria-label={t('incoming.targetAppRefreshAria')}
                      size="medium"
                      variant="secondary"
                      disabled={!settings.incomingEnabled || !systemAudioTapSupported}
                      onClick={() => void onRefreshApps()}
                    >
                      <RefreshCw size={14} />
                    </IconButton>
                  </div>
                  <div {...stylex.props(styles.systemTapHint)}>
                    <Typography variant="captionMd" color="weak">
                      {t('incoming.targetAppHint')}
                    </Typography>
                  </div>
                </div>
              ) : (
                <Select
                  value={settings.incomingInputDeviceId || undefined}
                  onValueChange={(val) =>
                    void onUpdateSettings({ incomingInputDeviceId: val })
                  }
                  disabled={!settings.incomingEnabled}
                >
                  <Select.Label>{t('audio.incomingInputLabel')}</Select.Label>
                  <Select.Trigger placeholder={t('audio.incomingInputPlaceholder')} />
                  <Select.Content>
                    {inputDevices.map((d) => (
                      <Select.Item key={d.deviceId} value={d.deviceId}>
                        {d.isVirtual
                          ? /virtual/i.test(d.label)
                            ? `★ ${d.label}`
                            : `★ ${d.label} (Virtual)`
                          : d.label}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              )}

              <div {...stylex.props(styles.meterBlock)}>
                <div {...stylex.props(styles.meterHeader)}>
                  <Typography variant="captionMd" color="weak">
                    {t('audio.incomingInputLevel')}
                  </Typography>
                  <Typography variant="captionMd" color="weak">
                    {incomingInputPct}%
                  </Typography>
                </div>
                <Progress value={incomingInputPct} />
              </div>
            </div>

            <div>
              <div {...stylex.props(styles.modeFieldWrap)}>
                <Typography variant="bodySm" color="strong" weight="medium">
                  {t('audio.incomingModeLabel')}
                </Typography>
                <SegmentedControl
                  value={settings.incomingOutputMode}
                  onValueChange={(val) =>
                    void onUpdateSettings({
                      incomingOutputMode: val as IncomingOutputMode,
                    })
                  }
                >
                  <SegmentedControl.Item value="audio" disabled={!settings.incomingEnabled}>
                    <SegmentedControl.Icon>
                      <Volume2 size={14} />
                    </SegmentedControl.Icon>
                    <SegmentedControl.Label>
                      {t('audio.incomingModeAudio')}
                    </SegmentedControl.Label>
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="text" disabled={!settings.incomingEnabled}>
                    <SegmentedControl.Icon>
                      <Subtitles size={14} />
                    </SegmentedControl.Icon>
                    <SegmentedControl.Label>
                      {t('audio.incomingModeText')}
                    </SegmentedControl.Label>
                  </SegmentedControl.Item>
                </SegmentedControl>
              </div>

              <div {...stylex.props(styles.meterBlock)}>
                <div {...stylex.props(styles.meterHeader)}>
                  <Typography variant="captionMd" color="weak">
                    {t('audio.incomingOutputLevel')}
                  </Typography>
                  <Typography variant="captionMd" color="weak">
                    {settings.incomingOutputMode === 'audio' ? `${incomingOutputPct}%` : '—'}
                  </Typography>
                </div>
                <Progress
                  value={settings.incomingOutputMode === 'audio' ? incomingOutputPct : 0}
                />
              </div>
            </div>
          </div>

          <div {...stylex.props(styles.monitorRow)}>
            <Select
              value={settings.incomingOutputDeviceId || undefined}
              onValueChange={(val) =>
                void onUpdateSettings({ incomingOutputDeviceId: val })
              }
              disabled={
                !settings.incomingEnabled ||
                (settings.incomingOutputMode === 'text' &&
                  (isSystemAudioMode || !settings.incomingPassthroughEnabled))
              }
            >
              <Select.Label>{t('audio.incomingOutputLabel')}</Select.Label>
              <Select.Trigger placeholder={t('audio.incomingOutputPlaceholder')} />
              <Select.Content>
                {outputDevices
                  .filter((d) => !d.isVirtual)
                  .map((d) => (
                    <Select.Item key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </Select.Item>
                  ))}
              </Select.Content>
            </Select>

            <Slider
              label={
                <span {...stylex.props(styles.titleGroup)}>
                  <Speaker size={14} />
                  {t('audio.incomingVolume')}
                </span>
              }
              min={0}
              max={100}
              value={[Math.round(settings.incomingVolume * 100)]}
              formatValue={(v) => `${v}%`}
              disabled={
                !settings.incomingEnabled || settings.incomingOutputMode !== 'audio'
              }
              onValueChange={([v]) =>
                void onUpdateSettings({ incomingVolume: v / 100 })
              }
            />
          </div>

          {isSystemAudioMode && (
            <div {...stylex.props(styles.passthroughBox)}>
              <div {...stylex.props(styles.passthroughHeader)}>
                <div {...stylex.props(styles.passthroughText)}>
                  <Typography variant="h6">
                    {t('audio.incomingDuckingLabel')}
                  </Typography>
                  <Typography variant="bodySm" color="weak">
                    {t('audio.incomingDuckingDesc')}
                  </Typography>
                </div>
                <Switch>
                  <Switch.Label>{t('audio.incomingDuckingToggle')}</Switch.Label>
                  <Switch.Field
                    checked={settings.incomingDuckingEnabled}
                    disabled={
                      !settings.incomingEnabled || settings.incomingOutputMode !== 'audio'
                    }
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ incomingDuckingEnabled: checked })
                    }
                  />
                </Switch>
              </div>

              {settings.incomingDuckingEnabled && (
                <Slider
                  label={
                    <span {...stylex.props(styles.titleGroup)}>
                      <Headphones size={14} />
                      {t('audio.incomingOriginalVolume')}
                    </span>
                  }
                  min={0}
                  max={100}
                  value={[Math.round(settings.incomingOriginalVolume * 100)]}
                  formatValue={(v) => `${v}%`}
                  disabled={
                    !settings.incomingEnabled || settings.incomingOutputMode !== 'audio'
                  }
                  onValueChange={([v]) =>
                    void onUpdateSettings({ incomingOriginalVolume: v / 100 })
                  }
                />
              )}
            </div>
          )}

          {!isSystemAudioMode && (
            <div {...stylex.props(styles.passthroughBox)}>
              <div {...stylex.props(styles.passthroughHeader)}>
                <div {...stylex.props(styles.passthroughText)}>
                  <Typography variant="h6">
                    {t('audio.incomingPassthroughLabel')}
                  </Typography>
                  <Typography variant="bodySm" color="weak">
                    {t('audio.incomingPassthroughDesc')}
                  </Typography>
                </div>
                <Switch>
                  <Switch.Label>{t('audio.optional')}</Switch.Label>
                  <Switch.Field
                    checked={settings.incomingPassthroughEnabled}
                    disabled={!settings.incomingEnabled}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ incomingPassthroughEnabled: checked })
                    }
                  />
                </Switch>
              </div>

              {settings.incomingPassthroughEnabled && (
                <Slider
                  label={
                    <span {...stylex.props(styles.titleGroup)}>
                      <Headphones size={14} />
                      {t('audio.incomingPassthroughVolume')}
                    </span>
                  }
                  min={0}
                  max={100}
                  value={[Math.round(settings.incomingPassthroughVolume * 100)]}
                  formatValue={(v) => `${v}%`}
                  disabled={!settings.incomingEnabled}
                  onValueChange={([v]) =>
                    void onUpdateSettings({ incomingPassthroughVolume: v / 100 })
                  }
                />
              )}
            </div>
          )}
        </Card.Content>
      </Card>

      {/* Card 3: Local Monitor for Your Own Translated Voice */}
      <Card>
        <Card.Content>
          <div {...stylex.props(styles.cardHeaderRow)}>
            <div {...stylex.props(styles.titleGroup)}>
              <Headphones size={18} />
              <Card.Heading>{t('audio.monitorTitle')}</Card.Heading>
              <Badge tone="neutral">
                <Badge.Label>{t('audio.optional')}</Badge.Label>
              </Badge>
            </div>
            <Switch>
              <Switch.Label>{t('audio.listenTranslation')}</Switch.Label>
              <Switch.Field
                checked={settings.monitorEnabled}
                onCheckedChange={(checked) =>
                  void onUpdateSettings({ monitorEnabled: checked })
                }
              />
            </Switch>
          </div>
          <Card.Description>{t('audio.monitorDesc')}</Card.Description>

          <Divider stylex={styles.dividerSpace} />

          <div {...stylex.props(styles.monitorRow)}>
            <Select
              value={settings.monitorDeviceId || undefined}
              onValueChange={(val) => void onUpdateSettings({ monitorDeviceId: val })}
              disabled={!settings.monitorEnabled}
            >
              <Select.Label>{t('audio.monitorDeviceLabel')}</Select.Label>
              <Select.Trigger placeholder={t('audio.monitorDevicePlaceholder')} />
              <Select.Content>
                {outputDevices
                  .filter((d) => !d.isVirtual)
                  .map((d) => (
                    <Select.Item key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </Select.Item>
                  ))}
              </Select.Content>
            </Select>

            <Slider
              label={
                <span {...stylex.props(styles.titleGroup)}>
                  <Speaker size={14} />
                  {t('audio.monitorVolume')}
                </span>
              }
              min={0}
              max={100}
              value={[Math.round(settings.monitorVolume * 100)]}
              formatValue={(v) => `${v}%`}
              disabled={!settings.monitorEnabled}
              onValueChange={([v]) =>
                void onUpdateSettings({ monitorVolume: v / 100 })
              }
            />
          </div>
        </Card.Content>
      </Card>
    </div>
  );
};
