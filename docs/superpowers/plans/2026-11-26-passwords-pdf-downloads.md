# Saved Passwords, PDF Viewing, Downloads Row — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the downloads list a Show-in-Finder button and a visible running state, open PDFs in the tab, and add a per-profile password manager that offers to save logins and fills them on the user's click.

**Architecture:** Pure logic in `src/core` (byte formatting, login store, form heuristics, save timing, message parsing), tested under Node. The frame preload's isolated world watches login forms and talks to main over four page→main messages and one main→frame message, received on each page's own `webContents.ipc`. `src/main/logins.ts` owns each profile's `logins.json` (passwords encrypted with `safeStorage`); `src/main/passwords.ts` wires pages, sheets and the fill menu. A Passwords sidebar section reuses the library-section pattern.

**Tech Stack:** Electron 45, TypeScript (erasable syntax only, `.ts` import extensions), `node:test`, esbuild.

**Spec:** `docs/superpowers/specs/2026-11-26-passwords-pdf-downloads-design.md`

## Global Constraints

- `src/core` never imports `electron`. New logic goes in `src/core` with a `*.test.ts` next to it.
- Profile isolation: a login lives in `<userData>/Profiles/<dir>/logins.json` (path via `profileDataDir`), reached only through `Logins`. Never offered, filled or listed in another profile.
- Origin is exact (scheme + host + port), http(s) only. The origin always comes from `event.senderFrame.origin`, never from the page's payload.
- Passwords are stored only as `safeStorage.encryptString` base64. If encryption is unavailable, nothing is saved and no save sheet shows (no plaintext fallback).
- The frame preload exposes nothing to the page world (no `exposeInMainWorld`, nothing added to `presentAsChrome`).
- Never submit a form. Fill only after the user picks a login.
- Payload limits: username ≤ 1024 chars, password 1–4096 chars.
- Save timing: pending save expires after 60 s; settle 1 s after the page stops loading; SPA success if the password field is removed or hidden within 5 s.
- Sheet copy: message `Save password for <host>?` / `Update password for <host>?`; detail the username or `No username`, plus `Profile: <name>` when the tab's profile isn't shown; buttons `Save`, `Never for This Site`, `Not Now`; Return = Save, Escape = Not Now.
- Shortcut: Show Passwords **⌥⌘P** (`Alt+CmdOrCtrl+P`).
- Downloads running row: background `rgba(255,255,255,.12)`, name semibold, moving stripe on the bar, status `12.3 MB of 40 MB` / `12.3 MB`; no animation under `prefers-reduced-motion`.
- Run `npm test` and `npm run typecheck` before every commit.

## Review Focus

1. **Second profile sees nothing.** A login saved in profile A is absent from profile B's `forOrigin`, `list` and section. Test in Task 5.
2. **Encryption unavailable.** `Logins.save` refuses and writes no password; `canSave()` is false. Test in Task 5.
3. **Corrupt or hand-edited `logins.json`.** Bad entries are dropped, an unparsable file is set aside as `.corrupt-<ms>`, and the next save doesn't lose the other entries. Tests in Tasks 3 and 5.
4. **Hostile or odd page payloads** (non-strings, 5000-char password, empty password, NaN rect) are dropped. Test in Task 3.
5. **Hidden honeypot password fields and sign-up forms** (two or three password fields) pick the right fields. Test in Task 4.

Not unit-testable, so manual steps in Task 8: fill after the frame navigated to another origin is refused; a login in a sign-in popup that closes itself is still offered.

---

### Task 1: Downloads row — Show in Finder button and running look

**Files:**
- Modify: `src/core/downloads.ts`, `src/core/downloads.test.ts`
- Modify: `src/ui/ui.ts:169-225` (download rows), `src/ui/ui.css:108-128`, `src/ui/parts/icons.ts` (add `folder`)
- Modify: `README.md` (Verify step 37)

**Interfaces:**
- Produces: `formatBytes(n: number): string`, `downloadProgressText(received: number, total: number): string` in `src/core/downloads.ts`.

- [ ] **Step 1: Write the failing tests** in `src/core/downloads.test.ts`

