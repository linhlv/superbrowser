import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { ImportMode } from '../core/cookies.ts';
import type { LibraryMenuItem } from '../core/libraryMenus.ts';
import type { Profile } from '../shared/types.ts';

/**
 * What the application menu shows and does. Rebuild the menu when a shown field changes. Page commands
 * (close, reload, print, find, zoom, DevTools, back/forward) act on a focused popup if there is one (main.ts).
 */
export type MenuContext = {
  profiles: Profile[]; // visible, in bar order (⌃1…⌃9 follow it)
  hiddenProfiles: Profile[];
  showNames: boolean;
  /** Tabs on top: there is no sidebar to toggle. */
  tabsOnTop: boolean;
  openSettings(): void;
  newTab(): void;
  reopenClosedTab(): void;
  closeTab(): void;
  openLocation(): void;
  print(): void;
  find(): void;
  findAgain(forward: boolean): void;
  toggleSidebar(): void;
  setShowNames(on: boolean): void;
  reload(): void;
  /** -1 out, +1 in, 0 back to actual size. */
  zoom(step: -1 | 0 | 1): void;
  toggleDevTools(): void;
  back(): void;
  forward(): void;
  /** Toggles the shown profile's history section in the main window's sidebar (shown first if hidden), even from a popup. */
  showHistory(): void;
  /** Asks, then deletes all of the shown profile's history. */
  clearHistory(): void;
  /** Bookmarks the main window's active tab (never a popup's) unless it already is, then shows it in the bookmarks section. */
  bookmarkPage(): void;
  /** Toggles the shown profile's bookmarks section, like `showHistory`. */
  showBookmarks(): void;
  /** Toggles the shown profile's passwords section, like `showHistory`. */
  showPasswords(): void;
  showProfile(dir: string): void;
  /** Copy the shown profile's logins from Chrome: 'add' keeps the session's cookies, 'replace' (confirmed) overwrites. */
  importLogins(mode: ImportMode): void;
  importLoginsForAllProfiles(): void;
  /** Copy every visible profile's bookmarks and history from Chrome (add-only; no Keychain, no cookies). */
  importLibrary(): void;
  openActiveProfileInChrome(): void;
  unhideProfile(dir: string): void;
  /** 1–8 select by position, 9 the last tab. */
  selectTab(n: number): void;
  /** The shown pins (hidden profiles' left out), in bar order: `⌥⌘1…⌥⌘9` follow it. */
  pins: { label: string }[];
  /** The nth (1-based) shown pin: its profile shown, its tab selected or opened. */
  selectPin(n: number): void;
  /** Pins the main window's active tab to the bar, or unpins it if its site is pinned in its profile. */
  togglePinActiveTab(): void;
  /** The "Pinned to Bar" checkbox (`id: 'pinTab'`); main also updates it in place as tabs change. */
  activeTabPinned: boolean;
  canPinActiveTab: boolean; // false for a page that isn't http(s)
};

