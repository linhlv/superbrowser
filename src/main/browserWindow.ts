import path from 'node:path';
import { app, BrowserWindow, screen, WebContentsView, type WebContents, type WebPreferences } from 'electron';
import type { AppState, Rect } from '../core/appState.ts';
import {
  findBarBounds, panelBounds, restoreBounds, tabBounds, toolbarBounds, TOP_H, type LayoutMode,
} from '../core/layout.ts';
import { IPC, type ErrorPageInfo, type FindResult, type TopPanel, type TopPanelRequest } from '../shared/types.ts';
import type { TabManager } from './tabManager.ts';

const DEFAULT_SIZE = { width: 1400, height: 900 };

export function createBrowserWindow(state: AppState): BrowserWindow {
  const bounds = restoreBounds(state.windowBounds, screen.getAllDisplays().map((d) => d.workArea), DEFAULT_SIZE);
  return new BrowserWindow({
    ...bounds,
    minWidth: 800,
    minHeight: 500,
    title: 'Superbrowser',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 16 },
    backgroundColor: '#1e1e22',
  });
}

/** Web preferences of our own pages (`dist/ui/*.html`): the UI preload, isolated and sandboxed. */
export function ownPagePreferences(): WebPreferences {
  return { preload: path.join(app.getAppPath(), 'dist', 'preload', 'ui.cjs'), contextIsolation: true, sandbox: true };
}

/** Loads our page `file` (`dist/ui/<file>`) into `wc`, which then only ever shows it; problems are logged. */
export function loadOwnPage(wc: WebContents, file: string, log: (msg: string) => void): void {
  // It only ever shows our page: a dropped file or link must not navigate it away.
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('console-message', ({ level, message, sourceId, lineNumber }) => {
    if (level === 'warning' || level === 'error') log(`${file} ${level}: ${message} (${path.basename(sourceId)}:${lineNumber})`);
  });
  wc.on('preload-error', (_e, preloadPath, error) => log(`${file} preload ${preloadPath} failed: ${error.message}`));
  wc.on('render-process-gone', (_e, details) => log(`${file} renderer gone: ${details.reason}`));
  wc.loadFile(path.join(app.getAppPath(), 'dist', 'ui', file)).catch((e: unknown) => log(`${file} failed to load: ${String(e)}`));
}

/** A view showing one of our own pages (`dist/ui/<file>`) with the UI preload. */
function createPageView(win: BrowserWindow, file: string, log: (msg: string) => void): WebContentsView {
  const view = new WebContentsView({ webPreferences: ownPagePreferences() });
  view.setBackgroundColor('#00000000'); // whatever is below shows until the page paints
  win.contentView.addChildView(view);
  loadOwnPage(view.webContents, file, log);
  return view;
}

/**
 * The sidebar + bottom bar page, filling the whole window. Must be added before any tab view:
 * child views stack in insertion order, so the tabs then sit on top of it.
 */
export function createUiView(win: BrowserWindow, log: (msg: string) => void): WebContentsView {
  return createPageView(win, 'index.html', log);
}

/**
 * Back, forward, reload and the address field, in a strip above the page. Its own view (added right after the UI view,
 * so tab views stack above it) because the address suggestions drop down over the page: while they show, the view
 * grows to fit them and is raised over the tabs; when they close it shrinks back to the strip and returns below them
 * (so a page in HTML full screen covers it).
 */
export class Toolbar {
  readonly view: WebContentsView;
  private readonly win: BrowserWindow;
  /** What the page asked for: 0 for just the strip, else the height down to the suggestions card. */
  private height = 0;
  private mode: LayoutMode = { tabsPosition: 'left', sidebarVisible: true };

  constructor(win: BrowserWindow, log: (msg: string) => void) {
    this.win = win;
    this.view = createPageView(win, 'toolbar.html', log);
    // A crashed or reloading page can't ask to shrink: never leave a transparent view over the page.
    const reset = () => this.setHeight(0);
    this.view.webContents.on('render-process-gone', reset);
    this.view.webContents.on('did-start-loading', reset);
  }

  get expanded(): boolean { return this.height > TOP_H; }

  /** The page asked for a new height: grows (and rises over the tabs) or shrinks back to the strip. */
  setHeight(height: number): void {
    const wasExpanded = this.expanded;
    this.height = height;
    if (this.expanded && !wasExpanded) this.win.contentView.addChildView(this.view); // to the top
    else if (!this.expanded && wasExpanded) this.win.contentView.addChildView(this.view, 1); // back above the UI view
    this.layout(this.mode);
  }

  /**
   * Where a point in this view lands on the page below it (same left edge; the page starts `TOP_H` lower), or null if
   * it is on the strip itself.
   */
  toPage(x: number, y: number): { x: number; y: number } | null {
    return y >= TOP_H ? { x, y: y - TOP_H } : null;
  }

