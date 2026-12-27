#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const srcPath = resolve(rootDir, 'native/macos-audio-tap/main.swift');
const infoPlistPath = resolve(rootDir, 'native/macos-audio-tap/Info.plist');
const outDir = resolve(rootDir, 'resources/bin');
const outPath = resolve(outDir, 'loom-voice-audio-tap');

if (process.platform !== 'darwin') {
  console.log('[build-macos-audio-tap] Skipping native macOS helper on non-macOS platform.');
  process.exit(0);
}

/**
 * Ensures the local Electron.app dev bundle has NSAudioCaptureUsageDescription in its
 * Info.plist so macOS TCC prompts cleanly for System Audio Recording during `yarn dev`
 * instead of silently delivering all-zero buffers.
 */
function ensureDevElectronAudioCapturePlist() {
  const electronApp = resolve(rootDir, 'node_modules/electron/dist/Electron.app');
  const electronPlist = resolve(electronApp, 'Contents/Info.plist');
  if (!existsSync(electronPlist)) return;

  let modified = false;
  for (const key of [
    'NSAudioCaptureUsageDescription',
    'NSSystemAudioCaptureUsageDescription',
  ]) {
    try {
      execFileSync('/usr/libexec/PlistBuddy', ['-c', `Print :${key}`, electronPlist], {
        stdio: 'ignore',
      });
    } catch {
      try {
        execFileSync(
          '/usr/libexec/PlistBuddy',
          [
            '-c',
            `Add :${key} string "LoomVoice captura el audio del sistema para traducir en tiempo real lo que dicen los demás participantes de tu llamada."`,
            electronPlist,
          ],
          { stdio: 'ignore' }
        );
        modified = true;
        console.log(
          `[build-macos-audio-tap] Added ${key} to dev Electron.app Info.plist`
        );
      } catch {
        // Non-fatal if node_modules is read-only
      }
    }
  }

  // Ensure Electron.app has a valid ad-hoc signature so macOS TCC accepts permissions
  if (modified) {
    try {
      execFileSync('codesign', ['--force', '--deep', '--sign', '-', electronApp], {
        stdio: 'ignore',
      });
    } catch {
      // Best-effort
    }
  }
}

ensureDevElectronAudioCapturePlist();

const force = process.argv.includes('--force');
const universal = process.argv.includes('--universal');

if (!force && existsSync(outPath)) {
  const srcMtime = Math.max(
    statSync(srcPath).mtimeMs,
    existsSync(infoPlistPath) ? statSync(infoPlistPath).mtimeMs : 0
  );
  const binMtime = statSync(outPath).mtimeMs;
  if (binMtime >= srcMtime) {
    console.log('[build-macos-audio-tap] Binary is up to date:', outPath);
    process.exit(0);
  }
}

mkdirSync(outDir, { recursive: true });

const commonFlags = [
  '-O',
  '-module-cache-path',
  '/tmp/loom-voice-swift-module-cache',
  '-framework',
  'AppKit',
  '-framework',
  'CoreAudio',
  '-framework',
  'AudioToolbox',
  '-framework',
  'Foundation',
];

if (universal) {
  const armPath = `${outPath}-arm64`;
  const x64Path = `${outPath}-x86_64`;
  execFileSync(
    'swiftc',
    [...commonFlags, '-target', 'arm64-apple-macos14.2', srcPath, '-o', armPath],
    { stdio: 'inherit' }
  );
  execFileSync(
    'swiftc',
    [...commonFlags, '-target', 'x86_64-apple-macos14.2', srcPath, '-o', x64Path],
    { stdio: 'inherit' }
  );
  execFileSync('lipo', ['-create', armPath, x64Path, '-output', outPath], {
    stdio: 'inherit',
  });
  execFileSync('rm', ['-f', armPath, x64Path]);
} else {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  execFileSync(
    'swiftc',
    [...commonFlags, '-target', `${arch}-apple-macos14.2`, srcPath, '-o', outPath],
    { stdio: 'inherit' }
  );
}

chmodSync(outPath, 0o755);

console.log('[build-macos-audio-tap] Built successfully:', outPath);
