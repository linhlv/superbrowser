import {
  dialog, Menu, type BaseWindow, type BrowserWindow, type IpcMainEvent, type MenuItemConstructorOptions, type MessageBoxOptions,
  type WebContents, type WebFrameMain,
} from 'electron';
import { fillAction, loginOrigin, parseFieldClick, parseSubmitted, type SaveDecision } from '../core/logins.ts';
import { idleSave, SAVE_WINDOW_MS, SETTLE_MS, sheetAnswer, stepSave, type PendingLogin, type SaveEvent, type SaveState } from '../core/pendingSave.ts';
import { PAGE_IPC, type LoginRow } from '../shared/types.ts';
import type { Logins } from './logins.ts';

/** What saving and filling logins needs from the app. */
export type PasswordsContext = {
  log: (msg: string) => void;
  logins: Logins;
  /** Where a save sheet goes when the page's own window is gone (a sign-in popup that closed itself). */
  mainWindow(): BrowserWindow | null;
  /** The profile whose tabs are on screen, if any. */
  shownProfile(): string | null;
  profileName(dir: string): string;
  /** Shows profile `dir` if it isn't on screen, then opens its Passwords section ('show' mode). */
  showPasswords(dir: string): void;
  /** A login was saved, used or a site marked Never: the UI refetches (libraryChanged). */
  loginsChanged(): void;
};

let context: PasswordsContext | null = null;
/** Save sheets show one at a time, across every page and window. */
let sheets: Promise<void> = Promise.resolve();

