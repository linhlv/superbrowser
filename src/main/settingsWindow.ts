import { BrowserWindow } from 'electron';
import { acceptsCommand, parseUiCommand } from '../core/uiProtocol.ts';
import { IPC, type UiCommand, type UiState } from '../shared/types.ts';
import { loadOwnPage, ownPagePreferences } from './browserWindow.ts';

/**
 * The Settings window (⌘,): one at a time, a small window of its own (not a sheet, so the browser stays usable while
 * it is open). It shows the settings from each state push and sends only settings commands (`acceptsCommand`).
 */
export class SettingsWindow {
  private win: BrowserWindow | null = null;
  private last: UiState | null = null;
  private readonly log: (msg: string) => void;
  private readonly run: (cmd: UiCommand) => void;

  constructor(log: (msg: string) => void, run: (cmd: UiCommand) => void) {
    this.log = log;
    this.run = run;
  }

  owns(win: BrowserWindow): boolean {
    return this.win === win;
  }

  open(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.show();
      this.win.focus();
      return;
    }
    const win = new BrowserWindow({
      width: 520, height: 540, useContentSize: true, show: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      title: 'Settings', backgroundColor: '#26262b', webPreferences: ownPagePreferences(),
    });
    this.win = win;
    win.on('closed', () => { if (this.win === win) this.win = null; });
    const wc = win.webContents;
    wc.ipc.on(IPC.command, (_e, raw: unknown) => {
      const cmd = parseUiCommand(raw, new Set());
      if (cmd && acceptsCommand('settings', cmd)) this.run(cmd);
      else this.log('ignored an invalid Settings command');
    });
    wc.on('did-finish-load', () => { if (this.last) wc.send(IPC.state, this.last); });
    loadOwnPage(wc, 'settings.html', this.log);
    win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show(); });
  }

  /** The latest state, for the settings it shows. */
  push(state: UiState): void {
    this.last = state;
    const wc = this.win && !this.win.isDestroyed() ? this.win.webContents : null;
    if (wc && !wc.isLoading()) wc.send(IPC.state, state);
  }
}