export function buildMenu(ctx: MenuContext): Menu {
  const sep: MenuItemConstructorOptions = { type: 'separator' };

  const profileItems: MenuItemConstructorOptions[] = ctx.profiles.map((p, i) => ({
    label: p.name,
    ...(i < 9 ? { accelerator: `Ctrl+${i + 1}` } : {}),
    click: () => ctx.showProfile(p.dir),
  }));
  const hiddenItems: MenuItemConstructorOptions[] = ctx.hiddenProfiles.length > 0
    ? ctx.hiddenProfiles.map((p) => ({ label: p.name, click: () => ctx.unhideProfile(p.dir) }))
    : [{ label: 'No Hidden Profiles', enabled: false }];

  const tabItems: MenuItemConstructorOptions[] = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    label: `Select Tab ${n}`,
    accelerator: `CmdOrCtrl+${n}`,
    click: () => ctx.selectTab(n),
  }));
  // ⌥⌘digit: ⌥digit alone types characters on macOS (™, £, brackets).
  const pinItems: MenuItemConstructorOptions[] = ctx.pins.length > 0
    ? ctx.pins.map((p, i) => ({
      label: p.label,
      ...(i < 9 ? { accelerator: `Alt+CmdOrCtrl+${i + 1}` } : {}),
      click: () => ctx.selectPin(i + 1),
    }))
    : [{ label: 'No Pinned Tabs', enabled: false }];

  return Menu.buildFromTemplate([
    {
      // The standard app menu (role 'appMenu' can't be extended) plus Settings….
      label: 'Superbrowser',
      submenu: [
        { role: 'about' },
        sep,
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => ctx.openSettings() },
        sep,
        { role: 'services' },
        sep,
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        sep,
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: () => ctx.newTab() },
        { label: 'Reopen Closed Tab', accelerator: 'Shift+CmdOrCtrl+T', click: () => ctx.reopenClosedTab() },
        { label: 'Open Location…', accelerator: 'CmdOrCtrl+L', click: () => ctx.openLocation() },
        sep,
        // Closes the tab only, never the main window (that's the red button or ⌘Q); in a focused popup, the popup.
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => ctx.closeTab() },
        sep,
        { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: () => ctx.print() },
      ],
    },
    {
      // The standard Edit menu (role 'editMenu' can't be extended) plus find.
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        sep,
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
        sep,
        { label: 'Find…', accelerator: 'CmdOrCtrl+F', click: () => ctx.find() },
        { label: 'Find Next', accelerator: 'CmdOrCtrl+G', click: () => ctx.findAgain(true) },
        { label: 'Find Previous', accelerator: 'Shift+CmdOrCtrl+G', click: () => ctx.findAgain(false) },
        sep,
        { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+S', enabled: !ctx.tabsOnTop, click: () => ctx.toggleSidebar() },
        { label: 'Show Profile Names', type: 'checkbox', checked: ctx.showNames, click: (item) => ctx.setShowNames(item.checked) },
        sep,
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => ctx.reload() },
        sep,
        { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => ctx.zoom(0) },
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: () => ctx.zoom(1) },
        // ⌘= is the unshifted ⌘+ key: same action, not listed.
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true, click: () => ctx.zoom(1) },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => ctx.zoom(-1) },
        sep,
        { role: 'togglefullscreen' },
        sep,
        { label: 'Developer Tools', accelerator: 'Alt+CmdOrCtrl+I', click: () => ctx.toggleDevTools() },
      ],
    },
    {
      label: 'History',
      submenu: [
        { label: 'Back', accelerator: 'CmdOrCtrl+[', click: () => ctx.back() },
        { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: () => ctx.forward() },
        sep,
        { label: 'Show History', accelerator: 'CmdOrCtrl+Y', click: () => ctx.showHistory() },
        { label: 'Clear History…', click: () => ctx.clearHistory() },
      ],
    },
    {
      label: 'Bookmarks',
      submenu: [
        { label: 'Bookmark This Page', accelerator: 'CmdOrCtrl+D', click: () => ctx.bookmarkPage() },
        { label: 'Show Bookmarks', accelerator: 'Alt+CmdOrCtrl+B', click: () => ctx.showBookmarks() },
        { label: 'Show Passwords', accelerator: 'Alt+CmdOrCtrl+P', click: () => ctx.showPasswords() },
      ],
    },
    {
      label: 'Profiles',
      submenu: [
        ...profileItems,
        sep,
        { label: 'Import Logins from Chrome', click: () => ctx.importLogins('add') },
        { label: 'Import Logins for All Profiles', click: () => ctx.importLoginsForAllProfiles() },
        { label: 'Import Bookmarks and History from Chrome', click: () => ctx.importLibrary() },
        { label: 'Replace Logins from Chrome…', click: () => ctx.importLogins('replace') },
        sep,
        { label: 'Open This Profile in Chrome', click: () => ctx.openActiveProfileInChrome() },
        { label: 'Show Hidden Profiles', enabled: ctx.hiddenProfiles.length > 0, submenu: hiddenItems },
      ],
    },
    {
      label: 'Tab',
      submenu: [
        ...tabItems,
        { label: 'Select Last Tab', accelerator: 'CmdOrCtrl+9', click: () => ctx.selectTab(9) },
        sep,
        // Electron flips `checked` on click; main then sets it (and `enabled`) from the pins, here and as tabs change.
        {
          id: 'pinTab', label: 'Pinned to Bar', type: 'checkbox', checked: ctx.activeTabPinned, enabled: ctx.canPinActiveTab,
          click: () => ctx.togglePinActiveTab(),
        },
        { label: 'Pinned Tabs', submenu: pinItems },
      ],
    },
    { role: 'windowMenu' },
  ]);
}

/** The "+" button's menu: bring logins, bookmarks and history in, or create a profile. */
export type AddProfileMenuContext = {
  importLogins(): void;
  importLoginsForAllProfiles(): void;
  importLibrary(): void;
  newProfileInChrome(): void;
};

