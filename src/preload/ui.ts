import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC, type ErrorPageInfo, type FindResult, type LibraryReply, type PanelRequest, type ShareOffer, type ShareScreens, type TopPanelRequest, type UiCommand, type UiState,
} from '../shared/types.ts';

/**
 * What the UI page (and the find bar, which shares this preload) sees as `window.superbrowser`.
 * IPC events never reach the page, only their payloads.
 */
export type SuperbrowserApi = {
  onState(cb: (state: UiState) => void): void;
  onFocusAddress(cb: () => void): void;
  onFindFocus(cb: () => void): void;
  onFindResult(cb: (result: FindResult) => void): void;
  /** A reply to a `suggest`, `historyPage` or `bookmarks` command (the shown profile's data; `seq` echoed). */
  onLibrary(cb: (reply: LibraryReply) => void): void;
  /** The shown profile's bookmarks or history changed: refetch what is on screen. */
  onLibraryChanged(cb: () => void): void;
  /** A visit or title was just recorded in the shown profile's history (throttled). */
  onHistoryRecorded(cb: () => void): void;
  /** Show History, Show Bookmarks or Bookmark This Page from the menu. */
  onPanel(cb: (request: PanelRequest) => void): void;
  /** Edit this bookmark's or folder's name inline (Rename…, New Folder…). */
  onStartRename(cb: (id: number) => void): void;
  /** Edit this profile's display name inline (the pill menu's Set Display Name…). */
  onEditProfileName(cb: (dir: string) => void): void;
  /** The panel view (tabs on top): show this panel, or none (null). */
  onTopPanel(cb: (request: TopPanelRequest | null) => void): void;
  /** The share picker: who asks and the tabs it may share. */
  onShareOffer(cb: (offer: ShareOffer) => void): void;
  /** The share picker: screens and windows, after `shareScreens`. */
  onShareScreens(cb: (screens: ShareScreens) => void): void;
  /** The error page: what to show over the failed tab (null: nothing failed). */
  onErrorPage(cb: (info: ErrorPageInfo | null) => void): void;
  send(cmd: UiCommand): void;
};

const api: SuperbrowserApi = {
  onState: (cb) => { ipcRenderer.on(IPC.state, (_e, state: UiState) => cb(state)); },
  onFocusAddress: (cb) => { ipcRenderer.on(IPC.focusAddress, () => cb()); },
  onFindFocus: (cb) => { ipcRenderer.on(IPC.findFocus, () => cb()); },
  onFindResult: (cb) => { ipcRenderer.on(IPC.findResult, (_e, result: FindResult) => cb(result)); },
  onLibrary: (cb) => { ipcRenderer.on(IPC.library, (_e, reply: LibraryReply) => cb(reply)); },
  onLibraryChanged: (cb) => { ipcRenderer.on(IPC.libraryChanged, () => cb()); },
  onHistoryRecorded: (cb) => { ipcRenderer.on(IPC.historyRecorded, () => cb()); },
  onPanel: (cb) => { ipcRenderer.on(IPC.panel, (_e, request: PanelRequest) => cb(request)); },
  onStartRename: (cb) => { ipcRenderer.on(IPC.startRename, (_e, id: number) => cb(id)); },
  onEditProfileName: (cb) => { ipcRenderer.on(IPC.editProfileName, (_e, dir: string) => cb(dir)); },
  onTopPanel: (cb) => { ipcRenderer.on(IPC.topPanel, (_e, request: TopPanelRequest | null) => cb(request)); },
  onShareOffer: (cb) => { ipcRenderer.on(IPC.shareOffer, (_e, offer: ShareOffer) => cb(offer)); },
  onShareScreens: (cb) => { ipcRenderer.on(IPC.shareScreens, (_e, screens: ShareScreens) => cb(screens)); },
  onErrorPage: (cb) => { ipcRenderer.on(IPC.errorPage, (_e, info: ErrorPageInfo | null) => cb(info)); },
  send: (cmd) => ipcRenderer.send(IPC.command, cmd),
};

contextBridge.exposeInMainWorld('superbrowser', api);
