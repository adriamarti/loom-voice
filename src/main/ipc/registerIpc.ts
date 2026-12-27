import { ipcMain, shell, systemPreferences } from 'electron';
import { existsSync } from 'fs';
import { IPC_CHANNELS } from '@shared/ipcChannels';
import type {
  AppSettings,
  AudioMode,
  CapturableAppInfo,
  MicPermissionStatus,
  PdfExportResult,
  SavedConversation,
  VirtualDriverStatus,
} from '@shared/types';
import type { SessionManager } from '../sessionManager';
import type { CredentialProvider } from '../storage/credentialProvider';
import type { SettingsStore } from '../storage/settingsStore';

export interface IpcContext {
  settingsStore: SettingsStore;
  credentialProvider: CredentialProvider;
  sessionManager: SessionManager;
  onSettingsUpdated: (settings: AppSettings) => void;
  onToggleOverlay: (explicitVisible?: boolean) => boolean;
  onStartSystemAudioTap: () => boolean;
  onStopSystemAudioTap: () => void;
  onListCapturableApps: () => Promise<CapturableAppInfo[]>;
  onGetDriverStatus: () => VirtualDriverStatus;
  onInstallDriver: () => Promise<VirtualDriverStatus>;
  onUninstallDriver: () => Promise<VirtualDriverStatus>;
  onListConversations: () => SavedConversation[];
  onDeleteConversation: (id: string) => SavedConversation[];
  onClearConversations: () => SavedConversation[];
  onExportConversationPdf: (id: string) => Promise<PdfExportResult>;
  onExportCurrentConversationPdf: () => Promise<PdfExportResult>;
}

export function getMacMicPermissionStatus(): MicPermissionStatus {
  if (process.platform !== 'darwin') return 'granted';
  const status = systemPreferences.getMediaAccessStatus('microphone');
  switch (status) {
    case 'granted':
    case 'denied':
    case 'not-determined':
    case 'restricted':
      return status;
    default:
      return 'unknown';
  }
}

