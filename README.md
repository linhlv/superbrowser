# Superbrowser

A macOS browser that shows every Chrome profile in one ordinary window. It has a toolbar above the page (back, forward, reload and the address field), an Arc-style sidebar with the tabs of the current profile, its bookmarks and history in collapsible sections under them, and a profile bar at the bottom: click a profile's pill or press ⌃1…⌃9 to switch, and pin tabs from any profile at its right end. You can give a profile your own display name. **Settings** (⌘,) can move the sidebar to the right or put the tabs across the top instead, like Chrome, and choose how screen sharing picks what to share. Each profile has its own isolated storage, so every profile stays signed in to its own accounts at the same time. Profile names and colours come from Chrome; the bar order is your own. Logins, bookmarks and history can be imported from Chrome so you don't start over. Superbrowser is built on Electron (Chromium) and presents itself to sites as Google Chrome.

Requires macOS on Apple Silicon, Google Chrome (for profiles and login import), Node 22 and the Command Line Tools (no Xcode).

## Install

```
scripts/build-app.sh --install
```

This runs the tests, builds `build/Superbrowser-darwin-arm64/Superbrowser.app` (signed with your Apple Development certificate if you have one, else a "Superbrowser Dev" certificate the script makes once in your login keychain), quits a running Superbrowser and replaces `/Applications/Superbrowser.app` (and removes an older copy in `~/Applications`). Without `--install` it only builds. Run it again to update, for example after bumping Electron (`npm install electron@latest`). The browser's user agent follows Electron's Chromium version automatically.

Every build is signed with the same certificate, so macOS keeps Superbrowser's camera, microphone and Screen Recording permissions across rebuilds and reinstalls. With an Apple Development certificate (free with an Apple ID: Xcode › Settings › Accounts › Manage Certificates › + › Apple Development) it also keeps Superbrowser's access to its "Superbrowser Safe Storage" keychain key; with only the self-signed one, macOS asks for your login password once after each reinstall (choose Always Allow), because the keychain recognises apps without a Team ID by their exact build. The first build with a new certificate asks for all of these once more. `SUPERBROWSER_SIGN_IDENTITY` (a certificate name or SHA-1) picks another one.

Superbrowser keeps its data in `~/Library/Application Support/Superbrowser`:

- `state.json` holds tabs, window position, profile order, hidden profiles, display names, pinned tabs, open sidebar sections, saved site permissions and Settings.
- `Partitions/` holds each profile's cookies and storage.
- `Profiles/<profile>/` holds that profile's `history.db` and `bookmarks.json`.

`npm start` (development) uses the same folder.

## First run

1. Superbrowser offers to **import your logins, bookmarks and history from Chrome** for all profiles. Click **Import All**, then **Import** on the short explanation sheet.
2. macOS asks for the "Chrome Safe Storage" Keychain item. Click **Allow**, not **Always Allow**. The prompt comes from the system's `security` tool, so Always Allow would let any program on your Mac read Chrome's cookie key through that tool without asking. With Allow, macOS asks once each time Superbrowser imports after a launch. Superbrowser keeps the key in memory for that run and never changes the Keychain item.
3. A summary lists what was imported per profile. Your Google accounts are now signed in, in the right profile each.
4. Bookmarks and history are then imported too, with a second summary such as "Personal: 175 bookmarks, 12,685 pages of history imported (3 skipped)." This step needs no Keychain prompt.

If you clicked **Always Allow** before (an earlier version said to), undo it: open Keychain Access, find "Chrome Safe Storage" in the login keychain, open it, go to **Access Control**, select `security` in the list of allowed applications, click **−** and **Save Changes**.

You can repeat the import any time from the **Profiles** menu:

- **Import Logins from Chrome**: the shown profile only.
- **Import Logins for All Profiles**.
- **Replace Logins from Chrome…**: overwrites the shown profile's logins with Chrome's current ones, after a confirmation.
- **Import Bookmarks and History from Chrome**: every visible profile's bookmarks and history (see below).

A normal import only adds logins Superbrowser doesn't have yet. It never signs you out. Superbrowser never writes to Chrome's files or its Keychain item.

### Bookmarks and history

**Profiles ▸ Import Bookmarks and History from Chrome** (also in the "+" menu) imports every visible profile's bookmarks and the last 90 days of its history. It is separate from the logins import and needs no Keychain access.

