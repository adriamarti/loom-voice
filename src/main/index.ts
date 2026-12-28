import { BrowserWindow, app, session } from 'electron';
import { resolveUiLocale, translate } from '@shared/i18n';
import { IPC_CHANNELS } from '@shared/ipcChannels';
import type {
  AppSettings,
  AudioOutputChunk,
  RuntimeState,
  SavedConversation,
  TranscriptEntry,
} from '@shared/types';
import { SystemAudioTapManager } from './audio/systemAudioTap';
import { VirtualDriverManager } from './audio/virtualDriverManager';
import { exportConversationToPdf } from './export/conversationPdfExporter';
import { getMacMicPermissionStatus, registerIpcHandlers } from './ipc/registerIpc';
import { createTranslationProvider } from './providers/providerFactory';
import { SessionManager } from './sessionManager';
import { GlobalShortcutManager } from './shortcuts';
import { ConversationHistoryStore } from './storage/conversationHistoryStore';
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
  if (process.platform === 'darwin') {
    app.setActivationPolicy('regular');
    void app.dock?.show();
  }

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
  const conversationHistoryStore = new ConversationHistoryStore();
  const credentialProvider = new LocalKeychainCredentialProvider();
  const outboundProvider = createTranslationProvider('gemini-live', credentialProvider);
  const inboundProvider = createTranslationProvider('gemini-live', credentialProvider);

  let appTray: AppTray | null = null;
  let systemAudioTap: SystemAudioTapManager | null = null;
  let lastSessionActive = false;
  let syncSystemAudioTapFn: ((settings: AppSettings, forceActive?: boolean) => boolean) | null =
    null;

  const resolveIncomingSourceLabel = (settings: AppSettings): string => {
    if (!settings.incomingEnabled) return '';
    const locale = resolveUiLocale(settings.uiLanguage, app.getLocale());
    if (settings.incomingCaptureSource === 'system_audio') {
      if (settings.incomingTargetAppBundleId) {
        return (
          systemAudioTap?.resolveTargetAppLabel(settings.incomingTargetAppBundleId) ??
          settings.incomingTargetAppBundleId
        );
      }
      return translate(locale, 'incoming.targetAppAll');
    }
    return translate(locale, 'audio.incomingSourceDevice');
  };

  const sessionManager = new SessionManager(
    outboundProvider,
    {
      onStateChanged: (state: RuntimeState) => {
        broadcastToWindows(IPC_CHANNELS.STATE_CHANGED, state);
        appTray?.update(state);
        const nowActive =
          state.status === 'connected' ||
          state.status === 'connecting' ||
          state.status === 'reconnecting';
        if (nowActive !== lastSessionActive) {
          lastSessionActive = nowActive;
          syncSystemAudioTapFn?.(settingsStore.get());
        }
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
      onConversationEnded: (conversation: SavedConversation) => {
        const updatedList = conversationHistoryStore.saveConversation(conversation);
        broadcastToWindows(IPC_CHANNELS.CONVERSATIONS_CHANGED, updatedList);
      },
      resolveIncomingSourceLabel,
    },
    inboundProvider
  );

  sessionManager.setHasApiKey(credentialProvider.hasCredential());
  sessionManager.setMicPermission(getMacMicPermissionStatus());

  systemAudioTap = new SystemAudioTapManager({
    onPcmChunk: (pcm16k) => {
      sessionManager.handleIncomingAudioChunk(pcm16k);
      if (
        systemAudioTap?.isMutingSource &&
        mainWindow &&
        !mainWindow.isDestroyed()
      ) {
        mainWindow.webContents.send(IPC_CHANNELS.INCOMING_TAP_ORIGINAL_CHUNK, pcm16k);
      }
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

  const activeTap = systemAudioTap;

  const virtualDriverManager = new VirtualDriverManager((status) => {
    sessionManager.setVirtualDriverStatus(status);
  });
  sessionManager.setVirtualDriverStatus(virtualDriverManager.getStatus());

  const syncSystemAudioTap = (settings: AppSettings, forceActive?: boolean): boolean => {
    const shouldUseTap =
      settings.incomingEnabled &&
      settings.incomingCaptureSource === 'system_audio' &&
      activeTap.isSupported();

    if (!shouldUseTap) {
      if (activeTap.isActive) {
        activeTap.stop();
      }
      return false;
    }

    const st = sessionManager.getState();
    const sessionActive =
      st.status === 'connected' ||
      st.status === 'connecting' ||
      st.status === 'reconnecting';

    const shouldMuteSource =
      sessionActive &&
      settings.incomingOutputMode === 'audio' &&
      settings.incomingDuckingEnabled;

    if (forceActive || sessionActive || activeTap.isActive) {
      return activeTap.start(settings.incomingTargetAppBundleId, shouldMuteSource);
    }
    return activeTap.isActive;
  };
  syncSystemAudioTapFn = syncSystemAudioTap;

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
      activeTap.stop();
    },
    onListCapturableApps: () => activeTap.listCapturableApps(),
    onGetDriverStatus: () => {
      const status = virtualDriverManager.getStatus();
      sessionManager.setVirtualDriverStatus(status);
      return status;
    },
    onInstallDriver: () => virtualDriverManager.install(),
    onUninstallDriver: () => virtualDriverManager.uninstall(),
    onListConversations: () => conversationHistoryStore.list(),
    onDeleteConversation: (id) => {
      const updatedList = conversationHistoryStore.deleteConversation(id);
      broadcastToWindows(IPC_CHANNELS.CONVERSATIONS_CHANGED, updatedList);
      return updatedList;
    },
    onClearConversations: () => {
      const updatedList = conversationHistoryStore.clear();
      broadcastToWindows(IPC_CHANNELS.CONVERSATIONS_CHANGED, updatedList);
      return updatedList;
    },
    onExportConversationPdf: async (id) => {
      const conversation = conversationHistoryStore.getById(id);
      if (!conversation) {
        return { saved: false, error: 'Conversation not found.' };
      }
      const locale = resolveUiLocale(settingsStore.get().uiLanguage, app.getLocale());
      return exportConversationToPdf(conversation, locale, mainWindow);
    },
    onExportCurrentConversationPdf: async () => {
      const currentSettings = settingsStore.get();
      const snapshot = sessionManager.buildCurrentConversationSnapshot(
        currentSettings,
        resolveIncomingSourceLabel(currentSettings)
      );
      if (!snapshot) {
        return { saved: false, error: 'No transcripts to export.' };
      }
      const locale = resolveUiLocale(currentSettings.uiLanguage, app.getLocale());
      return exportConversationToPdf(snapshot, locale, mainWindow);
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
    activeTap.stop();
    sessionManager.finalizeCurrentConversation();
    void sessionManager.disconnect();
    appTray?.destroy();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
