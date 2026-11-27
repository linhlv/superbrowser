import type { SuperbrowserApi } from '../preload/ui.ts';
import { setupBookmarksSection } from './parts/bookmarksSection.ts';
import { setupDownloadsList } from './parts/downloadsList.ts';
import { setupHistorySection } from './parts/historySection.ts';
import { setupPasswordsSection } from './parts/passwordsSection.ts';
import { readableTint } from '../core/colors.ts';
import type { TopPanel, UiState } from '../shared/types.ts';

declare global {
  interface Window { superbrowser: SuperbrowserApi }
}

/**
 * The panel view (tabs on top): the same Bookmarks, History and Passwords lists as the sidebar's sections, and the
 * Downloads list, one at a time, dropped down over the page from its toolbar button. Only the shown list asks the
 * library for anything. Esc (in an empty search) closes it; main also closes it when a row opens a page or the
 * keyboard leaves it.
 */
const sb = window.superbrowser;
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const bookmarks = setupBookmarksSection({ sb, root: byId('sec-bookmarks') });
const history = setupHistorySection({ sb, root: byId('sec-history') });
const passwords = setupPasswordsSection({ sb, root: byId('sec-passwords') });
const sections = {
  bookmarks: { root: byId('sec-bookmarks'), handle: bookmarks },
  history: { root: byId('sec-history'), handle: history },
  passwords: { root: byId('sec-passwords'), handle: passwords },
};
const downloadsRoot = byId('pn-downloads');
const downloads = setupDownloadsList({ sb, list: byId('dllist') });

let current: UiState | null = null;
let shown: TopPanel | null = null;

/** Sections fill the panel (main caps it to the page); Downloads asks for its content's height. */
const SECTION_H = 560;
let sentHeight = -1;
function reportHeight(): void {
  const height = shown === null ? 0 : shown === 'downloads' ? Math.ceil(byId('card').scrollHeight) : SECTION_H;
  if (height === sentHeight) return;
  sentHeight = height;
  sb.send({ type: 'panelHeight', height });
}
new ResizeObserver(reportHeight).observe(byId('dllist'));

function show(panel: TopPanel | null): void {
  shown = panel;
  for (const [name, { root, handle }] of Object.entries(sections)) {
    const on = name === panel;
    root.hidden = !on;
    handle.setOpen(on);
  }
  downloadsRoot.hidden = panel !== 'downloads';
  reportHeight();
}

sb.onTopPanel((req) => {
  show(req?.panel ?? null);
  if (req === null) return;
  if (req.panel === 'downloads') {
    downloadsRoot.querySelector<HTMLElement>('.dl')?.focus();
    return;
  }
  sections[req.panel].handle.focusSearch();
  if (req.panel === 'bookmarks' && req.highlight !== null) bookmarks.reveal(req.highlight);
});
sb.onLibrary((r) => {
  if (r.kind !== 'suggestions') { bookmarks.onReply(r); history.onReply(r); passwords.onReply(r); }
});
sb.onLibraryChanged(() => { bookmarks.onLibraryChanged(); history.onLibraryChanged(); passwords.onLibraryChanged(); });
sb.onHistoryRecorded(() => history.onHistoryRecorded());
sb.onStartRename((id) => bookmarks.startRename(id));

// Esc closes the panel, except where it has a job of its own: a search with text clears it first, an inline rename
// cancels. Seen before those handlers (capture), while the search still holds its text.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.isComposing || shown === null) return;
  const t = e.target;
  if (t instanceof HTMLInputElement && (t.classList.contains('bm-edit') || (t.classList.contains('sec-search') && t.value !== ''))) return;
  e.preventDefault();
  sb.send({ type: 'closePanel' });
}, true);

sb.onState((s) => {
  if (current !== null && current.activeProfile !== s.activeProfile) {
    bookmarks.onProfileChanged();
    history.onProfileChanged();
    passwords.onProfileChanged();
  }
  current = s;
  const color = s.profiles.find((p) => p.dir === s.activeProfile)?.color;
  if (color) document.body.style.setProperty('--tint', readableTint(color));
  downloads.render(s.downloads);
  byId('dlempty').hidden = s.downloads.length > 0;
  if (shown === 'downloads') reportHeight();
});
