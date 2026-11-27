import {
  BrowserWindow, desktopCapturer, shell, systemPreferences, webContents as allContents,
  type DesktopCapturerSource, type DisplayMediaRequestHandlerHandlerRequest, type NativeImage, type Streams, type WebContents,
} from 'electron';
import { fitThumbnail, offeredKeys, screensStatus, shareGroups, shareSite, sourceIdOfKey, sourceKey, tabIdOfKey, type ShareProfile } from '../core/share.ts';
import { parseUiCommand, acceptsCommand } from '../core/uiProtocol.ts';
import { IPC, type ShareGroup, type ShareItem, type ShareOffer, type ShareScreens } from '../shared/types.ts';
import { loadOwnPage, ownPagePreferences } from './browserWindow.ts';
import type { TabManager } from './tabManager.ts';

/** Thumbnails in the picker: at most this big (CSS px; the sheet shows them at 2× density). */
const THUMB = { width: 320, height: 200 };
/** A tab that doesn't give a thumbnail in time is listed without one. */
const CAPTURE_TIMEOUT_MS = 1500;
const PRIVACY_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';

export type SharePickerContext = {
  log: (msg: string) => void;
  mainWindow(): BrowserWindow | null;
  tabs: TabManager;
  /** Visible profiles in bar order, with their labels (display names) and colours. */
  profiles(): ShareProfile[];
};

type Pending = {
  sheet: BrowserWindow;
  /** Answers the page once; later calls do nothing. */
  answer: (streams: Streams | null) => void;
  audioRequested: boolean;
  offered: Set<string>;
  groups: ShareGroup[];
  /** Screens' and windows' names by key, once listed (the stream is named after its source). */
  sourceNames: Map<string, string>;
};

/**
 * Our screen-share picker: a sheet over the asking page's window listing every visible profile's live tabs (from any
 * profile, on purpose: the user picks one for this request only, and only its pixels, and its sound if chosen, are
 * shared) and, on request, screens and windows. One request at a time; a second one while it shows is refused. The
 * request is refused when the sheet closes without a choice or the asking page goes away.
 */
export class SharePicker {
  private readonly ctx: SharePickerContext;
  private pending: Pending | null = null;

  constructor(ctx: SharePickerContext) {
    this.ctx = ctx;
  }

  /** A sheet window of this picker (⌘W closes it). */
  owns(win: BrowserWindow): boolean {
    return this.pending?.sheet === win;
  }

  request(request: DisplayMediaRequestHandlerHandlerRequest, dir: string, callback: (streams: Streams | null) => void): void {
    const { log } = this.ctx;
    const requester = request.frame ? allContents.fromFrame(request.frame) ?? null : null;
    if (!request.videoRequested || this.pending !== null || !requester || requester.isDestroyed()) {
      const why = !request.videoRequested ? 'no video asked' : this.pending ? 'a picker is already open' : 'the asking page is gone';
      log(`screen sharing refused for ${request.securityOrigin} in profile ${dir}: ${why}`);
      callback(null);
      return;
    }
    const parent = BrowserWindow.fromWebContents(requester) ?? this.ctx.mainWindow();
    if (!parent || parent.isDestroyed()) {
      log(`screen sharing refused for ${request.securityOrigin} in profile ${dir}: no window`);
      callback(null);
      return;
    }
    const sheet = new BrowserWindow({
      parent, modal: true, show: false, width: 760, height: 560, resizable: false, minimizable: false, maximizable: false,
      fullscreenable: false, title: 'Share Your Screen', backgroundColor: '#26262b', webPreferences: ownPagePreferences(),
    });
    let answered = false;
    const pending: Pending = {
      sheet,
      audioRequested: request.audioRequested,
      offered: new Set(),
      groups: [],
      sourceNames: new Map(),
      answer: (streams) => {
        if (answered) return;
        answered = true;
        log(`share picker for ${request.securityOrigin} in profile ${dir}: ${streams ? 'shared' : 'nothing shared'}`);
        callback(streams);
      },
    };
    this.pending = pending;
    const onRequesterGone = (): void => this.finish(pending, null);
    requester.once('destroyed', onRequesterGone);
    sheet.on('closed', () => {
      if (!requester.isDestroyed()) requester.off('destroyed', onRequesterGone);
      pending.answer(null); // closed without a choice
      if (this.pending === pending) this.pending = null;
    });
    const wc = sheet.webContents;
    wc.ipc.on(IPC.command, (_e, raw: unknown) => {
      const cmd = parseUiCommand(raw, new Set());
      if (!cmd || !acceptsCommand('share', cmd)) {
        log('ignored an invalid share picker command');
        return;
      }
      switch (cmd.type) {
        case 'shareCancel': this.finish(pending, null); break;
        case 'shareOpenPrivacy': void shell.openExternal(PRIVACY_URL).catch(() => {}); break;
        case 'shareScreens': void this.sendScreens(pending).catch((e: unknown) => log(`listing screens failed: ${String(e)}`)); break;
        case 'sharePick': this.pick(pending, cmd.key, cmd.audio); break;
      }
    });
    loadOwnPage(wc, 'share.html', log);
    log(`share picker opening for ${request.securityOrigin} in profile ${dir}${request.audioRequested ? ' (audio asked)' : ''}`);
    sheet.once('ready-to-show', () => {
      if (sheet.isDestroyed()) return;
      sheet.show();
      log('share picker shown');
    });
    void this.offer(request.securityOrigin, request.audioRequested).then((offer) => {
      pending.groups = offer.groups;
      pending.offered = offeredKeys(offer.groups);
      const send = () => { if (!wc.isDestroyed()) wc.send(IPC.shareOffer, offer); };
      if (wc.isLoading()) wc.once('did-finish-load', send);
      else send();
    }).catch((e: unknown) => {
      log(`building the share picker failed: ${String(e)}`);
      this.finish(pending, null);
    });
  }

