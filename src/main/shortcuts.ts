import { globalShortcut } from 'electron';
import type { ShortcutSettings } from '@shared/types';

export interface ShortcutHandlers {
  onToggleBypass: () => void;
  onToggleMute: () => void;
  onToggleOverlay: () => void;
}

export class GlobalShortcutManager {
  register(shortcuts: ShortcutSettings, handlers: ShortcutHandlers): void {
    globalShortcut.unregisterAll();

    this.safeRegister(shortcuts.toggleBypass, handlers.onToggleBypass);
    this.safeRegister(shortcuts.toggleMute, handlers.onToggleMute);
    this.safeRegister(shortcuts.toggleOverlay, handlers.onToggleOverlay);
  }

  unregisterAll(): void {
    globalShortcut.unregisterAll();
  }

  private safeRegister(accelerator: string, callback: () => void): void {
    const trimmed = accelerator.trim();
    if (!trimmed) return;
    try {
      const ok = globalShortcut.register(trimmed, callback);
      if (!ok) {
        console.warn(`[Shortcuts] Could not register shortcut: ${trimmed}`);
      }
    } catch (err) {
      console.warn(`[Shortcuts] Invalid shortcut "${trimmed}":`, err);
    }
  }
}