```ts
test('formatBytes: B, KB, MB, GB with one decimal from KB up', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(999), '999 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(12.3 * 1024 * 1024), '12.3 MB');
  assert.equal(formatBytes(40 * 1024 * 1024), '40 MB'); // a trailing .0 is dropped
  assert.equal(formatBytes(2.25 * 1024 ** 3), '2.3 GB');
});
test('downloadProgressText: "x of y", or just x when the size is unknown', () => {
  assert.equal(downloadProgressText(12.3 * 1024 * 1024, 40 * 1024 * 1024), '12.3 MB of 40 MB');
  assert.equal(downloadProgressText(1536, 0), '1.5 KB');
});
```

- [ ] **Step 2: Run** `node --test src/core/downloads.test.ts`. Expected: FAIL (`formatBytes` is not exported).
- [ ] **Step 3: Implement** both functions in `src/core/downloads.ts` (1024 base, `toFixed(1)` with a trailing `.0` stripped).
- [ ] **Step 4: Run** `node --test src/core/downloads.test.ts`. Expected: PASS.
- [ ] **Step 5: Change the row UI** in `src/ui/ui.ts`.
  - Add a `folder` icon to `ICONS` (`'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'`).
  - `createDownloadRow`: the header becomes `[.f][button.rv][button.x]`. `.rv` has the `folder` icon, title `Show in Finder`, aria-label `Show in Finder` and `tabIndex = -1`. Its click calls `stopPropagation` and sends `revealDownload`.
  - Remove the row's click listener. Return on the focused row sends `revealDownload`. Keep the Delete/Backspace handling. Drop `activatable(row)` if it makes the row clickable, but keep the row focusable (`tabIndex = 0`).
  - `updateDownloadRow`:
    - the row title is always `d.filename`;
    - `.rv` is never hidden;
    - toggle class `running` on `d.state === 'progressing'`;
    - while running, `.s` shows `downloadProgressText(d.received, d.total)`; otherwise it shows `downloadStatus(d)`.
- [ ] **Step 6: Style** in `src/ui/ui.css`.
  - `.dl .rv` shares the `.x` button rules (hover/focus reveal).
  - Running rows:
    - `.dl.running { background: rgba(255,255,255,.12) }`;
    - `.dl.running .f { font-weight: 600 }`;
    - `.dl.running .s` is always visible.
  - The progress bar value (and an indeterminate bar) gets a diagonal-stripe `linear-gradient`, animated with a `@keyframes` on `background-position`.
  - `@media (prefers-reduced-motion: reduce)` turns the animation off.
- [ ] **Step 7: Update** README Verify step 37: "Clicking a row does nothing; its folder button (or Return on the focused row) shows the file in Finder. A running download's row is tinted, its name bold, its bar striped and moving, with '… MB of … MB'."
- [ ] **Step 8: Verify** with `npm test && npm run typecheck && npm run build`. Expected: all pass. Then `npm start` and download a large file (e.g. `https://speed.hetzner.de/100MB.bin`). Check that the running look and the folder button work, and that clicking the row does nothing.
- [ ] **Step 9: Commit:** `git commit -m "feat: downloads row gets a Show in Finder button and a visible running state"`

### Task 2: Open PDFs in the tab

**Files:**
- Modify: `src/core/tabs.ts:98` (`PAGE_WEB_PREFERENCES`), `src/core/tabs.test.ts:162`
- Modify: `README.md` (Known limits and Verify), `docs/superpowers/plans/2026-11-19-superbrowser-electron.md` (Deviations, only if a fix below was needed)