  /** The tabs, each with a thumbnail of what it shows now (blank if it gave none in time). */
  private async offer(origin: string, audio: boolean): Promise<ShareOffer> {
    const live = this.ctx.tabs.liveTabs();
    const thumbs = await Promise.all(live.map((t) => thumbnail(t.contents)));
    const tabs = live.map((t, i) => ({ dir: t.dir, id: t.id, title: t.title, url: t.url, favicon: t.favicon, thumbnail: thumbs[i] ?? null }));
    return { site: shareSite(origin), audio, groups: shareGroups(this.ctx.profiles(), tabs) };
  }

  /**
   * Screens and windows; our own windows are left out. Always lists first, whatever Electron says about access: it says
   * `denied` before macOS was ever asked, and the listing is what makes macOS ask and add Superbrowser to System
   * Settings › Screen & System Audio Recording (`screensStatus`).
   */
  private async sendScreens(p: Pending): Promise<void> {
    let screens: ShareItem[] = [];
    let windows: ShareItem[] = [];
    let listed = false;
    try {
      const own = new Set(BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId()));
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: THUMB, fetchWindowIcons: false });
      const item = (s: DesktopCapturerSource): ShareItem => ({
        key: sourceKey(s.id), title: s.name, subtitle: '', favicon: null, thumbnail: s.thumbnail.isEmpty() ? null : s.thumbnail.toDataURL(),
      });
      screens = sources.filter((s) => s.id.startsWith('screen:')).map(item);
      windows = sources.filter((s) => s.id.startsWith('window:') && !own.has(s.id)).map(item);
      listed = true;
    } catch (e) {
      this.ctx.log(`desktopCapturer failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    const access = systemPreferences.getMediaAccessStatus('screen');
    const status = screensStatus(access, listed);
    this.ctx.log(`share picker: Screen Recording ${access}, ${screens.length} screens and ${windows.length} windows listed: ${status}`);
    const reply: ShareScreens = status === 'ok' ? { status, screens, windows } : { status, screens: [], windows: [] };
    if (this.pending !== p) return;
    p.offered = offeredKeys(p.groups, [...reply.screens, ...reply.windows]);
    const wc = p.sheet.webContents;
    p.sourceNames = new Map([...reply.screens, ...reply.windows].map((i) => [i.key, i.title]));
    if (!wc.isDestroyed()) wc.send(IPC.shareScreens, reply);
  }

  private pick(p: Pending, key: string, audio: boolean): void {
    if (!p.offered.has(key)) {
      this.ctx.log(`ignored a share of ${key}: not offered`);
      return;
    }
    const tabId = tabIdOfKey(key);
    if (tabId !== null) {
      const page = this.ctx.tabs.liveContents(tabId);
      if (!page) {
        this.ctx.log(`tab ${tabId} closed before it could be shared`);
        this.finish(p, null);
        return;
      }
      // Its sound too when the page asked for audio and the box was left ticked; the tab keeps playing it here.
      const withAudio = audio && p.audioRequested;
      this.finish(p, { video: page.mainFrame, ...(withAudio ? { audio: page.mainFrame, enableLocalEcho: true } : {}) });
      return;
    }
    const id = sourceIdOfKey(key);
    if (id !== null) this.finish(p, { video: { id, name: p.sourceNames.get(key) ?? id } });
  }

  private finish(p: Pending, streams: Streams | null): void {
    p.answer(streams);
    if (this.pending === p) this.pending = null;
    if (!p.sheet.isDestroyed()) p.sheet.close();
  }
}

/** A tab's current look, scaled down, as a data URL; null when it gives none in time. */
async function thumbnail(page: WebContents): Promise<string | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), CAPTURE_TIMEOUT_MS).unref?.());
  const capture = page.capturePage().then((img: NativeImage) => {
    if (img.isEmpty()) return null;
    const size = fitThumbnail(img.getSize(), THUMB);
    return img.resize({ ...size, quality: 'good' }).toDataURL();
  }).catch(() => null);
  return Promise.race([capture, timeout]);
}
