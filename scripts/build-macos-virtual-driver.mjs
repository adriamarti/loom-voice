#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const srcPath = resolve(rootDir, 'native/macos-virtual-driver/LoomVoiceDriver.c');
const plistSrcPath = resolve(rootDir, 'native/macos-virtual-driver/Info.plist');

const bundleDir = resolve(rootDir, 'resources/driver/LoomVoice.driver');
const contentsDir = resolve(bundleDir, 'Contents');
const macosDir = resolve(contentsDir, 'MacOS');
const binaryOutPath = resolve(macosDir, 'LoomVoice');
const plistOutPath = resolve(contentsDir, 'Info.plist');

if (process.platform !== 'darwin') {
  console.log('[build-macos-virtual-driver] Skipping CoreAudio HAL driver on non-macOS platform.');
  process.exit(0);
}

const force = process.argv.includes('--force');
const universal = process.argv.includes('--universal');

if (!force && existsSync(binaryOutPath) && existsSync(plistOutPath)) {
  const srcMtime = Math.max(statSync(srcPath).mtimeMs, statSync(plistSrcPath).mtimeMs);
  const outMtime = Math.min(statSync(binaryOutPath).mtimeMs, statSync(plistOutPath).mtimeMs);
  if (outMtime >= srcMtime) {
    console.log('[build-macos-virtual-driver] Driver bundle is up to date:', bundleDir);
    process.exit(0);
  }
}

mkdirSync(macosDir, { recursive: true });
copyFileSync(plistSrcPath, plistOutPath);

const commonFlags = [
  '-std=c11',
  '-O2',
  '-Wall',
  '-Wextra',
  '-bundle',
  '-fvisibility=default',
  '-mmacosx-version-min=12.0',
  '-framework',
  'CoreAudio',
  '-framework',
  'CoreFoundation',
];

if (universal) {
  const armPath = `${binaryOutPath}-arm64`;
  const x64Path = `${binaryOutPath}-x86_64`;
  execFileSync('clang', [...commonFlags, '-arch', 'arm64', srcPath, '-o', armPath], {
    stdio: 'inherit',
  });
  execFileSync('clang', [...commonFlags, '-arch', 'x86_64', srcPath, '-o', x64Path], {
    stdio: 'inherit',
  });
  execFileSync('lipo', ['-create', armPath, x64Path, '-output', binaryOutPath], {
    stdio: 'inherit',
  });
  execFileSync('rm', ['-f', armPath, x64Path]);
} else {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  execFileSync('clang', [...commonFlags, '-arch', arch, srcPath, '-o', binaryOutPath], {
    stdio: 'inherit',
  });
}

// Ad-hoc sign the driver bundle cleanly so coreaudiod accepts it locally.
// (electron-builder re-signs with Developer ID during notarized release builds.)
execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundleDir], {
  stdio: 'inherit',
});

console.log('[build-macos-virtual-driver] Built successfully:', bundleDir);
