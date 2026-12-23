import type { LoomVoiceApi } from './index';

declare global {
  interface Window {
    loomVoice: LoomVoiceApi;
  }
}
