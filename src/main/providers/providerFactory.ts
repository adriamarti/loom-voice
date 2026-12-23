import type { CredentialProvider } from '../storage/credentialProvider';
import { GeminiLiveProvider } from './gemini/GeminiLiveProvider';
import type { TranslationProvider } from './types';

export type ProviderId = 'gemini-live';

export function createTranslationProvider(
  providerId: ProviderId,
  credentialProvider: CredentialProvider
): TranslationProvider {
  switch (providerId) {
    case 'gemini-live':
    default:
      return new GeminiLiveProvider(credentialProvider);
  }
}
