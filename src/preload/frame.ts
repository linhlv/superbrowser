import { contextBridge, webFrame } from 'electron';
import { acceptLanguages } from '../core/clientHints.ts';
import { CHROME_BRAND, chromeMajor, withChromeBrand, type Brand } from '../core/identity.ts';
import { PAGE_USER_CSS, presentAsChrome } from '../core/pageIdentity.ts';
import { watchLogins } from './parts/logins.ts';

/*
 * Runs in every page of every profile session (registered by sessions.ts), before the page's scripts.
 * It exposes nothing to pages: `presentAsChrome` is serialized by `executeInMainWorld` and runs in the page's
 * world (passkeys fail fast, userAgentData names Google Chrome, window.chrome like Chrome's; see pageIdentity.ts).
 * It also adds `PAGE_USER_CSS`, so a page's `app-region: drag` can't make part of it drag or zoom the window.
 * `watchLogins` (parts/logins.ts) watches login forms from this isolated world: it sends main the four page→main
 * PAGE_IPC messages (form seen, submitted, succeeded, field clicked) and fills the clicked form on `fillLogin`.
 * It still puts nothing in the page's world and never submits a form.
 */
webFrame.insertCSS(PAGE_USER_CSS, { cssOrigin: 'user' });

// This (isolated) world sees the same Electron brands as the page; the page gets them with Google Chrome added.
const uaData = (navigator as { userAgentData?: { brands: Brand[] } }).userAgentData;
const chromeVersion = process.versions.chrome ?? '';
const major = chromeMajor(chromeVersion);
// navigator.languages gets the list the session sends as Accept-Language (from the same system languages).
const languages = acceptLanguages(navigator.languages).split(',');
const brands = uaData !== undefined && chromeVersion !== '' ? withChromeBrand(uaData.brands, major, Number(major)) : [];

contextBridge.executeInMainWorld({
  func: presentAsChrome,
  args: [{ brands, chromeBrand: CHROME_BRAND, fullVersion: chromeVersion, passkeyMessage: 'Passkeys are not supported in Superbrowser yet', languages }],
});

watchLogins();
