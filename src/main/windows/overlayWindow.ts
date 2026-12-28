import { BrowserWindow, screen } from 'electron';
import { join } from 'path';

export function createOverlayWindow(): BrowserWindow {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: workW, height: workH, x: workX, y: workY } = primaryDisplay.workArea;

  const overlayW = 480;
  const overlayH = 240;

  const win = new BrowserWindow({
    width: overlayW,
    height: overlayH,
    minWidth: 340,
    minHeight: 160,
    x: Math.round(workX + workW - overlayW - 24),
    y: Math.round(workY + workH - overlayH - 24),
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: true,
    resizable: true,
    fullscreenable: false,
    vibrancy: process.platform === 'darwin' ? 'under-window' : undefined,
    visualEffectState: process.platform === 'darwin' ? 'active' : undefined,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.platform === 'darwin') {
    win.setAlwaysOnTop(true, 'floating', 1);
    win.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
  }

  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (devUrl) {
    void win.loadURL(`${devUrl}/overlay.html`);
  } else {
    void win.loadFile(join(__dirname, '../renderer/overlay.html'));
  }

  return win;
}
