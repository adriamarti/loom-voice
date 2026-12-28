import { app } from 'electron';
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
import type { CapturableAppInfo } from '@shared/types';

const FRAME_BYTES = 1280; // 640 samples * 2 bytes (40ms @ 16kHz PCM16 LE)

const KNOWN_APP_NAMES: Record<string, string> = {
  'com.google.Chrome': 'Google Chrome',
  'com.google.Chrome.canary': 'Google Chrome Canary',
  'com.apple.Safari': 'Safari',
  'us.zoom.xos': 'Zoom',
  'com.microsoft.teams2': 'Microsoft Teams',
  'com.microsoft.teams': 'Microsoft Teams',
  'company.thebrowser.Browser': 'Arc',
  'com.brave.Browser': 'Brave',
  'com.microsoft.edgemac': 'Microsoft Edge',
  'org.mozilla.firefox': 'Firefox',
  'com.tinyspeck.slackmacgap': 'Slack',
  'com.hnc.Discord': 'Discord',
  'com.apple.FaceTime': 'FaceTime',
  'net.whatsapp.WhatsApp': 'WhatsApp',
  'com.cisco.webexmeetingsapp': 'Webex',
  'com.webex.meetingmanager': 'Webex',
  'com.loom.desktop': 'Loom',
  'com.spotify.client': 'Spotify',
};

export function resolveKnownAppName(bundleId: string): string {
  const clean = bundleId.trim();
  if (!clean) return '';
  return KNOWN_APP_NAMES[clean] ?? clean;
}

export interface SystemAudioTapCallbacks {
  onPcmChunk: (pcm16k: Uint8Array) => void;
  onLevel: (rms: number) => void;
  onStateChange: (active: boolean, error?: string) => void;
}

export function computePcm16Rms(pcm16k: Uint8Array): number {
  const sampleCount = Math.floor(pcm16k.byteLength / 2);
  if (sampleCount === 0) return 0;
  const view = new DataView(pcm16k.buffer, pcm16k.byteOffset, pcm16k.byteLength);
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = view.getInt16(i * 2, true) / 32768;
    sumSq += sample * sample;
  }
  return Math.min(1, Math.sqrt(sumSq / sampleCount));
}

export function resolveAudioTapBinaryPath(): string {
  const candidates: string[] = [];
  if (app.isPackaged) {
    candidates.push(
      join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'bin', 'loom-voice-audio-tap'),
      join(process.resourcesPath, 'bin', 'loom-voice-audio-tap')
    );
  }
  candidates.push(
    join(app.getAppPath(), 'resources', 'bin', 'loom-voice-audio-tap'),
    join(process.cwd(), 'resources', 'bin', 'loom-voice-audio-tap')
  );

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

export class SystemAudioTapManager {
  private child: ChildProcessWithoutNullStreams | null = null;
  private active = false;
  private activeTargetBundleId = '';
  private activeMuteSource = false;
  private lastError: string | undefined;
  private stdoutRemainder: Buffer = Buffer.alloc(0);
  private stderrLineBuf = '';
  private levelTick = 0;
  private intentionalStop = false;
  private cachedAppNames = new Map<string, string>();

  constructor(private readonly callbacks: SystemAudioTapCallbacks) {}

  isSupported(): boolean {
    if (process.platform !== 'darwin') return false;
    return existsSync(resolveAudioTapBinaryPath());
  }

  get isActive(): boolean {
    return this.active;
  }

  get error(): string | undefined {
    return this.lastError;
  }

  get targetBundleId(): string {
    return this.activeTargetBundleId;
  }

  get isMutingSource(): boolean {
    return this.active && this.activeMuteSource;
  }

  resolveTargetAppLabel(bundleId: string): string {
    const clean = bundleId.trim();
    if (!clean) return '';
    return this.cachedAppNames.get(clean) ?? resolveKnownAppName(clean);
  }

