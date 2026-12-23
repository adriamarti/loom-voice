import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import {
  Alert,
  Badge,
  BadgeDot,
  Button,
  Divider,
  IconButton,
  Progress,
  SegmentedControl,
  Switch,
  Tabs,
  Tooltip,
  Typography,
} from '@floogic/ui';
import { borders } from '@floogic/ui/tokens/borders.stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { elevation } from '@floogic/ui/tokens/elevation.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { spacing } from '@floogic/ui/tokens/spacing.stylex';
import {
  Activity,
  AlertCircle,
  ArrowLeftRight,
  BookOpen,
  Languages,
  Mic,
  MicOff,
  PhoneForwarded,
  PhoneIncoming,
  PictureInPicture2,
  Power,
  RotateCcw,
  Settings2,
  Sparkles,
  Subtitles,
  Volume2,
} from 'lucide-react';
import type {
  AppSettings as AppSettingsModel,
  AudioMode,
  IncomingOutputMode,
} from '@shared/types';
import { AudioEngine } from '../audio/AudioEngine';
import { enumerateAudioDevices } from '../audio/DeviceManager';
import { AppSettings } from '../components/AppSettings';
import { AudioDeviceSelector } from '../components/AudioDeviceSelector';
import { GeminiSettings } from '../components/GeminiSettings';
import { GlossaryEditor } from '../components/GlossaryEditor';
import { LoomVoiceLogo } from '../components/LoomVoiceLogo';
import { TranscriptFeed } from '../components/TranscriptFeed';
import { useI18n } from '../i18n/useI18n';
import { useAppStore } from '../store/useAppStore';

const styles = stylex.create({
  shell: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    backgroundColor: colors.backgroundSunken,
    color: colors.textStrong,
  },
  staticChrome: {
    flexShrink: 0,
    backgroundColor: colors.backgroundOverlay,
    boxShadow: elevation.elev2,
    zIndex: 10,
  },
  staticChromeLive: {
    boxShadow: elevation.elev3,
  },
  titlebar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: '56px',
    flexShrink: 0,
    paddingTop: spacing.space0,
    paddingBottom: spacing.space0,
    paddingLeft: '84px',
    paddingRight: spacing.space4,
    borderBottomWidth: borders.hairline,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.strokeWeak,
  },
  brandGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
  },
  brandTitle: {
    lineHeight: '1',
    letterSpacing: '-0.025em',
  },
  headerActions: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
  },
  headerButton: {
    height: spacing.space9,
    minHeight: spacing.space9,
    paddingTop: spacing.space0,
    paddingBottom: spacing.space0,
  },
  controlButton: {
    height: spacing.space10,
    minHeight: spacing.space10,
    paddingTop: spacing.space0,
    paddingBottom: spacing.space0,
  },
  dockSection: {
    paddingTop: spacing.space3,
    paddingBottom: spacing.space3,
    paddingLeft: spacing.space4,
    paddingRight: spacing.space4,
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space3,
  },
  tabsBarWrap: {
    paddingLeft: spacing.space4,
    paddingRight: spacing.space4,
  },
  tabsRoot: {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    minHeight: 0,
  },
  content: {
    flex: 1,
    overflowY: 'auto',
    width: '100%',
    backgroundColor: colors.backgroundSunken,
  },
  contentInner: {
    padding: spacing.space4,
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.space4,
    width: '100%',
  },
  controlBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.space3,
  },
  controlLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space3,
    flexWrap: 'wrap',
  },
  controlRight: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space3,
  },
  telemetryRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space4,
    paddingTop: spacing.space2,
    paddingBottom: spacing.space2,
    paddingLeft: spacing.space3,
    paddingRight: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  telemetryItems: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space3,
    flexWrap: 'wrap',
  },
  telemetryStat: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.space15,
  },
  miniMeterWrap: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space2,
    minWidth: '160px',
    paddingTop: spacing.space15,
    paddingBottom: spacing.space15,
    paddingLeft: spacing.space2,
    paddingRight: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  miniMeterBar: {
    flex: 1,
  },
  incomingRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.space3,
    paddingTop: spacing.space2,
    paddingBottom: spacing.space2,
    paddingLeft: spacing.space3,
    paddingRight: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.backgroundSunken,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeWeak,
  },
  incomingRowActive: {
    borderColor: colors.strokeInformationWeak,
    backgroundColor: colors.fillInformationWeak,
  },
  incomingLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space3,
    flexWrap: 'wrap',
  },
  incomingTitleGroup: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: spacing.space2,
  },
  incomingRight: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.space3,
    flexWrap: 'wrap',
  },
  incomingMeterLabel: {
    color: colors.textInformation,
  },
  pttRow: {
    padding: spacing.space3,
    borderRadius: shape.radiusMd,
    backgroundColor: colors.fillBrandWeak,
    borderWidth: borders.hairline,
    borderStyle: 'solid',
    borderColor: colors.strokeBrandWeak,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.space3,
  },
  panelReset: {
    paddingTop: spacing.space0,
  },
  alertIcon: {
    height: '29px',
    marginTop: 0,
  },
});

