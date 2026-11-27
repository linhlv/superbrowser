import test from 'node:test';
import assert from 'node:assert/strict';
import { fitThumbnail, offeredKeys, screensStatus, shareGroups, shareSite, sourceIdOfKey, sourceKey, tabIdOfKey, tabKey } from './share.ts';

const prof = (dir: string) => ({ dir, label: `L ${dir}`, color: '#336699' });
const tab = (dir: string, id: number, url: string, title = '') => ({ dir, id, url, title, favicon: null, thumbnail: null });

test('shareGroups: every profile with loaded tabs, in bar order, tabs in their order', () => {
  const groups = shareGroups([prof('B'), prof('A'), prof('C')], [
    tab('A', 1, 'https://docs.example.com/d/1', 'Plan'), tab('B', 2, 'https://mail.example.com/'), tab('A', 3, 'https://x.com/'),
  ]);
  assert.deepEqual(groups.map((g) => g.dir), ['B', 'A']);
  assert.deepEqual(groups[1]!.tabs.map((t) => t.key), ['tab:1', 'tab:3']);
  assert.deepEqual(groups[1]!.tabs[0], { key: 'tab:1', title: 'Plan', subtitle: 'docs.example.com', favicon: null, thumbnail: null });
  assert.equal(groups[0]!.label, 'L B');
});

test('shareGroups: an untitled tab shows its host, else its URL', () => {
  const [g] = shareGroups([prof('A')], [tab('A', 1, 'https://a.com/x'), tab('A', 2, 'superbrowser-pdf://t/f.pdf')]);
  assert.deepEqual(g!.tabs.map((t) => [t.title, t.subtitle]), [['a.com', 'a.com'], ['superbrowser-pdf://t/f.pdf', '']]);
});

test('shareGroups: tabs of profiles not listed (hidden) are left out', () => {
  assert.deepEqual(shareGroups([prof('A')], [tab('H', 1, 'https://a.com/')]), []);
});

test('keys round-trip; other keys give null', () => {
  assert.equal(tabIdOfKey(tabKey(42)), 42);
  assert.equal(sourceIdOfKey(sourceKey('window:12:0')), 'window:12:0');
  assert.equal(tabIdOfKey('src:screen:1:0'), null);
  assert.equal(tabIdOfKey('tab:0'), null);
  assert.equal(sourceIdOfKey('tab:1'), null);
  assert.equal(sourceIdOfKey('src:'), null);
});

test('offeredKeys: tabs plus screens and windows shown', () => {
  const groups = shareGroups([prof('A')], [tab('A', 7, 'https://a.com/')]);
  const more = [{ key: 'src:screen:1:0', title: 'Screen', subtitle: '', favicon: null, thumbnail: null }];
  assert.deepEqual([...offeredKeys(groups, more)], ['tab:7', 'src:screen:1:0']);
});

test('shareSite: host of a web origin, else the origin', () => {
  assert.equal(shareSite('https://meet.google.com'), 'meet.google.com');
  assert.equal(shareSite('null'), 'null');
  assert.equal(shareSite(''), 'This page');
});

test('fitThumbnail scales down to fit, never up', () => {
  assert.deepEqual(fitThumbnail({ width: 1600, height: 1000 }, { width: 320, height: 200 }), { width: 320, height: 200 });
  assert.deepEqual(fitThumbnail({ width: 1000, height: 1000 }, { width: 320, height: 200 }), { width: 200, height: 200 });
  assert.deepEqual(fitThumbnail({ width: 100, height: 50 }, { width: 320, height: 200 }), { width: 100, height: 50 });
  assert.deepEqual(fitThumbnail({ width: 0, height: 50 }, { width: 320, height: 200 }), { width: 0, height: 0 });
});

test('screensStatus: only granted Screen Recording lists; a failed listing with access is a failure', () => {
  assert.equal(screensStatus('granted', true), 'ok');
  assert.equal(screensStatus('granted', false), 'failed');
  // Electron says denied before macOS was ever asked: the listing is what asks, and still shows the note after.
  for (const access of ['denied', 'not-determined', 'restricted', 'unknown']) {
    assert.equal(screensStatus(access, true), 'denied', access);
    assert.equal(screensStatus(access, false), 'denied', access);
  }
});
