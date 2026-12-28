import type { UiLocale } from './i18n/types';

export type AudioMode = 'translate' | 'bypass' | 'mute';

export type TranscriptSpeaker = 'self' | 'remote';

export type IncomingOutputMode = 'audio' | 'text';

export type IncomingCaptureSource = 'system_audio' | 'device';

export type SessionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type VadMode = 'simultaneous' | 'auto' | 'push_to_talk';

export type GeminiVoiceName =
  | 'auto'
  | 'Puck'
  | 'Charon'
  | 'Kore'
  | 'Fenrir'
  | 'Aoede'
  | 'Leda'
  | 'Orus'
  | 'Zephyr';

export type MicPermissionStatus =
  | 'granted'
  | 'denied'
  | 'not-determined'
  | 'restricted'
  | 'unknown';

export interface LanguageOption {
  code: string;
  label: string;
  englishName: string;
}

/**
 * Official BCP-47 languages supported by Gemini Live API / gemini-4-live-translate.
 * Ordered with the most common meeting languages first, followed alphabetically.
 */
export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'es', label: 'Español', englishName: 'Spanish' },
  { code: 'en', label: 'Inglés', englishName: 'English' },
  { code: 'ca', label: 'Catalán', englishName: 'Catalan' },
  { code: 'eu', label: 'Euskera', englishName: 'Basque' },
  { code: 'gl', label: 'Gallego', englishName: 'Galician' },
  { code: 'fr', label: 'Francés', englishName: 'French' },
  { code: 'de', label: 'Alemán', englishName: 'German' },
  { code: 'it', label: 'Italiano', englishName: 'Italian' },
  { code: 'pt-PT', label: 'Portugués (Portugal)', englishName: 'Portuguese (Portugal)' },
  { code: 'pt-BR', label: 'Portugués (Brasil)', englishName: 'Portuguese (Brazil)' },
  { code: 'nl', label: 'Neerlandés', englishName: 'Dutch' },
  { code: 'pl', label: 'Polaco', englishName: 'Polish' },
  { code: 'sv', label: 'Sueco', englishName: 'Swedish' },
  { code: 'da', label: 'Danés', englishName: 'Danish' },
  { code: 'no', label: 'Noruego', englishName: 'Norwegian' },
  { code: 'fi', label: 'Finés', englishName: 'Finnish' },
  { code: 'cs', label: 'Checo', englishName: 'Czech' },
  { code: 'ro', label: 'Rumano', englishName: 'Romanian' },
  { code: 'hu', label: 'Húngaro', englishName: 'Hungarian' },
  { code: 'el', label: 'Griego', englishName: 'Greek' },
  { code: 'hr', label: 'Croata', englishName: 'Croatian' },
  { code: 'bg', label: 'Búlgaro', englishName: 'Bulgarian' },
  { code: 'sk', label: 'Eslovaco', englishName: 'Slovak' },
  { code: 'sl', label: 'Esloveno', englishName: 'Slovenian' },
  { code: 'uk', label: 'Ucraniano', englishName: 'Ukrainian' },
  { code: 'ru', label: 'Ruso', englishName: 'Russian' },
  { code: 'tr', label: 'Turco', englishName: 'Turkish' },
  { code: 'ar', label: 'Árabe', englishName: 'Arabic' },
  { code: 'he', label: 'Hebreo', englishName: 'Hebrew' },
  { code: 'hi', label: 'Hindi', englishName: 'Hindi' },
  { code: 'ja', label: 'Japonés', englishName: 'Japanese' },
  { code: 'ko', label: 'Coreano', englishName: 'Korean' },
  { code: 'zh-Hans', label: 'Chino (Simplificado)', englishName: 'Chinese (Simplified)' },
  { code: 'zh-Hant', label: 'Chino (Tradicional)', englishName: 'Chinese (Traditional)' },
  { code: 'id', label: 'Indonesio', englishName: 'Indonesian' },
  { code: 'th', label: 'Tailandés', englishName: 'Thai' },
  { code: 'fil', label: 'Filipino', englishName: 'Filipino' },
];

