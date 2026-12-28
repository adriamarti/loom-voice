import { app } from 'electron';
import { execFile } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import type { VirtualDriverStatus } from '@shared/types';

export const INSTALLED_DRIVER_DIR = '/Library/Audio/Plug-Ins/HAL/LoomVoice.driver';

function readPlistString(plistPath: string, key: string): string | undefined {
  try {
    if (!existsSync(plistPath)) return undefined;
    const xml = readFileSync(plistPath, 'utf-8');
    const regex = new RegExp(
      `<key>${key}</key>\\s*<string>([^<]+)</string>`,
      'i'
    );
    const match = xml.match(regex);
    return match ? match[1].trim() : undefined;
  } catch {
    return undefined;
  }
}

export function resolveBundledDriverPath(): string {
  const candidates: string[] = [];
  if (app.isPackaged) {
    candidates.push(
      join(
        process.resourcesPath,
        'app.asar.unpacked',
        'resources',
        'driver',
        'LoomVoice.driver'
      ),
      join(process.resourcesPath, 'driver', 'LoomVoice.driver')
    );
  }
  candidates.push(
    join(app.getAppPath(), 'resources', 'driver', 'LoomVoice.driver'),
    join(process.cwd(), 'resources', 'driver', 'LoomVoice.driver')
  );

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function escapeAppleScriptString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function escapeShellSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function runAdminShellScript(shellCommand: string): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const script = `do shell script "${escapeAppleScriptString(shellCommand)}" with administrator privileges`;
    execFile('/usr/bin/osascript', ['-e', script], (err, _stdout, stderr) => {
      if (err) {
        const raw = `${stderr || err.message || ''}`.trim();
        // -128 = User clicked Cancel on the macOS password dialog
        if (/User canceled|\(-128\)/i.test(raw)) {
          rejectPromise(new Error('Instalación cancelada por el usuario.'));
          return;
        }
        rejectPromise(new Error(raw || 'No se pudo completar la operación del driver.'));
        return;
      }
      resolvePromise();
    });
  });
}

function waitMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export class VirtualDriverManager {
  private installing = false;
  private lastError: string | undefined;

  constructor(private readonly onStatusChanged: (status: VirtualDriverStatus) => void) {}

  getStatus(): VirtualDriverStatus {
    if (process.platform !== 'darwin') {
      return {
        supported: false,
        installed: false,
        needsUpdate: false,
        installing: false,
      };
    }

    const bundledPath = resolveBundledDriverPath();
    const bundledExists = existsSync(join(bundledPath, 'Contents', 'MacOS', 'LoomVoice'));
    const installedExists = existsSync(
      join(INSTALLED_DRIVER_DIR, 'Contents', 'MacOS', 'LoomVoice')
    );

    const bundledVersion = bundledExists
      ? readPlistString(join(bundledPath, 'Contents', 'Info.plist'), 'CFBundleVersion')
      : undefined;
    const installedVersion = installedExists
      ? readPlistString(join(INSTALLED_DRIVER_DIR, 'Contents', 'Info.plist'), 'CFBundleVersion')
      : undefined;

    const needsUpdate =
      installedExists &&
      bundledExists &&
      Boolean(bundledVersion) &&
      installedVersion !== bundledVersion;

    return {
      supported: bundledExists,
      installed: installedExists,
      needsUpdate,
      installedVersion,
      bundledVersion,
      installing: this.installing,
      error: this.lastError,
    };
  }

  async install(): Promise<VirtualDriverStatus> {
    if (this.installing) {
      return this.getStatus();
    }

    const bundledPath = resolveBundledDriverPath();
    if (!existsSync(join(bundledPath, 'Contents', 'MacOS', 'LoomVoice'))) {
      this.lastError =
        'No se encontró el bundle LoomVoice.driver compilado. Ejecuta yarn build:native.';
      const st = this.getStatus();
      this.onStatusChanged(st);
      return st;
    }

    this.installing = true;
    this.lastError = undefined;
    this.onStatusChanged(this.getStatus());

    const src = escapeShellSingleQuoted(bundledPath);
    const dst = escapeShellSingleQuoted(INSTALLED_DRIVER_DIR);
    const cmd = [
      'mkdir -p /Library/Audio/Plug-Ins/HAL',
      `rm -rf ${dst}`,
      `cp -R ${src} ${dst}`,
      `chown -R root:wheel ${dst}`,
      `chmod -R go-w ${dst}`,
      '(launchctl kickstart -kp system/com.apple.audio.coreaudiod || killall -9 coreaudiod || true)',
    ].join(' && ');

    try {
      await runAdminShellScript(cmd);
      // Give coreaudiod a moment to reload HAL plugins before renderer rescans devices
      await waitMs(1600);
      this.lastError = undefined;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.installing = false;
      const status = this.getStatus();
      this.onStatusChanged(status);
    }

    return this.getStatus();
  }

  async uninstall(): Promise<VirtualDriverStatus> {
    if (this.installing) {
      return this.getStatus();
    }

    this.installing = true;
    this.lastError = undefined;
    this.onStatusChanged(this.getStatus());

    const dst = escapeShellSingleQuoted(INSTALLED_DRIVER_DIR);
    const cmd = [
      `rm -rf ${dst}`,
      '(launchctl kickstart -kp system/com.apple.audio.coreaudiod || killall -9 coreaudiod || true)',
    ].join(' && ');

    try {
      await runAdminShellScript(cmd);
      await waitMs(1500);
      this.lastError = undefined;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.installing = false;
      const status = this.getStatus();
      this.onStatusChanged(status);
    }

    return this.getStatus();
  }
}