- Bookmarks come from each profile's `Bookmarks` and `AccountBookmarks` files, merged without duplicates, with the bookmarks bar at the top level and the rest in "Other Bookmarks" and "Mobile Bookmarks" folders. Only http and https addresses are kept. A folder is created only when at least one bookmark is added to it, so empty Chrome folders aren't imported.
- It only adds. Running it again adds nothing already there (each line reads "0 bookmarks, 0 pages of history imported (N skipped)."), doesn't bring back a folder you renamed or deleted, and never changes Chrome.
- If a profile's history or bookmarks file can't be read (Chrome may be busy writing it), the summary is a warning and that line says so, for example "Personal: 175 bookmarks imported; history couldn't be read — try again." The rest still imports.
- Superbrowser then records your own browsing in each profile's history. Address suggestions and the sidebar's Bookmarks and History sections use it, one profile at a time.
- **Bookmarks ▸ Bookmark This Page** (⌘D) adds the shown page. The star at the right of the address field shows whether the page is bookmarked: click it to bookmark the page, click the filled star to remove its bookmarks. **History ▸ Clear History…** clears the shown profile's history after a confirmation.
- The sidebar has **Bookmarks** and **History** sections right under the tabs and the New Tab button, folded at first. Click a header (or press ⌥⌘B / ⌘Y) to open or fold it. Both can be open at once; the tab list then takes up to about half the sidebar and each part scrolls on its own. Which sections are open is remembered across launches, for all profiles.
- Right-click ▸ **Delete from History** in the History section removes every visit to that page, not just the row clicked.

## Settings

**Superbrowser ▸ Settings…** (⌘,) opens a small window; changes apply at once.

- **Tabs, bookmarks, history and passwords: Left, Right or Top.** Left is the sidebar. Right is the same sidebar on the window's right side (the window buttons stay at the top left, before Back; ⌘S still hides it). Top puts the current profile's tabs in a strip across the window's top, next to the window buttons, like Chrome: tabs shrink to fit, then the strip scrolls; drag a tab left or right to reorder it (right-click: **Move Left**, **Move Right**). There is no sidebar then (⌘S does nothing). Buttons at the right of the address bar open **Bookmarks**, **History** and **Passwords** (and **Downloads**, while there are any) as a panel over the page, with the same lists, search and menus as the sidebar's sections; ⌘Y, ⌥⌘B, ⌥⌘P and ⌘D open them too. The panel closes on Esc, on its button again, when you open a page from it, or when you click elsewhere in the window.
- **Profile buttons: Left or Right.** Left puts the profile pills at the bottom bar's left end, with + after them and the pinned tabs at the right end. Right mirrors it: the pills sit at the right end with + just before them, and the pinned tabs move to the left end, after the sidebar button.
- **Screen sharing: Superbrowser picker or macOS picker.** When a site asks to share your screen (Meet's Present now), the Superbrowser picker lists every open tab of every visible profile, grouped by profile, so a call in one profile can present a doc open in another. Only what the tab shows (and, if **Also share tab audio** is ticked, its sound) is shared; nothing else of the other profile reaches the site. **Screens and Windows** lists those instead (the first time, macOS asks to allow Superbrowser to record the screen). The macOS picker offers screens and windows only. Either way the site's own "share your screen" permission sheet comes first.

## Shortcuts

| Keys | Action |
| --- | --- |
| ⌃1 … ⌃9 | Show the Nth profile in the bottom bar |
| ⌘1 … ⌘8, ⌘9 | Select the Nth tab, or the last tab |
| ⌘T | New tab (focuses the address field) |
| ⇧⌘T | Reopen the last closed tab |
| ⌘L | Focus the address field |
| ⌘W | Close the tab (never the window). In a popup window: close the popup |
| ⌘S | Hide or show the sidebar (not with tabs on top) |
| ⌘, | Settings |
| ⌘R | Reload |
| ⌘[ / ⌘] | Back / Forward |
| ⌘F, ⌘G, ⇧⌘G | Find in page, next, previous (Esc closes) |
| ⌘+ (or ⌘=), ⌘−, ⌘0 | Zoom in, out, actual size |
| ⌃⌘F | Full screen |
| ⌘Y | Open or fold History in the sidebar (tabs on top: open or close its panel) |
| ⌘D | Bookmark this page |
| ⌥⌘B | Open or fold Bookmarks in the sidebar (tabs on top: its panel) |
| ⌥⌘1 … ⌥⌘9 | Open the Nth pinned tab in the bottom bar (Tab ▸ Pinned Tabs) |
| ⌘P | Print |
| ⌥⌘I | Developer Tools for the page |
| ⌘Q, red button | Quit (tabs come back on the next launch) |

In a popup window (a sign-in or pop-out window), ⌘R, ⌘P, ⌘[ / ⌘], zoom and ⌥⌘I act on the popup; ⌘F does nothing there.

The address field takes a URL or a Google search: `example.com`, `localhost:3000` and `192.168.1.10/admin` open as addresses.

macOS uses ⌃1…⌃9 for "Switch to Desktop N" if that is turned on. If it is, turn those shortcuts off in System Settings → Keyboard → Keyboard Shortcuts → Mission Control.

## Profiles

- Profiles, names and colours come from Chrome's profile list. A profile deleted in Chrome keeps its Superbrowser data and stays in the bar until you hide it.
- Drag a profile's pill along the bar to reorder it: the others slide apart to show where it lands, and Esc or letting go above the bar cancels. Right-click a profile's pill for **Move Left**, **Move Right**, **Set Display Name…**, **Hide Profile** and **Open in Chrome**. ⌃N follows the bar order, which is Superbrowser's own (Chrome's is never changed).
- **Set Display Name…** edits the name right in the pill: Enter or clicking away saves, Esc cancels, an empty name goes back to Chrome's name (up to 40 characters). It is used in pills, tooltips, menus, popup titles and import sheets, and is stored only in Superbrowser (Chrome's data is never written).
- Drag a sidebar tab up or down to reorder the profile's tabs (⌘1…⌘9 follow the new order), or right-click it for **Move Up** and **Move Down**. Esc or letting go outside the sidebar cancels.
- **Pinned tabs.** Click the pin button before a sidebar tab's ×, right-click the tab, or use **Tab ▸ Pinned to Bar**, to pin it (the pin button stays shown, filled, while the tab's site is pinned; click it again to unpin). The pin appears as a tile at the right of the bottom bar with the site's icon and a dot in its profile's colour. Clicking a pin (or ⌥⌘1…⌥⌘9) switches to its profile and shows its tab on that site there, the one you used last if there are several (without a reload), or opens the pin's address if the profile has no tab on that site. The tile's icon and tooltip follow that tab. Drag a tile along the bar to reorder the pins (⌥⌘N follows), or right-click it for **Unpin**, **Move Left** and **Move Right**. Pins of a hidden profile are hidden until it comes back. When the bar is full, pins shrink before profile pills do.
- **Profiles ▸ Show Hidden Profiles** brings a hidden profile back.
- **View ▸ Show Profile Names** shows names next to the pills all the time. Otherwise the name and ⌃N show in the pill's tooltip.
- **Profiles ▸ Open This Profile in Chrome** opens the shown profile in real Chrome. Use it for anything Superbrowser can't do (see below).

