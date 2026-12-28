import type {
  AudioOutputChunk,
  GeminiVoiceName,
  IncomingOutputMode,
  SessionStatus,
  VadMode,
} from '@shared/types';

export interface TranslationSessionConfig {
  model: string;
  sourceLanguage: string;
  targetLanguage: string;
  voiceName: GeminiVoiceName;
  fallbackVoice?: Exclude<GeminiVoiceName, 'auto'>;
  outputModality?: IncomingOutputMode;
  glossaryTerms: string[];
  vadMode: VadMode;
  allowBargeIn: boolean;
  silenceDurationMs: number;
  maxClauseMs: number;
}

export interface ProviderTranscriptEvent {
  direction: 'input' | 'output';
  text: string;
  isFinal: boolean;
}

export interface TranslationProviderCallbacks {
  onAudioOutput: (chunk: AudioOutputChunk) => void;
  onInterrupted: () => void;
  onTranscript: (evt: ProviderTranscriptEvent) => void;
  onStatusChange: (status: SessionStatus, detail?: string) => void;
  onReconnect?: () => void;
}

export interface TranslationProvider {
  readonly id: 'gemini-live' | 'mock';
  connect(config: TranslationSessionConfig, callbacks: TranslationProviderCallbacks): Promise<void>;
  disconnect(): Promise<void>;
  sendAudioChunk(pcm16k: Uint8Array): void;
  notifyAudioPaused(): void;
  signalActivityStart(): void;
  signalActivityEnd(): void;
  resetContext(): Promise<void>;
}
