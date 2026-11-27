# Settings: tabs on top, and sharing any tab

Date: 2026-11-27. Status: built.

## Intent

The user asked for a Settings window with two choices:

1. Where the tabs and the Bookmarks, History and Passwords lists go: on the left (the sidebar, as before), the same sidebar on the right (added after the first build), or on top, like Chrome.
2. Screen sharing that can share any tab in the window, from any profile. For example, a Meet call in one profile shares a doc open in another.

## Approaches considered (tabs on top)

- **A. Toolbar buttons with drop-down panels (chosen).** Tabs go in a horizontal strip above the address bar, and each list opens from a button at the toolbar's right end, over the page. Closest to Chrome, and it reuses the section code as is.
- B. A Chrome-style bookmarks bar, with History and Passwords as panels. Rejected: a second way of showing bookmarks to build and keep.
- C. Tabs on top, with the sections in a drawer on the left that slides out on demand. Rejected: half of each layout.

## Design

**Settings.** `state.settings` holds `{ tabsPosition: 'left' | 'right' | 'top', sharePicker: 'superbrowser' | 'system' }` (`core/settings.ts`, decoded tolerantly). Superbrowser › Settings… (⌘,) opens a small window of its own (`settingsWindow.ts`, `settings.html`). It sends only `setTabsPosition` and `setSharePicker`, and changes apply at once.

**Tabs on top.**
- **Layout** (`core/layout.ts`, `LayoutMode`): the UI view's sidebar becomes a 40 px tab strip (`TABSTRIP_H`) right of the traffic lights. Those lights are always shown, centred in the strip.
- **Toolbar and page:** the toolbar view sits under the strip, and the page under the toolbar, inset 8 px at the sides like a hidden sidebar.
- **Tabs:** they shrink from 220 px to 72 px, and the strip scrolls after that. They drag left and right (`rowDrag` takes the axis at each press), and their menu says Move Left and Move Right. ⌘S is disabled (there is no sidebar).
- **Lists:** Bookmarks, History, Passwords and (while there are any) Downloads are toolbar buttons, each toggling a **panel view** (`Panel` in `browserWindow.ts`, `panel.html`). The panel is 380 px wide at the page's top-right and raised above the tabs while open. It holds the same section parts as the sidebar, one at a time. ⌘Y, ⌥⌘B, ⌥⌘P and ⌘D open the matching panel.
- **Closing the panel:** it closes on Esc, on its button or shortcut again, when a row opens a page or a PDF, when the page goes full screen, and when the keyboard moves elsewhere in the focused window. A button press that blurred its own panel closed doesn't reopen it (`topPanelToggle`, `REOPEN_GUARD_MS`). It stays open while the window is inactive (sheets, other apps).
- **Library replies** go to whichever view asked. Library-changed and history notices go to both views.

**Screen sharing.**
- **Request flow:** every profile session's display-media handler calls `SharePicker.request` (`sharePicker.ts`). With the macOS picker selected, `useSystemPicker` is on and the handler runs only where macOS has no picker.
- **The sheet** (`share.html`) is modal over the asking page's window. Its Tabs view lists every visible profile's live tabs, grouped in bar order (`core/share.ts`), each with a thumbnail from `capturePage`. A tab that isn't on screen shows its icon instead.
- **Screens and windows** are listed only when that view is chosen (`desktopCapturer`, which makes macOS ask for Screen Recording the first time; it always runs, because Electron reports `denied` before macOS was ever asked, `screensStatus`). Superbrowser's own windows are left out.
- **Sharing a tab:** the stream is the tab's `mainFrame` as video. When the page asked for audio and "Also share tab audio" is ticked, the tab's audio goes too, with local echo so the tab stays audible.
- **Only offered items:** a pick must be a key the sheet was shown (`offeredKeys`).
- **One sheet at a time:** a second request while a sheet is open is refused. Closing the sheet, Cancel, Esc, or the asking page going away refuses the request.
- **Permission sheet:** the site's `display-capture` permission sheet still comes first (no silent permissions). An Allow with "Remember" skips it later.

## Constraints kept

- **Profile isolation:** a tab of another profile is shared only by the user's pick, per request. Its cookies, storage and logins never move. Only pixels, and optionally sound, go to the asking page.
- **IPC:** each of our pages sends only its own commands (`acceptsCommand` in `uiProtocol.ts`, per `UiSource`).

## Left to the builder / known gaps

- Chromium gives no thumbnail for a hidden tab, so those tiles show the site's icon.
- There is no "you are sharing this tab" bar like Chrome's. The asking page shows its own sharing UI.