Switching profile or tab never reloads a page. After a relaunch, the active tab of every visible profile loads: the shown one at once, the others a moment later and out of sight, so their mail and calendar notifications keep working. Other tabs, and every tab of a hidden profile, load when you first show them.

A page that can't load shows why, like Chrome: "This site can't be reached" (no internet, a typo, a refused or timed-out connection) with **Reload**. A site whose certificate isn't trusted shows "Your connection is not private" with **Back to safety**; for a device on your local network (a router at `192.168.x.x`, a NAS, a `.local` or `.lan` name, a local server), **Advanced ▸ Proceed to … (unsafe)** opens it anyway. That certificate is then trusted for that address in that profile only, until you quit.

A page that warns about unsaved changes asks "Leave site?" before its tab or popup closes, reloads or goes to another address. **Stay** keeps the page as it is.

Popup windows (for example "Sign in with Google") show the address's host and the profile in their title, such as `accounts.google.com — Sign in (Work)`. A page can't change that part, so check the host before you paste a password into a popup.

The sidebar's Downloads list shows only the shown profile's downloads, so other profiles' file names don't appear on a shared screen. A finished download's × (or Delete on its focused row) takes it off the list; the file stays in `~/Downloads`. A downloaded PDF (a site's "Download PDF" button, an email attachment) is saved to `~/Downloads` and opens in a new tab of its profile with Chromium's PDF viewer, at most 5 a minute per profile (the rest are only saved); saving a PDF you are viewing doesn't open it again. If its profile isn't on screen, the tab waits there and the "Downloaded" notification still appears. Clicking a finished PDF in the list (or Return on it) opens it in a tab too; ⌘Return shows any download in Finder. The tab's address is `superbrowser-pdf://…/name.pdf`, never `file://`: it shows only that one PDF and can't read other files.

Sites ask before using the camera, microphone, screen sharing, notifications, location or the clipboard. The answer is per profile and per site. The sheet asks "Allow <site> to …?" and names the profile. Allow with "Always allow on <site> in this profile" ticked is saved; Block, or Allow with it unticked, lasts until you quit. For screen sharing, the picker comes next: nothing is shared until you pick something there.

## Passwords

Superbrowser can remember the passwords you sign in with, separately for each profile. A login saved in one profile is never offered, filled or listed in another.

