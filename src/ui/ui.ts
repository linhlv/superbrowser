import type { SuperbrowserApi } from '../preload/ui.ts';
import { setupBookmarksSection } from './parts/bookmarksSection.ts';
import { setupHistorySection } from './parts/historySection.ts';
import { setupPasswordsSection } from './parts/passwordsSection.ts';
import { setupPinBar } from './parts/pinBar.ts';
import { setupProfileBar } from './parts/profileBar.ts';
import { setupRowDrag } from './parts/rowDrag.ts';
import { setupDownloadsList } from './parts/downloadsList.ts';
import { activatable, el, faviconIcon, isImageUrl, markCurrent } from './parts/dom.ts';
import { fillIcons, icon } from './parts/icons.ts';
import { readableTint } from '../core/colors.ts';
import type { Section, UiState, UiTab } from '../shared/types.ts';

declare global {
  interface Window { superbrowser: SuperbrowserApi }
}

const sb = window.superbrowser;
fillIcons(document);
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const tabList = byId('tablist');

let current: UiState | null = null;

// Bookmarks, History and Passwords: collapsible sections right under the tabs, always in that order. Opening or folding one changes
// only layout (the tab rows stay as they are); a folded section asks the library for nothing.
const bookmarks = setupBookmarksSection({ sb, root: byId('sec-bookmarks') });
const history = setupHistorySection({ sb, root: byId('sec-history') });
const passwords = setupPasswordsSection({ sb, root: byId('sec-passwords') });
const sections = {
  bookmarks: { root: byId('sec-bookmarks'), handle: bookmarks },
  history: { root: byId('sec-history'), handle: history },
  passwords: { root: byId('sec-passwords'), handle: passwords },
};
// Main's saved openSections apply once, from the first state (which already reflects any panel request main sent
// before it); after a header click only clicks and panel requests decide, and main records both (later pushes may
// carry a value from before a click).
let sectionsSettled = false;

function setSection(section: Section, open: boolean): void {
  const { root, handle } = sections[section];
  root.classList.toggle('open', open);
  root.querySelector('.sec-h')!.setAttribute('aria-expanded', String(open));
  handle.setOpen(open);
}

for (const section of ['bookmarks', 'history', 'passwords'] as const) {
  sections[section].root.querySelector('.sec-h')!.addEventListener('click', () => {
    sectionsSettled = true;
    const open = !sections[section].root.classList.contains('open');
    setSection(section, open);
    sb.send({ type: 'setSectionOpen', section, open });
    if (open) sections[section].handle.focusSearch();
  });
}

sb.onPanel((req) => {
  setSection(req.panel, req.open);
  if (!req.open) return;
  sections[req.panel].handle.focusSearch();
  if (req.panel === 'bookmarks' && req.highlight !== null) bookmarks.reveal(req.highlight);
});
sb.onLibrary((r) => {
  if (r.kind !== 'suggestions') { bookmarks.onReply(r); history.onReply(r); passwords.onReply(r); } // suggestions go to the toolbar view
});
sb.onLibraryChanged(() => { bookmarks.onLibraryChanged(); history.onLibraryChanged(); passwords.onLibraryChanged(); });
sb.onHistoryRecorded(() => history.onHistoryRecorded());
sb.onStartRename((id) => bookmarks.startRename(id));

// Profile pills: switch on click, reorder by drag, menu on right-click, display name edited in place.
const profileBar = setupProfileBar({ bar: byId('profiles'), sb });
sb.onEditProfileName((dir) => profileBar.startEdit(dir));
// Pinned tabs at the bar's right: a click goes to the pin's profile and tab, right-click opens its menu.
const pinBar = setupPinBar({ bar: byId('pins'), sb });

byId('newtab').addEventListener('click', () => sb.send({ type: 'newTab' }));
byId('addprofile').addEventListener('click', () => sb.send({ type: 'addProfileMenu' }));

/**
 * Settings › Profile buttons: the bottom bar's order, in the DOM so Tab follows what is seen. Left: sidebar button,
 * pills, +, pins (pushed right). Right: sidebar button, pins, + (pushed right), pills. Moved only when it changes, so
 * a hovered pill or a focused field keeps its element otherwise.
 */
let profilesRight: boolean | null = null;
function placeProfiles(right: boolean): void {
  if (right === profilesRight) return;
  profilesRight = right;
  const bar = byId('bar');
  const [toggle, profiles, add, pins] = ['toggle', 'profiles', 'addprofile', 'pins'].map(byId);
  bar.append(...(right ? [toggle, pins, add, profiles] : [toggle, profiles, add, pins]));
  document.body.classList.toggle('pf-right', right);
}
byId('toggle').addEventListener('click', () => sb.send({ type: 'toggleSidebar' }));

// Tab rows are kept by id and updated in place, so hover (and the × under the mouse) survives state pushes.
const tabRows = new Map<number, HTMLElement>();
let tabOrder = '';
// Drag a row up or down (tabs on top: a tab left or right) to reorder the tabs; releasing outside the sidebar or strip cancels.
const tabsOnTop = (): boolean => current?.settings.tabsPosition === 'top';
const tabDrag = setupRowDrag({
  list: tabList, scroller: byId('tabs'), zone: byId('side'), axis: () => (tabsOnTop() ? 'x' : 'y'), itemClass: 'tab',
  keyOf: (row) => row.dataset['id'] ?? '',
  drop: (id, before) => sb.send({ type: 'reorderTab', id: Number(id), before: before === null ? null : Number(before) }),
});
let scrolledToTab: number | null = null; // the active tab last scrolled into view

