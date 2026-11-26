# Saved passwords, PDF viewing, downloads row buttons — design

Date: 2026-11-26. Status: approved; implemented 2026-11-26.

Three independent changes, in the order they should ship: downloads row (small), PDF viewing (small),
saved passwords (the project).

## Intent

The user wants Superbrowser to cover three everyday browser jobs it doesn't today:

1. **Remember passwords.** Offer to save a login when you sign in on a site, and fill it next time.
2. **View PDFs** in the tab instead of every PDF downloading.
3. **Downloads list:** a separate "Show in Finder" button before the × (clicking the row no longer reveals),
   and a running download that is easy to spot at a glance.

This reverses a v2 non-goal: `2026-11-19-superbrowser-electron-design.md` listed "Password autofill / any
password manager" (the user copied from the macOS Passwords app). The user has now asked for it; update that
spec's non-goals and README's "Known limits" ("No password autofill") when this ships.

## Anti-goals (from v2, the ones this work can break)

- **No cross-profile leaks.** A login saved in one profile is never offered, filled, listed or stored in another.
- **Pages get no privileged API.** No page can read saved passwords, list saved sites, or learn whether a login
  exists for it, except by the user choosing to fill.
- **Never automate sign-in.** Superbrowser fills fields only when the user picks a login; it never submits a form.
- **Never break the user's Chrome.** Nothing here reads or writes Chrome's files or Keychain item.
- **Never lose logins.** A corrupt or undecryptable store is set aside, not overwritten silently.

## 1. Downloads row

Current: `src/ui/ui.ts` `createDownloadRow` — a click on the row reveals in Finder (`revealDownload`); a finished
row shows a hover × (`removeDownload`); a running row shows a thin white progress bar.

Change:

- Each row's header becomes `[name][folder button][×]`. The folder button ("Show in Finder", icon `folder` added to
  `parts/icons.ts`) sends `revealDownload`. It shows on hover/focus like the ×, and on every state (a running or
  cancelled download reveals the folder it would be in, as `Downloads.reveal` already does).
- Clicking the row body does nothing. Keyboard: the row stays one Tab stop; **Return** on the focused row reveals
  (keeps the keyboard path), Delete/Backspace removes as now. Row tooltip is the file name.
- A **running** download is visibly different: tinted row background (`rgba(255,255,255,.12)`), the name in
  semibold, an animated diagonal stripe moving across the progress bar's value (indeterminate bar: a sliding
  segment), and a status line `12.3 MB of 40 MB` (or `12.3 MB` when the size is unknown). Finished rows look as
  today. Respect `prefers-reduced-motion` (no animation, tint and text still show).
- Byte formatting is a pure function in `src/core/downloads.ts` (`formatBytes`, `downloadProgressText`) with tests.
- No IPC or main-process change.

## 2. PDF viewing

Cause: `PAGE_WEB_PREFERENCES` (`src/core/tabs.ts`) doesn't set `plugins: true`, which Electron's built-in
Chromium PDF viewer needs, so every PDF response becomes a download.

Change:

- Add `plugins: true` to `PAGE_WEB_PREFERENCES` (tabs and popups share it). Update its test and the comment.
- Expected behaviour, to verify by running the app (the plan should start with this check):
  - A PDF link opens in the tab with the viewer; the address bar and history show the PDF's URL; the tab title is
    the PDF's title or file name.
  - A PDF sent with `Content-Disposition: attachment` still downloads (as in Chrome).
  - The viewer's own download button saves through `will-download`, so it lands in the Downloads list under the
    right profile.
  - A web app's blob: PDF still opens in its popup (`windowOpenTarget`), now showing the PDF.
  - ⌘P prints the PDF; ⌘F find works or at least doesn't break.
- If the viewer's internal frames trip anything (the frame preload, `windowOpenTarget`, the permission handler,
  history recording an internal `chrome-extension://` URL), the builder fixes it so the viewer works; it must not
  open a path for pages to reach privileged APIs. Record any such deviation in the plan.

## 3. Saved passwords (approach A)

### Approaches considered

- **A. Superbrowser's own store per profile (chosen).** Saved on sign-in after asking; encrypted with a
  Superbrowser Keychain key; filled only when the user picks a login from a native menu.