  /** A page in HTML full screen covers the strip; hidden meanwhile so its drag region can't catch clicks on the page. */
  setPageFullScreen(on: boolean): void {
    this.view.setVisible(!on);
  }

  layout(mode: LayoutMode): void {
    this.mode = mode;
    if (this.win.isDestroyed()) return;
    const [width = 0, height = 0] = this.win.getContentSize();
    this.view.setBounds(toolbarBounds({ width, height }, mode, this.height));
  }
}

/**
 * Find in page: a small view over the top-right corner of the tab it searches, hidden until opened.
 * Tab views are added on top of earlier views, so it is raised whenever it is shown.
 */
export class FindBar {
  readonly view: WebContentsView;
  private readonly win: BrowserWindow;
  /** The page being searched while the bar is open, else null. */
  private target: WebContents | null = null;
  /** What the bar's field holds: searched again when the bar reopens, as in Chrome. */
  private text = '';
  /** The page and text of the current find session; a different one starts a new session. */
  private session: { page: WebContents; text: string } | null = null;
  private readonly wired = new WeakSet<WebContents>();

  constructor(win: BrowserWindow, log: (msg: string) => void) {
    this.win = win;
    this.view = createPageView(win, 'find.html', log);
    this.view.setVisible(false);
    this.view.setBorderRadius(10);
  }

  /** Shows the bar over `page`, focuses its field and repeats the last search there. */
  open(page: WebContents): void {
    if (this.target !== page) this.close(false);
    this.target = page;
    if (!this.wired.has(page)) {
      this.wired.add(page);
      page.on('found-in-page', (_e, r) => {
        if (page === this.target) this.sendResult({ active: r.activeMatchOrdinal, matches: r.matches });
      });
    }
    this.win.contentView.addChildView(this.view); // re-adding moves it to the top
    this.view.setVisible(true);
    this.view.webContents.focus();
    this.view.webContents.send(IPC.findFocus);
    if (this.text && this.session === null) this.find(this.text, true);
  }

  /** Hides the bar and clears the highlights; with `focusPage`, the searched page gets the keyboard back. */
  close(focusPage: boolean): void {
    const page = this.target;
    this.target = null;
    this.session = null;
    this.view.setVisible(false);
    if (!page || page.isDestroyed()) return;
    page.stopFindInPage('clearSelection');
    if (focusPage) page.focus();
  }

  /** Typing in the bar (new text: new session) or stepping with Enter / ⇧Enter (same text). */
  find(text: string, forward: boolean): void {
    const page = this.target;
    this.text = text;
    if (!page || page.isDestroyed()) return;
    if (text === '') {
      this.session = null;
      page.stopFindInPage('clearSelection');
      this.sendResult({ active: 0, matches: 0 });
      return;
    }
    const newSession = this.session?.page !== page || this.session.text !== text;
    this.session = { page, text };
    page.findInPage(text, { forward, findNext: newSession });
  }

  /** ⌘G / ⇧⌘G: the next or previous match of the last search, opening the bar if needed. */
  findAgain(page: WebContents, forward: boolean): void {
    if (this.target !== page) this.open(page);
    else if (this.text) this.find(this.text, forward);
  }

  /** Call after the tabs changed: closes the bar if its page is no longer the active one, else keeps it on top. */
  follow(active: WebContents | null): void {
    if (this.target === null) return;
    if (this.target !== active) this.close(false);
    else if (this.win.contentView.children.at(-1) !== this.view) this.win.contentView.addChildView(this.view);
  }

  layout(tab: Rect): void {
    this.view.setBounds(findBarBounds(tab));
  }

  private sendResult(result: FindResult): void {
    if (!this.view.webContents.isDestroyed()) this.view.webContents.send(IPC.findResult, result);
  }
}

/**
 * With tabs on top: Bookmarks, History, Passwords or Downloads dropped down from its toolbar button over the page's
 * top-right corner (`panel.html`, the same lists as the sidebar's). Hidden while closed; raised to the top when shown.
 * It closes on Esc, on its button or shortcut again, when a row opens a page, and when the keyboard moves elsewhere in
 * the window (a click on the page, the toolbar or the tabs). It stays open while the window itself is inactive, so a
 * sheet it asks for (delete a password, a folder) or a switch to another app doesn't close it.
 */
export class Panel {
  readonly view: WebContentsView;
  private readonly win: BrowserWindow;
  private shown: TopPanel | null = null;
  /** What the page asked for (its content's height); kept within the page by `panelBounds`. */
  private height = 560;
  private tab: Rect = { x: 0, y: 0, width: 0, height: 0 };
  /** The panel that last closed because it lost the keyboard, and when (a press on its own button does that first). */
  lastBlurClose: { panel: TopPanel; at: number } | null = null;
  /** Called after the panel opened or closed (main pushes state so the toolbar button follows). */
  onChange: () => void = () => {};
  /** Where the keyboard goes when the panel closes while holding it. */
  focusPage: () => void = () => {};

