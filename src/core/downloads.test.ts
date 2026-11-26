import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadProgressText, formatBytes, downloadsOf, recordDownload, removeDownload, safeFilename, uniqueDownloadPath, MAX_DOWNLOADS,
  isPdfFile, allowAutoOpen, AUTO_OPEN_MAX, AUTO_OPEN_WINDOW_MS } from './downloads.ts';
import type { DownloadState } from '../shared/types.ts';

const DIR = '/Users/me/Downloads';
/** A fake file system holding the given names in DIR. */
const existing = (...names: string[]) => {
  const set = new Set(names.map((n) => `${DIR}/${n}`));
  return (p: string) => set.has(p);
};

test('uniqueDownloadPath: a free name is kept', () => {
  assert.equal(uniqueDownloadPath(DIR, 'a.pdf', existing()), `${DIR}/a.pdf`);
});

test('uniqueDownloadPath: taken names get (1), (2)… before the extension', () => {
  assert.equal(uniqueDownloadPath(DIR, 'a.pdf', existing('a.pdf')), `${DIR}/a (1).pdf`);
  assert.equal(uniqueDownloadPath(DIR, 'a.pdf', existing('a.pdf', 'a (1).pdf')), `${DIR}/a (2).pdf`);
});

test('uniqueDownloadPath: no extension → "a (1)"', () => {
  assert.equal(uniqueDownloadPath(DIR, 'a', existing('a')), `${DIR}/a (1)`);
});

test('uniqueDownloadPath: empty or unsafe names → "download"', () => {
  for (const name of ['', '   ', '.', '..', '/', '../', '...', '\u0000']) {
    assert.equal(uniqueDownloadPath(DIR, name, existing()), `${DIR}/download`, JSON.stringify(name));
  }
  assert.equal(uniqueDownloadPath(DIR, '..', existing('download')), `${DIR}/download (1)`);
});

test('uniqueDownloadPath: server-supplied paths land in the folder as a plain name', () => {
  assert.equal(uniqueDownloadPath(DIR, '../../evil.sh', existing()), `${DIR}/evil.sh`);
  assert.equal(uniqueDownloadPath(DIR, '/etc/x', existing()), `${DIR}/x`);
  assert.equal(uniqueDownloadPath(DIR, '..\\..\\win.bat', existing()), `${DIR}/win.bat`);
  assert.equal(uniqueDownloadPath(DIR, 'dir/', existing()), `${DIR}/dir`);
});

test('safeFilename: leading dots, control characters and colons go', () => {
  assert.equal(safeFilename('.bashrc'), 'bashrc');
  assert.equal(safeFilename('...hidden.txt'), 'hidden.txt');
  assert.equal(safeFilename('a\u0000b\nc.txt'), 'abc.txt');
  assert.equal(safeFilename('a:b.txt'), 'a_b.txt');
  assert.equal(safeFilename('  report final.pdf  '), 'report final.pdf');
});

test('safeFilename: very long names are cut, keeping the extension', () => {
  const name = safeFilename('x'.repeat(300) + '.pdf');
  assert.ok(name.length <= 200, String(name.length));
  assert.ok(name.endsWith('x.pdf'));
});

const d = (id: string, state: DownloadState['state'] = 'progressing', dir = 'P1'): DownloadState =>
  ({ id, dir, filename: `${id}.bin`, path: `${DIR}/${id}.bin`, state, received: 0, total: 10, pdf: false });

test('recordDownload: appends new, replaces known in place, never mutates', () => {
  const l0: DownloadState[] = [];
  const l1 = recordDownload(l0, d('a'));
  const l2 = recordDownload(l1, d('b'));
  const l3 = recordDownload(l2, { ...d('a', 'completed'), received: 10 });
  assert.deepEqual(l3.map((x) => x.id), ['a', 'b']);
  assert.equal(l3[0]!.state, 'completed');
  assert.equal(l2[0]!.state, 'progressing');
  assert.deepEqual(l0, []);
});

test('recordDownload: keeps the newest MAX_DOWNLOADS (20) of each profile', () => {
  assert.equal(MAX_DOWNLOADS, 20);
  let list: DownloadState[] = [];
  for (let i = 0; i < 25; i++) list = recordDownload(list, d(`d${i}`));
  assert.equal(list.length, 20);
  assert.equal(list[0]!.id, 'd5');
  assert.equal(list.at(-1)!.id, 'd24');
});