/** Keeps the active tab's row visible in the (possibly capped) tab list. */
function revealActiveTab(): void {
  const id = current?.activeTabId ?? null;
  if (id !== null) tabRows.get(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// The list's height changes when a section opens or folds, the window resizes or the sidebar is shown again.
new ResizeObserver(revealActiveTab).observe(byId('tabs'));

function createTabRow(id: number): HTMLElement {
  const row = el('div', 'tab');
  row.dataset['id'] = String(id);
  // Before the ×: pins the tab's site to the bottom bar (or unpins it). Shown on hover, and always while pinned.
  const pin = el('button', 'pn');
  pin.tabIndex = -1; // like the ×: one Tab stop per row; the row's menu and Tab › Pinned to Bar do it from the keyboard
  const close = el('button', 'x');
  close.append(icon('close'));
  close.title = 'Close Tab';
  close.setAttribute('aria-label', 'Close tab');
  close.tabIndex = -1; // one Tab stop per row: Enter selects the tab, then ⌘W closes it (or use the row's menu)
  row.append(el('span', 'icon ph'), el('span', 't'), pin, close);
  row.addEventListener('click', () => sb.send({ type: 'selectTab', id }));
  pin.addEventListener('click', (e) => { e.stopPropagation(); sb.send({ type: 'togglePinTab', id }); });
  close.addEventListener('click', (e) => { e.stopPropagation(); sb.send({ type: 'closeTab', id }); });
  row.addEventListener('contextmenu', (e) => { e.preventDefault(); sb.send({ type: 'tabMenu', id }); }); // Pin to Bar, Move Up/Down, Close Tab
  activatable(row);
  tabRows.set(id, row);
  return row;
}

function setIcon(row: HTMLElement, favicon: string | null): void {
  const src = isImageUrl(favicon) ? favicon : '';
  if (row.dataset['favicon'] === src) return;
  row.dataset['favicon'] = src;
  row.querySelector('.icon')!.replaceWith(faviconIcon(src));
}

function setPinButton(row: HTMLElement, tab: UiTab): void {
  const pin = row.querySelector<HTMLButtonElement>('.pn')!;
  pin.hidden = !tab.canPin;
  const state = tab.pinned ? 'on' : 'off';
  if (pin.dataset['state'] === state) return;
  pin.dataset['state'] = state;
  pin.classList.toggle('on', tab.pinned);
  pin.replaceChildren(icon('pin', tab.pinned));
  pin.title = tab.pinned ? 'Unpin from Bar' : 'Pin to Bar';
  pin.setAttribute('aria-label', pin.title);
}

function updateTabRow(row: HTMLElement, tab: UiTab, active: boolean): void {
  markCurrent(row, active);
  setIcon(row, tab.favicon);
  setPinButton(row, tab);
  const label = tab.title || tab.url || 'New Tab';
  const text = (tab.loading ? '⋯ ' : '') + label;
  const t = row.querySelector('.t')!;
  if (t.textContent !== text) t.textContent = text;
  if (row.title !== label) row.title = label;
}

function renderTabs(s: UiState): void {
  const order = s.tabs.map((t) => t.id).join(',');
  if (order !== tabOrder) tabDrag.cancel(); // its measurements are stale once a row comes, goes or moves
  tabOrder = order;
  const seen = new Set<number>();
  let prev: Element | null = null;
  for (const tab of s.tabs) {
    const row = tabRows.get(tab.id) ?? createTabRow(tab.id);
    updateTabRow(row, tab, tab.id === s.activeTabId);
    const expected: Element | null = prev ? prev.nextElementSibling : tabList.firstElementChild;
    if (expected !== row) tabList.insertBefore(row, expected);
    prev = row;
    seen.add(tab.id);
  }
  for (const [id, row] of tabRows) {
    if (!seen.has(id)) { row.remove(); tabRows.delete(id); }
  }
  if (s.activeTabId !== scrolledToTab) { // a tab switch, ⌘T or a profile change; not every push
    scrolledToTab = s.activeTabId;
    revealActiveTab(); // `current` is already `s`
  }
}

// Downloads at the bottom of the sidebar, only while the list has something (with tabs on top, the Downloads panel).
const downloadsSection = byId('downloads');
const downloadsList = setupDownloadsList({ sb, list: byId('dllist') });

sb.onState((s) => {
  const first = current === null;
  if (current !== null && current.activeProfile !== s.activeProfile) {
    bookmarks.onProfileChanged();
    history.onProfileChanged();
    passwords.onProfileChanged();
  }
  const wasTop = tabsOnTop();
  current = s;
  const top = tabsOnTop();
  if (top !== wasTop) tabDrag.cancel();
  // Tabs on top: the sidebar becomes the tab strip (ui.css); its lists live in the panel view instead, so fold them here.
  document.body.classList.toggle('top', top);
  document.body.classList.toggle('right', s.settings.tabsPosition === 'right');
  document.body.classList.toggle('collapsed', !s.sidebarVisible);
  document.body.classList.toggle('names', s.showNames);
  placeProfiles(s.settings.profilesAlign === 'right');
  const color = s.profiles.find((p) => p.dir === s.activeProfile)?.color;
  if (color) document.body.style.setProperty('--tint', readableTint(color)); // darkened if white text wouldn't read on it

  renderTabs(s);
  profileBar.render(s);
  pinBar.render(s);
  downloadsSection.hidden = s.downloads.length === 0;
  downloadsList.render(s.downloads);
  if (top) {
    for (const section of ['bookmarks', 'history', 'passwords'] as const) sections[section].handle.setOpen(false); // asks for nothing
    sectionsSettled = false; // back on the left, the saved open sections apply again
  } else if (!sectionsSettled) {
    sectionsSettled = true;
    for (const section of ['bookmarks', 'history', 'passwords'] as const) setSection(section, s.openSections.includes(section));
  }
  if (first) requestAnimationFrame(() => document.body.classList.add('ready'));
});