/** Call once at startup, before the first page is wired. */
export function configurePasswords(ctx: PasswordsContext): void {
  context = ctx;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Listens to the frame preload's login messages from page `wc` of profile `dir` (a tab or a popup): holds a submitted
 * login until the sign-in looks successful, then asks to save it. A click on a login field fills the site's only saved
 * login at once into an empty, plainly shown form of the main frame (once per page), else pops up the saved logins
 * under the field (`fillAction`).
 * The profile is always `dir` and the origin always the sending frame's, never anything the page sent.
 * `pageOffset` is where the page's view sits in `menuWindow()` (for placing the fill menu).
 */
export function wirePasswords(
  wc: WebContents, dir: string, menuWindow: () => BaseWindow | null, pageOffset: () => { x: number; y: number }, isPopup: boolean,
): void {
  const ctx = context;
  if (!ctx) throw new Error('configurePasswords() must run before wirePasswords()');
  const { log, logins } = ctx;
  let state: SaveState = idleSave;
  let settle: NodeJS.Timeout | null = null;
  /** At most one save sheet per page waits or shows at a time, so a page can't queue a pile of them. */
  let sheetQueued = false;
  /** The origin whose login form this page's current document reported in its main frame; reset on navigation. */
  let formOrigin: string | null = null;
  /** This page's current document already had a one-click fill; reset on navigation. */
  let quickFilled = false;

  const clearSettle = (): void => {
    if (settle) clearTimeout(settle);
    settle = null;
  };
  const step = (event: SaveEvent): void => {
    const { state: next, offer } = stepSave(state, event, Date.now());
    state = next;
    if (!offer) return;
    if (sheetQueued) {
      log(`a save sheet for this page (profile ${dir}) is already waiting; not offering ${offer.origin}`);
      return;
    }
    sheetQueued = true;
    // A closed sign-in popup's window is gone or going: its sheet goes straight to the main window.
    const sheetWindow = event.kind === 'closed' ? () => ctx.mainWindow() : menuWindow;
    sheets = sheets
      .then(() => askToSave(ctx, dir, offer, sheetWindow))
      .catch((e: unknown) => log(`the save password sheet failed: ${message(e)}`))
      .finally(() => { sheetQueued = false; });
  };
  /** The sending frame's http(s) origin; null (message dropped) when the frame is gone or isn't http(s). */
  const senderOrigin = (e: IpcMainEvent): string | null => {
    try {
      return e.senderFrame ? loginOrigin(e.senderFrame.origin) : null;
    } catch {
      return null; // the frame was disposed while the message was in flight
    }
  };

  /** Whether the message came from the page's main frame; false when the frame is gone. */
  const fromMainFrame = (e: IpcMainEvent): boolean => {
    try {
      return e.senderFrame !== null && e.senderFrame.parent === null;
    } catch {
      return false;
    }
  };

  wc.ipc.on(PAGE_IPC.loginSubmitted, (e, raw: unknown) => {
    const origin = senderOrigin(e);
    const submitted = parseSubmitted(raw);
    if (!origin || !submitted || !logins.canSave()) return;
    // A subframe of another origin (an ad, a widget) can't cancel or replace the login held for this page.
    const held = state.login;
    if (held && held.origin !== origin && Date.now() - held.at <= SAVE_WINDOW_MS && !fromMainFrame(e)) return;
    let decision: SaveDecision;
    try {
      decision = logins.decision(dir, origin, submitted.username, submitted.password);
    } catch (err) {
      log(`could not read the logins of ${dir}: ${message(err)}`);
      return;
    }
    // Already saved, or a Never site: nothing to offer, and an older attempt held for this page is dropped with it.
    if (decision === 'none' || decision === 'never') {
      state = idleSave;
      return;
    }
    step({ kind: 'submitted', login: { origin, ...submitted, at: Date.now() } });
  });
  // Only the pending login's own origin counts: a cross-origin iframe can neither confirm nor cancel an offer.
  wc.ipc.on(PAGE_IPC.loginSucceeded, (e) => {
    const origin = senderOrigin(e);
    if (origin && logins.canSave() && origin === state.login?.origin) step({ kind: 'succeeded' });
  });
  wc.ipc.on(PAGE_IPC.loginFormSeen, (e) => {
    const origin = senderOrigin(e);
    if (origin && fromMainFrame(e)) formOrigin = origin;
    if (origin && logins.canSave() && origin === state.login?.origin) step({ kind: 'formSeen', origin });
  });
  wc.ipc.on(PAGE_IPC.loginFieldClicked, (e, raw: unknown) => {
    const frame = e.senderFrame;
    const origin = senderOrigin(e);
    const rect = parseFieldClick(raw);
    if (!frame || !origin || !rect) return;
    const saved = savedFor(ctx, dir, origin);
    // One-click fill only in the main frame (not an embedded widget) and once per page: clearing the form to type
    // another account then gets the menu.
    const action = fillAction(saved.length, rect.quick && frame.parent === null && !quickFilled);
    if (action === 'none') return; // nothing saved here: the page learns nothing
    if (action === 'fill') {
      quickFilled = true;
      return fill(ctx, dir, frame, origin, saved[0]!); // the only login, into an empty form
    }
    const items = fillChoices(ctx, dir, frame, origin, saved);
    const window = menuWindow();
    if (!window || window.isDestroyed()) return;
    const menu = Menu.buildFromTemplate([
      ...items,
      { type: 'separator' },
      { label: 'Manage Passwords…', click: () => ctx.showPasswords(dir) },
    ]);
    try {
      if (frame.parent) {
        menu.popup({ window }); // a subframe's rect is in its own viewport: at the cursor
        return;
      }
      // Under the field: CSS px times the page zoom, from the view's top left in the window.
      const zoom = wc.getZoomFactor();
      const offset = pageOffset();
      menu.popup({ window, x: Math.round(offset.x + rect.x * zoom), y: Math.round(offset.y + (rect.y + rect.height) * zoom) });
    } catch (err) {
      log(`could not show the saved logins for ${origin}: ${message(err)}`); // the frame or page went away meanwhile
    }
  });

  wc.on('did-navigate', () => {
    clearSettle();
    formOrigin = null;
    quickFilled = false;
    step({ kind: 'navigated' });
  });
  wc.on('did-stop-loading', () => {
    clearSettle();
    settle = setTimeout(() => {
      settle = null;
      step({ kind: 'settled' });
    }, SETTLE_MS);
  });
  // A sign-in popup that closes itself once done hands its login to the main window, unless its last page still
  // showed the login form (a failed sign-in that never navigated).
  wc.once('destroyed', () => {
    clearSettle();
    const formOnPage = formOrigin !== null && formOrigin === state.login?.origin;
    step({ kind: 'closed', handOff: isPopup, formOnPage });
  });
}

/**
 * The page context menu's Fill Login submenu for `frame` (the frame right-clicked) of page `wc`: one item per login
 * saved in profile `dir` for the frame's origin, most recently used first; [] when none.
 */
export function fillMenuItems(_wc: WebContents, dir: string, frame: WebFrameMain): MenuItemConstructorOptions[] {
  const origin = frameOrigin(frame);
  return context && origin ? fillChoices(context, dir, frame, origin) : [];
}

function frameOrigin(frame: WebFrameMain): string | null {
  try {
    return frame.isDestroyed() ? null : loginOrigin(frame.origin);
  } catch {
    return null;
  }
}

function savedFor(ctx: PasswordsContext, dir: string, origin: string): LoginRow[] {
  try {
    return ctx.logins.forOrigin(dir, origin);
  } catch (e) {
    ctx.log(`could not read the logins of ${dir}: ${message(e)}`);
    return [];
  }
}

/** One item per login saved for `origin`; choosing one fills `frame` if it still shows that origin. */
function fillChoices(
  ctx: PasswordsContext, dir: string, frame: WebFrameMain, origin: string, saved = savedFor(ctx, dir, origin),
): MenuItemConstructorOptions[] {
  return saved.map((row) => ({
    label: row.username || 'No username',
    click: () => fill(ctx, dir, frame, origin, row),
  }));
}

/** Sends one login to one frame, never to another origin than the one it was saved for. Never submits. */
function fill(ctx: PasswordsContext, dir: string, frame: WebFrameMain, origin: string, row: LoginRow): void {
  const now = frameOrigin(frame);
  if (now !== origin) {
    ctx.log(`not filling a login for ${origin}: the frame now shows ${now ?? 'nothing fillable'}`);
    return;
  }
  let password: string | null;
  try {
    password = ctx.logins.password(dir, row.id);
  } catch (e) {
    ctx.log(`could not read a login for ${origin}: ${message(e)}`);
    return;
  }
  if (password === null) {
    ctx.log(`could not decrypt the login for ${origin} in profile ${dir}; not filled`);
    return;
  }
  try {
    frame.send(PAGE_IPC.fillLogin, { username: row.username, password });
  } catch (e) {
    ctx.log(`could not fill a login for ${origin}: ${message(e)}`);
    return;
  }
  try {
    ctx.logins.markUsed(dir, row.id);
    ctx.loginsChanged();
  } catch (e) {
    ctx.log(`could not note that a login for ${origin} was used: ${message(e)}`);
  }
}

/**
 * Shows `options` as a sheet on `window` and waits for the answer or for the window to start closing, whichever comes
 * first. A sheet whose window a page closes (window.close()) never resolves, so without the race it would hold up
 * every later sheet; once the window is closing, the dialog's own result is ignored.
 */
function sheetOn(window: BaseWindow, options: MessageBoxOptions): Promise<{ response: number | null; windowClosed: boolean }> {
  if (window.isDestroyed()) return Promise.resolve({ response: null, windowClosed: true });
  return new Promise((resolve) => {
    let done = false;
    const finish = (outcome: { response: number | null; windowClosed: boolean }): void => {
      if (done) return;
      done = true;
      window.removeListener('close', onClose);
      window.removeListener('closed', onClose);
      resolve(outcome);
    };
    const onClose = (): void => finish({ response: null, windowClosed: true });
    window.once('close', onClose);
    window.once('closed', onClose);
    dialog.showMessageBox(window, options).then(
      ({ response }) => finish({ response, windowClosed: false }),
      () => finish({ response: null, windowClosed: window.isDestroyed() }),
    );
  });
}

/**
 * The Save password sheet: on `sheetWindow()` if it is still open, else on the main window. A sheet on another window
 * (a sign-in popup) that closes under it, ending it without an answer, is shown again once on the main window.
 */
async function askToSave(ctx: PasswordsContext, dir: string, login: PendingLogin, sheetWindow: () => BaseWindow | null): Promise<void> {
  const { log, logins } = ctx;
  // Decided again now: an earlier sheet may have saved this login or marked the site Never.
  const decision = logins.decision(dir, login.origin, login.username, login.password);
  if (decision !== 'save' && decision !== 'update') return;
  const own = sheetWindow();
  const main = ctx.mainWindow();
  const window = own && !own.isDestroyed() ? own : main;
  if (!window || window.isDestroyed()) return;
  const host = new URL(login.origin).host;
  const name = ctx.profileName(dir);
  // A login from a profile that is not on screen must not look like it belongs to the one that is.
  const detail = [login.username || 'No username', ...(ctx.shownProfile() === dir ? [] : [`Profile: ${name}`])].join('\n');
  const outcome = await sheetOn(window, {
    type: 'question',
    message: decision === 'update' ? `Update password for ${host}?` : `Save password for ${host}?`,
    detail,
    buttons: ['Save', 'Never for This Site', 'Not Now'],
    defaultId: 0,
    cancelId: 2,
  });
  const answer = sheetAnswer(outcome);
  if (answer === 'reask') {
    if (window === main) return; // the main window is closing: the app is quitting
    log(`the save sheet for ${login.origin} closed with its window; asking on the main window`);
    return askToSave(ctx, dir, login, () => main);
  }
  try {
    if (answer === 'save') {
      if (!logins.save(dir, login.origin, login.username, login.password)) {
        log(`could not save the login for ${login.origin} in profile ${dir}`);
        return;
      }
      log(`saved a login for ${login.origin} in profile ${dir}`);
    } else if (answer === 'never') {
      logins.never(dir, login.origin);
      log(`${login.origin} in profile ${dir}: never save`);
    } else {
      return;
    }
  } catch (e) {
    log(`could not store the answer for ${login.origin} in profile ${dir}: ${message(e)}`);
    return;
  }
  ctx.loginsChanged();
}
