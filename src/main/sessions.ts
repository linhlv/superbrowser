import path from 'node:path';
import {
  app, dialog, session, shell, webContents, type BrowserWindow, type DisplayMediaRequestHandlerHandlerRequest, type Session, type Streams,
  type WebContents, type WebPreferences,
} from 'electron';
import { appLinkKey, appLinkPolicy, appLinkScheme } from '../core/appLinks.ts';
import type { AppState, Decision } from '../core/appState.ts';
import { acceptLanguages, parseAcceptCh, platformVersion, uaMetadata, withClientHints, type HintValues } from '../core/clientHints.ts';
import { chromeMajor, userAgent } from '../core/identity.ts';
import {
  describeRequest, permissionKeys, permissionSheet, policyFor, PromptQueue, siteOrigin, storeAnswer, verdictFor,
  type PermissionPrompt, type Verdict,
} from '../core/permissions.ts';
import type { SharePicker } from '../core/settings.ts';
import { PAGE_WEB_PREFERENCES } from '../core/tabs.ts';
import { Downloads, type DownloadsContext } from './downloads.ts';
import { servePdfFiles } from './pdfFiles.ts';

/** What profile sessions need from the app. */
export type SessionContext = DownloadsContext & {
  /** The window permission sheets attach to; null once it is gone (requests are then refused). */
  mainWindow(): BrowserWindow | null;
  profileName(dir: string): string;
  /** Saved site decisions per profile (only Allows are saved); `setPermissions` stores (and saves) a new value. */
  getPermissions(): AppState['permissions'];
  setPermissions(p: AppState['permissions']): void;
  /** A page's `getDisplayMedia` that reached us (our picker; or the macOS picker isn't available): answer it. */
  pickDisplayMedia(request: DisplayMediaRequestHandlerHandlerRequest, dir: string, callback: (streams: Streams | null) => void): void;
};

let context: SessionContext | null = null;
let downloads: Downloads | null = null;
const sessions = new Map<string, Session>();
const dirOfSession = new WeakMap<Session, string>();
/** Blocks, and Allows given with "Always allow" unticked: they hold until the app quits. */
let forThisRun: AppState['permissions'] = {};
/** Settings › Screen sharing: which picker `getDisplayMedia` shows (applied to every session, new ones included). */
let sharePicker: SharePicker = 'superbrowser';
/** Main-frame page loads per tab, so a request from a page that has since gone can be dropped. */
const navigations = new WeakMap<WebContents, number>();
const prompts = new PromptQueue(showPermissionSheet, currentVerdict, stillWanted);

/** Call once at startup, before the first `profileSession`. */
export function configureSessions(ctx: SessionContext): void {
  context = ctx;
  downloads = new Downloads(ctx);
}

/** Settings › Screen sharing changed (or startup): every profile session uses `picker` from now on. */
export function setSharePicker(picker: SharePicker): void {
  sharePicker = picker;
  for (const s of sessions.values()) installDisplayMedia(s);
}

/**
 * Screen sharing. With the macOS picker (macOS 15+) it never reaches the handler; otherwise, and always with ours, the
 * handler hands the request to Superbrowser's picker, which can also share tabs (of any visible profile).
 */
function installDisplayMedia(s: Session): void {
  const dir = dirOfSession.get(s);
  s.setDisplayMediaRequestHandler((request, callback) => {
    if (!context || dir === undefined) {
      callback(null);
      return;
    }
    context.pickDisplayMedia(request, dir, callback);
  }, { useSystemPicker: sharePicker === 'system' });
}

/** The sidebar's Downloads list was clicked: shows that file in Finder (only files Superbrowser saved). */
export function revealDownload(id: string): void {
  downloads?.reveal(id);
}

/** A finished PDF in the sidebar's Downloads list was clicked: opens it in a tab of its profile. */
export function openListedDownload(id: string): void {
  downloads?.open(id);
}

/** A finished download's remove button in the sidebar: takes it off the list, leaving the file in place. */
export function removeListedDownload(id: string): void {
  downloads?.remove(id);
}

/** The profile (Chrome profile dir) whose session `s` is, or null for any other session (our own pages'). */
export function profileOfSession(s: Session): string | null {
  return dirOfSession.get(s) ?? null;
}

