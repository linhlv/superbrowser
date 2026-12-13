import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, Menu, Notification, safeStorage, systemPreferences, type WebContents, type WebContentsView } from 'electron';
import { isWebUrl, toNavigableUrl } from '../core/address.ts';
import {
  addBookmark, addFolder, findByUrl, findNode, flattenBookmarks, folderChoices, moveNode, removeByUrl, removeNode, renameNode, type BookmarkTree,
} from '../core/bookmarks.ts';
import type { HistoryEntry } from '../core/history.ts';
import { chromeMajor, userAgent } from '../core/identity.ts';
import {
  addPin, forgetUnpinned, keyOf, movePin, pinKey, placePin, pinLabel, pinTarget, rememberShown, removePin, tabPinState, withFavicon, withTitle, type Pin,
} from '../core/pins.ts';
import { mergeProfiles, profileLabel, setDisplayName, withDisplayNames } from '../core/profiles.ts';
import { createStore } from '../core/store.ts';
import { sameSavedTabs } from '../core/tabs.ts';
import { downloadsOf } from '../core/downloads.ts';
import { bookmarkMenuSpec, historyMenuSpec, loginMenuSpec } from '../core/libraryMenus.ts';
import { sectionToggle, topPanelToggle, withSection } from '../core/sections.ts';
import { showsWindowButtons, tabsOnTop, windowButtonPosition, type LayoutMode } from '../core/layout.ts';
import { splitWords } from '../core/searchText.ts';
import { trailingThrottle } from '../core/throttle.ts';
import { inlineCompletion, rankSuggestions } from '../core/suggest.ts';
import { acceptsCommand, barPins, barProfiles, parseUiCommand, type UiSource } from '../core/uiProtocol.ts';
import {
  IPC, type BookmarkNode, type DownloadState, type LibraryReply, type LoginRow, type Section, type TabsPosition, type TopPanel, type UiCommand,
  type UiState,
} from '../shared/types.ts';
import { createBrowserWindow, createUiView, ErrorView, FindBar, layoutWindow, Panel, Toolbar } from './browserWindow.ts';
import { handleCertificateErrors } from './certErrors.ts';
import { newProfileInChrome, openProfileInChrome, readChromeProfiles } from './chrome.ts';
import { ImportFlow } from './importFlow.ts';
import { HistoryRecorder } from './historyRecorder.ts';
import { Library } from './library.ts';
import { buildAddProfileMenu, buildLibraryMenu, buildMenu, buildPinMenu, buildTabMenu, type MenuContext } from './menu.ts';
import { Logins, type LoginCrypto } from './logins.ts';
import { isPopupWindow } from './pages.ts';
import { configurePasswords } from './passwords.ts';
import { configurePdfFiles, pdfUrlFor, registerPdfScheme } from './pdfFiles.ts';
import { ProfileManager } from './profileManager.ts';
import { configureSessions, openListedDownload, removeListedDownload, revealDownload, setSharePicker } from './sessions.ts';
import { SettingsWindow } from './settingsWindow.ts';
import { SharePicker } from './sharePicker.ts';
import { TabManager } from './tabManager.ts';

app.userAgentFallback = userAgent(chromeMajor(process.versions.chrome));

/** Kept across runs (the packaged app's stderr goes nowhere): ~/Library/Logs/Superbrowser/main.log, the run before in main.old.log. */
let logFile: fs.WriteStream | null = null; // opened once this is the only instance (see the end)
const log = (msg: string): void => {
  console.error(`Superbrowser: ${msg}`);
  logFile?.write(`${new Date().toISOString()} ${msg}\n`);
};

function openLogFile(): fs.WriteStream | null {
  try {
    const dir = app.getPath('logs');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'main.log');
    if (fs.existsSync(file)) fs.renameSync(file, path.join(dir, 'main.old.log'));
    const stream = fs.createWriteStream(file, { flags: 'a' });
    stream.on('error', () => {}); // logging must never take the app down
    return stream;
  } catch {
    return null;
  }
}

/** For logging an untrusted IPC payload: never throws, never huge. */
function describe(value: unknown): string {
  let text: string;
  try { text = JSON.stringify(value) ?? String(value); } catch { text = String(value); }
  return text.length > 200 ? text.slice(0, 200) + '…' : text;
}