export function normalizeLanguageCode(code: string | undefined, fallback: string): string {
  if (!code) return fallback;
  if (SUPPORTED_LANGUAGES.some((l) => l.code === code)) return code;
  const base = code.split('-')[0].toLowerCase();
  const baseMatch = SUPPORTED_LANGUAGES.find((l) => l.code.toLowerCase() === base);
  return baseMatch ? baseMatch.code : fallback;
}

export function getLanguageLabel(code: string): string {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

export const GEMINI_LIVE_MODELS = [
  {
    id: 'gemini-4-live-translate',
    label: 'Gemini 4 Live Translate (Simultáneo · Replicación de voz)',
    isDedicatedTranslate: true,
  },
  {
    id: 'gemini-live-1',
    label: 'Gemini Live 1 (Estable / GA)',
    isDedicatedTranslate: false,
  },
  {
    id: 'gemini-4-live',
    label: 'Gemini 4 Live (Estable / GA)',
    isDedicatedTranslate: false,
  },
  {
    id: 'gemini-3.1-flash-live-preview',
    label: 'Gemini 3.1 Flash Live (Preview)',
    isDedicatedTranslate: false,
  },
  {
    id: 'gemini-2.5-flash-native-audio-preview-12-2025',
    label: 'Gemini 2.5 Flash Native Audio (Legacy)',
    isDedicatedTranslate: false,
  },
] as const;

export function isDedicatedTranslateModel(modelId: string): boolean {
  return modelId.includes('live-translate');
}

export const DEFAULT_TEXT_LIVE_MODEL = 'gemini-live-1';

export function isAudioOnlyLiveModel(modelId: string): boolean {
  return modelId.includes('live-translate') || modelId.includes('native-audio');
}

export function resolveLiveModelForModality(
  modelId: string,
  outputModality: IncomingOutputMode
): string {
  if (outputModality === 'text' && isAudioOnlyLiveModel(modelId)) {
    return DEFAULT_TEXT_LIVE_MODEL;
  }
  return modelId;
}

export const GEMINI_VOICES: { id: GeminiVoiceName; description: string }[] = [
  { id: 'auto', description: 'Mi propia voz (Replicación instantánea en Live Translate)' },
  { id: 'Kore', description: 'Firme, clara y ejecutiva' },
  { id: 'Puck', description: 'Expresiva, ágil y natural' },
  { id: 'Charon', description: 'Grave, serena e informativa' },
  { id: 'Fenrir', description: 'Directa, enérgica y cercana' },
  { id: 'Aoede', description: 'Cálida, fluida y conversacional' },
  { id: 'Leda', description: 'Joven, limpia y equilibrada' },
  { id: 'Orus', description: 'Segura, pausada y profesional' },
  { id: 'Zephyr', description: 'Brillante, ligera y precisa' },
];

export function normalizeVoiceName(
  voice: string | undefined,
  fallback: GeminiVoiceName = 'auto'
): GeminiVoiceName {
  if (!voice) return fallback;
  const match = GEMINI_VOICES.find((v) => v.id === voice);
  return match ? match.id : fallback;
}

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  isVirtual: boolean;
  isRecommendedVirtual: boolean;
  isLoomVoiceVirtual?: boolean;
}

export interface CapturableAppInfo {
  bundleId: string;
  name: string;
  isPlayingAudio: boolean;
  isMeetingApp: boolean;
}

export interface VirtualDriverStatus {
  supported: boolean;
  installed: boolean;
  needsUpdate: boolean;
  installedVersion?: string;
  bundledVersion?: string;
  installing: boolean;
  error?: string;
}

export const DEFAULT_VIRTUAL_DRIVER_STATUS: VirtualDriverStatus = {
  supported: false,
  installed: false,
  needsUpdate: false,
  installing: false,
};

export interface TranscriptEntry {
  id: string;
  speaker: TranscriptSpeaker;
  direction: 'input' | 'output';
  text: string;
  isFinal: boolean;
  timestamp: number;
  language?: string;
}