- B. macOS Keychain / Passwords app directly. Rejected: one store for every profile (breaks isolation), Keychain
  prompts on reads, and writing via the `security` CLI puts the password in process arguments.
- C. Import from Chrome only. Rejected: new logins are never remembered.
- Importing Chrome's saved passwords (Chrome's `Login Data`) is **out of scope** for now; a possible follow-up.

### Storage

- Per profile: `<userData>/Profiles/<chrome profile dir>/logins.json`, next to `history.db` and `bookmarks.json`,
  reached only through one main-process class (`Logins`, in `src/main/logins.ts`), like `Library`.
- Shape: `{ version: 1, logins: [{ id, origin, username, password, created, lastUsed }], never: [origin] }`.
  `password` is `safeStorage.encryptString(...)` as base64; nothing else is encrypted (origin and username are
  needed to list and match without the key; same as Chrome).
- `safeStorage` on macOS keeps its key in the Keychain item "Superbrowser Safe Storage" (from the app name).
  If `safeStorage.isEncryptionAvailable()` is false, saving is disabled for the run (no plaintext fallback) and the
  save sheet is never shown; log it.
- Decoding is tolerant (bad entries dropped, the rest kept); a file that won't parse is set aside
  (`logins.json.corrupt-<time>`) like `state.json`; writes go through `writeFileAtomic`.
- A password that won't decrypt (e.g. the Keychain item was deleted) is shown as unavailable and not filled; the
  entry is kept until the user deletes it.
- Origin match is **exact origin** (scheme + host + port). `https://www.example.com` and `https://example.com` are
  different, as are http and https. Only http(s) origins are ever saved.
- **Keychain prompt note:** the app is ad-hoc signed, so after each rebuild macOS may ask once to let
  Superbrowser read "Superbrowser Safe Storage". Click **Always Allow** for our own item (unlike Chrome's item,
  where the README says Allow). Document this in README.

### Pure logic (`src/core/`, tested)

- `logins.ts`: decode/encode the store; `loginsFor(store, origin)`; `saveDecision(store, origin, username,
  password)` → `'save' | 'update' | 'none' | 'never'` (none: same password already saved; update: same username,
  different password); `upsertLogin`, `removeLogin`, `addNever`, `removeNever`; `isSavableOrigin`.
- `loginForm.ts`: the form heuristics, as functions over a plain description of a form's fields
  (`{ type, name, id, autocomplete, visible, valueEmpty }[]`), so they run in tests and in the frame preload:
  - which field is the password: the visible `type=password` field; with two or three (sign-up / change
    password), prefer `autocomplete="new-password"`, else the last one for saving and the first for filling;
  - which field is the username: `autocomplete="username"` / `email`, else the nearest visible text/email/tel
    field before the password field;
  - a form with no visible password field is not a login form (username-first flows — Google, Microsoft — are
    covered by "remembered username" below).

### Page side (`src/preload/frame.ts`, isolated world)

The frame preload gains a small listener in its own isolated world. It still exposes **nothing** to the page world
(no `exposeInMainWorld`, nothing added to `presentAsChrome`); it uses `ipcRenderer` from the isolated world only.
CLAUDE.md's wording ("must never expose an API, IPC") stays true; add a line there listing the messages the preload
now sends to main and the one it receives (see "Save" below).

- **Submit capture → `IPC.loginSubmitted { username, password }`.** On a `submit` event (capture phase), or on
  Enter in / click on a submit button of a form whose fields pass `loginForm.ts`, read the username and password
  values (password non-empty) and send them. Forms without a `<form>` element (SPA): treat the password field's
  nearest common container with its submit-like button as the form.
- **Username-first flows:** when a username-only step is submitted (a visible username field, no password field),
  remember that username in the isolated world for this page; if a password is submitted on the next step of the
  same page/origin, it pairs with it. Across a full page navigation it's lost; the save sheet then has an empty
  username the user can still save (Chrome behaves similarly).
- **Fill trigger → `IPC.loginFieldClicked { rect }`.** On a click into a field that `loginForm.ts` names a username
  or password field, or ArrowDown in an empty one, send its bounding rect (CSS px in the frame). Not on focus alone
  (the native menu taking and returning focus would loop).