function formatDuration(startedAt: number | null, nowMs: number): string {
  if (!startedAt) return '00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const sec = String(totalSec % 60).padStart(2, '0');
  return `${min}:${sec}`;
}

export const DashboardView: React.FC = () => {
  const {
    settings,
    runtime,
    transcripts,
    inputDevices,
    outputDevices,
    hasVirtualOutput,
    audioEngineRunning,
    audioError,
    levels,
    setSettings,
    setRuntime,
    setTranscripts,
    upsertTranscript,
    clearTranscripts,
    setDevices,
    setAudioEngineRunning,
    setAudioError,
    setLevels,
  } = useAppStore();

  const { t, langLabel } = useI18n();
  const [activeTab, setActiveTab] = useState('live');
  const [nowMs, setNowMs] = useState(Date.now());
  const engineRef = useRef<AudioEngine | null>(null);

  const ensureEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = new AudioEngine({
        onPcmInputChunk: (pcm16k) => {
          window.loomVoice.sendAudioChunk(pcm16k);
        },
        onIncomingPcmInputChunk: (pcm16k) => {
          window.loomVoice.sendIncomingAudioChunk(pcm16k);
        },
        onLevels: (nextLevels) => {
          setLevels(nextLevels);
        },
        onError: (msg) => {
          setAudioError(msg);
        },
      });
    }
    return engineRef.current;
  }, [setLevels, setAudioError]);

  const refreshDevices = useCallback(async () => {
    const micPerm = await window.loomVoice.checkMicPermission();
    if (micPerm === 'not-determined') {
      await window.loomVoice.requestMicPermission();
    }

    const enumerated = await enumerateAudioDevices(true);
    setDevices(enumerated.inputs, enumerated.outputs, enumerated.hasVirtualOutput);

    const currentSettings = useAppStore.getState().settings;
    const patch: Partial<AppSettingsModel> = {};
    if (
      (!currentSettings.inputDeviceId ||
        !enumerated.inputs.some((d) => d.deviceId === currentSettings.inputDeviceId)) &&
      enumerated.inputs.length > 0
    ) {
      const preferredMic =
        enumerated.inputs.find((d) => d.deviceId !== 'default' && !d.isVirtual) ??
        enumerated.inputs[0];
      patch.inputDeviceId = preferredMic.deviceId;
    }
    if (
      (!currentSettings.outputDeviceId ||
        !enumerated.outputs.some((d) => d.deviceId === currentSettings.outputDeviceId)) &&
      enumerated.recommendedVirtualOutput
    ) {
      patch.outputDeviceId = enumerated.recommendedVirtualOutput.deviceId;
    }
    if (
      (!currentSettings.incomingInputDeviceId ||
        !enumerated.inputs.some(
          (d) => d.deviceId === currentSettings.incomingInputDeviceId
        )) &&
      enumerated.recommendedVirtualInput
    ) {
      patch.incomingInputDeviceId = enumerated.recommendedVirtualInput.deviceId;
    }
    if (Object.keys(patch).length > 0) {
      const updated = await window.loomVoice.updateSettings(patch);
      setSettings(updated);
    }
  }, [setDevices, setSettings]);

  // Initial hydration + IPC listeners
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      const [loadedSettings, loadedRuntime, history] = await Promise.all([
        window.loomVoice.getSettings(),
        window.loomVoice.getState(),
        window.loomVoice.getTranscriptHistory(),
      ]);
      if (!mounted) return;
      setSettings(loadedSettings);
      setRuntime(loadedRuntime);
      setTranscripts(history);
      await window.loomVoice.checkMicPermission();
      await refreshDevices();
    };
    void init();

    const unsubState = window.loomVoice.onStateChanged((nextRuntime) => {
      setRuntime(nextRuntime);
      const engine = engineRef.current;
      if (engine) {
        const curSettings = useAppStore.getState().settings;
        engine.setSessionConnected(nextRuntime.status === 'connected');
        engine.setIncomingSessionConnected(nextRuntime.incomingStatus === 'connected');
        if (nextRuntime.status === 'reconnecting') {
          engine.clearPlaybackBuffer();
        }
        if (nextRuntime.incomingStatus === 'reconnecting') {
          engine.clearIncomingPlaybackBuffer();
        }
        engine.setMode(
          nextRuntime.mode,
          curSettings.monitorEnabled,
          curSettings.monitorVolume
        );
        engine.setVadState(curSettings.vadMode, nextRuntime.pttActive);
      }
    });

    const unsubTranscript = window.loomVoice.onTranscript((entry) => {
      upsertTranscript(entry);
    });

    const unsubAudio = window.loomVoice.onAudioOutput((chunk) => {
      engineRef.current?.enqueuePcm(chunk.pcm, chunk.sampleRate);
    });

    const unsubIncomingAudio = window.loomVoice.onIncomingAudioOutput((chunk) => {
      engineRef.current?.enqueueIncomingPcm(chunk.pcm, chunk.sampleRate);
    });

    const unsubTapLevel = window.loomVoice.onSystemAudioTapLevel((rms) => {
      setLevels({ incomingInputRms: rms });
    });

    const unsubSettings = window.loomVoice.onSettingsChanged((nextSettings) => {
      setSettings(nextSettings);
      if (engineRef.current?.isRunning) {
        void engineRef.current.updateIncoming(nextSettings);
      }
    });

    const onDeviceChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    return () => {
      mounted = false;
      unsubState();
      unsubTranscript();
      unsubAudio();
      unsubIncomingAudio();
      unsubTapLevel();
      unsubSettings();
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      void window.loomVoice.stopSystemAudioTap();
      void engineRef.current?.stop();
    };
  }, [refreshDevices, setLevels, setRuntime, setSettings, setTranscripts, upsertTranscript]);

  // Session duration ticker
  useEffect(() => {
    if (!runtime.metrics.startedAt) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [runtime.metrics.startedAt]);

  const handleUpdateSettings = async (patch: Partial<AppSettingsModel>) => {
    const updated = await window.loomVoice.updateSettings(patch);
    setSettings(updated);

    const engine = engineRef.current;
    if (engine?.isRunning) {
      if (
        patch.inputDeviceId !== undefined ||
        patch.echoCancellation !== undefined ||
        patch.noiseSuppression !== undefined ||
        patch.autoGainControl !== undefined
      ) {
        setAudioError(null);
        await engine.start(updated, runtime.mode);
        engine.setSessionConnected(runtime.status === 'connected');
        engine.setIncomingSessionConnected(runtime.incomingStatus === 'connected');
        engine.setVadState(updated.vadMode, runtime.pttActive);
      } else {
        if (patch.outputDeviceId !== undefined) {
          await engine.updateOutputDevice(updated.outputDeviceId);
        }
        if (
          patch.monitorDeviceId !== undefined ||
          patch.monitorEnabled !== undefined ||
          patch.monitorVolume !== undefined
        ) {
          await engine.updateMonitor(
            updated.monitorDeviceId,
            updated.monitorEnabled,
            updated.monitorVolume
          );
        }
        if (
          patch.incomingEnabled !== undefined ||
          patch.incomingCaptureSource !== undefined ||
          patch.incomingInputDeviceId !== undefined ||
          patch.incomingOutputMode !== undefined ||
          patch.incomingOutputDeviceId !== undefined ||
          patch.incomingVolume !== undefined ||
          patch.incomingPassthroughEnabled !== undefined ||
          patch.incomingPassthroughVolume !== undefined
        ) {
          await engine.updateIncoming(updated);
          if (
            updated.incomingEnabled &&
            updated.incomingCaptureSource === 'system_audio'
          ) {
            await window.loomVoice.startSystemAudioTap();
          } else {
            await window.loomVoice.stopSystemAudioTap();
          }
        }
        if (patch.vadMode !== undefined) {
          engine.setVadState(updated.vadMode, runtime.pttActive);
        }
      }
    }
  };

  const handleStartAudioEngine = async () => {
    setAudioError(null);
    const perm = await window.loomVoice.requestMicPermission();
    if (perm === 'denied' || perm === 'restricted') {
      setAudioError('Permiso de micrófono denegado en macOS. Habilítalo en Ajustes del Sistema.');
      return false;
    }
    await refreshDevices();
    const latestSettings = useAppStore.getState().settings;
    const latestRuntime = useAppStore.getState().runtime;
    const engine = ensureEngine();
    await engine.start(latestSettings, latestRuntime.mode);
    engine.setSessionConnected(latestRuntime.status === 'connected');
    engine.setIncomingSessionConnected(latestRuntime.incomingStatus === 'connected');
    engine.setVadState(latestSettings.vadMode, latestRuntime.pttActive);
    if (
      latestSettings.incomingEnabled &&
      latestSettings.incomingCaptureSource === 'system_audio'
    ) {
      await window.loomVoice.startSystemAudioTap();
    }
    setAudioEngineRunning(true);
    return true;
  };

  const handleStopAudioEngine = async () => {
    await window.loomVoice.stopSystemAudioTap();
    await engineRef.current?.stop();
    setAudioEngineRunning(false);
  };

  const handleToggleConnect = async () => {
    const isActive =
      runtime.status === 'connected' ||
      runtime.status === 'connecting' ||
      runtime.status === 'reconnecting';

    if (isActive) {
      await window.loomVoice.disconnectSession();
      engineRef.current?.clearPlaybackBuffer();
      engineRef.current?.clearIncomingPlaybackBuffer();
      return;
    }

    if (!runtime.hasApiKey) {
      setActiveTab('translator');
      return;
    }

    if (!audioEngineRunning) {
      const ok = await handleStartAudioEngine();
      if (!ok) return;
    }

    await window.loomVoice.connectSession();
  };

  const handleModeChange = async (mode: AudioMode) => {
    await window.loomVoice.setMode(mode);
  };

  const isSessionActive =
    runtime.status === 'connected' ||
    runtime.status === 'connecting' ||
    runtime.status === 'reconnecting';

  const statusTone =
    runtime.status === 'connected'
      ? 'success'
      : runtime.status === 'connecting' || runtime.status === 'reconnecting'
        ? 'warning'
        : runtime.status === 'error'
          ? 'error'
          : 'neutral';

  const statusLabel =
    runtime.status === 'connected'
      ? t('status.connected')
      : runtime.status === 'connecting'
        ? t('status.connecting')
        : runtime.status === 'reconnecting'
          ? t('status.reconnecting')
          : runtime.status === 'error'
            ? t('status.error')
            : t('status.idle');

  const badgeDotStatus =
    runtime.status === 'connected'
      ? 'online'
      : runtime.status === 'connecting' || runtime.status === 'reconnecting'
        ? 'away'
        : runtime.status === 'error'
          ? 'busy'
          : 'offline';

  const chromeProps = stylex.props(
    styles.staticChrome,
    isSessionActive && styles.staticChromeLive
  );
  const titlebarProps = stylex.props(styles.titlebar);
  const headerActionsProps = stylex.props(styles.headerActions);

  return (
    <Tooltip.Provider delayDuration={180}>
      <div {...stylex.props(styles.shell)}>
        <Tabs value={activeTab} onValueChange={setActiveTab} stylex={styles.tabsRoot}>
          {/* Static High-Contrast Top Chrome: Titlebar + Live Control Dock + Navigation Tabs */}
          <div
            {...chromeProps}
            className={[chromeProps.className, isSessionActive ? 'lv-live-accent-bar' : '']
              .filter(Boolean)
              .join(' ')}
          >
            <header
              {...titlebarProps}
              dir="ltr"
              className={['electron-drag', titlebarProps.className].filter(Boolean).join(' ')}
            >
              <div {...stylex.props(styles.brandGroup)}>
                <LoomVoiceLogo size={24} />
                <Typography variant="h4" stylex={styles.brandTitle}>
                  LoomVoice
                </Typography>
                <Badge tone={statusTone}>
                  <BadgeDot status={badgeDotStatus} />
                  <Badge.Label>{statusLabel}</Badge.Label>
                </Badge>
              </div>

              <div
                {...headerActionsProps}
                className={['electron-no-drag', headerActionsProps.className]
                  .filter(Boolean)
                  .join(' ')}
              >
                <Button
                  variant="secondary"
                  stylex={styles.headerButton}
                  onClick={() => void window.loomVoice.toggleOverlay()}
                >
                  <Button.Icon>
                    <PictureInPicture2 size={15} />
                  </Button.Icon>
                  <Button.Label>
                    {runtime.overlayVisible
                      ? t('header.hideOverlay')
                      : t('header.showOverlay')}
                  </Button.Label>
                </Button>

                <Button
                  variant="primary"
                  tone={isSessionActive ? 'destructive' : 'brand'}
                  className={!isSessionActive ? 'lv-connect-gradient' : undefined}
                  stylex={styles.headerButton}
                  onClick={() => void handleToggleConnect()}
                >
                  <Button.Icon>
                    {isSessionActive ? <Power size={15} /> : <Languages size={15} />}
                  </Button.Icon>
                  <Button.Label>
                    {isSessionActive ? t('header.disconnect') : t('header.connect')}
                  </Button.Label>
                </Button>
              </div>
            </header>

            <section {...stylex.props(styles.dockSection)}>
              <div {...stylex.props(styles.controlBar)}>
                <div {...stylex.props(styles.controlLeft)}>
                  <SegmentedControl
                    value={runtime.mode}
                    onValueChange={(val) => void handleModeChange(val as AudioMode)}
                  >
                    <SegmentedControl.Item value="translate">
                      <SegmentedControl.Icon>
                        <Languages size={14} />
                      </SegmentedControl.Icon>
                      <SegmentedControl.Label>{t('mode.translate')}</SegmentedControl.Label>
                    </SegmentedControl.Item>
                    <SegmentedControl.Item value="bypass">
                      <SegmentedControl.Icon>
                        <PhoneForwarded size={14} />
                      </SegmentedControl.Icon>
                      <SegmentedControl.Label>{t('mode.bypass')}</SegmentedControl.Label>
                    </SegmentedControl.Item>
                    <SegmentedControl.Item value="mute">
                      <SegmentedControl.Icon>
                        <MicOff size={14} />
                      </SegmentedControl.Icon>
                      <SegmentedControl.Label>{t('mode.mute')}</SegmentedControl.Label>
                    </SegmentedControl.Item>
                  </SegmentedControl>

                  <Button
                    variant={audioEngineRunning ? 'secondary' : 'primary'}
                    tone="neutral"
                    stylex={styles.controlButton}
                    onClick={() =>
                      void (audioEngineRunning
                        ? handleStopAudioEngine()
                        : handleStartAudioEngine())
                    }
                  >
                    <Button.Icon>
                      <Mic size={15} />
                    </Button.Icon>
                    <Button.Label>
                      {audioEngineRunning
                        ? t('control.stopLocalAudio')
                        : t('control.testLocalAudio')}
                    </Button.Label>
                  </Button>
                </div>

                <div {...stylex.props(styles.controlRight)}>
                  <div {...stylex.props(styles.miniMeterWrap)}>
                    <Typography variant="captionSm" color="strong">
                      {t('control.micMeter')}
                    </Typography>
                    <div {...stylex.props(styles.miniMeterBar)}>
                      <Progress value={Math.min(100, Math.round(levels.inputRms * 260))} />
                    </div>
                  </div>

                  {isSessionActive && (
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={() => void window.loomVoice.resetContext()}
                    >
                      <Button.Icon>
                        <RotateCcw size={14} />
                      </Button.Icon>
                      <Button.Label>{t('control.resetContext')}</Button.Label>
                    </Button>
                  )}
                </div>
              </div>

              <div
                {...stylex.props(
                  styles.incomingRow,
                  settings.incomingEnabled && styles.incomingRowActive
                )}
              >
                <div {...stylex.props(styles.incomingLeft)}>
                  <div {...stylex.props(styles.incomingTitleGroup)}>
                    <PhoneIncoming size={15} />
                    <Switch>
                      <Switch.Label>{t('incoming.label')}</Switch.Label>
                      <Switch.Field
                        checked={settings.incomingEnabled}
                        onCheckedChange={(checked) =>
                          void handleUpdateSettings({ incomingEnabled: checked })
                        }
                      />
                    </Switch>
                    {settings.incomingEnabled && isSessionActive && (
                      <BadgeDot
                        status={
                          runtime.incomingStatus === 'connected'
                            ? 'online'
                            : runtime.incomingStatus === 'connecting' ||
                                runtime.incomingStatus === 'reconnecting'
                              ? 'away'
                              : runtime.incomingStatus === 'error'
                                ? 'busy'
                                : 'offline'
                        }
                      />
                    )}
                  </div>

                  {settings.incomingEnabled && (
                    <SegmentedControl
                      value={settings.incomingOutputMode}
                      onValueChange={(val) =>
                        void handleUpdateSettings({
                          incomingOutputMode: val as IncomingOutputMode,
                        })
                      }
                    >
                      <SegmentedControl.Item value="audio">
                        <SegmentedControl.Icon>
                          <Volume2 size={14} />
                        </SegmentedControl.Icon>
                        <SegmentedControl.Label>
                          {t('incoming.modeAudio')}
                        </SegmentedControl.Label>
                      </SegmentedControl.Item>
                      <SegmentedControl.Item value="text">
                        <SegmentedControl.Icon>
                          <Subtitles size={14} />
                        </SegmentedControl.Icon>
                        <SegmentedControl.Label>
                          {t('incoming.modeText')}
                        </SegmentedControl.Label>
                      </SegmentedControl.Item>
                    </SegmentedControl>
                  )}
                </div>

                {settings.incomingEnabled && (
                  <div {...stylex.props(styles.incomingRight)}>
                    {settings.incomingCaptureSource === 'device' &&
                    !settings.incomingInputDeviceId ? (
                      <Button
                        variant="secondary"
                        size="small"
                        onClick={() => setActiveTab('audio')}
                      >
                        <Button.Label>{t('incoming.setupRequired')}</Button.Label>
                      </Button>
                    ) : (
                      <div {...stylex.props(styles.miniMeterWrap)}>
                        <Typography variant="captionSm" stylex={styles.incomingMeterLabel}>
                          {t('incoming.callMeter')}
                        </Typography>
                        <div {...stylex.props(styles.miniMeterBar)}>
                          <Progress
                            value={Math.min(
                              100,
                              Math.round(levels.incomingInputRms * 260)
                            )}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {settings.vadMode === 'push_to_talk' && (
                <div {...stylex.props(styles.pttRow)}>
                  <div>
                    <Typography variant="h6">{t('ptt.title')}</Typography>
                    <Typography variant="bodySm" color="weak">
                      {t('ptt.desc', { lang: langLabel(settings.sourceLanguage) })}
                    </Typography>
                  </div>
                  <Button
                    variant="primary"
                    tone={runtime.pttActive ? 'brand' : 'neutral'}
                    disabled={runtime.status !== 'connected' || runtime.mode !== 'translate'}
                    onMouseDown={() => window.loomVoice.startPushToTalk()}
                    onMouseUp={() => window.loomVoice.endPushToTalk()}
                    onMouseLeave={() => {
                      if (runtime.pttActive) window.loomVoice.endPushToTalk();
                    }}
                  >
                    <Button.Icon>
                      <Mic size={16} />
                    </Button.Icon>
                    <Button.Label>
                      {runtime.pttActive ? t('ptt.speaking') : t('ptt.hold')}
                    </Button.Label>
                  </Button>
                </div>
              )}

              <div {...stylex.props(styles.telemetryRow)}>
                <div {...stylex.props(styles.telemetryItems)}>
                  <span {...stylex.props(styles.telemetryStat)}>
                    <Typography variant="captionMd" color="weak">
                      {t('telemetry.pair')}
                    </Typography>
                    <Typography variant="captionMd" color="strong">
                      {langLabel(settings.sourceLanguage)}{' '}
                      {settings.incomingEnabled ? '⇄' : '→'}{' '}
                      {langLabel(settings.targetLanguage)}
                    </Typography>
                    <Tooltip>
                      <Tooltip.Trigger asChild>
                        <IconButton
                          aria-label={t('telemetry.swapLanguagesAria')}
                          size="small"
                          variant="tertiary"
                          onClick={() =>
                            void handleUpdateSettings({
                              sourceLanguage: settings.targetLanguage,
                              targetLanguage: settings.sourceLanguage,
                            })
                          }
                        >
                          <ArrowLeftRight size={13} />
                        </IconButton>
                      </Tooltip.Trigger>
                      <Tooltip.Content side="top">
                        {t('telemetry.swapLanguagesTooltip')}
                      </Tooltip.Content>
                    </Tooltip>
                  </span>
                  <Divider orientation="vertical" />
                  <span {...stylex.props(styles.telemetryStat)}>
                    <Typography variant="captionMd" color="weak">
                      {t('telemetry.model')}
                    </Typography>
                    <Typography variant="captionMd" color="strong">
                      {settings.geminiModel}
                    </Typography>
                  </span>
                  <Divider orientation="vertical" />
                  <span {...stylex.props(styles.telemetryStat)}>
                    <Typography variant="captionMd" color="weak">
                      {t('telemetry.voice')}
                    </Typography>
                    <Typography variant="captionMd" color="strong">
                      {settings.voiceName === 'auto'
                        ? t('telemetry.voiceOwn')
                        : settings.voiceName}
                    </Typography>
                  </span>
                  <Divider orientation="vertical" />
                  <span {...stylex.props(styles.telemetryStat)}>
                    <Typography variant="captionMd" color="weak">
                      {t('telemetry.duration')}
                    </Typography>
                    <Typography variant="captionMd" color="strong">
                      {formatDuration(runtime.metrics.startedAt, nowMs)}
                    </Typography>
                  </span>
                  <Divider orientation="vertical" />
                  <span {...stylex.props(styles.telemetryStat)}>
                    <Typography variant="captionMd" color="weak">
                      {t('telemetry.estCost')}
                    </Typography>
                    <Typography variant="captionMd" color="strong">
                      ${runtime.metrics.estimatedCostUsd.toFixed(4)}
                    </Typography>
                  </span>
                </div>
                {runtime.metrics.reconnectCount > 0 && (
                  <Badge tone="information">
                    <Badge.Label>
                      {t('telemetry.reconnects', { count: runtime.metrics.reconnectCount })}
                    </Badge.Label>
                  </Badge>
                )}
              </div>
            </section>

            <div {...stylex.props(styles.tabsBarWrap)}>
              <Tabs.List>
                <Tabs.Item value="live">
                  <Tabs.Icon>
                    <Activity size={14} />
                  </Tabs.Icon>
                  <Tabs.Label>{t('tabs.live')}</Tabs.Label>
                </Tabs.Item>
                <Tabs.Item value="audio">
                  <Tabs.Icon>
                    <Mic size={14} />
                  </Tabs.Icon>
                  <Tabs.Label>{t('tabs.audio')}</Tabs.Label>
                </Tabs.Item>
                <Tabs.Item value="translator">
                  <Tabs.Icon>
                    <Sparkles size={14} />
                  </Tabs.Icon>
                  <Tabs.Label>{t('tabs.translator')}</Tabs.Label>
                  {!runtime.hasApiKey && (
                    <BadgeDot
                      status="away"
                      size="small"
                      aria-label={t('gemini.noKey')}
                      title={t('alert.noApiKey.title')}
                    />
                  )}
                </Tabs.Item>
                <Tabs.Item value="glossary">
                  <Tabs.Icon>
                    <BookOpen size={14} />
                  </Tabs.Icon>
                  <Tabs.Label>
                    {t('tabs.glossary', { count: settings.glossaryTerms.length })}
                  </Tabs.Label>
                </Tabs.Item>
                <Tabs.Item value="settings">
                  <Tabs.Icon>
                    <Settings2 size={14} />
                  </Tabs.Icon>
                  <Tabs.Label>{t('tabs.appSettings')}</Tabs.Label>
                </Tabs.Item>
              </Tabs.List>
            </div>
          </div>

          {/* Recessed Scrollable Workspace Area */}
          <main {...stylex.props(styles.content)}>
            <div {...stylex.props(styles.contentInner)}>
              {runtime.micPermission === 'denied' && (
                <Alert tone="error" layout="horizontal">
                  <Alert.Icon stylex={styles.alertIcon}>
                    <AlertCircle size={18} />
                  </Alert.Icon>
                  <Alert.Content>
                    <Alert.Heading>{t('alert.micDenied.title')}</Alert.Heading>
                    <Alert.Description>{t('alert.micDenied.desc')}</Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              {(audioError ||
                runtime.systemAudioTapError ||
                (runtime.status === 'error' && runtime.statusDetail) ||
                (runtime.incomingStatus === 'error' && runtime.incomingStatusDetail)) && (
                <Alert tone="error" layout="horizontal">
                  <Alert.Icon stylex={styles.alertIcon}>
                    <AlertCircle size={18} />
                  </Alert.Icon>
                  <Alert.Content>
                    <Alert.Heading>{t('alert.error.title')}</Alert.Heading>
                    <Alert.Description>
                      {audioError ??
                        runtime.systemAudioTapError ??
                        (runtime.status === 'error' ? runtime.statusDetail : undefined) ??
                        runtime.incomingStatusDetail}
                    </Alert.Description>
                    {runtime.systemAudioTapError && (
                      <Alert.Actions>
                        <Button
                          variant="secondary"
                          size="small"
                          onClick={() => void window.loomVoice.openAudioCaptureSettings()}
                        >
                          <Button.Label>{t('audio.openPrivacySettings')}</Button.Label>
                        </Button>
                      </Alert.Actions>
                    )}
                  </Alert.Content>
                </Alert>
              )}

              <Tabs.Panel value="live" stylex={styles.panelReset}>
                <TranscriptFeed
                  transcripts={transcripts}
                  sourceLanguage={settings.sourceLanguage}
                  targetLanguage={settings.targetLanguage}
                  incomingEnabled={settings.incomingEnabled}
                  incomingOutputMode={settings.incomingOutputMode}
                  onClear={() => {
                    void window.loomVoice.clearTranscriptHistory();
                    clearTranscripts();
                  }}
                />
              </Tabs.Panel>

              <Tabs.Panel value="audio" stylex={styles.panelReset}>
                <AudioDeviceSelector
                  settings={settings}
                  inputDevices={inputDevices}
                  outputDevices={outputDevices}
                  hasVirtualOutput={hasVirtualOutput}
                  systemAudioTapSupported={runtime.systemAudioTapSupported}
                  systemAudioTapError={runtime.systemAudioTapError}
                  levels={levels}
                  onUpdateSettings={handleUpdateSettings}
                  onRefreshDevices={refreshDevices}
                />
              </Tabs.Panel>

              <Tabs.Panel value="translator" stylex={styles.panelReset}>
                <GeminiSettings
                  settings={settings}
                  hasApiKey={runtime.hasApiKey}
                  isConnected={isSessionActive}
                  onUpdateSettings={handleUpdateSettings}
                  onSaveApiKey={async (key) => {
                    const ok = await window.loomVoice.setApiKey(key);
                    const latestState = await window.loomVoice.getState();
                    setRuntime(latestState);
                    if (!ok) {
                      throw new Error('La clave no se pudo guardar correctamente.');
                    }
                  }}
                  onClearApiKey={async () => {
                    await window.loomVoice.clearApiKey();
                    const latestState = await window.loomVoice.getState();
                    setRuntime(latestState);
                  }}
                />
              </Tabs.Panel>

              <Tabs.Panel value="glossary" stylex={styles.panelReset}>
                <GlossaryEditor
                  terms={settings.glossaryTerms}
                  onSaveTerms={async (glossaryTerms) => {
                    await handleUpdateSettings({ glossaryTerms });
                  }}
                />
              </Tabs.Panel>

              <Tabs.Panel value="settings" stylex={styles.panelReset}>
                <AppSettings
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                />
              </Tabs.Panel>
            </div>
          </main>
        </Tabs>
      </div>
    </Tooltip.Provider>
  );
};