test('recordDownload: one profile\'s downloads never push out another\'s', () => {
  let list: DownloadState[] = [d('other', 'completed', 'P2')];
  for (let i = 0; i < 25; i++) list = recordDownload(list, d(`d${i}`));
  assert.deepEqual(downloadsOf(list, 'P2').map((x) => x.id), ['other']);
  assert.equal(downloadsOf(list, 'P1').length, 20);
});

test('downloadsOf: only the given profile\'s downloads, in order', () => {
  const list = [d('a', 'completed', 'P1'), d('b', 'completed', 'P2'), d('c', 'progressing', 'P1')];
  assert.deepEqual(downloadsOf(list, 'P1').map((x) => x.id), ['a', 'c']);
  assert.deepEqual(downloadsOf(list, 'P2').map((x) => x.id), ['b']);
  assert.deepEqual(downloadsOf(list, ''), []);
});

test('removeDownload: drops a finished download, keeps a running one, never mutates', () => {
  const list = [d('a', 'completed'), d('b', 'progressing'), d('c', 'cancelled'), d('e', 'interrupted')];
  assert.deepEqual(removeDownload(list, 'a').map((x) => x.id), ['b', 'c', 'e']);
  assert.deepEqual(removeDownload(list, 'c').map((x) => x.id), ['a', 'b', 'e']);
  assert.deepEqual(removeDownload(list, 'e').map((x) => x.id), ['a', 'b', 'c']);
  assert.equal(removeDownload(list, 'b'), list, 'still downloading: kept');
  assert.equal(removeDownload(list, 'nope'), list, 'unknown id: unchanged');
  assert.equal(list.length, 4);
});

test('formatBytes: B, KB, MB, GB with one decimal from KB up', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(999), '999 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(12.3 * 1024 * 1024), '12.3 MB');
  assert.equal(formatBytes(40 * 1024 * 1024), '40 MB'); // a trailing .0 is dropped
  assert.equal(formatBytes(2.25 * 1024 ** 3), '2.3 GB');
});
test('formatBytes: a value that rounds up to 1024 moves to the next unit', () => {
  assert.equal(formatBytes(1048575), '1 MB');
  assert.equal(formatBytes(1073741000), '1 GB');
  assert.equal(formatBytes(1023.6), '1 KB');
  assert.equal(formatBytes(1024 ** 4), '1024 GB'); // GB is the largest unit
});
test('downloadProgressText: "x of y", or just x when the size is unknown', () => {
  assert.equal(downloadProgressText(12.3 * 1024 * 1024, 40 * 1024 * 1024), '12.3 MB of 40 MB');
  assert.equal(downloadProgressText(1536, 0), '1.5 KB');
});

const bytes = (s: string) => new TextEncoder().encode(s);

test('isPdfFile: a .pdf name (any case) whose first 1024 bytes hold %PDF-', () => {
  assert.equal(isPdfFile('a.pdf', bytes('%PDF-1.7\n...')), true);
  assert.equal(isPdfFile('Invoice (1).PDF', bytes('%PDF-1.4')), true);
  assert.equal(isPdfFile('a.pdf', bytes('\r\n junk before the header %PDF-1.4')), true); // readers allow leading bytes
  assert.equal(isPdfFile('a.pdf', bytes('<html><script>alert(1)</script>')), false);
  assert.equal(isPdfFile('a.pdf', bytes('')), false);
  assert.equal(isPdfFile('a.pdf', bytes(' '.repeat(1024) + '%PDF-1.4')), false);
  assert.equal(isPdfFile('a.html', bytes('%PDF-1.4')), false);
  assert.equal(isPdfFile('a.pdf.exe', bytes('%PDF-1.4')), false);
  assert.equal(isPdfFile('pdf', bytes('%PDF-1.4')), false);
});

test('allowAutoOpen: at most AUTO_OPEN_MAX in AUTO_OPEN_WINDOW_MS, older opens forgotten', () => {
  let recent: number[] = [];
  for (let i = 0; i < AUTO_OPEN_MAX; i++) {
    const next = allowAutoOpen(recent, 1000 + i);
    assert.ok(next, `open ${i + 1}`);
    recent = next;
  }
  assert.equal(allowAutoOpen(recent, 1000 + AUTO_OPEN_MAX), null);
  const later = allowAutoOpen(recent, 1000 + AUTO_OPEN_WINDOW_MS);
  assert.ok(later);
  assert.ok(later.length <= AUTO_OPEN_MAX);
  assert.equal(later.at(-1), 1000 + AUTO_OPEN_WINDOW_MS);
  assert.deepEqual(allowAutoOpen([], 5), [5]);
});