- When you sign in on a site and the sign-in works (the login form doesn't come back), a sheet asks "Save password for example.com?" with the username, and the profile when it isn't the shown one. **Save** (Return) stores it, **Never for This Site** stops asking there, **Not Now** (Esc) does nothing. Signing in with a new password for a saved username asks "Update password for example.com?". A wrong password that brings the login form back is not offered. A sign-in popup that closes itself ("Sign in with Microsoft") asks on the main window.
- Click into a login field on a site with one saved login and nothing typed yet: the login fills at once (once per page, and only for a plainly visible form on the page itself, not in an embedded frame). With more than one, or otherwise, a menu under the field lists the usernames (the last used first) and **Manage Passwords…**; choosing one fills the username and password. The form is never submitted for you. Right-click a field for the same logins under **Fill Login**.
- **Bookmarks ▸ Show Passwords** (⌥⌘P) toggles the sidebar's Passwords section: the shown profile's saved logins (site and username, never the password) with a search box, and a **Never saved** list whose × lets a site be offered again. Click or right-click a login for **Copy Username**, **Copy Password** (asks for Touch ID first; without Touch ID, or with the lid closed, a sheet asks "Copy the password for …?"; the password stays on the clipboard until you copy something else), **Open Site** (a new tab) and **Delete**. Forward Delete (fn-Delete) on a focused row does the same as **Delete**; either asks first (Cancel is the default), since a deleted password can't be got back.
- A login is saved for the exact site address (`https://www.example.com` and `https://example.com` are different sites) and only offered there. A login form inside an embedded frame counts as the frame's own site.
- Passwords are encrypted with a key Superbrowser keeps in your login keychain ("Superbrowser Safe Storage"). After an update or rebuild macOS may ask once whether Superbrowser can use it: click **Always Allow**. This is Superbrowser's own item, unlike Chrome's "Chrome Safe Storage", where you click **Allow**. If the key can't be used, nothing is saved and no sheet appears.
- Logins are stored in `Profiles/<profile>/logins.json` in Superbrowser's data folder. Chrome's saved passwords are not imported.

## Known limits

- **No passkeys.** A passkey request fails at once, so sites offer another way. Use password + 2-step code, or import logins from Chrome.
- **Bookmarks and history import is one-way and add-only.** Later changes in Chrome don't carry over, and Superbrowser keeps 90 days of history. Deleting in Superbrowser never touches Chrome.
- **No Chrome extensions.** Use **Open This Profile in Chrome** for anything that needs one.
- **claude.ai needs a fresh login.** Its login is tied to the device and doesn't import.
- **Google may refuse to sign in here.** A fresh Google sign-in can end on "Couldn't sign you in — This browser or app may not be secure", because Google treats Superbrowser as an embedded browser. A profile whose Google login import was withheld can't get Google back until that changes; other profiles keep the Google login they imported.
- **The Chrome version trails real Chrome.** Superbrowser presents itself as the Chrome version inside Electron (156 with Electron 45), usually one or two versions behind the Chrome you have installed.
- **A profile you use in Chrome at the same time can get signed out here.** Sites such as Google and Zalo end a copied login once both browsers use it, and Replace Logins only copies it again. Sign in to those sites in Superbrowser instead of importing. When Chrome ties a profile's Google login to the Mac (its Device Bound Sessions), the import doesn't copy Google at all and says so.
- **Links to other apps don't open.** `mailto:`, `zoommtg:` and similar links do nothing. Copy the link, or use Chrome.
- **blob: documents open in a small popup window,** not a tab. An example is a PDF a web app generates (it shows in the popup). Links to PDFs on the web open in the tab with Chromium's PDF viewer, and downloaded PDFs open from `~/Downloads` in a new tab (at a `superbrowser-pdf:` address; if the file is moved or deleted the tab says it is no longer in Downloads).
- **Proceed past a bad certificate is offered only on the local network.** Electron doesn't say whether a site on the internet requires a secure connection (Chrome then refuses Proceed too), so for internet sites the not-private page has no Proceed; use **Open This Profile in Chrome**. Revoked or malformed certificates never proceed. A popup window whose page can't load stays blank.
- **No popup blocker.** A page can open windows without a click.
- **The share picker has no preview for tabs that aren't on screen.** They show the site's icon instead. There is also no "Sharing this tab" bar like Chrome's; the site shows its own.
- **A hidden profile's open tabs keep running.** They are muted while the profile is hidden.
- **A click on the page while address suggestions are open is passed on as a plain click.** It closes the list and clicks there (a link opens), but a drag or text selection that starts there doesn't carry over.
- Saved site permissions can't be revoked from the app yet. Remove them from `permissions` in `state.json` while Superbrowser is not running.
- In development (`npm start`) the menu bar says "Electron". The built app says "Superbrowser".

## Verify it works

Walk this list on the installed app after a change that affects it.

**Window and profiles**

1. The window opens on the first visible profile. The page has rounded corners, inset 8 px from the window's sides with the toolbar strip (back, forward, reload, address) above it, and the sidebar is on the left. There is no white flash at startup.
2. ⌃2 shows another profile. ⌃1 returns to the first page without a reload, and the scroll position is kept. The window tint changes to the profile's colour.
3. Sign in to a site in one profile. Another profile is still signed out there.
4. Hovering a profile pill changes only its background; no pill moves. The tooltip shows the name and ⌃N. Clicking a pill switches profile.
5. Right-click a pill, choose **Set Display Name…**, type a name and press Enter: the pill, its tooltip, the Profiles menu, **Show Hidden Profiles**, popup titles and import sheets use it. Escape cancels, clicking away saves, an empty name restores Chrome's name, and Chrome's own profile name is unchanged. Clicking another pill mid-edit saves and still switches profile.
6. Right-click a sidebar tab, choose **Pin to Bar**: a tile with the site icon and the profile-colour dot appears at the right of the bar, and the menu now says **Unpin from Bar**. Tab ▸ **Pinned to Bar** shows a check for that tab and toggles it.
7. Click the pin while another profile is shown: that profile is shown and its same-host tab is selected (the remembered one if you switched away from it), without a reload. With no same-host tab, the pin's address opens in a new tab of the pin's profile. The pin's icon and title follow its tab even when its profile is not shown. Quit and relaunch, then click a pin whose tab has not loaded yet: it loads once, with no extra blank tab.
8. ⌥⌘1 acts like clicking the first pin; Tab ▸ **Pinned Tabs** lists the pins with ⌥⌘1…⌥⌘9, or a disabled "No Pinned Tabs" when there are none. Right-click a tile: **Unpin**, **Move Left** and **Move Right** work, and the order survives a relaunch.
9. Hide a profile that has a pin: its pin disappears from the bar and ⌥⌘N skips it. Show it again: the pin is back. Narrow the window: pins shrink before profile pills, and neither disappears.
10. Move and resize the window, quit, and relaunch. The same profile, tabs and window position come back. A second visible profile's active tab is already loaded when you first switch to it (no load on switch); its other tabs load when shown.
11. The menu bar and the Dock say "Superbrowser" and show its icon.

**Sidebar and tabs**

12. Clicking a tab, **+ New Tab**, ×, Back, Forward and Reload all work. Typing `example.com` + Enter in the address field opens it.
13. ◧ or ⌘S hides the sidebar. The page and the toolbar fill the width, the window buttons disappear, the address field and ⌘L still work, and the bottom bar still switches profiles. Showing the sidebar brings the buttons back at the same place.
14. The window can be dragged by the bottom bar, the top 40 px of the sidebar and the empty parts of the toolbar strip above the page. Clicking near the top of a page (for example Google's account avatar) clicks the page and doesn't drag the window. Favicons appear for loaded tabs and stay after ⌘R and after following a link within the same site (Gemini, GitHub). After a relaunch, tabs that haven't loaded yet show the icon last seen for their page or site.

**Shortcuts and find**

15. Every shortcut in the table works:
    - with the sidebar shown and with it hidden;
    - with focus in the page, in the address field and in the find bar.
16. ⌘W never closes the window, even on the last tab.
    - On a page with a filled-in form that warns before leaving (for example a draft in a web form), ⌘W, ⌘R and typing an address ask "Leave site?". **Stay** keeps the page and its text; **Leave** proceeds.
17. ⌘F shows a white rounded bar at the top right of the page, with its field focused. Typing highlights matches and shows a "2/7"-style count, which is red at 0/0. Enter and ⇧Enter step through matches. Esc closes the bar, clears the highlights and lets you type into the page. Switching tab or profile closes the bar.
18. ⌘P shows the print dialog. ⌥⌘I opens detached DevTools for the page, and pressing it again closes them.

**Profile management**

19. **Move Right** on a pill changes the bar order and the ⌃N mapping.
20. **Hide Profile** removes the profile from the bar, and **Show Hidden Profiles** brings it back. Hiding the active profile switches to the first visible one. Hide is disabled when only one profile is visible.
21. Play audio in a profile and hide it: the audio goes silent. Unhide it: the sound returns.
22. **Open This Profile in Chrome** and the pill's **Open in Chrome** open Chrome on the right profile.
23. Quit and relaunch. The order, hidden profiles and Show Profile Names survive.

**Login import** (to test the first run: quit, then remove `state.json` and `Partitions/` from the data folder)

24. The first-run sheet appears over the window. Choose **Import All**. The explanation sheet appears and says to click Allow, not Always Allow. Then the macOS Keychain prompt for "Chrome Safe Storage" appears (click **Allow**), then one summary listing every visible profile.
25. Gmail opens signed in on each imported profile without logging in. Chrome is still signed in.
26. **Import Logins from Chrome** again reports 0 new logins, with the rest skipped.
27. Clicking Deny at the Keychain prompt shows an error sheet, and nothing changes.
28. **Replace Logins from Chrome…** asks for confirmation, re-imports, and reloads that profile's loaded tabs.

**Site permissions**

29. Google Meet → "Check your audio and video": one sheet asks for the camera and microphone. After Allow, macOS asks once for camera and microphone access for Superbrowser. Video and sound work, and after a relaunch Meet doesn't ask again.
30. Meet → Present now (Settings › Screen sharing: Superbrowser picker): after the site's permission sheet, a sheet lists every visible profile's open tabs under their profile names. Pick a tab of another profile: Meet presents it, and its sound if **Also share tab audio** was ticked; switching tabs or profiles keeps presenting it. **Screens and Windows** lists screens and windows (macOS may ask for Screen Recording first). Cancel or Esc: Meet says nothing is shared. With the macOS picker chosen, Present now shows the macOS picker instead.
31. Gmail's desktop notifications prompt appears as a sheet. After Allow, a notification appears.
32. Google sign-in on an account with a passkey: the passkey step offers other options at once instead of hanging.
33. A request from a profile that isn't shown names that profile in the sheet ("Profile: …").

**Pages, popups and downloads**

34. ⌘-click a link: a background tab opens right after the current one. ⇧-click: a foreground tab.
35. "Sign in with Google" on a third-party site opens a small window that is already signed in to the same profile's Google account. Its title starts with `accounts.google.com` and ends with the profile's name in brackets. It completes the sign-in and closes itself.
    - With the popup focused, ⌘R reloads the popup, not the main window's tab, and ⌘W closes the popup.
    - Closing the main window while a popup is open quits Superbrowser, and the popup closes too.
36. Right-click menus:
    - A link: Open Link in New Tab, Copy Link Address.
    - An image: Copy Image, and Save Image As…, which saves to Downloads.
    - Selected text: Copy, Search Google for "…".
    - A text field: Cut, Copy, Paste, Select All. On a site with saved logins, **Fill Login** first, listing them.
    - Inspect opens DevTools at the element.
37. Download a non-PDF file (for example a .zip) twice. Both appear in the sidebar's Downloads list, and `~/Downloads` has `x.zip` and `x (1).zip`. A "Downloaded x.zip" notification appears. Clicking its row does nothing; its folder button (or Return on the focused row) shows the file in Finder. A running download's row is tinted, its name bold, its bar striped and moving, with "… MB of … MB". While a download runs its row has no ×; once done, hovering shows one, and clicking it removes the row (the file stays in `~/Downloads`). ⌃2 shows another profile: its Downloads list doesn't show `x.zip`.
38. A PDF link (for example https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf) opens in the tab with Chromium's PDF viewer, and the address bar and History show its URL. Its download button saves into Downloads, and the row appears in the profile's Downloads list, without opening another tab. ⌘P prints it and ⌘F finds text in it.
    - A PDF the site sends as a download (an email attachment, a "Download PDF" button): it is saved to `~/Downloads`, listed, and opens in a new tab at `superbrowser-pdf://<token>/<name>.pdf`. Clicking its row in Downloads (or Return on it) opens it again; hovering underlines the name; ⌘Return shows it in Finder. A non-PDF row's click still does nothing. Quit and relaunch: the PDF tab shows it again. Move the file out of `~/Downloads` and reload the tab: it reads "This PDF is no longer in your Downloads folder."
    - Download a PDF in a profile that isn't on screen (a background tab of another profile): the notification appears, and the PDF is a new tab of that profile, not its active one.
    - A file named `.pdf` that isn't one (an HTML page saved as `x.pdf`) is saved and listed but never opens.
39. YouTube full screen: the video fills the window (the toolbar strip is hidden too) and the window goes full screen. Clicking the video's top controls doesn't drag the window. Esc restores the toolbar, sidebar and bar. If the window was already full screen before, it stays full screen. ⌃2 during a full-screen video ends it.

**Bookmarks and history**

40. **Profiles ▸ Import Bookmarks and History from Chrome**: no Keychain prompt and no tab reload. One sheet lists a line per visible profile, such as "Personal: 175 bookmarks, 12,685 pages of history imported (3 skipped).". Run it again: every line reads "0 bookmarks, 0 pages of history imported (N skipped).". It also works while Chrome is running, and Chrome's bookmarks and history are unchanged afterwards. The "+" menu has the same item.
41. On first run (see Login import), the question reads "Import your logins, bookmarks and history from Chrome for all profiles?". **Import All** runs the logins import, then this one with its own summary. Cancelling the logins explanation still imports bookmarks and history.
42. Click the address field in the toolbar and type part of a page title or host. At most 6 rows appear in a card under the field, over the page, with stars on bookmarks and "Search Google for …" last. Enter with no row selected goes to what you typed. Arrow keys move through rows, Up past the first restores your text, and Esc restores the address and closes the list. A click on the page while the list is open closes it and also reaches the page (a link there opens). A host completes inline, and Backspace removes the completion. A completion that runs into a path keeps its capitals (try a Google Docs link: Enter opens the document). ⌃2 closes the list, and then only that profile's pages are suggested.
43. Browse in one profile: open A, click through to B, reload B, go Back, then type a new address C. Only visits are recorded (not reload or Back as new visits). Reopening a closed tab with ⇧⌘T adds no visit. Another profile's History section doesn't show these pages.
44. ⌘Y opens the History section (if folded) under the tabs with its search box focused; the tab list stays, and the active tab stays visible in it. With History open, visit a new page: it appears under Today within a couple of seconds (not while you are scrolled down or searching). Rows are grouped by Today, Yesterday and dates, each with its time and host. Typing "ho so" finds Vietnamese titles such as "Hồ sơ…". Scrolling to the bottom loads older days. A click opens the page in the current tab and ⌘-click in a new tab. Right-click ▸ **Delete from History** removes every visit to that page (all its rows, on every day) and its suggestion. ⌘Y or a click on its header folds it, and Downloads stay visible.
45. ⌥⌘B opens the Bookmarks section with the imported folders. Click a folder to open or close it; an unnamed folder shows "Untitled". Searching shows a flat list with folder paths. Right-click a bookmark: Open in New Tab, Copy Link, Rename…, Move to ▸, Delete. Right-click a folder: New Folder…, Rename…, Delete (a non-empty folder asks first). In Rename, Enter saves and Esc or clicking away cancels.
46. ⌘D on a page opens the Bookmarks section (if folded) with the new bookmark highlighted at the top. ⌘D again highlights it and adds no duplicate. ⌘D on a new tab page adds nothing. With a popup focused, ⌘Y, ⌥⌘B and ⌘D act on the main window.
47. With the sidebar hidden (⌘S), ⌘Y and ⌥⌘B show the sidebar first, with the section open, even if that section was open when the sidebar was hidden (they never fold it then). With the History section open and the sidebar hidden, switch profile, then show the sidebar: only the first page of history loads, and more loads as you scroll.
48. With a section open, ⌃2 empties and refills it with that profile's data and keeps the search text; which sections are open doesn't change. **History ▸ Clear History…** asks "Clear all history for <profile>?". Cancel keeps it, and Clear empties only that profile's history (another profile's suggestions still work).
49. Drag the 4th profile's pill to the front: the others slide aside, the drop sticks without a flicker, ⌃1 now shows that profile, and a relaunch keeps the order. A click (even with a slight wobble) still switches profile and right-click still shows Move Left/Right. Esc mid-drag, or letting go above the bar, puts it back. Dragging a pill never moves the window, while dragging the bar's empty space still does. Hide a profile, reorder the others, then show it again: it is back in its old place.
50. Right under the tabs and New Tab (not at the bottom of the sidebar), **Bookmarks** and **History** headers are folded on first launch. Click Bookmarks: it opens under the tabs, the tab list stays and shrinks to at most about half the sidebar, and both scroll on their own. With many tabs, select the last one and open a section: the active tab is still in view, and ⌘T's new tab scrolls into view. Open History too: the two share the space. Quit and relaunch: both are still open. Click a header while a page is loading: it stays the way you clicked it. Esc in a section's search clears it, then leaves the field; it never folds the section. ⌘Y folds History (typing then goes to the page); ⌘Y again opens it with the search focused and its text selected.

**Keyboard and readability**

51. Keyboard: Tab moves through the toolbar, tabs, New Tab, section headers, library rows, downloads, profile pills and pins with a visible blue (or, on pills and pins, white) ring; a mouse click shows no ring. Enter or Space on a tab row selects it; on a library row it opens it (⌘Enter in a new tab). The Bookmarks and History lists are one Tab stop each: ↑ ↓ Home End move between rows and → ← open and close a bookmark folder. With a History row focused, browse in another tab: when the list refreshes, the same row keeps the focus. Icons are the same line style everywhere (toolbar, sidebar, bar, find bar).
52. Give a profile a light colour in Chrome (yellow, mint): the window tint is a darker shade of it and all sidebar text stays readable; the profile's avatar initials are dark. Turn on System Settings → Accessibility → Display → Reduce motion: switching profile changes the tint at once and nothing in the sidebar animates.
53. Hover a sidebar tab: a pin button shows before the ×. Click it: the site's tile appears in the bar and the button stays, filled. Click it again: the tile goes. A tab whose address is not a web page shows no pin button.
54. On a web page the address field has an outlined star at its right end. Click it: it fills (gold) and the page is in the Bookmarks section. Click it again: it empties and every bookmark of that page is gone. Switching to a tab whose page is bookmarked shows it filled; on a new tab page it is hidden. Clicking it while typing in the field keeps the field focused.
55. With four tabs, drag the last tab's row to the top: the others slide down, the drop sticks without a flicker or reload, ⌘1 now selects it, and a relaunch keeps the order. A click (even with a slight wobble) still selects a tab; dragging from a favicon or the × works too and doesn't close the tab. Esc mid-drag, or letting go over the page, puts it back. Right-click a tab: **Move Up** is disabled on the first tab and **Move Down** on the last; both move it one row.
56. With three pins, drag the last tile to the front: the others slide aside, ⌥⌘1 now opens it, the click that ends the drag doesn't open the pin, and a relaunch keeps the order. Hide the profile of a middle pin, reorder the others, then show it again: its pin is back in its old place.
57. Open Teams (teams.cloud.microsoft): click its search box at the top of the page; it takes the click and the text cursor. Double-clicking anywhere in Teams' header selects text or does nothing; it never zooms or moves the window. The toolbar strip, the sidebar's top and the bottom bar still drag the window.

**Passwords**

58. Sign in on https://the-internet.herokuapp.com/login (tomsmith / SuperSecretPassword!). The "Save password for the-internet.herokuapp.com?" sheet appears with "tomsmith"; **Save** stores it.
59. Sign in there with a wrong password: the page shows its error and no sheet appears.
60. Log out and click the username field: with only `tomsmith` saved, both fields fill at once and nothing is submitted. Click the field again, or clear both fields and click: a menu under the field lists `tomsmith` and **Manage Passwords…** (one click-fill per page); choosing it fills again. Save a second login for the site: clicking the empty field shows the menu instead of filling. A login form inside an embedded frame, or faded out (opacity below 0.5), always shows the menu. Right-click the field: **Fill Login ▸ tomsmith** fills too.
61. On another site, choose **Never for This Site**: signing in there again shows no sheet.
62. Sign in with a changed password for a saved username: the sheet says "Update password for …?".
63. In another profile, the same login page shows no menu and no Fill Login.
64. A "Sign in with Microsoft/Google" popup that closes itself after the sign-in: the sheet appears on the main window and names the popup's site.
65. In the login page's DevTools console run `setTimeout(() => location = 'https://example.com', 3000)`, click the username field at once, and choose the login from the menu after example.com has loaded: nothing fills, and the log says the frame now shows another site. In the console, `window` has no Superbrowser or IPC global.
66. Press ⌥⌘P: the Passwords section opens with `tomsmith` under the-internet.herokuapp.com, and the search box has focus. No password is shown anywhere. Typing `herok` or `TOMS` filters; `zzz` shows "No matches". Open Bookmarks and History too: all three fit, the profile bar and Downloads stay on screen at the minimum window size.
67. Right-click the login, **Copy Password**: a Touch ID sheet reads "copy the password for the-internet.herokuapp.com". Cancelling copies nothing; confirming puts `SuperSecretPassword!` on the clipboard, where it stays. On a Mac without Touch ID (or with the lid closed) a sheet asks "Copy the password for the-internet.herokuapp.com?" instead: **Copy** (Return) copies, **Cancel** (Esc) doesn't. **Copy Username** copies `tomsmith`; **Open Site** opens the site in a new tab of this profile.
68. **Delete** first asks "Delete the saved password for <site>?" with the username below and **Cancel** as the default: Cancel (or Esc) keeps the login. With a row focused, Backspace does nothing and fn-Delete asks the same. Confirm with **Delete**: the login goes and the section shows "No saved passwords". Under **Never saved**, click × on a site: it disappears and the site is offered a save again.
69. ⌃2 to another profile: the section shows only that profile's logins. Quit and relaunch: the section is open again if it was open.

**Settings**

70. ⌘, opens Settings; ⌘, again brings the same window forward, and ⌘W closes it. Choose Tabs › **Top**: the tabs move to a strip across the top right of the window buttons, the toolbar is under it and the page under that, and the sidebar is gone. ⌘S does nothing and View ▸ Toggle Sidebar is greyed out. Quit and relaunch: still on top. Choose **Left**: the sidebar comes back with the sections open as before.
74. Settings › Tabs › **Right**: the sidebar (tabs, sections, downloads) moves to the window's right edge and the page sits left of it; the traffic lights stay at the top left, before Back, and nothing overlaps them. ⌘S hides the sidebar (the page fills the width, the traffic lights stay) and shows it again. Relaunch: still on the right. Back to **Left**: as before.
75. Settings › Profile buttons › **Right**: the pills move to the bottom bar's right end with + just left of them, and the pinned tabs move to the left end, after the sidebar button; the empty middle still drags the window. Tab moves through the bar in that order. Dragging pills and pins still reorders them; ⌃1 is still the leftmost pill. Relaunch: still on the right. Back to **Left**: as before.
71. With tabs on top: many tabs shrink, then the strip scrolls and the active tab stays in view. Drag a tab left or right to reorder it; right-click shows Move Left and Move Right. The empty part of the strip drags the window.
72. With tabs on top, click the History button: a panel drops down over the page's top-right with the search focused; the button looks pressed. Click a row: the page opens and the panel closes. Click the button twice: it opens and closes. Open the panel and click the page: it closes. ⌘Y, ⌥⌘B and ⌥⌘P open or close their panels; ⌘D bookmarks the page and shows it highlighted in the Bookmarks panel. Esc in a search with text clears it; Esc again closes the panel. Right-click a bookmark, Rename: the name is edited in the panel.
73. With tabs on top, download a file: a Downloads button appears (blue while it runs); its panel lists the download like the sidebar did. Delete a saved password from the Passwords panel: the sheet appears and the panel stays open behind it.

**Error pages**

76. Type a site that doesn't exist (`nosuchsite.invalid`): "This site can't be reached" with "Check if there is a typo", and **Reload**. Back returns to the page before and the error page goes; switching to another tab hides it and switching back shows it again.
77. Open your router's admin page (`http://192.168.x.1`, which moves to `https://` with its own certificate): "Your connection is not private". **Advanced** shows **Proceed to 192.168.x.1 (unsafe)**; it opens the router page, and reloading it doesn't ask again. In another profile the same address shows the warning again. Quit and relaunch: it asks again. An internet site with a bad certificate (https://self-signed.badssl.com) shows the warning with no Proceed; **Back to safety** goes back.

## Privacy

Superbrowser talks only to the sites you open. It reads Chrome's profile list and, when you import, copies of a profile's cookie database, bookmarks and history files, and (for logins only) the "Chrome Safe Storage" Keychain item. It never writes to Chrome's data. Passwords you save stay on this Mac, encrypted, in the profile they were saved in.
