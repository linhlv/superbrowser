import { contextBridge, webFrame } from 'electron';
import { acceptLanguages } from '../core/clientHints.ts';
import { PAGE_USER_CSS, presentAsChrome } from '../core/pageIdentity.ts';
import { watchLogins } from './parts/logins.ts';

/*
 * Runs in every page of every profile session (registered by sessions.ts), before the page's scripts.
 * It exposes nothing to pages: `presentAsChrome` is serialized by `executeInMainWorld` and runs in the page's
 * world (passkeys fail fast, window.chrome like Chrome's; see pageIdentity.ts). userAgentData is set natively by main.
 * It also adds `PAGE_USER_CSS`, so a page's `app-region: drag` can't make part of it drag or zoom the window.
 * `watchLogins` (parts/logins.ts) watches login forms from this isolated world: it sends main the four page→main
 * PAGE_IPC messages (form seen, submitted, succeeded, field clicked) and fills the clicked form on `fillLogin`.
 * It still puts nothing in the page's world and never submits a form.
 */
webFrame.insertCSS(PAGE_USER_CSS, { cssOrigin: 'user' });

// navigator.languages gets the list the session sends as Accept-Language (from the same system languages).
const languages = acceptLanguages(navigator.languages).split(',');

contextBridge.executeInMainWorld({
  func: presentAsChrome,
  args: [{ passkeyMessage: 'Passkeys are not supported in Superbrowser yet', languages }],
});

watchLogins();
