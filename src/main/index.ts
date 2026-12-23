import { BrowserWindow, app, session } from 'electron';
import { resolveUiLocale } from '@shared/i18n';
import { IPC_CHANNELS } from '@shared/ipcChannels';
import type { AppSettings, AudioOutputChunk, RuntimeState, TranscriptEntry } from '@shared/types';
import { SystemAudioTapManager } from './audio/systemAudioTap';
import { getMacMicPermissionStatus, registerIpcHandlers } from './ipc/registerIpc';
import { createTranslationProvider } from './providers/providerFactory';
import { SessionManager } from './sessionManager';
import { GlobalShortcutManager } from './shortcuts';
import { LocalKeychainCredentialProvider } from './storage/credentialProvider';
import { SettingsStore } from './storage/settingsStore';
import { AppTray } from './tray';
import { createMainWindow } from './windows/mainWindow';
import { createOverlayWindow } from './windows/overlayWindow';

let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let isQuitting = false;

const shortcutManager = new GlobalShortcutManager();

function broadcastToWindows(channel: string, payload: unknown): void {
  for (const win of [mainWindow, overlayWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function sendAudioToMainWindow(chunk: AudioOutputChunk): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.AUDIO_OUTPUT_CHUNK, chunk);
  }
}

function sendIncomingAudioToMainWindow(chunk: AudioOutputChunk): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.INCOMING_AUDIO_OUTPUT_CHUNK, chunk);
  }
}

app.whenReady().then(() => {
  // Grant media permissions cleanly for our local renderer windows
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return permission === 'media';
  });
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true);
      return;
    }
    callback(false);
  });

  const settingsStore = new SettingsStore();
  const credentialProvider = new LocalKeychainCredentialProvider();
  const outboundProvider = createTranslationProvider('gemini-live', credentialProvider);
  const inboundProvider = createTranslationProvider('gemini-live', credentialProvider);

  let appTray: AppTray | null = null;

  const sessionManager = new SessionManager(
    outboundProvider,
    {
      onStateChanged: (state: RuntimeState) => {
        broadcastToWindows(IPC_CHANNELS.STATE_CHANGED, state);
        appTray?.update(state);
      },
      onAudioOutput: (chunk: AudioOutputChunk) => {
        sendAudioToMainWindow(chunk);
      },
      onIncomingAudioOutput: (chunk: AudioOutputChunk) => {
        sendIncomingAudioToMainWindow(chunk);
      },
      onTranscript: (entry: TranscriptEntry) => {
        broadcastToWindows(IPC_CHANNELS.TRANSCRIPT_EVENT, entry);
      },
    },
    inboundProvider
  );

  sessionManager.setHasApiKey(credentialProvider.hasCredential());
  sessionManager.setMicPermission(getMacMicPermissionStatus());

  const systemAudioTap = new SystemAudioTapManager({
    onPcmChunk: (pcm16k) => {
      sessionManager.handleIncomingAudioChunk(pcm16k);
    },
    onLevel: (rms) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.INCOMING_TAP_LEVEL, rms);
      }
    },
    onStateChange: (active, error) => {
      sessionManager.setSystemAudioTapState(active, error);
    },
  });
  sessionManager.setSystemAudioTapSupported(systemAudioTap.isSupported());

  const syncSystemAudioTap = (settings: AppSettings, forceActive?: boolean): boolean => {
    const shouldUseTap =
      settings.incomingEnabled &&
      settings.incomingCaptureSource === 'system_audio' &&
      systemAudioTap.isSupported();

    if (!shouldUseTap) {
      if (systemAudioTap.isActive) {
        systemAudioTap.stop();
      }
      return false;
    }

    const st = sessionManager.getState();
    const sessionActive =
      st.status === 'connected' ||
      st.status === 'connecting' ||
      st.status === 'reconnecting';

    if (forceActive || sessionActive) {
      return systemAudioTap.start();
    }
    return systemAudioTap.isActive;
  };

  const setOverlayVisibility = (explicitVisible?: boolean): boolean => {
    if (!overlayWindow || overlayWindow.isDestroyed()) {
      overlayWindow = createOverlayWindow();
      overlayWindow.on('close', (e) => {
        if (!isQuitting) {
          e.preventDefault();
          overlayWindow?.hide();
          sessionManager.setOverlayVisible(false);
          settingsStore.update({ overlayVisible: false });
        }
      });
    }

    const currentlyVisible = overlayWindow.isVisible();
    const nextVisible = explicitVisible !== undefined ? explicitVisible : !currentlyVisible;

    if (nextVisible) {
      overlayWindow.showInactive();
    } else {
      overlayWindow.hide();
    }

    sessionManager.setOverlayVisible(nextVisible);
    settingsStore.update({ overlayVisible: nextVisible });
    return nextVisible;
  };

  const applyShortcuts = (settings: AppSettings): void => {
    shortcutManager.register(settings.shortcuts, {
      onToggleBypass: () => {
        sessionManager.toggleBypass();
      },
      onToggleMute: () => {
        sessionManager.toggleMute();
      },
      onToggleOverlay: () => {
        setOverlayVisibility();
      },
    });
  };

  registerIpcHandlers({
    settingsStore,
    credentialProvider,
    sessionManager,
    onSettingsUpdated: (updated) => {
      applyShortcuts(updated);
      sessionManager.scheduleReconfigure(updated);
      syncSystemAudioTap(updated);
      appTray?.setLocale(resolveUiLocale(updated.uiLanguage, app.getLocale()));
      broadcastToWindows(IPC_CHANNELS.SETTINGS_CHANGED, updated);
    },
    onToggleOverlay: setOverlayVisibility,
    onStartSystemAudioTap: () => syncSystemAudioTap(settingsStore.get(), true),
    onStopSystemAudioTap: () => {
      systemAudioTap.stop();
    },
  });

  mainWindow = createMainWindow();
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  overlayWindow = createOverlayWindow();
  overlayWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      overlayWindow?.hide();
      sessionManager.setOverlayVisible(false);
      settingsStore.update({ overlayVisible: false });
    }
  });

  const initialSettings = settingsStore.get();
  if (initialSettings.overlayVisible) {
    overlayWindow.once('ready-to-show', () => {
      overlayWindow?.showInactive();
      sessionManager.setOverlayVisible(true);
    });
  }

  applyShortcuts(initialSettings);

  appTray = new AppTray({
    onShowMain: () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        mainWindow = createMainWindow();
      }
      mainWindow.show();
      mainWindow.focus();
    },
    onToggleOverlay: () => {
      setOverlayVisibility();
    },
    onSetMode: (mode) => {
      sessionManager.setMode(mode);
    },
    onToggleConnect: () => {
      const st = sessionManager.getState();
      if (st.status === 'connected' || st.status === 'reconnecting' || st.status === 'connecting') {
        void sessionManager.disconnect();
      } else {
        void sessionManager.connect(settingsStore.get());
      }
    },
    onQuit: () => {
      isQuitting = true;
      app.quit();
    },
  });
  appTray.init(
    sessionManager.getState(),
    resolveUiLocale(initialSettings.uiLanguage, app.getLocale())
  );

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createMainWindow();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    shortcutManager.unregisterAll();
    systemAudioTap.stop();
    void sessionManager.disconnect();
    appTray?.destroy();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
