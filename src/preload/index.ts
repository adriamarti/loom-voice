import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '@shared/ipcChannels';
import type {
  AppSettings,
  AudioMode,
  AudioOutputChunk,
  MicPermissionStatus,
  RuntimeState,
  TranscriptEntry,
} from '@shared/types';

const loomVoiceApi = {
  // Settings
  getSettings: (): Promise<AppSettings> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  onSettingsChanged: (cb: (settings: AppSettings) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, settings: AppSettings) => cb(settings);
    ipcRenderer.on(IPC_CHANNELS.SETTINGS_CHANGED, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.SETTINGS_CHANGED, listener);
  },

  // Credentials (macOS Keychain)
  hasApiKey: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.CREDENTIAL_HAS_KEY),
  setApiKey: (apiKey: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.CREDENTIAL_SET_KEY, apiKey),
  clearApiKey: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.CREDENTIAL_CLEAR_KEY),

  // macOS Microphone Permissions
  checkMicPermission: (): Promise<MicPermissionStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.MIC_PERMISSION_CHECK),
  requestMicPermission: (): Promise<MicPermissionStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.MIC_PERMISSION_REQUEST),

  // Session Control
  connectSession: (): Promise<RuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_CONNECT),
  disconnectSession: (): Promise<RuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_DISCONNECT),
  resetContext: (): Promise<RuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_RESET_CONTEXT),
  setMode: (mode: AudioMode): Promise<RuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_SET_MODE, mode),
  startPushToTalk: (): void => {
    ipcRenderer.send(IPC_CHANNELS.SESSION_PTT_START);
  },
  endPushToTalk: (): void => {
    ipcRenderer.send(IPC_CHANNELS.SESSION_PTT_END);
  },

  // Audio Streaming (Binary IPC)
  sendAudioChunk: (pcm16k: Uint8Array): void => {
    ipcRenderer.send(IPC_CHANNELS.AUDIO_INPUT_CHUNK, pcm16k);
  },
  onAudioOutput: (cb: (chunk: AudioOutputChunk) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: AudioOutputChunk
    ) => {
      const pcm =
        payload.pcm instanceof Uint8Array
          ? payload.pcm
          : new Uint8Array(payload.pcm);
      cb({
        pcm,
        sampleRate: payload.sampleRate || 24000,
      });
    };
    ipcRenderer.on(IPC_CHANNELS.AUDIO_OUTPUT_CHUNK, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.AUDIO_OUTPUT_CHUNK, listener);
  },
  sendIncomingAudioChunk: (pcm16k: Uint8Array): void => {
    ipcRenderer.send(IPC_CHANNELS.INCOMING_AUDIO_INPUT_CHUNK, pcm16k);
  },
  onIncomingAudioOutput: (cb: (chunk: AudioOutputChunk) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: AudioOutputChunk
    ) => {
      const pcm =
        payload.pcm instanceof Uint8Array
          ? payload.pcm
          : new Uint8Array(payload.pcm);
      cb({
        pcm,
        sampleRate: payload.sampleRate || 24000,
      });
    };
    ipcRenderer.on(IPC_CHANNELS.INCOMING_AUDIO_OUTPUT_CHUNK, listener);
    return () =>
      ipcRenderer.removeListener(IPC_CHANNELS.INCOMING_AUDIO_OUTPUT_CHUNK, listener);
  },

  startSystemAudioTap: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.INCOMING_TAP_START),
  stopSystemAudioTap: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.INCOMING_TAP_STOP),
  onSystemAudioTapLevel: (cb: (rms: number) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, rms: number) => cb(rms);
    ipcRenderer.on(IPC_CHANNELS.INCOMING_TAP_LEVEL, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.INCOMING_TAP_LEVEL, listener);
  },

  // Runtime State & Transcripts
  getState: (): Promise<RuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.STATE_GET),
  onStateChanged: (cb: (state: RuntimeState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: RuntimeState) => cb(state);
    ipcRenderer.on(IPC_CHANNELS.STATE_CHANGED, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.STATE_CHANGED, listener);
  },

  getTranscriptHistory: (): Promise<TranscriptEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_HISTORY_GET),
  clearTranscriptHistory: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.TRANSCRIPT_CLEAR),
  onTranscript: (cb: (entry: TranscriptEntry) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, entry: TranscriptEntry) => cb(entry);
    ipcRenderer.on(IPC_CHANNELS.TRANSCRIPT_EVENT, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.TRANSCRIPT_EVENT, listener);
  },

  // Floating Overlay
  toggleOverlay: (): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_TOGGLE),
  setOverlayVisible: (visible: boolean): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_SET_VISIBLE, visible),

  // System
  openExternal: (url: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL, url),
  openAudioCaptureSettings: (): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_OPEN_AUDIO_CAPTURE_SETTINGS),
};

export type LoomVoiceApi = typeof loomVoiceApi;

contextBridge.exposeInMainWorld('loomVoice', loomVoiceApi);