export function registerIpcHandlers(ctx: IpcContext): void {
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => ctx.settingsStore.get());

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_UPDATE,
    (_event, patch: Partial<AppSettings>) => {
      const updated = ctx.settingsStore.update(patch);
      ctx.onSettingsUpdated(updated);
      return updated;
    }
  );

  ipcMain.handle(IPC_CHANNELS.CREDENTIAL_HAS_KEY, () =>
    ctx.credentialProvider.hasCredential()
  );

  ipcMain.handle(IPC_CHANNELS.CREDENTIAL_SET_KEY, (_event, apiKey: string) => {
    ctx.credentialProvider.setApiKey(apiKey);
    const hasKey = ctx.credentialProvider.hasCredential();
    ctx.sessionManager.setHasApiKey(hasKey);
    return hasKey;
  });

  ipcMain.handle(IPC_CHANNELS.CREDENTIAL_CLEAR_KEY, () => {
    ctx.credentialProvider.clearCredential();
    const hasKey = ctx.credentialProvider.hasCredential();
    ctx.sessionManager.setHasApiKey(hasKey);
    return hasKey;
  });

  ipcMain.handle(IPC_CHANNELS.MIC_PERMISSION_CHECK, () => {
    const status = getMacMicPermissionStatus();
    ctx.sessionManager.setMicPermission(status);
    return status;
  });

  ipcMain.handle(IPC_CHANNELS.MIC_PERMISSION_REQUEST, async () => {
    if (process.platform === 'darwin') {
      await systemPreferences.askForMediaAccess('microphone');
    }
    const status = getMacMicPermissionStatus();
    ctx.sessionManager.setMicPermission(status);
    return status;
  });

  ipcMain.handle(IPC_CHANNELS.SESSION_CONNECT, async () => {
    const settings = ctx.settingsStore.get();
    if (settings.incomingEnabled && settings.incomingCaptureSource === 'system_audio') {
      ctx.onStartSystemAudioTap();
    }
    await ctx.sessionManager.connect(settings);
    return ctx.sessionManager.getState();
  });

  ipcMain.handle(IPC_CHANNELS.SESSION_DISCONNECT, async () => {
    await ctx.sessionManager.disconnect();
    return ctx.sessionManager.getState();
  });

  ipcMain.handle(IPC_CHANNELS.SESSION_RESET_CONTEXT, async () => {
    await ctx.sessionManager.resetContext();
    return ctx.sessionManager.getState();
  });

  ipcMain.handle(IPC_CHANNELS.SESSION_SET_MODE, (_event, mode: AudioMode) => {
    ctx.sessionManager.setMode(mode);
    return ctx.sessionManager.getState();
  });

  ipcMain.on(IPC_CHANNELS.SESSION_PTT_START, () => {
    ctx.sessionManager.startPushToTalk();
  });

  ipcMain.on(IPC_CHANNELS.SESSION_PTT_END, () => {
    ctx.sessionManager.endPushToTalk();
  });

  ipcMain.on(IPC_CHANNELS.AUDIO_INPUT_CHUNK, (_event, chunk: unknown) => {
    if (chunk instanceof Uint8Array) {
      ctx.sessionManager.handleInputAudioChunk(
        new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      );
    }
  });

  ipcMain.on(IPC_CHANNELS.INCOMING_AUDIO_INPUT_CHUNK, (_event, chunk: unknown) => {
    if (chunk instanceof Uint8Array) {
      ctx.sessionManager.handleIncomingAudioChunk(
        new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      );
    }
  });

  ipcMain.handle(IPC_CHANNELS.STATE_GET, () => ctx.sessionManager.getState());

  ipcMain.handle(IPC_CHANNELS.TRANSCRIPT_HISTORY_GET, () =>
    ctx.sessionManager.getTranscriptHistory()
  );

  ipcMain.handle(IPC_CHANNELS.TRANSCRIPT_CLEAR, () => {
    ctx.sessionManager.clearTranscriptHistory();
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.CONVERSATIONS_LIST, () => ctx.onListConversations());

  ipcMain.handle(IPC_CHANNELS.CONVERSATIONS_DELETE, (_event, id: string) =>
    ctx.onDeleteConversation(id)
  );

  ipcMain.handle(IPC_CHANNELS.CONVERSATIONS_CLEAR, () => ctx.onClearConversations());

  ipcMain.handle(IPC_CHANNELS.CONVERSATIONS_EXPORT_PDF, (_event, id: string) =>
    ctx.onExportConversationPdf(id)
  );

  ipcMain.handle(IPC_CHANNELS.CONVERSATIONS_EXPORT_CURRENT_PDF, () =>
    ctx.onExportCurrentConversationPdf()
  );

  ipcMain.handle(IPC_CHANNELS.OVERLAY_TOGGLE, () => ctx.onToggleOverlay());

  ipcMain.handle(IPC_CHANNELS.OVERLAY_SET_VISIBLE, (_event, visible: boolean) =>
    ctx.onToggleOverlay(visible)
  );

  ipcMain.handle(IPC_CHANNELS.INCOMING_TAP_START, () => ctx.onStartSystemAudioTap());

  ipcMain.handle(IPC_CHANNELS.INCOMING_TAP_STOP, () => {
    ctx.onStopSystemAudioTap();
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.INCOMING_TAP_LIST_APPS, () =>
    ctx.onListCapturableApps()
  );

  ipcMain.handle(IPC_CHANNELS.DRIVER_STATUS_GET, () => ctx.onGetDriverStatus());

  ipcMain.handle(IPC_CHANNELS.DRIVER_INSTALL, () => ctx.onInstallDriver());

  ipcMain.handle(IPC_CHANNELS.DRIVER_UNINSTALL, () => ctx.onUninstallDriver());

  ipcMain.handle(IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL, async (_event, url: string) => {
    if (/^https?:\/\//i.test(url)) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_OPEN_AUDIO_CAPTURE_SETTINGS, async () => {
    if (process.platform === 'darwin') {
      await shell.openExternal(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
      );
    }
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_OPEN_PATH, async (_event, filePath: string) => {
    if (typeof filePath === 'string' && /\.pdf$/i.test(filePath) && existsSync(filePath)) {
      await shell.openPath(filePath);
    }
  });
}
