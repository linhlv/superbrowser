import type { Settings, TabsPosition, SharePicker, ProfilesAlign } from '../core/settings.ts';

/** The Settings window's values (src/core/settings.ts). */
export type { Settings, TabsPosition, SharePicker };
export type Profile = { dir: string; name: string; color: string };
export type UiProfile = Profile & { shortcut: number | null; initials: string; chromeName: string }; // name is the label (display name or Chrome name)
export type UiPin = {
  key: string; dir: string; title: string; url: string; favicon: string | null;
  color: string; profileLabel: string; shortcut: number | null; active: boolean;
};
/** A tab as TabManager knows it; `favicon` is the page's, or one remembered from history until the page reports its own. */
export type TabInfo = { id: number; title: string; url: string; favicon: string | null; loading: boolean };
/** `canPin`: a web page; `pinned`: its site is pinned in this profile (the row's pin button). */
export type UiTab = TabInfo & { canPin: boolean; pinned: boolean };

export type DownloadState = { id: string; dir: string; filename: string; path: string; state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'; received: number; total: number; /** A finished download that is a PDF (opens in a tab). */ pdf: boolean };
export type UiState = {
  profiles: UiProfile[]; // visible profiles in bar order; shortcut 1–9 or null
  pins: UiPin[];
  activeProfile: string;
  tabs: UiTab[]; activeTabId: number | null;
  url: string; canGoBack: boolean; canGoForward: boolean;
  /** What the address field shows: `url`, or the URL of a load the user started, until it commits (`addressUrl`). */
  addressUrl: string;
  /** The address bar's star: the shown page can be bookmarked (a web page) and is bookmarked in this profile. */
  canBookmark: boolean; bookmarked: boolean;
  sidebarVisible: boolean; showNames: boolean;
  downloads: DownloadState[];   // the shown profile's only
  openSections: Section[];
  settings: Settings;
  /** With tabs on top: the panel dropped down from the toolbar, if any. */
  openPanel: TopPanel | null;
};
export type UiCommand =
  | { type: 'selectProfile'; dir: string } | { type: 'profileMenu'; dir: string }
  | { type: 'reorderProfile'; dir: string; before: string | null } | { type: 'addProfileMenu' }
  | { type: 'selectTab'; id: number } | { type: 'closeTab'; id: number } | { type: 'newTab' }
  /** A tab row dropped just before tab `before` (null: last) in the shown profile. */
  | { type: 'reorderTab'; id: number; before: number | null }
  | { type: 'navigate'; input: string } | { type: 'back' } | { type: 'forward' } | { type: 'reload' }
  | { type: 'toggleSidebar' } | { type: 'revealDownload'; id: string } | { type: 'removeDownload'; id: string } | { type: 'openDownload'; id: string }
  | { type: 'find'; text: string; forward: boolean } | { type: 'findClose' }
  | { type: 'suggest'; seq: number; text: string }
  | { type: 'historyPage'; seq: number; query: string; before: number | null }
  | { type: 'bookmarks'; seq: number }
  /** The Passwords section: the shown profile's saved logins (never their passwords) and its never-saved sites. */
  | { type: 'logins'; seq: number } | { type: 'loginMenu'; id: string } | { type: 'deleteLogin'; id: string }
  | { type: 'removeNever'; origin: string }
  | { type: 'openUrl'; url: string; newTab: boolean }
  | { type: 'historyMenu'; url: string }
  | { type: 'bookmarkMenu'; id: number }
  | { type: 'renameBookmark'; id: number; title: string }
  | { type: 'selectPin'; key: string } | { type: 'pinMenu'; key: string }
  /** A pin tile dropped just before pin `before` (null: after the last shown pin). */
  | { type: 'reorderPin'; key: string; before: string | null }
  | { type: 'tabMenu'; id: number } | { type: 'setDisplayName'; dir: string; name: string }
  /** The tab row's pin button: pins the tab's site in the shown profile, or unpins it. */
  | { type: 'togglePinTab'; id: number }
  /** The address bar's star: bookmarks the shown page, or removes its bookmarks. */
  | { type: 'toggleBookmark' }
  | { type: 'setSectionOpen'; section: Section; open: boolean }
  /** The toolbar view's height: the strip, or taller while the address suggestions are open. */
  | { type: 'toolbarHeight'; height: number }
  /** A left click on the toolbar's transparent part over the page (suggestions open), in the toolbar's coordinates. */
  | { type: 'toolbarClickThrough'; x: number; y: number }
  /** With tabs on top: a toolbar button opens or closes its panel. */
  | { type: 'togglePanel'; panel: TopPanel }
  /** The panel view: Esc, or a row that opened a page. */
  | { type: 'closePanel' }
  /** The panel view's wanted height (its content's, for Downloads). */
  | { type: 'panelHeight'; height: number }
  /** The Settings window. */
  | { type: 'setTabsPosition'; position: TabsPosition } | { type: 'setSharePicker'; picker: SharePicker }
  | { type: 'setProfilesAlign'; align: ProfilesAlign }
  /** The screen-share picker: list screens and windows (asks macOS for Screen Recording the first time). */
  | { type: 'shareScreens' }
  /** The screen-share picker: share item `key` (one it was offered), with the tab's audio if asked and wanted. */
  | { type: 'sharePick'; key: string; audio: boolean }
  | { type: 'shareCancel' }
  /** The screen-share picker: open System Settings at Screen Recording. */
  | { type: 'shareOpenPrivacy' }
  /** The error page over a failed tab (`ErrorPageInfo.seq`): Proceed past an untrusted certificate, or Back to safety. */
  | { type: 'errorProceed'; seq: number } | { type: 'errorBack'; seq: number };
export type Suggestion = { url: string; title: string; bookmarked: boolean };
export type HistoryRow = { url: string; title: string; time: number; day: number; favicon: string | null };
export type BookmarkNode =
  | { id: number; kind: 'url'; title: string; url: string; added: number }
  | { id: number; kind: 'folder'; title: string; added: number; children: BookmarkNode[] };
export type LibraryReply =
  | { kind: 'suggestions'; seq: number; text: string; completion: string | null; items: Suggestion[] }
  | { kind: 'historyPage'; seq: number; rows: HistoryRow[]; more: boolean }
  | { kind: 'bookmarks'; seq: number; nodes: BookmarkNode[]; favicons: Record<string, string> }
  | { kind: 'logins'; seq: number; rows: LoginRow[]; never: string[] };
export type Section = 'bookmarks' | 'history' | 'passwords';
/** With tabs on top, each library list (and Downloads) is a panel dropped down from its toolbar button. */
export type TopPanel = Section | 'downloads';
/** Show this panel in the panel view (tabs on top); for Bookmarks, scroll to and highlight bookmark `highlight`. */
export type TopPanelRequest = { panel: TopPanel; highlight: number | null };
/** Something the screen-share picker offers: a tab, a screen or a window. `key` is what `sharePick` sends back. */
export type ShareItem = { key: string; title: string; subtitle: string; favicon: string | null; thumbnail: string | null };
/** A visible profile's open tabs, in bar order. */
export type ShareGroup = { dir: string; label: string; color: string; tabs: ShareItem[] };
/** What the picker shows first: who asks (`site`), whether they asked for audio, and the tabs. */
export type ShareOffer = { site: string; audio: boolean; groups: ShareGroup[] };
/** Screens and windows, or why there are none ('denied': no Screen Recording permission). */
export type ShareScreens = { status: 'ok' | 'denied' | 'failed'; screens: ShareItem[]; windows: ShareItem[] };
/** `open` is the section's state after the request; when open, the UI focuses its search. */
export type PanelRequest = { panel: Section; open: boolean; highlight: number | null };
export type FindResult = { active: number; matches: number };
/**
 * The page shown over a tab whose page failed to load (`core/netErrors.ts`): a network error, or a certificate the
 * page's profile doesn't trust ('cert', with Proceed when it may be bypassed). `seq` names this failure in
 * `errorProceed` and `errorBack`, so a click meant for an older one does nothing.
 */
export type ErrorPageInfo = {
  seq: number; kind: 'cert' | 'net'; title: string; message: string; details: string; host: string; code: string; proceed: boolean;
};
export type LoginRow = { id: string; origin: string; username: string; lastUsed: number };
export const IPC = {
  state: 'ui:state', command: 'ui:command', focusAddress: 'ui:focus-address',
  findResult: 'ui:find-result', findFocus: 'ui:find-focus',
  library: 'ui:library', libraryChanged: 'ui:library-changed', panel: 'ui:panel', startRename: 'ui:start-rename',
  historyRecorded: 'ui:history-recorded', editProfileName: 'ui:edit-profile-name',
  topPanel: 'ui:top-panel', shareOffer: 'ui:share-offer', shareScreens: 'ui:share-screens',
  errorPage: 'ui:error-page',
} as const;
/** Between the frame preload (src/preload/parts/logins.ts) and main. Main validates with core/logins.ts. */
export const PAGE_IPC = {
  loginSubmitted: 'page:login-submitted',   // { username: string; password: string }
  loginSucceeded: 'page:login-succeeded',   // no payload
  loginFormSeen: 'page:login-form-seen',    // no payload
  loginFieldClicked: 'page:login-field-clicked', // FieldRect, CSS px in this frame's viewport
  fillLogin: 'page:fill-login',             // main → frame: { username: string; password: string }
} as const;
