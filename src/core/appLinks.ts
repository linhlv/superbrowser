import type { Policy } from './permissions.ts';

/**
 * App links: URLs whose scheme belongs to another app (`bambustudioopen:`, `zoommtg:`, `slack:`, `mailto:`…).
 * Chromium hands them to macOS, which opens the app registered for the scheme, but only once the session's
 * permission handler grants `openExternal`. The rules follow Chrome's external protocol handler.
 */

/** Schemes the browser handles itself: never an app link. */
const BROWSER = new Set([
  'http', 'https', 'about', 'blob', 'data', 'file', 'filesystem', 'javascript', 'view-source',
  'chrome', 'chrome-extension', 'chrome-untrusted', 'devtools', 'ws', 'wss',
]);

/** Chrome's denylist: schemes that are never handed to another app, whatever the user says. */
const NEVER = new Set([
  'afp', 'disk', 'disks', 'hcp', 'ie.http', 'livescript', 'mk', 'ms-help', 'ms-msdt', 'res', 'search-ms',
  'shell', 'vbscript', 'vnd.ms.radio',
]);

/** Opened without asking, as Chrome does. */
const ALWAYS = new Set(['mailto', 'news', 'snews']);

const SCHEME = /^(?<scheme>[a-z][a-z0-9+.-]*):/i;

/** The lower-case scheme of an app link (`bambustudioopen`), or null for anything the browser loads itself. */
export function appLinkScheme(url: string): string | null {
  const scheme = SCHEME.exec(url.trim())?.groups?.['scheme']?.toLowerCase();
  return scheme === undefined || BROWSER.has(scheme) ? null : scheme;
}

/** Whether `url` may open its app: at once (`mailto:`), after asking, or never (not an app link, or a denied scheme). */
export function appLinkPolicy(url: string): Policy {
  const scheme = appLinkScheme(url);
  if (scheme === null || NEVER.has(scheme)) return 'deny';
  return ALWAYS.has(scheme) ? 'allow' : 'ask';
}

const KEY_PREFIX = 'openExternal:';

/** The permission key a site's answer is stored under: per scheme, so allowing Bambu Studio doesn't allow Zoom. */
export function appLinkKey(scheme: string): string {
  return KEY_PREFIX + scheme;
}

/** The scheme of an `appLinkKey`, or null for other keys. */
export function schemeOfKey(key: string): string | null {
  return key.startsWith(KEY_PREFIX) ? key.slice(KEY_PREFIX.length) : null;
}
