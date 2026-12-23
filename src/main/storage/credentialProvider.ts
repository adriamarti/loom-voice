import { app, safeStorage } from 'electron';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

export interface ProviderCredential {
  type: 'api_key' | 'ephemeral_token';
  token: string;
}

interface StoredSecretEnvelope {
  mode: 'safeStorage' | 'plain';
  data: string;
}

/**
 * Abstraction over AI credential sourcing.
 * MVP uses macOS Keychain via Electron safeStorage (BYOK), with a 0o600 local
 * fallback if unsigned dev builds cannot access Keychain.
 * Commercial Mac App Store release can swap in an EphemeralTokenCredentialProvider
 * backed by StoreKit subscription validation without changing providers or UI.
 */
export interface CredentialProvider {
  hasCredential(): boolean;
  getCredential(): Promise<ProviderCredential | null>;
  setApiKey(apiKey: string): void;
  clearCredential(): void;
}

export class LocalKeychainCredentialProvider implements CredentialProvider {
  private readonly secretPath: string;

  constructor(customPath?: string) {
    this.secretPath = customPath ?? join(app.getPath('userData'), 'gemini-key.json');
  }

  hasCredential(): boolean {
    if (process.env.GEMINI_API_KEY?.trim()) {
      return true;
    }
    return this.readStoredToken() !== null;
  }

  async getCredential(): Promise<ProviderCredential | null> {
    const stored = this.readStoredToken();
    if (stored) {
      return { type: 'api_key', token: stored };
    }

    const envKey = process.env.GEMINI_API_KEY?.trim();
    if (envKey) {
      return { type: 'api_key', token: envKey };
    }

    return null;
  }

  setApiKey(apiKey: string): void {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      this.clearCredential();
      return;
    }

    const dir = dirname(this.secretPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    let envelope: StoredSecretEnvelope;
    if (safeStorage.isEncryptionAvailable()) {
      try {
        const encrypted = safeStorage.encryptString(trimmed);
        envelope = {
          mode: 'safeStorage',
          data: encrypted.toString('base64'),
        };
      } catch (err) {
        console.warn(
          '[CredentialProvider] safeStorage unavailable in dev build, falling back to 0o600 file:',
          err
        );
        envelope = {
          mode: 'plain',
          data: Buffer.from(trimmed, 'utf-8').toString('base64'),
        };
      }
    } else {
      envelope = {
        mode: 'plain',
        data: Buffer.from(trimmed, 'utf-8').toString('base64'),
      };
    }

    writeFileSync(this.secretPath, JSON.stringify(envelope), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  }

  clearCredential(): void {
    try {
      if (existsSync(this.secretPath)) {
        unlinkSync(this.secretPath);
      }
    } catch (err) {
      console.error('[CredentialProvider] Failed to clear stored API key:', err);
    }
  }

  private readStoredToken(): string | null {
    if (!existsSync(this.secretPath)) return null;
    try {
      const raw = readFileSync(this.secretPath, 'utf-8');
      const parsed = JSON.parse(raw) as StoredSecretEnvelope;
      if (!parsed?.data) return null;
      const buf = Buffer.from(parsed.data, 'base64');
      if (parsed.mode === 'safeStorage') {
        if (!safeStorage.isEncryptionAvailable()) return null;
        return safeStorage.decryptString(buf).trim() || null;
      }
      return buf.toString('utf-8').trim() || null;
    } catch (err) {
      console.error('[CredentialProvider] Failed to read stored API key:', err);
      return null;
    }
  }
}
