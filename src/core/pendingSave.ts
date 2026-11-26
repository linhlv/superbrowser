// When is a submitted login offered for saving? Pure state machine fed by page events.
// No imports: the page preload bundles SPA_SUCCESS_MS from here.

export const SAVE_WINDOW_MS = 60_000;
export const SETTLE_MS = 1000;
export const SPA_SUCCESS_MS = 5000;

export type PendingLogin = { origin: string; username: string; password: string; at: number };
export type SaveState = { login: PendingLogin | null; navigated: boolean; formSeen: boolean };
export type SaveEvent =
  | { kind: 'submitted'; login: PendingLogin }
  | { kind: 'navigated' }
  | { kind: 'formSeen'; origin: string }
  | { kind: 'settled' }
  | { kind: 'succeeded' }
  /** The page closed. `handOff`: a sign-in popup, whose login goes to the main window. `formOnPage`: its last
   *  document reported a login form for the pending origin (a failed in-page sign-in, even without a navigation). */
  | { kind: 'closed'; handOff: boolean; formOnPage: boolean };

export const idleSave: SaveState = { login: null, navigated: false, formSeen: false };

type Step = { state: SaveState; offer: PendingLogin | null };

export function stepSave(state: SaveState, event: SaveEvent, now: number): Step {
  if (event.kind === 'submitted') {
    return { state: { login: event.login, navigated: false, formSeen: false }, offer: null };
  }
  const login = state.login;
  if (!login || now - login.at > SAVE_WINDOW_MS) return { state: idleSave, offer: null };
  switch (event.kind) {
    case 'navigated':
      return { state: { login, navigated: true, formSeen: false }, offer: null };
    case 'formSeen':
      if (state.navigated && event.origin === login.origin) {
        return { state: { login, navigated: true, formSeen: true }, offer: null };
      }
      return { state, offer: null };
    case 'settled':
      if (!state.navigated) return { state, offer: null };
      return { state: idleSave, offer: state.formSeen ? null : login };
    case 'succeeded':
      if (state.navigated) return { state, offer: null };
      return { state: idleSave, offer: login };
    case 'closed':
      return { state: idleSave, offer: event.handOff && !state.formSeen && !event.formOnPage ? login : null };
  }
}

export type SheetAnswer = 'save' | 'never' | 'notNow' | 'reask';

/**
 * What a Save password sheet's outcome means. `response`: the button index (Save, Never for This Site, Not Now), or
 * null if the sheet never resolved. `windowClosed`: its window began closing (`close` or `closed`) before the answer.
 * A sheet whose window closed under it (a page's window.close() never resolves it; a user's close resolves it with
 * Not Now after `close`) was not answered: ask again on the main window.
 */
export function sheetAnswer(outcome: { response: number | null; windowClosed: boolean }): SheetAnswer {
  if (outcome.response === 0) return 'save';
  if (outcome.response === 1) return 'never';
  return outcome.windowClosed ? 'reask' : 'notNow';
}