export function buildAddProfileMenu(ctx: AddProfileMenuContext): Menu {
  return Menu.buildFromTemplate([
    { label: 'Import Logins from Chrome', click: () => ctx.importLogins() },
    { label: 'Import Logins for All Profiles', click: () => ctx.importLoginsForAllProfiles() },
    { label: 'Import Bookmarks and History from Chrome', click: () => ctx.importLibrary() },
    { type: 'separator' },
    { label: 'New Profile in Chrome…', click: () => ctx.newProfileInChrome() },
  ]);
}

/** The right-click menu of a profile pill in the bottom bar. */
export type ProfileMenuContext = {
  canMoveLeft: boolean;
  canMoveRight: boolean;
  canHide: boolean; // false for the last visible profile
  move(step: -1 | 1): void;
  hide(): void;
  setDisplayName(): void;
  openInChrome(): void;
};

export function buildProfileMenu(ctx: ProfileMenuContext): Menu {
  return Menu.buildFromTemplate([
    { label: 'Move Left', enabled: ctx.canMoveLeft, click: () => ctx.move(-1) },
    { label: 'Move Right', enabled: ctx.canMoveRight, click: () => ctx.move(1) },
    { type: 'separator' },
    { label: 'Set Display Name…', click: () => ctx.setDisplayName() },
    { type: 'separator' },
    { label: 'Hide Profile', enabled: ctx.canHide, click: () => ctx.hide() },
    { type: 'separator' },
    { label: 'Open in Chrome', click: () => ctx.openInChrome() },
  ]);
}

/** The right-click menu of a tab row in the sidebar, or of a tab in the strip on top (`horizontal`). */
export type TabMenuContext = {
  horizontal: boolean;
  canPin: boolean; // false for a page that isn't http(s)
  pinned: boolean; // a pin with this tab's profile and host exists
  canMoveUp: boolean;
  canMoveDown: boolean;
  togglePin(): void;
  move(step: -1 | 1): void;
  close(): void;
};

export function buildTabMenu(ctx: TabMenuContext): Menu {
  return Menu.buildFromTemplate([
    ctx.pinned
      ? { label: 'Unpin from Bar', click: () => ctx.togglePin() }
      : { label: 'Pin to Bar', enabled: ctx.canPin, click: () => ctx.togglePin() },
    { type: 'separator' },
    { label: ctx.horizontal ? 'Move Left' : 'Move Up', enabled: ctx.canMoveUp, click: () => ctx.move(-1) },
    { label: ctx.horizontal ? 'Move Right' : 'Move Down', enabled: ctx.canMoveDown, click: () => ctx.move(1) },
    { type: 'separator' },
    { label: 'Close Tab', click: () => ctx.close() },
  ]);
}

/** The right-click menu of a pin tile in the bottom bar. Moves skip pins of hidden profiles. */
export type PinMenuContext = {
  canMoveLeft: boolean;
  canMoveRight: boolean;
  unpin(): void;
  move(step: -1 | 1): void;
};

export function buildPinMenu(ctx: PinMenuContext): Menu {
  return Menu.buildFromTemplate([
    { label: 'Unpin', click: () => ctx.unpin() },
    { type: 'separator' },
    { label: 'Move Left', enabled: ctx.canMoveLeft, click: () => ctx.move(-1) },
    { label: 'Move Right', enabled: ctx.canMoveRight, click: () => ctx.move(1) },
  ]);
}

/** What was picked in a bookmark's, folder's or history entry's right-click menu. */
export type LibraryMenuChoice =
  | { id: Exclude<LibraryMenuItem['id'], 'separator' | 'moveTo'> }
  | { id: 'moveTo'; folderId: number };

/** The native menu for a `libraryMenus.ts` spec; "Move to" becomes a submenu of its folder paths. */
export function buildLibraryMenu(spec: LibraryMenuItem[], choose: (choice: LibraryMenuChoice) => void): Menu {
  return Menu.buildFromTemplate(spec.map((item): MenuItemConstructorOptions => {
    if (item.id === 'separator') return { type: 'separator' };
    if (item.id === 'moveTo') {
      return { label: item.label, submenu: item.choices.map((c) => ({ label: c.path, click: () => choose({ id: 'moveTo', folderId: c.id }) })) };
    }
    const id = item.id;
    return { label: item.label, click: () => choose({ id }) };
  }));
}