/** A rejected promise nobody awaits: logged, not an unhandled rejection. */
const logFailure = (what: string) => (e: unknown): void => log(`${what} failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);

/** Startup loads each visible profile's active tab, the shown one first and the others this far apart. */
const STARTUP_STAGGER_MS = 300;

/** Visits older than the retention window are pruned when a profile's history opens, and this often after. */
const HISTORY_PRUNE_INTERVAL_MS = 24 * 3600e3;

/** History entries matching the typed words that suggestions are ranked from, and rows per History section page. */
const SUGGEST_CANDIDATES = 50, HISTORY_PAGE_SIZE = 100;

/** Visits and titles recorded in the shown profile reach the UI at most this often (trailing, so the last one lands). */
const HISTORY_NOTICE_MS = 1500;

/** Zoom levels (factor 1.2^level) step by half a level; Chromium allows factors 0.25–5. */
const ZOOM_STEP = 0.5, MIN_ZOOM = -7.5, MAX_ZOOM = 8.5;

function start(): void {
  const store = createStore(path.join(app.getPath('userData'), 'state.json'));
  const state = store.load();
  // Each profile's bookmarks and history, opened on first use.
  const library = new Library(app.getPath('userData'), log);
  const recorder = new HistoryRecorder(library, log);
  let win: BrowserWindow | null = null;
  let downloads: DownloadState[] = [];
  /** Each pin's remembered tab (by pin key): the tab last shown on the pin's host in its profile. This run only. */
  let remembered: ReadonlyMap<string, number> = new Map();
  /** Set once the UI exists; downloads only start from pages, after that. */
  let pushState = (): void => {};
  /** Set once the tabs exist; pages (and so screen-share requests) only exist after that. */
  let picker: SharePicker | null = null;

  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.on('before-quit', () => {
    try {
      store.flush();
    } catch (e) {
      log(`could not save state: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  app.on('will-quit', () => library.closeAll());
  app.on('window-all-closed', () => app.quit());
  setInterval(() => library.pruneAll(), HISTORY_PRUNE_INTERVAL_MS).unref();

  const profileName = (dir: string): string => {
    const found = state.knownProfiles.find((p) => p.dir === dir);
    return found ? profileLabel(found, state.displayNames) : dir;
  };

  registerPdfScheme(); // before ready
  void app.whenReady().then(() => {
    configurePdfFiles(app.getPath('userData'), () => app.getPath('downloads'), log);
    configureSessions({
      log,
      mainWindow: () => win,
      // `tabs` is created below; sessions (and so permission requests) only exist once it has made a tab.
      shownProfile: () => tabs.snapshot().dir || null,
      profileName,
      getPermissions: () => state.permissions,
      setPermissions: (p) => {
        state.permissions = p;
        store.save(state);
      },
      downloadsDir: () => app.getPath('downloads'),
      onDownloadsChanged: (list) => {
        downloads = list;
        pushState();
      },
      notify: (title, body) => {
        if (Notification.isSupported()) new Notification({ title, body }).show();
      },
      // A new tab of the download's profile: shown at once if that profile is on screen, else added behind its active tab.
      openPdf: (dir, file) => {
        const url = pdfUrlFor(dir, file);
        const shown = tabs.snapshot().dir === dir;
        if (url === null || tabs.newTab(url, { dir, activate: shown }) === null) log(`could not open the downloaded PDF ${file} in profile ${dir}`);
      },
      pickDisplayMedia: (request, dir, callback) => {
        if (picker) picker.request(request, dir, callback);
        else callback(null);
      },
    });
    setSharePicker(state.settings.sharePicker); // before any profile session exists
    handleCertificateErrors(log);

    state.knownProfiles = mergeProfiles(readChromeProfiles(), state.knownProfiles);

    const window = createBrowserWindow(state);
    win = window;
    const ui = createUiView(window, log); // before any tab view, so it stays below them
    const toolbar = new Toolbar(window, log); // right above the UI view, below the tabs (raised while suggesting)
    const findBar = new FindBar(window, log);
    const panel = new Panel(window, log); // tabs on top: the library lists drop down over the page from here
    const errorView = new ErrorView(window, log); // over a tab whose page failed to load
    const mode = (): LayoutMode => ({ tabsPosition: state.settings.tabsPosition, sidebarVisible: state.sidebarVisible });
    /** The traffic lights: where there is room for them (the left sidebar's top, the tab strip or the toolbar's left end). */
    const placeWindowButtons = (): void => {
      window.setWindowButtonVisibility(showsWindowButtons(mode()));
      window.setWindowButtonPosition(windowButtonPosition(mode()));
    };
    placeWindowButtons();
    const settingsWindow = new SettingsWindow(log, (cmd) => run(cmd, null));

    pushState = (): void => {
      if (ui.webContents.isDestroyed()) return;
      const snap = tabs.snapshot();
      const canBookmark = snap.dir !== '' && isWebUrl(snap.url);
      let bookmarked = false;
      try {
        bookmarked = canBookmark && findByUrl(library.bookmarks(snap.dir), snap.url) !== null;
      } catch (e) {
        log(`could not read the bookmarks of ${snap.dir}: ${e instanceof Error ? e.message : String(e)}`);
      }
      const uiState: UiState = {
        profiles: barProfiles(profiles.visible, state.displayNames),
        pins: barPins(state.pins, profiles.visible, state.displayNames, snap),
        activeProfile: snap.dir,
        tabs: snap.tabs.map((t) => ({ ...t, ...tabPinState(state.pins, snap.dir, t.url) })),
        activeTabId: snap.activeTabId,
        url: snap.url,
        addressUrl: snap.addressUrl,
        canGoBack: snap.canGoBack,
        canGoForward: snap.canGoForward,
        canBookmark,
        bookmarked,
        sidebarVisible: state.sidebarVisible,
        showNames: state.showNames,
        openSections: state.openSections,
        downloads: downloadsOf(downloads, snap.dir), // other profiles' file names stay out of view (screen sharing)
        settings: state.settings,
        openPanel: panel.open,
      };
      ui.webContents.send(IPC.state, uiState);
      if (!toolbar.view.webContents.isDestroyed()) toolbar.view.webContents.send(IPC.state, uiState);
      if (!panel.view.webContents.isDestroyed()) panel.view.webContents.send(IPC.state, uiState);
      settingsWindow.push(uiState);
    };
    /** Sends to the UI view unless it is gone (the window is closing). */
    const toUi = (channel: string, ...args: unknown[]): void => {
      if (!ui.webContents.isDestroyed()) ui.webContents.send(channel, ...args);
    };
    /** Sends to the UI view and the panel view (tabs on top), which both show the library lists. */
    const toLists = (channel: string, ...args: unknown[]): void => {
      toUi(channel, ...args);
      if (!panel.view.webContents.isDestroyed()) panel.view.webContents.send(channel, ...args);
    };
    /** The shown profile's bookmarks or history changed: an open section refetches, the address bar's star follows. */
    const libraryChanged = (): void => {
      toLists(IPC.libraryChanged);
      pushState();
    };

    // Saved logins: passwords only ever stored encrypted by safeStorage (the Keychain); no plaintext fallback.
    const loginCrypto: LoginCrypto = {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (s) => safeStorage.encryptString(s).toString('base64'),
      decrypt: (b) => safeStorage.decryptString(Buffer.from(b, 'base64')),
    };
    if (!safeStorage.isEncryptionAvailable()) log('safeStorage encryption is not available: logins will not be saved');
    const logins = new Logins(app.getPath('userData'), log, loginCrypto);
    configurePasswords({
      log,
      logins,
      mainWindow: () => win,
      // `tabs` is created below; pages (and so login messages) only exist once it has made a tab.
      shownProfile: () => tabs.snapshot().dir || null,
      profileName,
      // The page's own profile, never whichever happens to be shown: switched to first if needed.
      showPasswords: (dir) => {
        if (shownDir() !== dir) tabs.showProfile(dir);
        if (shownDir() !== dir) {
          log(`not opening the passwords of ${dir}: its profile can't be shown`);
          return;
        }
        showPanel('passwords', 'show', null);
      },
      loginsChanged: libraryChanged,
    });

    const tabs: TabManager = new TabManager(window, () => {
      // Merge so tabs of profiles not loaded this run (hidden ones) are kept. Saved only when something saved
      // changed: loading and favicon events come often and must not keep postponing the write.
      const saved = { ...state.tabs, ...tabs.savedState() };
      const activeProfile = tabs.snapshot().dir || state.activeProfile;
      if (activeProfile !== state.activeProfile || !sameSavedTabs(state.tabs, saved)) {
        state.tabs = saved;
        state.activeProfile = activeProfile;
        store.save(state);
      }
      // A pin follows its host: the shown tab on a pinned host becomes that pin's tab. Each shown pin's tab (shown
      // or not) lends the pin its favicon, so a background Gmail's unread badge reaches its tile.
      const snap = tabs.snapshot();
      noteShownTab(snap);
      let pins = state.pins;
      for (const pin of state.pins) {
        if (!profiles.dirs.has(pin.dir)) continue;
        const key = keyOf(pin);
        const t = pinTarget(pin, tabs.tabsOf(pin.dir), remembered.get(key) ?? null);
        if (t.kind === 'tab') {
          pins = withFavicon(pins, key, tabs.faviconOf(t.id));
          pins = withTitle(pins, key, tabs.titleOf(pin.dir, t.id));
        }
      }
      if (pins !== state.pins) {
        state.pins = pins;
        store.save(state);
      }
      syncPinTabItem(snap);
      findBar.follow(tabs.activeWebContents()); // switching tab or profile closes the find bar
      errorView.follow(tabs.shownErrorPage(), tabs.activeView());
      pushState();
    }, log, profileName, recorder);
    picker = new SharePicker({
      log,
      mainWindow: () => win,
      tabs,
      profiles: () => profiles.visible.map((p) => ({ dir: p.dir, label: profileLabel(p, state.displayNames), color: p.color })),
    });
    const profiles = new ProfileManager({
      state,
      tabs,
      window,
      log,
      rebuildMenu: () => rebuildMenu(),
      editDisplayName: (dir) => {
        window.focus();
        ui.webContents.focus();
        toUi(IPC.editProfileName, dir);
      },
      saveAndPush: () => {
        store.save(state);
        pushState();
      },
    });
    const imports = new ImportFlow({
      window,
      log,
      activeProfile: () => withDisplayNames(profiles.visible, state.displayNames).find((p) => p.dir === tabs.snapshot().dir) ?? null,
      visibleProfiles: () => withDisplayNames(profiles.visible, state.displayNames),
      reloadProfile: (dir) => tabs.reloadProfile(dir),
      library,
      libraryChanged,
    });

    // Pinned tabs: saved sites (profile + URL) in the bar. A pin's tab is only ever opened in the pin's own profile,
    // through TabManager; pins of hidden profiles are left out of the bar, the menu and ⌥⌘N.
    type Snapshot = ReturnType<TabManager['snapshot']>;
    const noteShownTab = (snap: Snapshot = tabs.snapshot()): void => {
      remembered = rememberShown(remembered, state.pins, { dir: snap.dir, tabId: snap.activeTabId, url: snap.url });
    };
    const isPinned = (pin: Pin): boolean => {
      const key = pinKey(pin.dir, pin.url);
      return key !== null && state.pins.some((p) => keyOf(p) === key);
    };
    /** What pinning the shown profile's tab `id` would save; null if the shown profile has no such tab. */
    const pinOfTab = (id: number | null, snap: Snapshot = tabs.snapshot()): Pin | null => {
      const tab = snap.tabs.find((t) => t.id === id);
      return tab && snap.dir ? { dir: snap.dir, url: tab.url, title: tab.title, favicon: tab.favicon } : null;
    };
    /** The Tab menu's "Pinned to Bar" checkbox for the main window's active tab. */
    const activeTabPinState = (snap: Snapshot = tabs.snapshot()): { canPin: boolean; pinned: boolean } => {
      const pin = pinOfTab(snap.activeTabId, snap);
      return { canPin: pin !== null && pinKey(pin.dir, pin.url) !== null, pinned: pin !== null && isPinned(pin) };
    };
    /** Electron flips the checkbox on click, and the active tab changes without a menu rebuild: set it from the pins. */
    const syncPinTabItem = (snap?: Snapshot): void => {
      const item = Menu.getApplicationMenu()?.getMenuItemById('pinTab');
      if (!item) return;
      const { canPin, pinned } = activeTabPinState(snap);
      item.checked = pinned;
      item.enabled = canPin;
    };
    /** Shown pins only (visible profiles), in bar order, numbered for ⌥⌘1…⌥⌘9. */
    const shownPins = () => barPins(state.pins, profiles.visible, state.displayNames, tabs.snapshot());
    const pinsChanged = (): void => {
      store.save(state);
      remembered = forgetUnpinned(remembered, state.pins);
      noteShownTab(); // a tab pinned while shown is that pin's tab from now on
      rebuildMenu();
      pushState();
    };
    /** Pins the tab's site in its profile, or unpins it if that site is pinned there already. */
    const togglePin = (pin: Pin): void => {
      const key = pinKey(pin.dir, pin.url);
      if (key === null) return;
      state.pins = isPinned(pin) ? removePin(state.pins, key) : addPin(state.pins, pin);
      pinsChanged();
    };
    /** Shows the pin's profile and its tab: the remembered one, else the first on its host, else a new one. */
    const openPin = (pin: Pin): void => {
      if (!profiles.dirs.has(pin.dir)) return;
      const t = pinTarget(pin, tabs.tabsOf(pin.dir), remembered.get(keyOf(pin)) ?? null);
      if (t.kind === 'open') {
        tabs.showNewTab(pin.dir, t.url);
        return;
      }
      const snap = tabs.snapshot();
      if (snap.dir !== pin.dir || snap.activeTabId !== t.id) tabs.showTab(pin.dir, t.id); // a selected pin does nothing
    };
    const shownPin = (key: string): Pin | null => state.pins.find((p) => keyOf(p) === key && profiles.dirs.has(p.dir)) ?? null;
    const showPinMenu = (key: string): void => {
      if (!shownPin(key)) {
        log(`ignored a menu for pin ${key}: not shown`);
        return;
      }
      const moved = (step: -1 | 1) => movePin(state.pins, key, step, profiles.dirs);
      buildPinMenu({
        canMoveLeft: moved(-1) !== null,
        canMoveRight: moved(1) !== null,
        unpin: () => {
          state.pins = removePin(state.pins, key);
          pinsChanged();
        },
        move: (step) => {
          const next = moved(step);
          if (next) {
            state.pins = next;
            pinsChanged();
          }
        },
      }).popup({ window });
    };
    const showTabMenu = (id: number): void => {
      const pin = pinOfTab(id);
      if (!pin) {
        log(`ignored a menu for tab ${id}: not in the shown profile`);
        return;
      }
      buildTabMenu({
        horizontal: tabsOnTop(mode()),
        canPin: pinKey(pin.dir, pin.url) !== null,
        pinned: isPinned(pin),
        canMoveUp: tabs.canMoveTab(id, -1),
        canMoveDown: tabs.canMoveTab(id, 1),
        togglePin: () => togglePin(pin),
        move: (step) => tabs.moveTab(id, step),
        close: () => tabs.closeTab(id),
      }).popup({ window });
    };

    tabs.onFullScreen = (on) => {
      toolbar.setPageFullScreen(on);
      if (on) panel.close();
    };
    panel.onChange = () => pushState();
    panel.focusPage = () => tabs.activeWebContents()?.focus();
    const relayout = () => layoutWindow(window, ui, toolbar, findBar, panel, errorView, tabs, mode());
    relayout();

    const setSidebarVisible = (visible: boolean): void => {
      state.sidebarVisible = visible;
      store.save(state);
      relayout();
      placeWindowButtons();
      pushState();
    };

    /** Settings › Tabs: the sidebar on the left or right, or a strip on top with the library lists as toolbar panels. */
    const setTabsPosition = (position: TabsPosition): void => {
      if (state.settings.tabsPosition === position) return;
      state.settings = { ...state.settings, tabsPosition: position };
      store.save(state);
      panel.close();
      relayout();
      placeWindowButtons();
      rebuildMenu();
      pushState();
    };

    /** The toolbar's address field focused (⌘T, ⌘L), in the main window even if a popup had focus. */
    const focusAddress = (): void => {
      window.focus();
      toolbar.view.webContents.focus();
      toolbar.view.webContents.send(IPC.focusAddress);
    };

    // Bookmarks and history: every command and menu item acts on the profile shown when it arrives.
    const shownDir = (): string | null => tabs.snapshot().dir || null;

    // A visit or title recorded in the shown profile (never another one): an open History section scrolled to the
    // top and not searching refetches its first page. Not libraryChanged, which reloads everything unconditionally.
    const historyNotice = trailingThrottle(() => toLists(IPC.historyRecorded), HISTORY_NOTICE_MS);
    recorder.onRecorded = (dir) => { if (dir === shownDir()) historyNotice.call(); };

    /** `fn()`, or `fallback` if it throws (history that can't open, a failed write): logged, and the caller carries on. */
    const orElse = <T>(what: string, fallback: T, fn: () => T): T => {
      try {
        return fn();
      } catch (e) {
        logFailure(what)(e);
        return fallback;
      }
    };

    /** Saves the edited tree (false if that failed) and tells the UI. */
    const editBookmarks = (dir: string, fn: (t: BookmarkTree) => BookmarkTree): boolean => {
      const saved = orElse(`saving the bookmarks of ${dir}`, false, () => {
        library.updateBookmarks(dir, fn);
        return true;
      });
      libraryChanged();
      return saved;
    };

    /** A sheet on the main window; true when `button` (not Cancel) was chosen. */
    const confirm = async (message: string, button: string): Promise<boolean> => {
      const { response } = await dialog.showMessageBox(window, { type: 'question', message, buttons: [button, 'Cancel'], defaultId: 0, cancelId: 1 });
      return response === 0;
    };

    /** Tabs on top: opens, switches or closes the panel dropped down from the toolbar (in the main window). */
    const toggleTopPanel = (which: TopPanel, how: 'toggle' | 'show', highlight: number | null): void => {
      const next = topPanelToggle(panel.open, which, how, panel.lastBlurClose, Date.now());
      if (next === null) {
        panel.close();
        return;
      }
      window.focus();
      panel.show({ panel: next, highlight });
    };

    /**
     * In the main window even if a popup has focus. In the sidebar, shown first if hidden (and the section then opened,
     * never folded); with tabs on top, the section's panel.
     */
    const showPanel = (section: Section, how: 'toggle' | 'show', highlight: number | null): void => {
      if (tabsOnTop(mode())) {
        toggleTopPanel(section, how, highlight);
        return;
      }
      const reveal = !state.sidebarVisible;
      if (reveal) setSidebarVisible(true);
      const r = sectionToggle(state.openSections, section, how, highlight, reveal);
      state.openSections = r.open;
      store.save(state);
      if (r.request.open) {
        window.focus();
        ui.webContents.focus(); // so the section's search box can take the keyboard
      } else if (ui.webContents.isFocused()) {
        tabs.activeWebContents()?.focus(); // the folding section may hold the keyboard: give it to the page, not to nothing
      }
      toUi(IPC.panel, r.request);
    };

    /** The answer to a request from the UI; history that can't be read gives empty results, never no reply. */
    const libraryReply = (cmd: Extract<UiCommand, { type: 'suggest' | 'historyPage' | 'bookmarks' | 'logins' }>): LibraryReply => {
      const dir = shownDir();
      const historyOr = <T>(fallback: T, read: (dir: string) => T): T =>
        dir ? orElse(`reading the history of ${dir}`, fallback, () => read(dir)) : fallback;
      switch (cmd.type) {
        case 'suggest': {
          const { seq, text } = cmd;
          const history = historyOr<HistoryEntry[]>([], (d) => library.history(d).candidates(splitWords(text), SUGGEST_CANDIDATES));
          const bookmarks = dir ? flattenBookmarks(library.bookmarks(dir).nodes).map(({ url, title }) => ({ url, title })) : [];
          return { kind: 'suggestions', seq, text, completion: inlineCompletion(text, history), items: rankSuggestions({ text, history, bookmarks, now: Date.now() }) };
        }
        case 'historyPage': {
          const { query, before } = cmd;
          const page = historyOr({ rows: [], more: false }, (d) => library.history(d).page(query, before, HISTORY_PAGE_SIZE, new Date().getTimezoneOffset()));
          return { kind: 'historyPage', seq: cmd.seq, ...page };
        }
        case 'bookmarks': {
          const nodes = dir ? library.bookmarks(dir).nodes : [];
          const favicons = historyOr({}, (d) => library.history(d).faviconsFor(flattenBookmarks(nodes).map((b) => b.url)));
          return { kind: 'bookmarks', seq: cmd.seq, nodes, favicons };
        }
        case 'logins': // rows hold no passwords; those never leave main
          return {
            kind: 'logins', seq: cmd.seq,
            rows: dir ? orElse(`reading the logins of ${dir}`, [], () => logins.list(dir)) : [],
            never: dir ? orElse(`reading the never-saved sites of ${dir}`, [], () => logins.neverList(dir)) : [],
          };
      }
    };

    const showHistoryMenu = (url: string): void => {
      const dir = shownDir();
      if (!dir) return;
      buildLibraryMenu(historyMenuSpec(), (choice) => {
        switch (choice.id) {
          case 'openInNewTab': tabs.newTab(url, { dir }); break;
          case 'copyLink': clipboard.writeText(url); break;
          case 'deleteFromHistory':
            orElse(`deleting a page from the history of ${dir}`, undefined, () => library.history(dir).deleteUrl(url));
            libraryChanged();
            break;
        }
      }).popup({ window });
    };

    /**
     * Copy Password: behind Touch ID when the Mac can use it now (a rejected prompt is a cancel); without it (no sensor,
     * lid closed) it asks first. The copied password stays on the clipboard.
     */
    const copyPassword = async (dir: string, id: string, origin: string): Promise<void> => {
      const where = new URL(origin).host;
      if (systemPreferences.canPromptTouchID()) {
        try {
          await systemPreferences.promptTouchID(`copy the password for ${where}`);
        } catch {
          return; // cancelled or failed
        }
      } else {
        const { response } = await dialog.showMessageBox(window, {
          type: 'question',
          message: `Copy the password for ${where}?`,
          detail: 'It stays on the clipboard until you copy something else.',
          buttons: ['Copy', 'Cancel'],
          defaultId: 0,
          cancelId: 1,
        });
        if (response !== 0) return;
      }
      const password = orElse(`reading a password of ${dir}`, null, () => logins.password(dir, id));
      if (password === null) {
        void dialog.showMessageBox(window, { type: 'warning', message: "This password can't be read. Delete it and save it again.", buttons: ['OK'] });
        return;
      }
      clipboard.writeText(password);
    };

    /** The shown profile and its login `id`, or null (logged) when the shown profile has no such login. */
    const shownLogin = (id: string, what: string): { dir: string; login: LoginRow } | null => {
      const dir = shownDir();
      const login = dir ? orElse(`reading the logins of ${dir}`, [], () => logins.list(dir)).find((l) => l.id === id) : undefined;
      if (!dir || !login) {
        log(`ignored ${what} for login ${id}: not in the shown profile`);
        return null;
      }
      return { dir, login };
    };

    /** A saved password can't be got back: deleting one always asks first, Cancel being the default. */
    const deleteLogin = async (dir: string, login: LoginRow): Promise<void> => {
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        message: `Delete the saved password for ${new URL(login.origin).host}?`,
        detail: login.username || 'No username',
        buttons: ['Delete', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
      });
      if (response !== 0) return;
      orElse(`deleting a login of ${dir}`, undefined, () => void logins.remove(dir, login.id));
      libraryChanged();
    };

    const showLoginMenu = (id: string): void => {
      const found = shownLogin(id, 'a menu');
      if (!found) return;
      const { dir, login } = found;
      buildLibraryMenu(loginMenuSpec(), (choice) => {
        switch (choice.id) {
          case 'copyUsername': clipboard.writeText(login.username); break;
          case 'copyPassword': void copyPassword(dir, id, login.origin).catch(logFailure('copying a password')); break;
          case 'openSite': tabs.newTab(login.origin, { dir }); break;
          case 'deleteLogin': void deleteLogin(dir, login).catch(logFailure('deleting a login')); break;
        }
      }).popup({ window });
    };

    /** Rename… and New Folder…: the bookmark's name becomes editable where the Bookmarks list shows (sidebar or panel). */
    const renameInPlace = (id: number): void => {
      if (tabsOnTop(mode())) {
        if (!panel.view.webContents.isDestroyed()) panel.view.webContents.send(IPC.startRename, id);
      } else {
        toUi(IPC.startRename, id);
      }
    };

    /** Deleting a folder with something in it asks first. */
    const deleteBookmark = async (dir: string, node: BookmarkNode): Promise<void> => {
      if (node.kind === 'folder' && node.children.length > 0
        && !await confirm(`Delete “${node.title || 'Untitled'}” and everything in it?`, 'Delete')) return;
      editBookmarks(dir, (t) => removeNode(t, node.id));
    };

    const showBookmarkMenu = (id: number): void => {
      const dir = shownDir();
      const tree = dir ? library.bookmarks(dir) : null;
      const node = tree ? findNode(tree, id)?.node : undefined;
      if (!dir || !tree || !node) {
        log(`ignored a menu for bookmark ${id}: not in the shown profile`);
        return;
      }
      buildLibraryMenu(bookmarkMenuSpec(node, folderChoices(tree, id)), (choice) => {
        switch (choice.id) {
          case 'openInNewTab': if (node.kind === 'url') tabs.newTab(node.url, { dir }); break;
          case 'copyLink': if (node.kind === 'url') clipboard.writeText(node.url); break;
          case 'rename': renameInPlace(id); break;
          case 'moveTo': editBookmarks(dir, (t) => moveNode(t, id, choice.folderId)); break;
          case 'newFolder': {
            const added = addFolder(library.bookmarks(dir), id, 'New Folder', Date.now());
            if (added.id !== null && editBookmarks(dir, () => added.tree)) renameInPlace(added.id);
            break;
          }
          case 'delete': void deleteBookmark(dir, node).catch(logFailure('deleting a bookmark')); break;
        }
      }).popup({ window });
    };

    const renameBookmark = (id: number, title: string): void => {
      const dir = shownDir();
      if (dir && findNode(library.bookmarks(dir), id)) editBookmarks(dir, (t) => renameNode(t, id, title));
      else log(`ignored renaming bookmark ${id}: not in the shown profile`);
    };

    /** The main window's active tab (never a popup's): bookmarked unless it already is, then shown in the Bookmarks section. */
    const bookmarkPage = (): void => {
      const snap = tabs.snapshot();
      const dir = snap.dir;
      if (!dir) return;
      let highlight: number | null = null;
      if (isWebUrl(snap.url)) {
        const tree = library.bookmarks(dir);
        const existing = findByUrl(tree, snap.url);
        if (existing) {
          highlight = existing.id;
        } else {
          const title = snap.tabs.find((t) => t.id === snap.activeTabId)?.title || snap.url;
          const added = addBookmark(tree, { title, url: snap.url }, Date.now());
          if (added.id !== null && editBookmarks(dir, () => added.tree)) highlight = added.id;
        }
      }
      showPanel('bookmarks', 'show', highlight);
    };

    /** The address bar's star, for the main window's active tab: bookmarks the page, or removes all its bookmarks. */
    const toggleBookmark = (): void => {
      const snap = tabs.snapshot();
      const dir = snap.dir;
      if (!dir || !isWebUrl(snap.url)) return;
      const tree = library.bookmarks(dir);
      if (findByUrl(tree, snap.url)) {
        editBookmarks(dir, (t) => removeByUrl(t, snap.url));
        return;
      }
      const title = snap.tabs.find((t) => t.id === snap.activeTabId)?.title || snap.url;
      const added = addBookmark(tree, { title, url: snap.url }, Date.now());
      if (added.id !== null) editBookmarks(dir, () => added.tree);
    };

    const clearHistory = async (): Promise<void> => {
      const dir = shownDir();
      if (!dir || !await confirm(`Clear all history for ${profileName(dir)}?`, 'Clear History')) return;
      orElse(`clearing the history of ${dir}`, undefined, () => library.history(dir).clear());
      libraryChanged();
    };

    const setShowNames = (on: boolean): void => {
      state.showNames = on;
      store.save(state);
      rebuildMenu();
      pushState();
    };

    /** A popup (sign-in, pop-out) that has focus: page shortcuts act on it, not on the main window's tab. */
    const focusedPopup = (): BrowserWindow | null => {
      const focused = BrowserWindow.getFocusedWindow();
      return focused && !focused.isDestroyed() && isPopupWindow(focused) ? focused : null;
    };
    /** The page that ⌘R, ⌘P, zoom, DevTools, Back and Forward act on. */
    const targetPage = (): WebContents | null => focusedPopup()?.webContents ?? tabs.activeWebContents();

    const zoom = (step: -1 | 0 | 1): void => {
      const page = targetPage();
      if (!page) return;
      const level = step === 0 ? 0 : page.getZoomLevel() + step * ZOOM_STEP;
      page.setZoomLevel(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, level)));
    };

    const toggleDevTools = (): void => {
      const page = targetPage();
      if (!page) return;
      if (page.isDevToolsOpened()) page.closeDevTools();
      else page.openDevTools({ mode: 'detach' });
    };

    const print = (): void => {
      targetPage()?.print({}, (ok, reason) => {
        if (!ok && !/cancel/i.test(reason)) log(`print failed: ${reason}`);
      });
    };

    const menuActions: Omit<MenuContext, 'profiles' | 'hiddenProfiles' | 'showNames' | 'tabsOnTop' | 'pins' | 'activeTabPinned' | 'canPinActiveTab'> = {
      newTab: () => {
        tabs.newTab();
        focusAddress();
      },
      reopenClosedTab: () => tabs.reopenClosedTab(),
      closeTab: () => {
        // ⌘W closes Settings or the share picker when one has focus.
        const focused = BrowserWindow.getFocusedWindow();
        if (focused && !focused.isDestroyed() && (settingsWindow.owns(focused) || picker?.owns(focused))) {
          focused.close();
          return;
        }
        const popup = focusedPopup();
        if (popup) {
          popup.close(); // ⌘W closes the popup (its page may still say "Leave site?")
          return;
        }
        const id = tabs.snapshot().activeTabId;
        if (id !== null) tabs.closeTab(id);
      },
      openLocation: focusAddress,
      print,
      // Popups have no find bar: find does nothing there rather than search the main window's tab.
      find: () => {
        const page = focusedPopup() ? null : tabs.activeWebContents();
        if (page) findBar.open(page);
      },
      findAgain: (forward) => {
        const page = focusedPopup() ? null : tabs.activeWebContents();
        if (page) findBar.findAgain(page, forward);
      },
      toggleSidebar: () => { if (!tabsOnTop(mode())) setSidebarVisible(!state.sidebarVisible); },
      openSettings: () => settingsWindow.open(),
      setShowNames,
      reload: () => {
        const popup = focusedPopup();
        if (popup) popup.webContents.reload();
        else tabs.reload();
      },
      zoom,
      toggleDevTools,
      back: () => {
        const history = focusedPopup()?.webContents.navigationHistory;
        if (!history) tabs.back();
        else if (history.canGoBack()) history.goBack();
      },
      forward: () => {
        const history = focusedPopup()?.webContents.navigationHistory;
        if (!history) tabs.forward();
        else if (history.canGoForward()) history.goForward();
      },
      showHistory: () => showPanel('history', 'toggle', null),
      clearHistory: () => void clearHistory().catch(logFailure('clearing history')),
      bookmarkPage,
      showBookmarks: () => showPanel('bookmarks', 'toggle', null),
      showPasswords: () => showPanel('passwords', 'toggle', null),
      showProfile: (dir) => tabs.showProfile(dir),
      importLogins: (mode) => void imports.importCurrent(mode).catch(logFailure('importing logins')),
      importLoginsForAllProfiles: () => void imports.importAll().catch(logFailure('importing logins')),
      importLibrary: () => void imports.importLibraryAll().catch(logFailure('importing bookmarks and history')),
      openActiveProfileInChrome: () => {
        const dir = tabs.snapshot().dir;
        if (dir) openProfileInChrome(dir, log);
      },
      unhideProfile: (dir) => profiles.unhide(dir),
      selectTab: (n) => tabs.selectTabByShortcut(n),
      selectPin: (n) => {
        const shown = shownPins()[n - 1];
        const pin = shown ? shownPin(shown.key) : null;
        if (pin) openPin(pin);
      },
      togglePinActiveTab: () => {
        const pin = pinOfTab(tabs.snapshot().activeTabId);
        if (pin) togglePin(pin);
        syncPinTabItem(); // also when nothing changed: undo Electron's flip
      },
    };
    const rebuildMenu = (): void => {
      const { canPin, pinned } = activeTabPinState();
      Menu.setApplicationMenu(buildMenu({
        ...menuActions,
        profiles: withDisplayNames(profiles.visible, state.displayNames),
        hiddenProfiles: withDisplayNames(profiles.hidden, state.displayNames),
        showNames: state.showNames,
        tabsOnTop: tabsOnTop(mode()),
        pins: shownPins().map((p) => ({ label: pinLabel(p) })),
        canPinActiveTab: canPin,
        activeTabPinned: pinned,
      }));
    };

    /** `from`: the page that sent it, which library replies go back to (null for the Settings window). */
    const run = (cmd: UiCommand, from: WebContents | null): void => {
      const reply = (channel: string, payload: unknown): void => { if (from && !from.isDestroyed()) from.send(channel, payload); };
      const fromPanel = from !== null && from === panel.view.webContents;
      switch (cmd.type) {
        case 'selectProfile': tabs.showProfile(cmd.dir); break;
        case 'profileMenu': profiles.showMenu(cmd.dir); break;
        case 'reorderProfile': profiles.place(cmd.dir, cmd.before); break;
        case 'addProfileMenu':
          buildAddProfileMenu({
            importLogins: () => menuActions.importLogins('add'),
            importLoginsForAllProfiles: () => menuActions.importLoginsForAllProfiles(),
            importLibrary: () => menuActions.importLibrary(),
            newProfileInChrome: () => newProfileInChrome(log),
          }).popup({ window });
          break;
        case 'selectTab': tabs.selectTab(cmd.id); break;
        case 'closeTab': tabs.closeTab(cmd.id); break;
        case 'reorderTab': tabs.placeTab(cmd.id, cmd.before); break;
        case 'newTab': tabs.newTab(); break;
        case 'navigate': {
          // Typed in the address field: the tab's next navigation ranks higher in suggestions.
          const id = tabs.snapshot().activeTabId;
          if (id !== null && toNavigableUrl(cmd.input) !== null) recorder.markTyped(id);
          tabs.navigate(cmd.input);
          tabs.activeWebContents()?.focus(); // like Chrome: the page, not the address field, has focus afterwards
          break;
        }
        case 'back': tabs.back(); break;
        case 'forward': tabs.forward(); break;
        case 'reload': tabs.reload(); break;
        case 'toggleSidebar': menuActions.toggleSidebar(); break;
        case 'revealDownload': revealDownload(cmd.id); break;
        case 'removeDownload': removeListedDownload(cmd.id); break;
        case 'openDownload':
          openListedDownload(cmd.id);
          if (fromPanel) panel.close();
          break;
        case 'find': findBar.find(cmd.text, cmd.forward); break;
        case 'findClose': findBar.close(true); break;
        case 'suggest': // from the toolbar view, whose address field shows the suggestions
          if (!toolbar.view.webContents.isDestroyed()) toolbar.view.webContents.send(IPC.library, libraryReply(cmd));
          break;
        case 'historyPage':
        case 'bookmarks':
        case 'logins':
          reply(IPC.library, libraryReply(cmd)); // the sidebar or the panel, whichever asked
          break;
        case 'toolbarHeight': toolbar.setHeight(cmd.height); break;
        case 'toolbarClickThrough': {
          // The card is closing (its field just lost focus); the press goes to the page under it, as a click.
          const at = toolbar.toPage(cmd.x, cmd.y);
          const page = tabs.activeWebContents();
          toolbar.setHeight(0);
          if (!at || !page) break;
          page.focus();
          page.sendInputEvent({ type: 'mouseDown', x: at.x, y: at.y, button: 'left', clickCount: 1 });
          page.sendInputEvent({ type: 'mouseUp', x: at.x, y: at.y, button: 'left', clickCount: 1 });
          break;
        }
        case 'openUrl':
          if (cmd.newTab) tabs.newTab(cmd.url);
          else tabs.navigate(cmd.url);
          if (fromPanel) panel.close(); // like Chrome's bookmark and history menus
          break;
        case 'historyMenu': showHistoryMenu(cmd.url); break;
        case 'loginMenu': showLoginMenu(cmd.id); break;
        case 'deleteLogin': {
          const found = shownLogin(cmd.id, 'a delete');
          if (found) void deleteLogin(found.dir, found.login).catch(logFailure('deleting a login'));
          break;
        }
        case 'removeNever': {
          const dir = shownDir();
          if (dir) {
            orElse(`removing a never-saved site of ${dir}`, undefined, () => logins.removeNever(dir, cmd.origin));
            libraryChanged();
          }
          break;
        }
        case 'bookmarkMenu': showBookmarkMenu(cmd.id); break;
        case 'selectPin': {
          const pin = shownPin(cmd.key);
          if (pin) openPin(pin);
          else log(`ignored selecting pin ${cmd.key}: not shown`);
          break;
        }
        case 'pinMenu': showPinMenu(cmd.key); break;
        case 'reorderPin': {
          const next = placePin(state.pins, cmd.key, cmd.before, profiles.dirs);
          if (next) {
            state.pins = next;
            pinsChanged();
          }
          break;
        }
        case 'tabMenu': showTabMenu(cmd.id); break;
        case 'togglePinTab': {
          const pin = pinOfTab(cmd.id);
          if (pin) togglePin(pin);
          else log(`ignored pinning tab ${cmd.id}: not in the shown profile`);
          break;
        }
        case 'toggleBookmark': toggleBookmark(); break;
        case 'setDisplayName':
          state.displayNames = setDisplayName(state.displayNames, cmd.dir, cmd.name);
          store.save(state);
          rebuildMenu();
          pushState();
          break;
        case 'renameBookmark': renameBookmark(cmd.id, cmd.title); break;
        case 'setSectionOpen':
          state.openSections = withSection(state.openSections, cmd.section, cmd.open);
          store.save(state);
          break;
        case 'togglePanel':
          if (tabsOnTop(mode())) toggleTopPanel(cmd.panel, 'toggle', null);
          break;
        case 'closePanel': panel.close(); break;
        case 'errorProceed': tabs.proceedPastError(cmd.seq); break;
        case 'errorBack': tabs.leaveErrorPage(cmd.seq); break;
        case 'panelHeight': panel.setHeight(cmd.height); break;
        case 'setTabsPosition': setTabsPosition(cmd.position); break;
        case 'setSharePicker':
          state.settings = { ...state.settings, sharePicker: cmd.picker };
          store.save(state);
          setSharePicker(cmd.picker);
          pushState();
          break;
        case 'setProfilesAlign':
          if (state.settings.profilesAlign === cmd.align) break;
          state.settings = { ...state.settings, profilesAlign: cmd.align };
          store.save(state);
          pushState();
          break;
        case 'shareScreens':
        case 'sharePick':
        case 'shareCancel':
        case 'shareOpenPrivacy':
          break; // the share picker's own window handles these (sharePicker.ts)
      }
    };
    // Validated against the profiles visible right now (profiles.dirs is replaced on every change); each view may send
    // only its own commands (acceptsCommand).
    const listen = (view: WebContentsView, source: UiSource): void => {
      view.webContents.ipc.on(IPC.command, (_e, raw: unknown) => {
        const cmd = parseUiCommand(raw, profiles.dirs);
        if (cmd && acceptsCommand(source, cmd)) run(cmd, view.webContents);
        else log(`ignored invalid UI command from ${source}: ${describe(raw)}`);
      });
    };
    listen(ui, 'ui');
    listen(toolbar.view, 'toolbar');
    listen(findBar.view, 'find');
    listen(panel.view, 'panel');
    listen(errorView.view, 'error');
    ui.webContents.on('did-finish-load', pushState);
    toolbar.view.webContents.on('did-finish-load', pushState);
    panel.view.webContents.on('did-finish-load', pushState);
    // Back from Chrome (e.g. after creating a profile there): pick up the new profile.
    window.on('focus', () => profiles.refresh(readChromeProfiles()));

    const saveBounds = () => {
      if (window.isFullScreen()) return;
      state.windowBounds = window.getBounds();
      store.save(state);
    };
    window.on('resize', () => {
      relayout();
      saveBounds();
    });
    window.on('move', saveBounds);
    // Closing the window quits the app (⌘Q closes it too): every page stops now, popups go with it, tabs stay saved.
    window.on('close', () => tabs.shutDown());
    window.on('closed', () => {
      win = null;
      for (const other of BrowserWindow.getAllWindows()) {
        if (isPopupWindow(other) && !other.isDestroyed()) other.destroy();
      }
      app.quit();
    });

    rebuildMenu();
    const first = profiles.visible.find((p) => p.dir === state.activeProfile) ?? profiles.visible[0];
    if (first) {
      tabs.showProfile(first.dir);
      // Every visible profile's active tab runs from the start (mail, calendar reminders); hidden ones stay lazy.
      tabs.loadActiveTabs(profiles.visible.map((p) => p.dir).filter((dir) => dir !== first.dir), STARTUP_STAGGER_MS);
    }
    store.save(state);

    if (!state.firstRunDone) {
      // Once the window shows its bar and sidebar; asked once whatever the answer.
      ui.webContents.once('did-finish-load', () => void imports.offerOnFirstRun(() => {
        state.firstRunDone = true;
        store.save(state);
      }).catch(logFailure('the first-run import offer')));
    }
  }).catch(logFailure('starting'));
}

if (app.requestSingleInstanceLock()) {
  logFile = openLogFile();
  start();
} else {
  app.quit();
}