/** The only way to get a profile's session: `persist:<chrome profile dir>`, set up on first use. */
export function profileSession(dir: string): Session {
  const existing = sessions.get(dir);
  if (existing) return existing;
  if (!context) throw new Error('configureSessions() must run before profileSession()');

  const s = session.fromPartition('persist:' + dir);
  dirOfSession.set(s, dir);
  const hints = hintValues();
  // Accept-Language and navigator.languages like Chrome's (each system language, then its base language).
  s.setUserAgent(userAgent(hints.major), acceptLanguages(app.getPreferredSystemLanguages()));
  // Client hints like Chrome's: on page loads too, and the high-entropy ones an origin asked for with Accept-CH
  // (remembered per origin for this run, in this profile's session only).
  const asked = new Map<string, Set<string>>();
  s.webRequest.onHeadersReceived({ urls: ['https://*/*', 'http://*/*'] }, (details, callback) => {
    if (details.resourceType === 'mainFrame' || details.resourceType === 'subFrame') {
      const acceptCh = Object.entries(details.responseHeaders ?? {}).find(([k]) => k.toLowerCase() === 'accept-ch')?.[1];
      if (acceptCh !== undefined) {
        const origin = originOf(details.url);
        if (origin !== null) asked.set(origin, new Set(parseAcceptCh(acceptCh.join(','))));
      }
    }
    callback({});
  });
  s.webRequest.onBeforeSendHeaders((details, callback) => {
    const requested = asked.get(originOf(details.url) ?? '') ?? new Set<string>();
    callback({ requestHeaders: withClientHints(details.requestHeaders, details.url, hints, requested) });
  });
  installPermissionHandlers(s, dir);
  installDisplayMedia(s);
  servePdfFiles(s, dir); // downloaded PDFs' tabs (superbrowser-pdf:), this profile's only
  // Popups and background profiles included: every download of this profile is saved and listed.
  s.on('will-download', (_e, item, wc) => downloads?.track(item, dir, pageUrlOf(wc)));
  // dist/main.cjs → dist/preload/frame.cjs, in every frame (see pageWebPreferences): passkey requests fail fast,
  // and navigator.userAgentData names Google Chrome like the headers above.
  s.registerPreloadScript({ type: 'frame', id: 'superbrowser-frame', filePath: path.join(__dirname, 'preload', 'frame.cjs') });
  sessions.set(dir, s);
  context.log(`session ready for profile ${dir}`);
  return s;
}

function pageUrlOf(wc: WebContents | undefined): string | null {
  try {
    return wc && !wc.isDestroyed() ? wc.getURL() : null;
  } catch {
    return null;
  }
}

/**
 * Gives page `wc` (a tab's or a popup's) Chrome's `navigator.userAgentData` natively: the DevTools protocol's
 * `Emulation.setUserAgentOverride` through the page's own debugger, so its main frame, every iframe (a script-made
 * `about:blank` one too) and its dedicated workers all report the same brands, with no page script to spot. A page
 * script could reach only frames our preload runs in, and anti-bot checks (Shopee's) compare frames and workers.
 * Only the Emulation domain is used: nothing a page can see. Must run before the page's first load.
 */
export function presentAsChromeNatively(wc: WebContents): void {
  const v = hintValues();
  const fail = (e: unknown) => context?.log(`could not set Chrome's user-agent metadata: ${e instanceof Error ? e.message : String(e)}`);
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
  } catch (e) {
    fail(e);
    return;
  }
  wc.debugger.on('detach', (_e, reason) => context?.log(`page debugger detached (${reason}): Chrome's user-agent metadata is gone`));
  wc.debugger.sendCommand('Emulation.setUserAgentOverride', { userAgent: userAgent(v.major), userAgentMetadata: uaMetadata(v) }).catch(fail);
}

/** The values client hints carry, from this Electron's Chromium and this Mac. */
function hintValues(): HintValues {
  const fullVersion = process.versions.chrome;
  return {
    major: chromeMajor(fullVersion),
    fullVersion,
    platformVersion: platformVersion(process.getSystemVersion()),
    arch: process.arch === 'arm64' ? 'arm' : 'x86',
    bitness: '64',
  };
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * For every view showing a profile's pages (popups get the same via `popupWindowOptions`). `nodeIntegrationInSubFrames`
 * only makes the session's frame preload (passkey fail-fast, Chrome identity, the login watcher) run in iframes too, so
 * an iframe's login form reports from its own origin; sandboxed, so pages still get no Node.
 */
export function pageWebPreferences(dir: string): WebPreferences {
  return { session: profileSession(dir), ...PAGE_WEB_PREFERENCES };
}

/** Never granted silently: see `policyFor`. Asked permissions show one sheet at a time on the main window. */
function installPermissionHandlers(s: Session, dir: string): void {
  s.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (permission === 'openExternal') {
      // A page (or a frame of it) navigated to an app link; granting lets Chromium hand it to macOS.
      const url = 'externalURL' in details ? details.externalURL ?? '' : '';
      void mayOpenApp(wc, dir, details.requestingUrl, url).then(callback, () => callback(false));
      return;
    }
    const mediaTypes = 'mediaTypes' in details ? details.mediaTypes : undefined;
    const keys = permissionKeys(permission, mediaTypes);
    const policy = policyFor(permission);
    const origin = siteOrigin(details.requestingUrl);
    if (policy !== 'ask') return callback(policy === 'allow');
    if (origin === null) return callback(false); // file:, about:, data:… pages are never asked
    const prompt = { dir, origin, keys, source: wc.id, navigation: navigationOf(wc) };
    const screen = permission === 'display-capture';
    if (screen) context?.log(`${describeRequest(origin, keys)} in profile ${dir} (tab ${wc.id})`);
    void prompts.request(prompt).then((d) => {
      if (screen) context?.log(`screen sharing for ${origin} in profile ${dir}: ${d}`);
      callback(d === 'allow');
    }, (e: unknown) => {
      context?.log(`permission prompt failed: ${e instanceof Error ? e.message : String(e)}`);
      callback(false);
    });
  });

  // Synchronous and never asks: answers what is already decided (e.g. Notification.permission).
  s.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    const policy = policyFor(permission);
    if (policy !== 'ask') return policy === 'allow';
    const origin = siteOrigin(requestingOrigin);
    if (origin === null) return false;
    const media = details.mediaType === 'video' || details.mediaType === 'audio' ? [details.mediaType] : undefined;
    return context !== null && verdictFor(context.getPermissions(), forThisRun, dir, origin, permissionKeys(permission, media)) === 'allow';
  });
}