- [ ] **Step 1: Update the test** in `src/core/tabs.test.ts:162`. The expected `webPreferences` becomes `{ partition: 'persist:Profile 36', sandbox: true, contextIsolation: true, nodeIntegrationInSubFrames: true, plugins: true }`.
- [ ] **Step 2: Run** `node --test src/core/tabs.test.ts`. Expected: FAIL on that deepEqual.
- [ ] **Step 3: Add `plugins: true`** to `PAGE_WEB_PREFERENCES`, with a comment that Chromium's built-in PDF viewer needs it.
- [ ] **Step 4: Run** `node --test src/core/tabs.test.ts`. Expected: PASS.
- [ ] **Step 5: Verify in the app** (`npm start`). Each must hold:
  - `https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf` opens in the tab, and the address bar and History show that URL;
  - the viewer's download button adds a row to the Downloads list of the right profile;
  - ⌘P prints, and ⌘F finds text (or at least doesn't break);
  - a PDF behind `Content-Disposition: attachment` still downloads;
  - the log has no permission or `windowOpenTarget` refusals from `chrome-extension://` frames.

  If any fails, fix it in the owning adapter without granting pages anything new, and record the fix under "Deviations during execution" in the v2 plan.
- [ ] **Step 6: Update README:**
  - in Known limits, the blob: popup line also says the PDF shows in the popup;
  - add a Verify step: "A PDF link opens in the tab; its download button saves into Downloads."
- [ ] **Step 7: Run** `npm test && npm run typecheck`. Expected: pass. **Commit:** `git commit -m "feat: open PDFs in the tab with Chromium's viewer"`

### Task 3: Login store logic (`src/core/logins.ts`)

**Files:**
- Create: `src/core/logins.ts`, `src/core/logins.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type StoredLogin = { id: string; origin: string; username: string; password: string /* encrypted, base64 */; created: number; lastUsed: number };
  export type LoginStore = { version: 1; logins: StoredLogin[]; never: string[] };
  export type SaveDecision = 'save' | 'update' | 'none' | 'never';
  export const MAX_USERNAME = 1024; export const MAX_PASSWORD = 4096;
  export function emptyLoginStore(): LoginStore;
  export function decodeLoginStore(raw: unknown): LoginStore;            // tolerant: bad entries dropped
  export function loginOrigin(url: string): string | null;               // http(s) origin, else null
  export function loginsFor(store: LoginStore, origin: string): StoredLogin[]; // lastUsed desc
  export function saveDecision(store: LoginStore, origin: string, username: string, password: string,
    decrypt: (enc: string) => string | null): SaveDecision;
  export function upsertLogin(store: LoginStore, l: { origin: string; username: string; password: string }, now: number, newId: () => string): LoginStore;
  export function touchLogin(store: LoginStore, id: string, now: number): LoginStore;
  export function removeLogin(store: LoginStore, id: string): LoginStore;  // same object when id unknown
  export function addNever(store: LoginStore, origin: string): LoginStore;
  export function removeNever(store: LoginStore, origin: string): LoginStore;
  export function parseSubmitted(raw: unknown): { username: string; password: string } | null;
  export type FieldRect = { x: number; y: number; width: number; height: number };
  export function parseFieldRect(raw: unknown): FieldRect | null;          // finite, 0 ≤ width,height ≤ 10000
  ```

- [ ] **Step 1: Write the failing tests** covering:
  - `loginOrigin('https://a.test:8443/x?y')` is `'https://a.test:8443'`; `ftp:`, `file:`, `chrome-extension:` and garbage give `null`;
  - `decodeLoginStore` keeps good entries and drops ones with a non-string `password` or a non-`loginOrigin` origin; `null` / `'x'` / `{}` give an empty store; duplicate `never` entries are removed;
  - `saveDecision`:
    - unknown → `'save'`;
    - same username, same decrypted password → `'none'`;
    - same username, different password → `'update'`;
    - same username, undecryptable (`decrypt` returns null) → `'update'`;
    - origin in `never` → `'never'`;
    - `http://a.test` vs `https://a.test` and `a.test` vs `www.a.test` are separate;
  - `upsertLogin`: a new login gets `newId()`, `created = lastUsed = now`; an existing origin+username keeps `id` and `created` and replaces `password` and `lastUsed`;
  - `loginsFor` orders by `lastUsed` desc; `touchLogin` moves an entry to the front;
  - `removeLogin` with an unknown id returns the same object; `addNever` is idempotent;
  - `parseSubmitted`:
    - `{username:'a', password:'p'}` is accepted;
    - an empty password, a 4097-char password, a 1025-char username, a non-string, or extra fields with a missing password give `null`;
    - extra fields are stripped from the result;
  - `parseFieldRect` rejects NaN, negatives and `width: 20000`.
- [ ] **Step 2: Run** `node --test src/core/logins.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/core/logins.ts` (pure, no imports beyond types).
- [ ] **Step 4: Run** `node --test src/core/logins.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "feat(core): login store logic"`

### Task 4: Login form heuristics (`src/core/loginForm.ts`)

**Files:**
- Create: `src/core/loginForm.ts`, `src/core/loginForm.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type FieldInfo = { type: string; name: string; id: string; autocomplete: string; visible: boolean };
  export type LoginFields = { username: number | null; password: number };   // indices into the field list
  export function findLoginFields(fields: readonly FieldInfo[], purpose: 'save' | 'fill'): LoginFields | null;
  export function findUsernameOnly(fields: readonly FieldInfo[]): number | null; // username-first step: no visible password field
  export function fieldRole(fields: readonly FieldInfo[], index: number): 'username' | 'password' | null;
  ```
  Rules:
  - Only `visible` fields count.
  - Password candidates are `type === 'password'`.
  - Username candidates are `autocomplete` containing `username` or `email`, else the nearest text/email/tel field before the chosen password field.
  - With two or more password fields, use the one with `autocomplete` containing `new-password` if present. Otherwise, use the last one for `save` and the first for `fill`.
  - `fieldRole` is `findLoginFields(fields,'fill')` mapped back to the index. A username-only form (`findUsernameOnly`) also gives `'username'`.

- [ ] **Step 1: Write the failing tests** with field lists for:
  - a plain login: `[email, password]` → `{username:0,password:1}`;
  - a hidden honeypot: `[text(visible), password(hidden), password(visible)]` → password 2;
  - a sign-up form: `[email, password, password]` → save 2 / fill 1;
  - a change-password form: `[password(current-password), password(new-password), password(new-password)]` → save 1 (first `new-password`);
  - username by autocomplete beats position: `[text(autocomplete=username), search, password]` → username 0;
  - no username: `[password]` → `{username:null,password:0}`;
  - no visible password → `findLoginFields` null and `findUsernameOnly([email])` = 0;
  - `fieldRole` on the email index is `'username'`; on a search box it is null.
- [ ] **Step 2: Run** `node --test src/core/loginForm.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test src/core/loginForm.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "feat(core): login form field heuristics"`

### Task 5: Per-profile login store (`src/main/logins.ts`)

**Files:**
- Create: `src/main/logins.ts`, `src/main/logins.test.ts`

**Interfaces:**
- Consumes: Task 3's functions; `profileDataDir` (`src/core/bookmarkStore.ts`); `writeFileAtomic` (`src/core/store.ts`).
- Produces:
  ```ts
  export type LoginCrypto = { available(): boolean; encrypt(plain: string): string; decrypt(enc: string): string /* throws if it can't */ };
  export type LoginRow = { id: string; origin: string; username: string; lastUsed: number }; // add to src/shared/types.ts
  export class Logins {
    constructor(baseDir: string, log: (msg: string) => void, crypto: LoginCrypto, now?: () => number, newId?: () => string);
    canSave(): boolean;
    list(dir: string): LoginRow[];                       // lastUsed desc
    forOrigin(dir: string, origin: string): LoginRow[];
    decision(dir: string, origin: string, username: string, password: string): SaveDecision; // 'none' when !canSave()
    save(dir: string, origin: string, username: string, password: string): boolean;      // false when !canSave()
    never(dir: string, origin: string): void;
    neverList(dir: string): string[];
    removeNever(dir: string, origin: string): void;
    password(dir: string, id: string): string | null;    // null: unknown id or undecryptable
    markUsed(dir: string, id: string): void;
    remove(dir: string, id: string): boolean;
  }
  ```
  The file is `profileDataDir(baseDir, dir)/logins.json`, loaded on first use and cached per dir. A missing file means an empty store. An unreadable or unparsable file is renamed `logins.json.corrupt-<ms>`, and the store starts empty (same as `loadBookmarks`). Every change writes at once through `writeFileAtomic` (JSON, 2-space). Main wires `crypto` to `safeStorage` (`isEncryptionAvailable`, `encryptString(...).toString('base64')`, `decryptString(Buffer.from(enc,'base64'))`).
- [ ] **Step 1: Write the failing tests** using a temp dir and a fake crypto (`encrypt = s => 'E:' + Buffer.from(s).toString('base64')`, `decrypt` reverses it and throws on anything else):
  - save then `forOrigin` lists it, and the file on disk has no plaintext password;
  - **profile isolation:** a save in `Profile 1` is absent from `Profile 2`'s `list`/`forOrigin`;
  - `available() → false`: `canSave()` is false, `save` returns false, no file is written, and `decision` returns `'none'`;
  - a corrupt file (`'{not json'`) is set aside as `logins.json.corrupt-*` and `list` is empty; a following save keeps working;
  - a file with one bad entry and one good entry keeps the good one after an unrelated save;
  - `password` returns null for an entry whose ciphertext fails to decrypt;
  - `never` then `decision` gives `'never'`; `removeNever` clears it;
  - an unsafe `dir` (`'../x'`) throws.
- [ ] **Step 2: Run** `node --test src/main/logins.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/main/logins.ts`. It must not import `electron`, so the class stays testable; main injects `safeStorage`. Add `LoginRow` to `src/shared/types.ts`.
- [ ] **Step 4: Run** `node --test src/main/logins.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "feat: per-profile encrypted login store"`

### Task 6: When to offer saving (`src/core/pendingSave.ts`)

**Files:**
- Create: `src/core/pendingSave.ts`, `src/core/pendingSave.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const SAVE_WINDOW_MS = 60_000; export const SETTLE_MS = 1000; export const SPA_SUCCESS_MS = 5000;
  export type PendingLogin = { origin: string; username: string; password: string; at: number };
  export type SaveState = { login: PendingLogin | null; navigated: boolean; formSeen: boolean };
  export type SaveEvent =
    | { kind: 'submitted'; login: PendingLogin }
    | { kind: 'navigated' }                 // main-frame did-navigate (new document)
    | { kind: 'formSeen'; origin: string }  // a frame reported a visible login form
    | { kind: 'settled' }                   // SETTLE_MS after did-stop-loading that followed a navigation
    | { kind: 'succeeded' }                 // the preload saw the submitted password field go away (SPA)
    | { kind: 'closed'; handOff: boolean }; // page closed; handOff: a popup (offer on the main window)
  export const idleSave: SaveState;
  export function stepSave(state: SaveState, event: SaveEvent, now: number): { state: SaveState; offer: PendingLogin | null };
  ```
  Rules:
  - A login older than `SAVE_WINDOW_MS` is dropped before any event applies.
  - `submitted` replaces the login and resets `navigated` and `formSeen`.
  - `navigated` sets `navigated` and resets `formSeen`.
  - `formSeen` counts only after `navigated` and only for the same origin.
  - `settled` after a navigation offers the login unless `formSeen`, then goes idle.
  - `succeeded` before any navigation offers the login, then goes idle.
  - `closed` with `handOff` offers the login unless `formSeen`; any `closed` goes idle.
- [ ] **Step 1: Write the failing tests:**
  - submit → navigate → settle offers;
  - submit → navigate → formSeen(same origin) → settle offers nothing (failed login);
  - formSeen from another origin doesn't block;
  - formSeen before navigation is ignored;
  - submit → succeeded offers;
  - submit → navigate → succeeded offers nothing (only the settle path applies after a navigation);
  - submit at t=0 → navigate → settle at t=61 000 offers nothing;
  - popup submit → closed(handOff) offers; closed(handOff:false) offers nothing;
  - a second submit replaces the first.
- [ ] **Step 2: Run** `node --test src/core/pendingSave.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test src/core/pendingSave.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "feat(core): decide when a submitted login is offered for saving"`

### Task 7: Frame preload — watch login forms, fill on request

**Files:**
- Create: `src/preload/logins.ts`
- Modify: `src/preload/frame.ts` (import and start it), `src/shared/types.ts` (add `PAGE_IPC`)

**Interfaces:**
- Consumes: `findLoginFields`, `findUsernameOnly`, `fieldRole`, `FieldInfo` (Task 4).
- Produces, in `src/shared/types.ts`:
  ```ts
  export const PAGE_IPC = {
    loginSubmitted: 'page:login-submitted',   // { username: string; password: string }
    loginSucceeded: 'page:login-succeeded',   // no payload
    loginFormSeen: 'page:login-form-seen',    // no payload
    loginFieldClicked: 'page:login-field-clicked', // FieldRect, CSS px in this frame's viewport
    fillLogin: 'page:fill-login',             // main → frame: { username: string; password: string }
  } as const;
  ```
  `src/preload/logins.ts` exports `watchLogins(): void`. It runs in the isolated world and uses `ipcRenderer` only; it never touches `contextBridge`.
- [ ] **Step 1: Implement `watchLogins`.**
  - **Forms.** A "form" is the `<form>` around a field, else the field's nearest ancestor that also contains a `button`, `[type=submit]` or `[role=button]`. `FieldInfo` comes from that form's `input` elements. `visible` means `offsetParent !== null` and the rect is non-zero.
  - **Form seen.** `loginFormSeen` is sent once per document: at `DOMContentLoaded` if any login form exists, else on the first `MutationObserver` batch (debounced 300 ms) that adds one.
  - **Submit capture.**
    - Triggers: `submit` (capture), Enter keydown in a field of a login form, or a click on a submit-like button in one.
    - Read `findLoginFields(fields,'save')`. If the password is non-empty, send `loginSubmitted` with the username value (or the remembered username-first value, or `''`).
    - Then for `SPA_SUCCESS_MS` poll every 250 ms. If the password element is disconnected or not visible, send `loginSucceeded` once.
    - Username-first: on submit of a form where `findUsernameOnly` matches, remember that value for this document.
  - **Field click.** On `mousedown` on a field where `fieldRole` is not null, or ArrowDown in an empty one, remember the field's form and send `loginFieldClicked` with `getBoundingClientRect()`.
  - **Fill.** `ipcRenderer.on(PAGE_IPC.fillLogin)` fills the remembered form's username field (if any) and password field (`findLoginFields(fields,'fill')`). Set `.value`, then dispatch `input` and `change` with `{ bubbles: true }`. Never submit.
  - Wrap every handler in try/catch so a page can't break the preload's other duties.
- [ ] **Step 2: Call `watchLogins()`** at the end of `src/preload/frame.ts` and extend its header comment: the preload sends the four page→main messages and receives `fillLogin`; still nothing in the page world.
- [ ] **Step 3: Verify** with `npm test && npm run typecheck && npm run build`. Expected: pass, and `dist/preload/frame.cjs` is built.
- [ ] **Step 4: Commit:** `git commit -m "feat: frame preload reports login forms and fills on request"`

### Task 8: Wire saving and filling in main (`src/main/passwords.ts`)

**Files:**
- Create: `src/main/passwords.ts`
- Modify:
  - `src/main/pages.ts` (`wirePage` gains `pageOffset`, calls `wirePasswords`; `menuItem` gains Fill Login);
  - `src/main/tabManager.ts:436` (pass the tab view's bounds origin);
  - `src/core/contextMenu.ts` and its test (`fillLogin` items);
  - `src/main/main.ts` (create `Logins` with `safeStorage`, `configurePasswords`).
- Modify docs:
  - `CLAUDE.md` (frame preload invariant, new Library-isolation line for `logins.json`, `passwords.ts`/`logins.ts` in Architecture);
  - `README.md` (remove "No password autofill", add a Passwords section with the Keychain "Always Allow" note, Verify steps);
  - `docs/superpowers/specs/2026-11-19-superbrowser-electron-design.md` (non-goal struck, pointing to the new spec).

**Interfaces:**
- Consumes: `Logins` (Task 5), `stepSave`/`idleSave`/`SETTLE_MS` (Task 6), `PAGE_IPC` (Task 7), `parseSubmitted`/`parseFieldRect`/`loginOrigin` (Task 3).
- Produces:
  ```ts
  export type PasswordsContext = {
    log: (msg: string) => void; logins: Logins;
    mainWindow(): BrowserWindow | null; shownProfile(): string | null; profileName(dir: string): string;
    showPasswords(): void;          // opens the Passwords section ('show' mode)
    loginsChanged(): void;          // libraryChanged to the UI
  };
  export function configurePasswords(ctx: PasswordsContext): void;
  export function wirePasswords(wc: WebContents, dir: string, menuWindow: () => BaseWindow | null,
    pageOffset: () => { x: number; y: number }, isPopup: boolean): void;
  export function fillMenuItems(wc: WebContents, dir: string, frame: WebFrameMain): MenuItemConstructorOptions[]; // [] when none saved
  ```
  `MenuParams` gains `fillLogins: string[]` (usernames saved for the clicked frame's origin). `contextMenuSpec` produces one `{ id: 'fillLogin'; label: 'Fill Login'; usernames: string[] }` item (a submenu in `pages.ts`, one entry per username) as its own group before the edit group, only on editable fields with a non-empty list.
- [ ] **Step 1: Write the failing test** in `src/core/contextMenu.test.ts`. With `isEditable: true, fillLogins: ['a@x.test','b@x.test']`, the spec starts with `{ id: 'fillLogin', label: 'Fill Login', usernames: ['a@x.test','b@x.test'] }`, then a separator, then the edit group. With `fillLogins: []`, or when not editable, there is no `fillLogin` item.
- [ ] **Step 2: Run** `node --test src/core/contextMenu.test.ts`. Expected: FAIL. **Implement**, re-run. Expected: PASS.
- [ ] **Step 3: Implement `src/main/passwords.ts`.**
  - **Message intake.** `wc.ipc.on(PAGE_IPC.*)` reads `origin = loginOrigin(e.senderFrame?.origin ?? '')`. It drops messages with no origin, payloads failing `parseSubmitted`/`parseFieldRect`, and every message when `!logins.canSave()` except field clicks.
  - **Save state per `wc`.** Feed the state machine with `stepSave`:
    - `did-navigate` → `navigated`;
    - `did-stop-loading` → a `SETTLE_MS` timer → `settled`;
    - `destroyed` → `closed` with `handOff: isPopup`.

    An offer with `logins.decision(...)` of `'save'` or `'update'` queues the sheet.
  - **Sheets.** Save sheets run one at a time through a promise chain. Each goes on `menuWindow()` if it's alive, else on `mainWindow()`, with the copy from Global Constraints. The host comes from the origin.
    - **Save** calls `logins.save`;
    - **Never for This Site** calls `logins.never`;
    - each then calls `loginsChanged()`.
  - **Fill menu.**
    - On `loginFieldClicked` with `forOrigin` non-empty, build a `Menu` with one item per username, a separator and `Manage Passwords…`.
    - Position: main frame (`!senderFrame.parent`) at `pageOffset() + (rect.x, rect.y + rect.height) * wc.getZoomFactor()`; a subframe at the cursor.
    - On choice: if `loginOrigin(frame.origin)` still equals the origin, send `frame.send(PAGE_IPC.fillLogin, { username, password: logins.password(dir,id) })` (skip when null) and call `markUsed`. Otherwise log and do nothing.
  - **`fillMenuItems`.** Same choices for the context menu, for the frame under the click (`params.frame`).
- [ ] **Step 4: Wire it up.**
  - `wirePage` gains a last param `page: { offset: () => { x: number; y: number }; isPopup: boolean }` and calls `wirePasswords(wc, dir, menuWindow, page.offset, page.isPopup)`. `tabManager.ts:436` passes the view's `getBounds()` x/y and `isPopup: false`; `wirePopup` passes `() => ({ x: 0, y: 0 })` and `isPopup: true`.
  - The page context menu passes `fillLogins` from `logins.forOrigin(dir, loginOrigin(params.frame?.origin ?? '') ?? '')`.
  - In `main.ts`, construct `Logins(app.getPath('userData'), log, safeStorageCrypto)` and call `configurePasswords` before any tab is created. If `!safeStorage.isEncryptionAvailable()`, log it once.
- [ ] **Step 5: Update docs** (CLAUDE.md, README, v2 spec) as listed under Files.
- [ ] **Step 6: Verify.** `npm test && npm run typecheck`: pass. Then `npm start`:
  - (a) Sign in on `https://the-internet.herokuapp.com/login` (tomsmith / SuperSecretPassword!). The Save sheet appears, and Save stores the login.
  - (b) A wrong password re-renders the page with an error, and no sheet appears.
  - (c) Log out and click the username field. The menu lists `tomsmith`; choosing it fills both fields and nothing is submitted.
  - (d) Never for This Site on another site means no sheet there again.
  - (e) In another profile, the same site shows no menu.
  - (f) A sign-in popup that closes itself: the sheet appears on the main window. Test with any site using "Sign in with Microsoft/Google" in a test account, or record that it wasn't reachable.
  - (g) In DevTools on the page, after opening the menu, run `location = 'https://example.com'`, then choose a login. Nothing fills, and the log says why.
  - (h) The page's DevTools console shows no `superbrowser`/IPC global in `window`.
- [ ] **Step 7: Commit:** `git commit -m "feat: offer to save logins and fill them on click"`

### Task 9: Passwords sidebar section (⌥⌘P)

**Files:**
- Modify:
  - `src/shared/types.ts`, `src/core/sections.ts` (+ test), `src/core/uiProtocol.ts` (+ test), `src/core/libraryMenus.ts` (+ test);
  - `src/main/menu.ts` (`showPasswords` item), `src/main/main.ts` (commands, replies, row menu, Touch ID copy);
  - `src/ui/index.html` (`#sec-passwords` after History), `src/ui/ui.ts`, `src/ui/ui.css`.
- Create: `src/ui/parts/passwordsSection.ts`
- Modify docs: `README.md` (Verify steps)

**Interfaces:**
- Consumes: `Logins.list/neverList/password/remove/removeNever` (Task 5); `LoginRow`; `PasswordsContext.showPasswords` (Task 8).
- Produces:
  - `Section = 'bookmarks' | 'history' | 'passwords'` and `SECTIONS` in that order.
  - `UiCommand` additions, with ids as non-empty strings ≤ 64 and `origin` required to satisfy `loginOrigin(origin) === origin`:
    - `{ type: 'logins'; seq: number }`
    - `{ type: 'loginMenu'; id: string }`
    - `{ type: 'deleteLogin'; id: string }`
    - `{ type: 'removeNever'; origin: string }`
  - `LibraryReply` addition: `{ kind: 'logins'; seq: number; rows: LoginRow[]; never: string[] }`. Passwords never cross to the UI.
  - `loginMenuSpec(): LibraryMenuItem[]` with ids `copyUsername` (Copy Username), `copyPassword` (Copy Password), `openSite` (Open Site), `separator`, `deleteLogin` (Delete).
  - `MenuContext.showPasswords(): void`, as **Show Passwords** under the Bookmarks menu, `Alt+CmdOrCtrl+P`.
  - `setupPasswordsSection(opts: { sb: SuperbrowserApi; root: HTMLElement }): SectionHandle`.
- [ ] **Step 1: Write the failing tests:**
  - `uiProtocol.test.ts`: each new command parses; `removeNever` with `'https://a.test/path'`, `'ftp://a.test'` or a 2000-char id gives null; `setSectionOpen` accepts `'passwords'`;
  - `sections.test.ts`: `withSection([], 'passwords', true)` is `['passwords']`, and the order with all three is bookmarks, history, passwords;
  - `libraryMenus.test.ts`: the `loginMenuSpec` labels and order above;
  - a state test, if `appState` validates `openSections`: `'passwords'` survives decode.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL. **Implement** the core and types changes, then re-run. Expected: PASS.
- [ ] **Step 3: Main side** (`main.ts`).
  - `logins` replies with `{ kind: 'logins', rows: logins.list(dir), never: logins.neverList(dir) }` for the shown profile.
  - `loginMenu` shows `loginMenuSpec()`:
    - **Copy Username** writes the clipboard;
    - **Copy Password**:
      - if `systemPreferences.canPromptTouchID()`, awaits `promptTouchID('copy the password for <host>')`; a rejection cancels;
      - otherwise copies directly (log the fallback);
      - if `logins.password` is null, shows a sheet "This password can't be read. Delete it and save it again.";
    - **Open Site** opens a new tab in the profile;
    - **Delete** removes the login and calls `libraryChanged`.
  - `deleteLogin` and `removeNever` act directly, then call `libraryChanged`.
  - `showPasswords` reuses `showPanel('passwords', …)`. ⌥⌘P toggles; the fill menu's Manage Passwords… uses `'show'`.
- [ ] **Step 4: UI side.**
  - `index.html` gets a `<section class="sec" id="sec-passwords">` like History. Its title is `Passwords ⌥⌘P` and its search placeholder `Search passwords`.
  - `passwordsSection.ts` follows `historySection.ts`'s request/seq pattern.
    - Rows use `row()` with the site host and username, and `setupRoving`.
    - The filter is client-side and accent-insensitive (`searchText.ts`) on host + username.
    - Right-click and the context-menu key send `loginMenu`. The Delete key sends `deleteLogin`.
    - Under a `Never saved` sub-heading, each origin gets a × that sends `removeNever`.
    - Empty state: `No saved passwords`.
  - `ui.ts` adds `passwords` to `sections` and to both loops over section names.
  - CSS: the comment at `ui.css:66` budgets heights for two open sections. Make three open sections share the space without pushing Downloads or the profile bar off screen, and update the comment.
- [ ] **Step 5: Verify.** `npm test && npm run typecheck`: pass. In `npm start`:
  - ⌥⌘P opens the section with the login saved in Task 8;
  - search filters it;
  - Copy Password asks for Touch ID, then the clipboard holds the password;
  - Delete removes it;
  - a Never-saved site can be removed;
  - ⌃2 to another profile shows that profile's list only.

  Add these as README Verify steps.
- [ ] **Step 6: Commit:** `git commit -m "feat: Passwords sidebar section with copy behind Touch ID"`
