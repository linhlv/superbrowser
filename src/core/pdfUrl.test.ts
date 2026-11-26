import test from 'node:test';
import assert from 'node:assert/strict';
import { PDF_SCHEME, pdfUrl, pdfFileOf } from './pdfUrl.ts';

const KEY = new Uint8Array(32).fill(7);
const OTHER = new Uint8Array(32).fill(8);

test('pdfUrl: the scheme, a 32-hex token and the encoded file name', () => {
  const url = pdfUrl(KEY, 'Default', 'Invoice (1).pdf');
  assert.match(url, /^superbrowser-pdf:\/\/[0-9a-f]{32}\/Invoice%20\(1\)\.pdf$/);
  assert.equal(url.split(':')[0], PDF_SCHEME);
  assert.equal(pdfUrl(KEY, 'Default', 'Invoice (1).pdf'), url, 'stable across runs (tab restore)');
});

test('pdfFileOf: gives back the file name only for its own key and profile', () => {
  const url = pdfUrl(KEY, 'Default', 'Invoice (1).pdf');
  assert.equal(pdfFileOf(KEY, 'Default', url), 'Invoice (1).pdf');
  assert.equal(pdfFileOf(OTHER, 'Default', url), null, 'another key');
  assert.equal(pdfFileOf(KEY, 'Profile 3', url), null, 'another profile');
});

test('pdfFileOf: a link inside the PDF (another name under the same token) is refused', () => {
  const token = pdfUrl(KEY, 'Default', 'doc.pdf').split('/')[2];
  assert.equal(pdfFileOf(KEY, 'Default', `superbrowser-pdf://${token}/x7f3.html`), null);
  assert.equal(pdfFileOf(KEY, 'Default', `superbrowser-pdf://${token}/doc.pdf?x=1`), 'doc.pdf', 'query and hash ignored');
});

test('pdfFileOf: anything malformed is refused', () => {
  for (const url of [
    'file:///Users/me/Downloads/doc.pdf', 'https://a.test/doc.pdf', 'superbrowser-pdf://', 'superbrowser-pdf://abc/doc.pdf',
    'superbrowser-pdf:doc.pdf', 'superbrowser-pdf://' + '0'.repeat(32) + '/doc.pdf', 'superbrowser-pdf://' + '0'.repeat(32) + '/%E0%A4%A',
  ]) assert.equal(pdfFileOf(KEY, 'Default', url), null, url);
});

test('pdfUrl and pdfFileOf: names that could leave the downloads folder never round-trip', () => {
  for (const name of ['../secret.pdf', 'a/b.pdf', 'a\\b.pdf', '..', '.', '', 'a\u0000.pdf']) {
    assert.throws(() => pdfUrl(KEY, 'Default', name), name);
  }
});
