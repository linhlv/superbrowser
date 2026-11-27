import type { SuperbrowserApi } from '../../preload/ui.ts';
import { downloadProgressText } from '../../core/downloadText.ts';
import type { DownloadState } from '../../shared/types.ts';
import { el } from './dom.ts';
import { icon } from './icons.ts';

/**
 * The shown profile's downloads, newest first, in `list` (the sidebar's Downloads, or the Downloads panel with tabs on
 * top). Rows are kept by id and updated in place. Clicking a finished PDF's row (or Return on it) opens it in a tab;
 * clicking any other row does nothing. The folder button (or ⌘Return, or Return on a row that isn't a PDF) shows the
 * file in Finder; a finished one's × (or Delete on the focused row) takes it off the list and leaves the file where it is.
 */
export function setupDownloadsList(opts: { sb: SuperbrowserApi; list: HTMLElement }): { render(downloads: DownloadState[]): void } {
  const { sb, list } = opts;
  const rows = new Map<string, HTMLElement>();

  function createRow(id: string): HTMLElement {
    const row = el('div', 'dl');
    const remove = el('button', 'x');
    remove.append(icon('close'));
    remove.title = 'Remove from List';
    remove.setAttribute('aria-label', 'Remove from list');
    remove.tabIndex = -1; // one Tab stop per row: Delete on the focused row does the same
    const reveal = el('button', 'rv');
    reveal.append(icon('folder'));
    reveal.title = 'Show in Finder';
    reveal.setAttribute('aria-label', 'Show in Finder');
    reveal.tabIndex = -1; // one Tab stop per row: Return on the focused row does the same
    const head = el('div', 'h');
    head.append(el('div', 'f'), reveal, remove);
    row.append(head, el('progress', ''), el('div', 's'));
    row.tabIndex = 0;
    reveal.addEventListener('click', (e) => { e.stopPropagation(); sb.send({ type: 'revealDownload', id }); });
    remove.addEventListener('click', (e) => { e.stopPropagation(); sb.send({ type: 'removeDownload', id }); });
    row.addEventListener('click', () => { if (row.classList.contains('openable')) sb.send({ type: 'openDownload', id }); });
    row.addEventListener('keydown', (e) => {
      if (e.target === row && e.key === 'Enter' && !e.isComposing && !e.repeat) {
        e.preventDefault();
        sb.send({ type: row.classList.contains('openable') && !e.metaKey ? 'openDownload' : 'revealDownload', id });
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !remove.hidden) { e.preventDefault(); sb.send({ type: 'removeDownload', id }); }
    });
    rows.set(id, row);
    return row;
  }

  const status = (d: DownloadState): string =>
    d.state === 'cancelled' ? 'Cancelled' : d.state === 'interrupted' ? 'Failed' : '';

  function updateRow(row: HTMLElement, d: DownloadState): void {
    const name = row.querySelector('.f')!;
    if (name.textContent !== d.filename) name.textContent = d.filename;
    row.title = d.filename;
    row.classList.toggle('running', d.state === 'progressing');
    row.classList.toggle('openable', d.pdf);
    const bar = row.querySelector('progress')!;
    bar.hidden = d.state !== 'progressing';
    row.querySelector<HTMLElement>('.x')!.hidden = d.state === 'progressing'; // a running download is cancelled from the page, not here
    if (d.total > 0) { bar.max = d.total; bar.value = d.received; } else bar.removeAttribute('value'); // size unknown: indeterminate
    row.querySelector('.s')!.textContent = d.state === 'progressing' ? downloadProgressText(d.received, d.total) : status(d);
  }

  function render(downloads: DownloadState[]): void {
    const newestFirst = [...downloads].reverse();
    const seen = new Set<string>();
    let prev: Element | null = null;
    for (const d of newestFirst) {
      const row = rows.get(d.id) ?? createRow(d.id);
      updateRow(row, d);
      const expected: Element | null = prev ? prev.nextElementSibling : list.firstElementChild;
      if (expected !== row) list.insertBefore(row, expected);
      prev = row;
      seen.add(d.id);
    }
    for (const [id, row] of rows) {
      if (!seen.has(id)) { row.remove(); rows.delete(id); }
    }
  }

  return { render };
}
