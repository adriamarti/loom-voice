import { Menu, Tray, nativeImage } from 'electron';
import { translate, type ResolvedUiLocale } from '@shared/i18n';
import type { AudioMode, RuntimeState } from '@shared/types';

/**
 * Generates a crisp 18x18 (36x36 @2x) monochrome waveform template icon
 * directly from an RGBA bitmap so macOS Menu Bar renders light/dark automatically.
 */
function createTrayTemplateIcon(): Electron.NativeImage {
  const size = 36; // 18pt @2x Retina
  const buffer = Buffer.alloc(size * size * 4, 0);

  const bars: [number, number][] = [
    [6, 10],
    [12, 22],
    [18, 28],
    [24, 18],
    [30, 12],
  ];

  const barWidth = 3;
  for (const [cx, height] of bars) {
    const yStart = Math.floor((size - height) / 2);
    const yEnd = yStart + height;
    for (let y = yStart; y < yEnd; y++) {
      for (let x = cx - 1; x < cx - 1 + barWidth; x++) {
        if (x < 0 || x >= size || y < 0 || y >= size) continue;
        const idx = (y * size + x) * 4;
        buffer[idx] = 0;
        buffer[idx + 1] = 0;
        buffer[idx + 2] = 0;
        buffer[idx + 3] = 255;
      }
    }
  }

  const image = nativeImage.createFromBitmap(buffer, {
    width: size,
    height: size,
    scaleFactor: 2.0,
  });
  image.setTemplateImage(true);
  return image;
}

export interface TrayCallbacks {
  onShowMain: () => void;
  onToggleOverlay: () => void;
  onSetMode: (mode: AudioMode) => void;
  onToggleConnect: () => void;
  onQuit: () => void;
}

export class AppTray {
  private tray: Tray | null = null;
  private locale: ResolvedUiLocale = 'en';
  private lastState: RuntimeState | null = null;

  constructor(private readonly callbacks: TrayCallbacks) {}

  init(initialState: RuntimeState, locale: ResolvedUiLocale): void {
    this.locale = locale;
    const icon = createTrayTemplateIcon();
    this.tray = new Tray(icon);
    this.update(initialState);
  }

  setLocale(locale: ResolvedUiLocale): void {
    this.locale = locale;
    if (this.lastState) {
      this.update(this.lastState);
    }
  }

  update(state: RuntimeState): void {
    this.lastState = state;
    if (!this.tray) return;

    const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
      translate(this.locale, key, params);

    this.tray.setToolTip(t('tray.tooltip'));

    const isConnected = state.status === 'connected' || state.status === 'reconnecting';
    const modeLabel =
      state.mode === 'translate'
        ? t('tray.modeTranslating')
        : state.mode === 'bypass'
          ? t('tray.modeBypass')
          : t('tray.modeMuted');

    const menu = Menu.buildFromTemplate([
      {
        label: isConnected
          ? t('tray.statusActive', { mode: modeLabel })
          : t('tray.statusIdle'),
        enabled: false,
      },
      { type: 'separator' },
      {
        label: isConnected ? t('tray.disconnect') : t('tray.connect'),
        click: () => this.callbacks.onToggleConnect(),
      },
      { type: 'separator' },
      {
        label: t('tray.setTranslate'),
        type: 'radio',
        checked: state.mode === 'translate',
        click: () => this.callbacks.onSetMode('translate'),
      },
      {
        label: t('tray.setBypass'),
        type: 'radio',
        checked: state.mode === 'bypass',
        click: () => this.callbacks.onSetMode('bypass'),
      },
      {
        label: t('tray.setMute'),
        type: 'radio',
        checked: state.mode === 'mute',
        click: () => this.callbacks.onSetMode('mute'),
      },
      { type: 'separator' },
      {
        label: state.overlayVisible ? t('tray.hideOverlay') : t('tray.showOverlay'),
        click: () => this.callbacks.onToggleOverlay(),
      },
      {
        label: t('tray.openMain'),
        click: () => this.callbacks.onShowMain(),
      },
      { type: 'separator' },
      {
        label: t('tray.quit'),
        click: () => this.callbacks.onQuit(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }
}
