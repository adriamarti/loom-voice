#!/usr/bin/env node
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const pkgPath = resolve(rootDir, 'package.json');

const args = process.argv.slice(2);
const bumpType = args.find((a) => ['patch', 'minor', 'major', 'current'].includes(a));
const dryRun = args.includes('--dry-run');
const skipBuild = args.includes('--skip-build');

if (!bumpType) {
  console.error('Usage: node scripts/release-mac.mjs <patch|minor|major|current> [--skip-build] [--dry-run]');
  process.exit(1);
}

function run(cmd, options = {}) {
  console.log(`\n> ${cmd}`);
  return execSync(cmd, {
    cwd: rootDir,
    stdio: options.capture ? 'pipe' : 'inherit',
    encoding: 'utf-8',
    ...options,
  });
}

function bumpVersion(current, type) {
  if (type === 'current') return current;
  const parts = current.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    throw new Error(`Invalid SemVer version in package.json: "${current}"`);
  }
  const [major, minor, patch] = parts;
  if (type === 'major') return `${major + 1}.0.0`;
  if (type === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function sha256File(filePath) {
  const hash = createHash('sha256');
  hash.update(readFileSync(filePath));
  return hash.digest('hex');
}

// 1. Ensure clean tracked working tree
const dirty = run('git status --porcelain --untracked-files=no', { capture: true }).trim();
if (dirty && !dryRun) {
  console.error('[release:mac] Tracked files have uncommitted changes. Commit or stash them first:\n' + dirty);
  process.exit(1);
}

// 2. Ensure GitHub CLI is available
run('gh --version', { capture: true });

// 3. Compute next version
const pkgRaw = readFileSync(pkgPath, 'utf-8');
const pkg = JSON.parse(pkgRaw);
const currentVersion = pkg.version;
const nextVersion = bumpVersion(currentVersion, bumpType);
const tag = `v${nextVersion}`;
const dmgName = `LoomVoice-${nextVersion}-${process.arch}.dmg`;
const dmgPath = resolve(rootDir, 'dist', dmgName);
const appPath = resolve(rootDir, 'dist', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'LoomVoice.app');

console.log(`[release:mac] Version: ${currentVersion} -> ${nextVersion} (tag: ${tag})`);
console.log(`[release:mac] Expected DMG: ${dmgPath}`);

if (dryRun) {
  console.log('[release:mac] Dry run enabled. Exiting without making changes.');
  process.exit(0);
}

// 4. Bump package.json if needed
if (nextVersion !== currentVersion) {
  pkg.version = nextVersion;
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
  console.log(`[release:mac] Updated package.json to ${nextVersion}`);
}

// 5. Build, sign, and notarize macOS DMG
if (!skipBuild) {
  run('yarn dist:mac:release');
}

if (!existsSync(dmgPath)) {
  console.error(`[release:mac] DMG not found at ${dmgPath}`);
  process.exit(1);
}

// 6. Validate notarization & Gatekeeper on LoomVoice.app
if (existsSync(appPath)) {
  run(`xcrun stapler validate "${appPath}"`);
  run(`spctl -a -vvv -t exec "${appPath}"`);
} else {
  console.warn(`[release:mac] Warning: ${appPath} not found; skipping stapler/spctl validation.`);
}

// 7. Compute SHA-256 checksum
const sha256 = sha256File(dmgPath);
console.log(`[release:mac] SHA-256: ${sha256}`);

// 8. Commit version bump (if changed), tag, and push
if (nextVersion !== currentVersion) {
  run('git add package.json');
  run(`git commit -m "chore(release): ${tag}"`);
}
run(`git tag -a ${tag} -m "Release ${tag}"`);
run('git push --follow-tags');

// 9. Create GitHub Release with generated notes + SHA-256
const extraNotes = `\n\n### Checksum (SHA-256)\n\`${sha256}\` — \`${dmgName}\`\n`;
run(
  `gh release create ${tag} "${dmgPath}" --title "LoomVoice ${tag}" --latest --generate-notes --notes ${JSON.stringify(
    `Signed & notarized macOS (${process.arch}) release.${extraNotes}`
  )}`
);

console.log(`\n[release:mac] Published ${tag} successfully!`);
