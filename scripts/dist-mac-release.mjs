#!/usr/bin/env node
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const envPath = resolve(rootDir, '.env');

function loadDotEnv(filePath) {
  if (!existsSync(filePath)) return;
  const content = readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

const skipNotarize =
  process.argv.includes('--no-notarize') || process.env.SKIP_NOTARIZE === '1';

if (skipNotarize) {
  delete process.env.APPLE_ID;
  delete process.env.APPLE_APP_SPECIFIC_PASSWORD;
  delete process.env.APPLE_TEAM_ID;
  delete process.env.APPLE_KEYCHAIN_PROFILE;
  delete process.env.APPLE_API_KEY;
  console.log(
    '[dist:mac:release] Skipping notarization (--no-notarize). Build will be signed with Developer ID only.'
  );
} else {
  loadDotEnv(envPath);

  const hasNotarizeCreds =
    Boolean(process.env.APPLE_ID) &&
    Boolean(process.env.APPLE_APP_SPECIFIC_PASSWORD) &&
    Boolean(process.env.APPLE_TEAM_ID);

  if (hasNotarizeCreds) {
    console.log('[dist:mac:release] Apple notarization credentials loaded from environment/.env.');
  } else {
    console.log(
      '[dist:mac:release] No complete Apple notarization credentials found (APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID). Build will be signed only.'
    );
  }
}

const steps = [
  'node scripts/build-macos-audio-tap.mjs --universal',
  'node scripts/build-macos-virtual-driver.mjs --universal',
  'yarn typecheck',
  'electron-vite build',
  'electron-builder --mac dmg',
];

for (const cmd of steps) {
  execSync(cmd, { cwd: rootDir, stdio: 'inherit', env: process.env });
}
