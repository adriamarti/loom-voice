import React from 'react';
import * as stylex from '@stylexjs/stylex';
import {
  Alert,
  Badge,
  Button,
  Card,
  Divider,
  Progress,
  Select,
  Slider,
  Switch,
  Typography,
} from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import { Headphones, Info, Mic, RefreshCw, Speaker, Terminal } from 'lucide-react';
import type { AppSettings, AudioDeviceInfo, AudioLevels } from '@shared/types';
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
  codePill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.space15,
    paddingTop: spacing.space1,
    paddingBottom: spacing.space1,
    paddingLeft: spacing.space2,
    paddingRight: spacing.space2,
    borderRadius: shape.radiusSm,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
});

interface AudioDeviceSelectorProps {
  settings: AppSettings;
  inputDevices: AudioDeviceInfo[];
  outputDevices: AudioDeviceInfo[];
  hasVirtualOutput: boolean;
  levels: AudioLevels;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRefreshDevices: () => Promise<void>;
}

export const AudioDeviceSelector: React.FC<AudioDeviceSelectorProps> = ({
  settings,
  inputDevices,
  outputDevices,
  hasVirtualOutput,
  levels,
  onUpdateSettings,
  onRefreshDevices,
}) => {
  const { t } = useI18n();
  const inputPct = Math.min(100, Math.round(levels.inputRms * 260));
  const outputPct = Math.min(100, Math.round(levels.outputRms * 260));

  return (
    <div {...stylex.props(styles.stack)}>
      {!hasVirtualOutput && (
        <Alert tone="information" layout="horizontal">
          <Alert.Icon>
            <Info size={18} />
          </Alert.Icon>
          <Alert.Content>
            <Alert.Heading>{t('alert.noVirtual.title')}</Alert.Heading>
            <Alert.Description>
              {t('alert.noVirtual.desc')}{' '}
              <span {...stylex.props(styles.codePill)}>
                <Terminal size={12} />
                <Typography variant="captionMd">brew install blackhole-2ch</Typography>
              </span>
            </Alert.Description>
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
              <Button
                variant="tertiary"
                size="small"
                onClick={() =>
                  void window.loomVoice.openExternal('https://existential.audio/blackhole/')
                }
              >
                <Button.Label>{t('alert.noVirtual.website')}</Button.Label>
              </Button>
            </Alert.Actions>
          </Alert.Content>
        </Alert>
      )}

      <Card>
        <Card.Content>
          <div {...stylex.props(styles.cardHeaderRow)}>
            <div {...stylex.props(styles.titleGroup)}>
              <Mic size={18} />
              <Card.Heading>{t('audio.routingTitle')}</Card.Heading>
            </div>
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
                      {d.isRecommendedVirtual
                        ? /virtual/i.test(d.label)
                          ? `★ ${d.label}`
                          : `★ ${d.label} (Virtual)`
                        : d.label}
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
