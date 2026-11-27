import test from 'node:test';
import assert from 'node:assert/strict';
import { addressUrl, nextPending, type AddressEvent, type Pending } from './addressUrl.ts';

const run = (events: AddressEvent[], from: Pending = null): Pending => events.reduce(nextPending, from);
const GOOGLE = 'https://www.google.com/';

test('a load the user started shows its URL until the page commits', () => {
  let p = run([{ type: 'load', url: 'https://example.com/' }]);
  assert.equal(addressUrl(GOOGLE, p), 'https://example.com/');
  p = run([{ type: 'committed' }, { type: 'stopped' }], p);
  assert.equal(p, null);
  assert.equal(addressUrl('https://example.com/', p), 'https://example.com/');
});

test('a load that ends without a page (stopped, aborted, a download) shows the old page again', () => {
  assert.equal(addressUrl(GOOGLE, run([{ type: 'load', url: 'https://files.test/a.zip' }, { type: 'stopped' }])), GOOGLE);
});

test('a load that failed keeps its URL, so it can be corrected, until the next load or commit', () => {
  const failed = run([{ type: 'load', url: 'https://typo.test/' }, { type: 'failed' }, { type: 'stopped' }]);
  assert.equal(addressUrl(GOOGLE, failed), 'https://typo.test/');
  assert.equal(addressUrl(GOOGLE, run([{ type: 'committed' }], failed)), GOOGLE);
  assert.equal(addressUrl(GOOGLE, run([{ type: 'load', url: 'https://ok.test/' }], failed)), 'https://ok.test/');
});

test('a second load replaces the first', () => {
  assert.equal(addressUrl(GOOGLE, run([{ type: 'load', url: 'https://a.test/' }, { type: 'load', url: 'https://b.test/' }])), 'https://b.test/');
});

test('nothing pending: the committed URL; events without a load change nothing', () => {
  assert.equal(addressUrl(GOOGLE, null), GOOGLE);
  assert.equal(run([{ type: 'stopped' }, { type: 'failed' }, { type: 'committed' }]), null);
});
