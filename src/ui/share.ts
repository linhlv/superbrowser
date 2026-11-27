import type { SuperbrowserApi } from '../preload/ui.ts';
import { el, faviconIcon } from './parts/dom.ts';
import type { ShareItem, ShareOffer, ShareScreens } from '../shared/types.ts';

declare global {
  interface Window { superbrowser: SuperbrowserApi }
}

/**
 * The screen-share picker sheet. Tabs first: every visible profile's open tabs, grouped by profile. "Screens and
 * Windows" lists those on demand (the first time, macOS asks for Screen Recording). One tile is chosen at a time;
 * Share (or Return, or a double-click) sends it, Cancel (or Esc) refuses the request. Page titles are set as text only.
 */
const sb = window.superbrowser;
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const tabsPane = byId('tabs-pane');
const screensPane = byId('screens-pane');
const shareBtn = byId<HTMLButtonElement>('share');
const audioOpt = byId('audio-opt');
const audio = byId<HTMLInputElement>('audio');
const kindTabs = byId<HTMLButtonElement>('kind-tabs');
const kindScreens = byId<HTMLButtonElement>('kind-screens');

let offer: ShareOffer | null = null;
let chosen: string | null = null;
let screensAsked = false;

function tile(item: ShareItem): HTMLButtonElement {
  const b = el('button', 'tile');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-checked', 'false');
  b.dataset['key'] = item.key;
  b.title = item.subtitle ? `${item.title}\n${item.subtitle}` : item.title;
  // A tab that isn't on screen gives no picture: its icon stands in.
  let thumb: HTMLElement;
  if (item.thumbnail) {
    const img = el('img', 'thumb');
    img.alt = '';
    img.src = item.thumbnail;
    thumb = img;
  } else {
    thumb = el('div', 'thumb blank');
    if (item.key.startsWith('tab:')) thumb.append(faviconIcon(item.favicon));
  }
  const cap = el('div', 'cap');
  const text = el('div', 'cap-t');
  text.append(el('b', '', item.title));
  if (item.subtitle) text.append(el('small', '', item.subtitle));
  if (item.key.startsWith('tab:')) cap.append(faviconIcon(item.favicon));
  cap.append(text);
  b.append(thumb, cap);
  b.addEventListener('click', () => choose(item.key));
  b.addEventListener('dblclick', () => { choose(item.key); share(); });
  return b;
}

function choose(key: string | null): void {
  chosen = key;
  for (const t of Array.from(document.querySelectorAll<HTMLElement>('.tile'))) t.setAttribute('aria-checked', String(t.dataset['key'] === key));
  shareBtn.disabled = key === null;
  audioOpt.hidden = !(offer?.audio && key?.startsWith('tab:'));
}

function share(): void {
  if (chosen !== null) sb.send({ type: 'sharePick', key: chosen, audio: audio.checked });
}

function showKind(screens: boolean): void {
  kindTabs.setAttribute('aria-selected', String(!screens));
  kindScreens.setAttribute('aria-selected', String(screens));
  tabsPane.hidden = screens;
  screensPane.hidden = !screens;
  choose(null);
  if (screens && !screensAsked) {
    screensAsked = true;
    sb.send({ type: 'shareScreens' });
  }
}

function grid(items: ShareItem[]): HTMLElement {
  const g = el('div', 'grid');
  g.setAttribute('role', 'radiogroup');
  g.append(...items.map(tile));
  return g;
}

sb.onShareOffer((o) => {
  offer = o;
  byId('title').textContent = `Choose what to share with ${o.site}`;
  tabsPane.replaceChildren();
  if (o.groups.length === 0) tabsPane.append(el('div', 'note', 'No open tabs to share.'));
  for (const g of o.groups) {
    const h = el('div', 'group-h');
    const dot = el('span', 'dot');
    dot.style.background = g.color; // a CSSOM property, which our CSP allows (no inline style attribute)
    h.append(dot, el('span', '', g.label));
    tabsPane.append(h, grid(g.tabs));
  }
  tabsPane.querySelector<HTMLElement>('.tile')?.focus();
});

sb.onShareScreens((r: ShareScreens) => {
  screensPane.replaceChildren();
  if (r.status !== 'ok') {
    const note = el('div', 'note', r.status === 'denied'
      ? 'Superbrowser needs permission to record your screen. Turn it on in System Settings › Privacy & Security › Screen & System Audio Recording (if it isn\'t listed, click + and add Superbrowser from Applications), then quit and reopen Superbrowser.'
      : 'Screens and windows could not be listed.');
    screensPane.append(note);
    if (r.status === 'denied') {
      const b = el('button', '', 'Open Privacy Settings');
      b.type = 'button';
      b.id = 'privacy';
      b.addEventListener('click', () => sb.send({ type: 'shareOpenPrivacy' }));
      screensPane.append(b);
    }
    return;
  }
  if (r.screens.length > 0) screensPane.append(el('div', 'group-h', 'Screens'), grid(r.screens));
  if (r.windows.length > 0) screensPane.append(el('div', 'group-h', 'Windows'), grid(r.windows));
  if (r.screens.length + r.windows.length === 0) screensPane.append(el('div', 'note', 'No screens or windows to share.'));
});

kindTabs.addEventListener('click', () => showKind(false));
kindScreens.addEventListener('click', () => showKind(true));
shareBtn.addEventListener('click', share);
byId('cancel').addEventListener('click', () => sb.send({ type: 'shareCancel' }));
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Escape') { e.preventDefault(); sb.send({ type: 'shareCancel' }); }
  else if (e.key === 'Enter') {
    // Return on a tile shares it; elsewhere (not on another button) it shares the chosen one.
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (t?.classList.contains('tile')) choose(t.dataset['key'] ?? null);
    else if (t instanceof HTMLButtonElement) return;
    e.preventDefault();
    share();
  }
});