export interface SavedConversation {
  id: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  sourceLanguage: string;
  targetLanguage: string;
  incomingEnabled: boolean;
  incomingSourceLabel: string;
  incomingTargetAppBundleId?: string;
  model: string;
  estimatedCostUsd: number;
  entries: TranscriptEntry[];
}

export interface PdfExportResult {
  saved: boolean;
  canceled?: boolean;
  filePath?: string;
  error?: string;
}

export interface ShortcutSettings {
  toggleBypass: string;
  toggleMute: string;
  toggleOverlay: string;
}

export interface AppSettings {
  uiLanguage: UiLocale;
  inputDeviceId: string;
  outputDeviceId: string;
  monitorDeviceId: string;
  monitorEnabled: boolean;
  monitorVolume: number;
  incomingEnabled: boolean;
  incomingCaptureSource: IncomingCaptureSource;
  incomingTargetAppBundleId: string;
  incomingInputDeviceId: string;
  incomingOutputMode: IncomingOutputMode;
  incomingOutputDeviceId: string;
  incomingVolume: number;
  incomingDuckingEnabled: boolean;
  incomingOriginalVolume: number;
  incomingPassthroughEnabled: boolean;
  incomingPassthroughVolume: number;
  incomingVoiceName: GeminiVoiceName;
  sourceLanguage: string;
  targetLanguage: string;
  geminiModel: string;
  voiceName: GeminiVoiceName;
  vadMode: VadMode;
  allowBargeIn: boolean;
  silenceDurationMs: number;
  maxClauseMs: number;
  glossaryTerms: string[];
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  overlayVisible: boolean;
  shortcuts: ShortcutSettings;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  uiLanguage: 'system',
  inputDeviceId: '',
  outputDeviceId: '',
  monitorDeviceId: '',
  monitorEnabled: false,
  monitorVolume: 0.35,
  incomingEnabled: false,
  incomingCaptureSource: 'system_audio',
  incomingTargetAppBundleId: '',
  incomingInputDeviceId: '',
  incomingOutputMode: 'audio',
  incomingOutputDeviceId: '',
  incomingVolume: 0.85,
  incomingDuckingEnabled: true,
  incomingOriginalVolume: 0.2,
  incomingPassthroughEnabled: false,
  incomingPassthroughVolume: 0.35,
  incomingVoiceName: 'auto',
  sourceLanguage: 'es',
  targetLanguage: 'en',
  geminiModel: 'gemini-4-live-translate',
  voiceName: 'auto',
  vadMode: 'simultaneous',
  allowBargeIn: false,
  silenceDurationMs: 260,
  maxClauseMs: 2800,
  glossaryTerms: [],
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  overlayVisible: false,
  shortcuts: {
    toggleBypass: 'CommandOrControl+Shift+B',
    toggleMute: 'CommandOrControl+Shift+M',
    toggleOverlay: 'CommandOrControl+Shift+O',
  },
};

export interface SessionMetrics {
  startedAt: number | null;
  audioInputBytes: number;
  audioOutputBytes: number;
  textOutputChars: number;
  reconnectCount: number;
  estimatedCostUsd: number;
}

export interface RuntimeState {
  status: SessionStatus;
  statusDetail?: string;
  incomingStatus: SessionStatus;
  incomingStatusDetail?: string;
  mode: AudioMode;
  pttActive: boolean;
  hasApiKey: boolean;
  micPermission: MicPermissionStatus;
  systemAudioTapSupported: boolean;
  systemAudioTapActive: boolean;
  systemAudioTapError?: string;
  virtualDriver: VirtualDriverStatus;
  overlayVisible: boolean;
  metrics: SessionMetrics;
}

export interface AudioLevels {
  inputRms: number;
  outputRms: number;
  incomingInputRms: number;
  incomingOutputRms: number;
}

export interface AudioOutputChunk {
  pcm: Uint8Array;
  sampleRate: number;
}