  constructor(win: BrowserWindow, log: (msg: string) => void) {
    this.win = win;
    this.view = createPageView(win, 'panel.html', log);
    this.view.setVisible(false);
    this.view.setBorderRadius(10);
    const wc = this.view.webContents;
    wc.on('blur', () => {
      // After the focus has settled: still in this window, but no longer in the panel.
      setTimeout(() => {
        const open = this.shown;
        if (open === null || this.win.isDestroyed() || !this.win.isFocused() || wc.isDestroyed() || wc.isFocused()) return;
        this.lastBlurClose = { panel: open, at: Date.now() };
        this.close();
      }, 0);
    });
    wc.on('render-process-gone', () => this.close());
  }

  get open(): TopPanel | null { return this.shown; }

  /** Shows `request.panel` (or switches to it) and gives it the keyboard. */
  show(request: TopPanelRequest): void {
    const was = this.shown;
    this.shown = request.panel;
    this.lastBlurClose = null;
    this.win.contentView.addChildView(this.view); // to the top
    this.layout(this.tab);
    this.view.setVisible(true);
    this.view.webContents.focus();
    this.send(request);
    if (was !== request.panel) this.onChange();
  }

  close(): void {
    if (this.shown === null) return;
    const hadKeyboard = !this.view.webContents.isDestroyed() && this.view.webContents.isFocused();
    this.shown = null;
    this.view.setVisible(false);
    this.send(null);
    if (hadKeyboard) this.focusPage();
    this.onChange();
  }

  setHeight(height: number): void {
    this.height = height;
    this.layout(this.tab);
  }

  layout(tab: Rect): void {
    this.tab = tab;
    if (this.shown !== null) this.view.setBounds(panelBounds(tab, this.height));
  }

  private send(request: TopPanelRequest | null): void {
    if (!this.view.webContents.isDestroyed()) this.view.webContents.send(IPC.topPanel, request);
  }
}

/**
 * Our error page (`error.html`) over the shown tab while its page failed to load: Electron's own error page is empty.
 * It sits right above that tab's view, so the find bar, the panel and the address suggestions stay above it, and
 * follows the shown tab (another tab's failure, or none).
 */
export class ErrorView {
  readonly view: WebContentsView;
  private readonly win: BrowserWindow;
  private info: ErrorPageInfo | null = null;

  constructor(win: BrowserWindow, log: (msg: string) => void) {
    this.win = win;
    this.view = createPageView(win, 'error.html', log);
    this.view.setVisible(false);
    this.view.setBorderRadius(10);
    this.view.webContents.on('did-finish-load', () => this.send());
  }

  /** Call after the tabs changed: `info` is the shown tab's error page (null: none), `tab` that tab's view. */
  follow(info: ErrorPageInfo | null, tab: WebContentsView | null): void {
    const wasFocused = !this.view.webContents.isDestroyed() && this.view.webContents.isFocused();
    if (info === null || tab === null) {
      if (this.info === null) return;
      this.info = null;
      this.view.setVisible(false);
      this.send();
      if (wasFocused) openContents(tab)?.focus(); // Back or a reload left the page: the keyboard goes with it
      return;
    }
    const isNew = this.info?.seq !== info.seq;
    this.info = info;
    this.placeAbove(tab);
    if (isNew) this.send();
    this.view.setVisible(true);
    // The page had the keyboard (it was just loaded from the address field): its error page takes it.
    if (isNew && openContents(tab)?.isFocused()) this.view.webContents.focus();
  }

  layout(tab: Rect): void {
    this.view.setBounds(tab);
  }

  /** Right above `tab`, unless already above it (a hidden tab view between them doesn't matter). */
  private placeAbove(tab: WebContentsView): void {
    const views = () => this.win.contentView.children;
    const at = views().indexOf(tab);
    if (at < 0 || views().indexOf(this.view) > at) return;
    this.win.contentView.removeChildView(this.view);
    this.win.contentView.addChildView(this.view, views().indexOf(tab) + 1);
  }

  private send(): void {
    if (!this.view.webContents.isDestroyed()) this.view.webContents.send(IPC.errorPage, this.info);
  }
}

/** A view's page, unless it is closed. */
function openContents(view: WebContentsView | null): WebContents | null {
  const wc = view?.webContents as WebContents | undefined;
  return wc && !wc.isDestroyed() ? wc : null;
}

export function layoutWindow(
  win: BrowserWindow, ui: WebContentsView, toolbar: Toolbar, findBar: FindBar, panel: Panel, errorView: ErrorView, tabs: TabManager,
  mode: LayoutMode,
): void {
  const [width = 0, height = 0] = win.getContentSize();
  ui.setBounds({ x: 0, y: 0, width, height });
  toolbar.layout(mode);
  const rect = tabBounds({ width, height }, mode);
  tabs.layout(rect);
  findBar.layout(rect);
  panel.layout(rect);
  errorView.layout(rect);
}