- **Fill ← `fillLogin { username, password }`.** Received only on the frame that asked; fills the username and
  password fields of the form last clicked (native value setter + `input` and `change` events, so React/Vue see
  it). Never submits.

### Main side

`src/main/logins.ts` (`Logins`: the store per profile) and wiring in `sessions.ts`/`main.ts`:

- Messages are accepted only from page views and popups of a known profile; the profile is the sender's session
  (`dir`), the origin is `event.senderFrame.origin` — **never** a value the page sent. Messages from our UI,
  toolbar or find views, from non-http(s) frames, or with oversize strings (> 1 KB username, > 4 KB password)
  are dropped.
- **Save — only after the login looks successful** (*design call, after review*: like Chrome, so a wrong password
  is not offered for saving). A `loginSubmitted` is held per page (the newest replaces older), dropped after 60 s or
  when `saveDecision` is `none`/`never`. It is offered when either:
  - the main frame navigated (`did-navigate`) and, about 1 s after that page stops loading, the new page has
    **not** reported a visible password field on the same origin (`IPC.loginFormSeen`, sent by the frame preload
    when a page shows a password field that `loginForm.ts` accepts; carries nothing but the fact); or
  - without a full navigation (single-page apps), the frame preload reports `IPC.loginSucceeded` because the
    submitted password field was removed or hidden within 5 s of the submit.
  If the login form is still there (failed sign-in, re-rendered login page), nothing is offered. This makes the
  preload send four messages (`loginSubmitted`, `loginSucceeded`, `loginFormSeen`, `loginFieldClicked`) and
  receive one (`fillLogin`); CLAUDE.md says so.
- **Sign-in popups** (*design call, after review*: "Sign in with Microsoft/Google" popups close themselves once
  done). A pending save from a popup is not lost when it closes: closing counts as success (unless the popup's
  last page reported a password field), and the sheet shows on the main window, naming the popup's site.
- The sheet, on the main window (an open popup: on the popup window):
  - message "Save password for example.com?" / "Update password for example.com?";
  - detail: the username (or "No username") and, when the tab's profile isn't the shown one, `Profile: <name>`
    (as permission sheets do);
  - buttons **Save** / **Never for This Site** / **Not Now**; Return = Save, Escape = Not Now.
  - One save sheet at a time; sheets queue behind permission sheets (they share the window).