/**
 * A page's `window.open`, target=_blank link or ⌘-click to an app link (`windowOpenTarget` kind `app`):
 * opens the app the same way as when the page navigates to it.
 */
export function openAppLink(wc: WebContents, dir: string, url: string): void {
  void mayOpenApp(wc, dir, wc.getURL(), url).then((ok) => {
    if (ok) return shell.openExternal(url, { activate: true });
  }).catch((e: unknown) => context?.log(`could not open ${url.slice(0, 200)}: ${e instanceof Error ? e.message : String(e)}`));
}

/**
 * Whether page `wc` (showing `requestingUrl`) of profile `dir` may hand `url` to the app macOS registered for its
 * scheme. As in Chrome: `mailto:` opens at once, denied schemes and schemes no app handles never open, and anything
 * else asks per site and scheme (a remembered Allow is saved, like other permissions).
 */
async function mayOpenApp(wc: WebContents, dir: string, requestingUrl: string, url: string): Promise<boolean> {
  const scheme = appLinkScheme(url);
  const policy = appLinkPolicy(url);
  const what = `${scheme ?? 'a non-app'}: link from ${requestingUrl.slice(0, 200) || 'a page'} in profile ${dir}`;
  if (scheme === null || policy === 'deny') {
    context?.log(`refused to open ${what}`);
    return false;
  }
  if (app.getApplicationNameForProtocol(url) === '') {
    context?.log(`no app opens ${what}`);
    return false;
  }
  if (policy === 'allow') return true;
  const origin = siteOrigin(requestingUrl);
  if (origin === null) return false; // file:, about:, data:… pages are never asked
  const d = await prompts.request({ dir, origin, keys: [appLinkKey(scheme)], source: wc.id, navigation: navigationOf(wc) });
  return d === 'allow';
}

/** The tab's current page-load count; starts counting on the tab's first request. */
function navigationOf(wc: WebContents): number {
  const n = navigations.get(wc);
  if (n !== undefined) return n;
  navigations.set(wc, 0);
  // Main frame, new document (reloads too); same-document changes (pushState) keep requests.
  wc.on('did-navigate', () => navigations.set(wc, (navigations.get(wc) ?? 0) + 1));
  return 0;
}

/** False once the requesting tab is closed or has loaded another page: its request is then dropped. */
function stillWanted(p: PermissionPrompt): boolean {
  const wc = webContents.fromId(p.source);
  return wc !== undefined && !wc.isDestroyed() && navigations.get(wc) === p.navigation;
}

/** What is decided for a prompt without asking: saved Allows, then this run's answers. */
function currentVerdict(p: PermissionPrompt): Verdict {
  return context ? verdictFor(context.getPermissions(), forThisRun, p.dir, p.origin, p.keys) : 'deny';
}

/** The permission sheet on the main window; stores the answer (`storeAnswer`). No window: refused, nothing stored. */
async function showPermissionSheet(p: PermissionPrompt): Promise<Decision> {
  const win = context?.mainWindow();
  if (!context || !win || win.isDestroyed()) return 'deny';
  const sheet = permissionSheet(p.origin, p.keys, context.profileName(p.dir), (scheme) => app.getApplicationNameForProtocol(`${scheme}://`));
  const { response, checkboxChecked } = await dialog.showMessageBox(win, {
    type: 'question',
    ...sheet,
    buttons: ['Allow', 'Block'],
    defaultId: 1, // Return blocks: a keystroke meant for the page must not grant camera or location
    cancelId: 1,
    checkboxChecked: true,
  });
  const d: Decision = response === 0 ? 'allow' : 'deny';
  // Only a remembered Allow is saved; a Block lasts for this run, so a stray Return can't block a site for good.
  const saved = context.getPermissions();
  const next = storeAnswer({ saved, run: forThisRun }, p.dir, p.origin, p.keys, d, checkboxChecked);
  forThisRun = next.run;
  if (next.saved !== saved) context.setPermissions(next.saved);
  context.log(`${p.origin} ${p.keys.join('+')} in profile ${p.dir}: ${d}${next.saved !== saved ? ' (saved)' : ' (this run)'}`);
  return d;
}
