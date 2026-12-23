import { create } from 'zustand';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type AudioDeviceInfo,
  type AudioLevels,
  type RuntimeState,
  type TranscriptEntry,
} from '@shared/types';

interface AppStoreState {
  settings: AppSettings;
  runtime: RuntimeState;
  transcripts: TranscriptEntry[];
  inputDevices: AudioDeviceInfo[];
  outputDevices: AudioDeviceInfo[];
  hasVirtualOutput: boolean;
  audioEngineRunning: boolean;
  audioError: string | null;
  levels: AudioLevels;

  setSettings: (settings: AppSettings) => void;
  setRuntime: (runtime: RuntimeState) => void;
  setTranscripts: (transcripts: TranscriptEntry[]) => void;
  upsertTranscript: (entry: TranscriptEntry) => void;
  clearTranscripts: () => void;
  setDevices: (
    inputs: AudioDeviceInfo[],
    outputs: AudioDeviceInfo[],
    hasVirtualOutput: boolean
  ) => void;
  setAudioEngineRunning: (running: boolean) => void;
  setAudioError: (error: string | null) => void;
  setLevels: (levels: Partial<AudioLevels>) => void;
}

export const useAppStore = create<AppStoreState>((set) => ({
  settings: DEFAULT_APP_SETTINGS,
  runtime: {
    status: 'idle',
    incomingStatus: 'idle',
    mode: 'translate',
    pttActive: false,
    hasApiKey: false,
    micPermission: 'unknown',
    systemAudioTapSupported: false,
    systemAudioTapActive: false,
    overlayVisible: false,
    metrics: {
      startedAt: null,
      audioInputBytes: 0,
      audioOutputBytes: 0,
      textOutputChars: 0,
      reconnectCount: 0,
      estimatedCostUsd: 0,
    },
  },
  transcripts: [],
  inputDevices: [],
  outputDevices: [],
  hasVirtualOutput: false,
  audioEngineRunning: false,
  audioError: null,
  levels: { inputRms: 0, outputRms: 0, incomingInputRms: 0, incomingOutputRms: 0 },

  setSettings: (settings) => set({ settings }),
  setRuntime: (runtime) => set({ runtime }),
  setTranscripts: (transcripts) => set({ transcripts }),
  upsertTranscript: (entry) =>
    set((state) => {
      const idx = state.transcripts.findIndex((t) => t.id === entry.id);
      if (idx >= 0) {
        const next = [...state.transcripts];
        next[idx] = entry;
        return { transcripts: next };
      }
      const next = [...state.transcripts, entry];
      if (next.length > 160) {
        next.shift();
      }
      return { transcripts: next };
    }),
  clearTranscripts: () => set({ transcripts: [] }),
  setDevices: (inputDevices, outputDevices, hasVirtualOutput) =>
    set({ inputDevices, outputDevices, hasVirtualOutput }),
  setAudioEngineRunning: (audioEngineRunning) => set({ audioEngineRunning }),
  setAudioError: (audioError) => set({ audioError }),
  setLevels: (patch) =>
    set((state) => ({
      levels: { ...state.levels, ...patch },
    })),
}));