- **Fill:** on `loginFieldClicked`, if the profile has logins for the frame's origin, pop up a native `Menu` under
  the field (main frame: rect converted to the view's coordinates; subframes: at the cursor): one item per username
  (most recently used first), then a separator and "Manage Passwords…". Choosing one decrypts that password,
  re-checks the frame still shows the same origin, sends `fillLogin` to that frame only, and updates `lastUsed`.
  No saved logins for the origin: nothing happens (the page learns nothing).
- The page context menu (`src/core/contextMenu.ts`) on an editable field of a page with saved logins gains
  "Fill Login ▸ <usernames>" — the keyboard/discoverable path to the same fill.

### Managing passwords

- A **Passwords** sidebar section for the shown profile, alongside Bookmarks and History (`sections.ts` gains
  `'passwords'`; `parts/passwordsSection.ts` reusing `libraryRows.ts`'s rows and `setupRoving`). Rows:
  site host + username, newest-used first, with a filter field (accent-insensitive like History).
- Opened from a new menu item **History ▸ Show Passwords** (or a Passwords menu, builder's call) with shortcut
  **⌥⌘P** (check `menu.ts` for clashes) and from "Manage Passwords…" in the fill menu.
- Row actions (right-click menu; Delete key deletes): **Copy Username**, **Copy Password**, **Open Site**,
  **Delete**. Copy Password first asks for Touch ID / the Mac password (`systemPreferences.promptTouchID`,
  falling back to proceeding if Touch ID isn't available — builder: confirm the fallback is acceptable on this
  Mac). Passwords are never sent to the UI view; only id, origin and username are. Copy happens in main.
- A "Never saved" list at the bottom of the section (sites marked Never for This Site), each removable.
- UI commands for these go through `parseUiCommand` like the rest (UI view only).

### Not in scope

Chrome password import, passkeys, generating passwords, sync, filling credit cards/addresses, sharing logins
between profiles, public-suffix matching (`login.example.com` ↔ `example.com`), HTTP basic-auth dialogs.

### Testing

- Unit tests for `logins.ts`, `loginForm.ts`, the new `uiProtocol` commands and sections, `formatBytes`.
- `Logins` class tested under Node with an injected fake encrypt/decrypt (no real Keychain), like `importer.test.ts`.
- README "Verify it works" gains steps: save on a test login page, Never for This Site, fill from the menu, update
  after a password change, a second profile sees nothing, Copy Password asks for Touch ID, a PDF link opens in the
  tab, the downloads row buttons and running look.

## Left to the builder

Exact CSS values and the stripe animation; the folder icon's drawing; how SPA "forms" are grouped; menu placement
of "Show Passwords"; how the save sheet queues with permission sheets (sharing `PromptQueue` or a second queue);
fixes needed for the PDF viewer's internal frames.

## Deviations during execution

- **PDF viewing:** the cause analysis above was wrong. Electron 45 already shows PDF links in Chromium's viewer;
  `plugins: true` in `PAGE_WEB_PREFERENCES` is kept as explicit and harmless.
- The login watcher lives in `src/preload/parts/logins.ts` (bundled into the frame preload), and `formatBytes` in
  `src/core/downloadText.ts`.
- **Save sheets from popups:** a sheet shown on a sign-in popup that closes under it (ended without an answer) is
  shown again on the main window, still naming the popup's site. Closing a popup offers nothing when its last
  document still reported the login form for the pending origin (a failed in-page sign-in).
- **Delete asks first:** the Passwords section's Delete (menu or forward-Delete key; Backspace does nothing)
  shows a confirm sheet naming the site and username, Cancel the default.
- At most one save sheet per page waits or shows at a time.

## Follow-up decisions (2026-11-27, after the first build)

The user answered the three open questions:

- **PDFs open, both ways:** a downloaded PDF (an attachment, a "Download PDF" button) is still saved to
  `~/Downloads` and listed, then opens in a new tab of its profile. It must be named `.pdf` and hold `%PDF-`
  in its first 1024 bytes (`isPdfFile`); at most 5 open on their own per profile per minute (`allowAutoOpen`),
  and a download whose URL is the starting page's own URL (the viewer's Download button, probed in
  Electron 45) is not reopened. Clicking a finished PDF's row (or Return on it) opens it (`openDownload`);
  ⌘Return shows any row in Finder; other rows' click still does nothing. A PDF opened in a profile that isn't
  on screen is added behind its active tab and the "Downloaded" notification still shows.
- **Not at `file:` URLs.** The first version opened them at `file://…`; review showed (by probe) that a `file:`
  page in a page session can read local files and other sites' responses (Electron's
  `GrantFileProtocolExtraPrivileges` fuse is on), and that a PDF link to an HTML file the same site had saved
  beside it would hand it that power. PDFs now open at `superbrowser-pdf://<token>/<name>`: a non-standard
  scheme (opaque origin), served per profile session from the downloads folder only for an HMAC token of
  profile and name under a key in `<userData>/pdf-url.key` (`pdfUrl.ts`, `pdfFiles.ts`). Probed: the viewer
  renders it streamed, a sibling name under the same token gets the 404 text, web pages can't fetch it, and
  tabs reopen after a relaunch. The fuse itself is left as it is (our own UI pages load from `file:`).
- **Copy Password without Touch ID asks first:** a "Copy the password for <host>?" sheet, Copy the default.
- **Clipboard:** the copied password is kept (not cleared, not marked concealed), as the user wants to paste
  it later.
- **One-click fill:** a click into a login field fills at once when the site has exactly one saved login,
  every field the fill would write is empty, the field is plainly shown (combined opacity ≥ 0.5), it is in the
  page's main frame, and no one-click fill happened yet in this document (`fillAction`, `quick`); otherwise
  the menu, as before. This replaces "filled only after the user picks it from a menu": the trusted click is
  the user's choice. Residual risk, accepted as in Chrome's autofill: script on the saved origin (the site
  itself, an XSS, user-hosted content on it) can still lure a click onto its own login field and read the one
  saved password for that origin. The opacity check is only a heuristic (`filter: opacity(0)`, `clip-path`,
  transparent text or a tiny field get past it); the main-frame and once-per-document rules are the real limits.
