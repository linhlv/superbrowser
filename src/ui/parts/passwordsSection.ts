import type { SuperbrowserApi } from '../../preload/ui.ts';
import type { LibraryReply, LoginRow } from '../../shared/types.ts';
import { matchesAll, searchKey, splitWords } from '../../core/searchText.ts';
import { el } from './dom.ts';
import { icon } from './icons.ts';
import { blurWithin, emptyRow, escClearsSearch, host, row, setupRoving, type SectionHandle } from './libraryRows.ts';

type LoginsReply = Extract<LibraryReply, { kind: 'logins' }>;

/**
 * The sidebar's Passwords section: the shown profile's saved logins (site and username; a password never reaches this
 * page) and its "Never saved" sites. The list is fetched whole and filtered here, accent-insensitively. A folded
 * section asks for nothing; a reply counts only while open and if its seq is the latest request's.
 */
export function setupPasswordsSection(opts: { sb: SuperbrowserApi; root: HTMLElement }): SectionHandle {
  const { sb, root } = opts;
  const search = root.querySelector('.sec-search') as HTMLInputElement;
  const list = root.querySelector('.sec-list') as HTMLElement;
  const roving = setupRoving(list);
  let open = false;
  let seq = 0;
  let loaded: LoginsReply | null = null;

  const request = (): void => sb.send({ type: 'logins', seq: ++seq });

  function loginRow(l: LoginRow): HTMLElement {
    const where = host(l.origin) || l.origin;
    const r = row(el('span', 'icon ph'), where, l.username || 'No username');
    r.dataset['key'] = l.id;
    r.title = `${where}\n${l.username}`;
    const menu = (): void => sb.send({ type: 'loginMenu', id: l.id });
    r.addEventListener('contextmenu', (e) => { e.preventDefault(); menu(); });
    r.addEventListener('click', menu); // a click has nothing to open: it shows the same menu as a right-click
    r.addEventListener('keydown', (e) => {
      if (e.target !== r || e.isComposing) return;
      if (e.key === 'Delete') { e.preventDefault(); sb.send({ type: 'deleteLogin', id: l.id }); } // asks first; never Backspace
      else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); menu(); }
    });
    return r;
  }

  function neverRow(origin: string): HTMLElement {
    const r = el('div', 'pr');
    const remove = el('button', 'x');
    remove.append(icon('close'));
    remove.title = 'Remove from Never Saved';
    remove.setAttribute('aria-label', `Remove ${host(origin) || origin} from never saved`);
    remove.addEventListener('click', () => sb.send({ type: 'removeNever', origin }));
    const text = el('div', 'pt');
    text.append(el('span', 't', host(origin) || origin));
    r.append(text, remove);
    return r;
  }

  function render(): void {
    roving.update(() => {
      list.replaceChildren();
      if (!loaded) return;
      const words = splitWords(search.value);
      const hit = (...fields: string[]): boolean => matchesAll(searchKey(fields.join(' ')), words);
      const rows = loaded.rows.filter((l) => hit(host(l.origin) || l.origin, l.username));
      const never = loaded.never.filter((o) => hit(host(o) || o));
      if (rows.length === 0) list.append(emptyRow(words.length > 0 ? 'No matches' : 'No saved passwords'));
      for (const l of rows) list.append(loginRow(l));
      if (never.length > 0) {
        list.append(el('div', 'pday', 'Never saved'));
        for (const o of never) list.append(neverRow(o));
      }
    });
  }

  /** Drops what is on screen and invalidates every request in flight. */
  function reset(): void {
    seq++;
    loaded = null;
    list.replaceChildren();
  }

  search.addEventListener('input', () => { if (open) render(); });
  escClearsSearch(search, () => { if (open) render(); });

  return {
    setOpen(next) {
      if (next === open) return;
      open = next;
      if (open) { request(); return; }
      blurWithin(root);
      reset();
    },
    focusSearch() { if (open) { search.focus(); search.select(); } },
    onReply(r) {
      if (r.kind !== 'logins' || !open || r.seq !== seq) return;
      loaded = r;
      render();
    },
    onProfileChanged() {
      reset(); // rows belong to the old profile; the search text stays
      if (open) request();
    },
    onLibraryChanged() { if (open) request(); },
  };
}