  listCapturableApps(): Promise<CapturableAppInfo[]> {
    if (process.platform !== 'darwin') {
      return Promise.resolve([]);
    }
    const binPath = resolveAudioTapBinaryPath();
    if (!existsSync(binPath)) {
      return Promise.resolve([]);
    }

    const appPids = app
      .getAppMetrics()
      .map((m) => m.pid)
      .filter((pid) => Number.isFinite(pid) && pid > 0);
    const args = ['--list-apps', '--root-pid', String(process.pid)];
    if (appPids.length > 0) {
      args.push('--exclude-pids', appPids.join(','));
    }

    return new Promise((resolvePromise) => {
      execFile(binPath, args, { timeout: 3000 }, (err, stdout) => {
        if (err || !stdout) {
          resolvePromise([]);
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim()) as {
            apps?: CapturableAppInfo[];
          };
          if (Array.isArray(parsed.apps)) {
            for (const appInfo of parsed.apps) {
              if (appInfo.bundleId && appInfo.name) {
                this.cachedAppNames.set(appInfo.bundleId, appInfo.name);
              }
            }
            resolvePromise(parsed.apps);
            return;
          }
        } catch {
          // Ignore malformed output
        }
        resolvePromise([]);
      });
    });
  }

  start(targetBundleId = '', muteSource = false): boolean {
    const normalizedTarget = targetBundleId.trim();
    if (this.child) {
      if (
        this.activeTargetBundleId === normalizedTarget &&
        this.activeMuteSource === muteSource
      ) {
        return true;
      }
      // Hot-switch target app or mute-source mode without disturbing Gemini Live or outbound mic
      this.stop();
    }

    if (process.platform !== 'darwin') {
      this.lastError = 'La captura nativa de audio del sistema solo está disponible en macOS.';
      this.callbacks.onStateChange(false, this.lastError);
      return false;
    }

    const binPath = resolveAudioTapBinaryPath();
    if (!existsSync(binPath)) {
      this.lastError =
        'No se encontró el helper nativo loom-voice-audio-tap. Ejecuta yarn build:native.';
      this.callbacks.onStateChange(false, this.lastError);
      return false;
    }

    this.intentionalStop = false;
    this.activeTargetBundleId = normalizedTarget;
    this.activeMuteSource = muteSource;
    this.lastError = undefined;
    this.stdoutRemainder = Buffer.alloc(0);
    this.stderrLineBuf = '';
    this.levelTick = 0;

    const appPids = app
      .getAppMetrics()
      .map((m) => m.pid)
      .filter((pid) => Number.isFinite(pid) && pid > 0);
    const args = ['--root-pid', String(process.pid)];
    if (appPids.length > 0) {
      args.push('--exclude-pids', appPids.join(','));
    }
    if (normalizedTarget) {
      args.push('--include-bundle-id', normalizedTarget);
    }
    if (muteSource) {
      args.push('--mute-source');
    }

    try {
      const child = spawn(binPath, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.child = child;
      this.active = true;
      this.callbacks.onStateChange(true);

      child.stdout.on('data', (chunk: Buffer) => {
        this.handleStdoutData(chunk);
      });

      child.stderr.on('data', (chunk: Buffer) => {
        this.handleStderrData(chunk);
      });

      child.on('error', (err) => {
        this.lastError = err.message;
        this.cleanupAfterExit();
        this.callbacks.onStateChange(false, this.lastError);
      });

      child.on('exit', (code, signal) => {
        const wasIntentional = this.intentionalStop;
        const reportedError = this.lastError;
        this.cleanupAfterExit();
        if (!wasIntentional && code !== 0 && !reportedError) {
          this.lastError = `La captura de audio del sistema se detuvo (código ${code ?? signal ?? 'desconocido'}).`;
        }
        this.callbacks.onStateChange(false, wasIntentional ? undefined : this.lastError);
      });

      return true;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.cleanupAfterExit();
      this.callbacks.onStateChange(false, this.lastError);
      return false;
    }
  }

  stop(): void {
    this.intentionalStop = true;
    const child = this.child;
    this.cleanupAfterExit();

    if (child) {
      try {
        child.stdin.end();
      } catch {
        // Ignore
      }
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore
      }
    }

    this.lastError = undefined;
    this.callbacks.onStateChange(false);
  }

  private handleStdoutData(data: Buffer): void {
    const combined =
      this.stdoutRemainder.byteLength > 0
        ? Buffer.concat([this.stdoutRemainder, data])
        : data;

    let offset = 0;
    while (offset + FRAME_BYTES <= combined.byteLength) {
      const frame = new Uint8Array(FRAME_BYTES);
      combined.copy(frame, 0, offset, offset + FRAME_BYTES);
      offset += FRAME_BYTES;

      this.callbacks.onPcmChunk(frame);

      this.levelTick++;
      if (this.levelTick % 2 === 0) {
        this.callbacks.onLevel(computePcm16Rms(frame));
      }
    }

    this.stdoutRemainder =
      offset < combined.byteLength ? Buffer.from(combined.subarray(offset)) : Buffer.alloc(0);
  }

  private handleStderrData(data: Buffer): void {
    this.stderrLineBuf += data.toString('utf-8');
    let nlIdx = this.stderrLineBuf.indexOf('\n');
    while (nlIdx >= 0) {
      const line = this.stderrLineBuf.slice(0, nlIdx).trim();
      this.stderrLineBuf = this.stderrLineBuf.slice(nlIdx + 1);
      if (line) {
        this.handleHelperEvent(line);
      }
      nlIdx = this.stderrLineBuf.indexOf('\n');
    }
  }

  private handleHelperEvent(line: string): void {
    try {
      const evt = JSON.parse(line) as {
        type?: string;
        message?: string;
        code?: string;
      };
      if (evt.type === 'ready' || evt.type === 'waiting_for_app') {
        console.log('[SystemAudioTapManager] Ready:', line);
        this.lastError = undefined;
        this.active = true;
        this.callbacks.onStateChange(true);
      } else if (evt.type === 'audio_active') {
        console.log('[SystemAudioTapManager] Non-zero system audio detected:', line);
        this.lastError = undefined;
        this.callbacks.onStateChange(this.active);
      } else if (evt.type === 'permission_denied' && evt.message) {
        console.warn('[SystemAudioTapManager] Permission warning:', line);
        this.lastError = evt.message;
        this.callbacks.onStateChange(this.active, evt.message);
      } else if (evt.type === 'error' && evt.message) {
        console.error('[SystemAudioTapManager] Error:', line);
        this.lastError = evt.message;
        this.callbacks.onStateChange(false, evt.message);
      } else {
        console.log('[SystemAudioTapManager] Event:', line);
      }
    } catch {
      console.warn('[SystemAudioTapManager]', line);
    }
  }

  private cleanupAfterExit(): void {
    this.child = null;
    this.active = false;
    this.stdoutRemainder = Buffer.alloc(0);
    this.stderrLineBuf = '';
    this.callbacks.onLevel(0);
  }
}
