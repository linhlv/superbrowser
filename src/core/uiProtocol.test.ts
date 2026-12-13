import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptsCommand, barProfiles, barPins, parseUiCommand, type UiSource } from './uiProtocol.ts';
import type { UiCommand } from '../shared/types.ts';

const p = (dir: string) => ({ dir, name: `Name ${dir}`, color: '#123456' });

test('barProfiles: shortcuts 1–9 in bar order, null after the ninth', () => {
  const bar = barProfiles(Array.from({ length: 11 }, (_, i) => p(`P${i}`)), { P0: 'ACME' });
  assert.deepEqual(bar.map((x) => x.shortcut), [1, 2, 3, 4, 5, 6, 7, 8, 9, null, null]);
  assert.deepEqual(bar[0], { dir: 'P0', name: 'ACME', color: '#123456', shortcut: 1, initials: 'AC', chromeName: 'Name P0' });
});

test('barProfiles: empty list stays empty', () => {
  assert.deepEqual(barProfiles([], {}), []);
});

const pin = (dir: string, host: string) => ({ dir, url: `https://${host}/`, title: host, favicon: null });

test('barPins: hides pins of profiles not visible and numbers the rest', () => {
  const out = barPins([pin('A', 'a.com'), pin('H', 'h.com'), pin('B', 'b.com')], [p('A'), p('B')], {}, { dir: 'A', url: 'about:blank' });
  assert.deepEqual(out.map((x) => x.key), ['A|a.com', 'B|b.com']);
  assert.deepEqual(out.map((x) => x.shortcut), [1, 2]);
  const many = Array.from({ length: 10 }, (_, i) => pin('A', `h${i}.com`));
  assert.equal(barPins(many, [p('A')], {}, { dir: 'A', url: '' })[9]!.shortcut, null);
});

test('barPins: active only for the shown profile on the same host', () => {
  const pins = [pin('A', 'a.com'), pin('B', 'b.com')];
  const vis = [p('A'), p('B')];
  assert.deepEqual(barPins(pins, vis, {}, { dir: 'A', url: 'https://a.com/deep' }).map((x) => x.active), [true, false]);
  assert.deepEqual(barPins(pins, vis, {}, { dir: 'B', url: 'https://a.com/' }).map((x) => x.active), [false, false]);
});

const known = new Set(['Default', 'Profile 3']);

test('parseUiCommand: accepts every well-formed command and keeps only its fields', () => {
  const cases: unknown[] = [
    { type: 'selectProfile', dir: 'Default' },
    { type: 'profileMenu', dir: 'Profile 3' },
    { type: 'addProfileMenu' },
    { type: 'reorderProfile', dir: 'Default', before: 'Profile 3' },
    { type: 'reorderProfile', dir: 'Profile 3', before: null },
    { type: 'selectTab', id: 4 },
    { type: 'closeTab', id: 1 },
    { type: 'newTab' },
    { type: 'navigate', input: 'example.com' },
    { type: 'back' },
    { type: 'forward' },
    { type: 'reload' },
    { type: 'toggleSidebar' },
    { type: 'revealDownload', id: 'd1' },
    { type: 'removeDownload', id: 'd1' },
    { type: 'openDownload', id: 'd1' },
    { type: 'find', text: 'needle', forward: true },
    { type: 'find', text: '', forward: false },
    { type: 'findClose' },
    { type: 'suggest', seq: 0, text: 'jira' },
    { type: 'historyPage', seq: 3, query: '', before: null },
    { type: 'historyPage', seq: 4, query: 'ho so', before: 1762272000000 },
    { type: 'bookmarks', seq: 7 },
    { type: 'openUrl', url: 'https://a.com/x', newTab: true },
    { type: 'historyMenu', url: 'https://a.com/x' },
    { type: 'bookmarkMenu', id: 5 },
    { type: 'renameBookmark', id: 5, title: 'Sprint board' },
    { type: 'selectPin', key: 'Default|a.com' },
    { type: 'pinMenu', key: 'Default|a.com' },
    { type: 'tabMenu', id: 3 },
    { type: 'reorderTab', id: 3, before: 1 },
    { type: 'reorderTab', id: 3, before: null },
    { type: 'reorderPin', key: 'Default|a.com', before: 'Default|b.com' },
    { type: 'reorderPin', key: 'Default|a.com', before: null },
    { type: 'togglePinTab', id: 3 },
    { type: 'toggleBookmark' },
    { type: 'setDisplayName', dir: 'Default', name: 'ACME' },
    { type: 'setSectionOpen', section: 'history', open: true },
    { type: 'setSectionOpen', section: 'bookmarks', open: false },
    { type: 'toolbarHeight', height: 44 },
    { type: 'toolbarHeight', height: 412 },
    { type: 'toolbarClickThrough', x: 40, y: 70 },
    { type: 'togglePanel', panel: 'downloads' },
    { type: 'togglePanel', panel: 'history' },
    { type: 'closePanel' },
    { type: 'panelHeight', height: 560 },
    { type: 'setTabsPosition', position: 'top' },
    { type: 'setTabsPosition', position: 'right' },
    { type: 'setSharePicker', picker: 'system' },
    { type: 'setProfilesAlign', align: 'right' },
    { type: 'setProfilesAlign', align: 'left' },
    { type: 'shareScreens' },
    { type: 'sharePick', key: 'tab:12', audio: true },
    { type: 'sharePick', key: 'src:screen:1:0', audio: false },
    { type: 'sharePick', key: 'src:window:4242:0', audio: false },
    { type: 'shareCancel' },
    { type: 'shareOpenPrivacy' },
    { type: 'errorProceed', seq: 3 },
    { type: 'errorBack', seq: 0 },
  ];
  for (const c of cases) assert.deepEqual(parseUiCommand(c, known), c);
  assert.deepEqual(parseUiCommand({ type: 'back', extra: 'x' }, known), { type: 'back' });
  assert.deepEqual(parseUiCommand({ type: 'selectTab', id: 2, dir: 'Default' }, known), { type: 'selectTab', id: 2 });
});

test('parseUiCommand: rejects unknown types and non-objects', () => {
  for (const raw of [null, undefined, 'back', 42, [], {}, { type: 'quit' }, { type: 'toString' }, { type: 7 }]) {
    assert.equal(parseUiCommand(raw, known), null, JSON.stringify(raw));
  }
});

test('parseUiCommand: profile commands need a known profile dir', () => {
  assert.equal(parseUiCommand({ type: 'selectProfile', dir: 'Profile 9' }, known), null);
  assert.equal(parseUiCommand({ type: 'selectProfile' }, known), null);
  assert.equal(parseUiCommand({ type: 'profileMenu', dir: 3 }, known), null);
  assert.equal(parseUiCommand({ type: 'selectProfile', dir: '__proto__' }, known), null);
});

test('parseUiCommand: tab ids must be integers', () => {
  for (const id of ['1', 1.5, NaN, Infinity, null, undefined]) {
    assert.equal(parseUiCommand({ type: 'selectTab', id }, known), null, String(id));
    assert.equal(parseUiCommand({ type: 'closeTab', id }, known), null, String(id));
  }
});

test('parseUiCommand: string payloads must be strings', () => {
  assert.equal(parseUiCommand({ type: 'navigate', input: 5 }, known), null);
  assert.equal(parseUiCommand({ type: 'navigate' }, known), null);
  assert.equal(parseUiCommand({ type: 'revealDownload', id: 5 }, known), null);
});

test('parseUiCommand: find needs a string text and a boolean direction', () => {
  assert.equal(parseUiCommand({ type: 'find', text: 5, forward: true }, known), null);
  assert.equal(parseUiCommand({ type: 'find', forward: true }, known), null);
  assert.equal(parseUiCommand({ type: 'find', text: 'x' }, known), null);
  assert.equal(parseUiCommand({ type: 'find', text: 'x', forward: 'yes' }, known), null);
});

test('parseUiCommand: revealDownload, removeDownload and openDownload need a non-empty string id', () => {
  for (const type of ['revealDownload', 'removeDownload', 'openDownload']) {
    assert.equal(parseUiCommand({ type, id: '' }, known), null, type);
    assert.equal(parseUiCommand({ type }, known), null, type);
    assert.equal(parseUiCommand({ type, id: 5 }, known), null, type);
  }
});

test('parseUiCommand: rejects bad library commands', () => {
  const bad: unknown[] = [
    { type: 'suggest', seq: -1, text: 'x' }, { type: 'suggest', seq: 1.5, text: 'x' }, { type: 'suggest', seq: 1, text: 'x'.repeat(2049) },
    { type: 'historyPage', seq: 1, query: 'x', before: 'yesterday' }, { type: 'historyPage', seq: 1, query: 'x', before: Infinity },
    { type: 'bookmarks' },
    { type: 'openUrl', url: 'javascript:alert(1)', newTab: false }, { type: 'openUrl', url: 'https://a.com' },
    { type: 'historyMenu', url: 'file:///etc/passwd' },
    { type: 'bookmarkMenu', id: 0 }, { type: 'bookmarkMenu', id: '5' },
    { type: 'renameBookmark', id: 5, title: 'x'.repeat(1025) }, { type: 'renameBookmark', id: 5 },
  ];
  for (const c of bad) assert.equal(parseUiCommand(c, known), null, JSON.stringify(c).slice(0, 80));
});

test('parseUiCommand: rejects bad reorderProfile', () => {
  for (const c of [
    { type: 'reorderProfile', dir: 'Default' },                       // before missing
    { type: 'reorderProfile', dir: 'Default', before: 'Profile 9' },  // unknown before
    { type: 'reorderProfile', dir: 'Profile 9', before: null },       // unknown dir
    { type: 'reorderProfile', dir: 'Default', before: 3 },
  ]) assert.equal(parseUiCommand(c, known), null, JSON.stringify(c));
});

test('parseUiCommand: password commands', () => {
  for (const c of [
    { type: 'logins', seq: 2 }, { type: 'loginMenu', id: 'abc' }, { type: 'deleteLogin', id: 'abc' },
    { type: 'removeNever', origin: 'https://a.test' }, { type: 'setSectionOpen', section: 'passwords', open: true },
  ]) assert.deepEqual(parseUiCommand(c, known), c, JSON.stringify(c));
  for (const c of [
    { type: 'logins', seq: -1 }, { type: 'loginMenu', id: '' }, { type: 'loginMenu', id: 5 }, { type: 'deleteLogin', id: 'x'.repeat(65) },
    { type: 'removeNever', origin: 'https://a.test/path' }, { type: 'removeNever', origin: 'ftp://a.test' },
    { type: 'removeNever', origin: 'https://' + 'a'.repeat(3000) + '.test' }, { type: 'removeNever' },
  ]) assert.equal(parseUiCommand(c, known), null, JSON.stringify(c));
});

test('parseUiCommand: rejects bad setSectionOpen', () => {
  for (const c of [
    { type: 'setSectionOpen', section: 'downloads', open: true },
    { type: 'setSectionOpen', section: 'history', open: 'yes' },
    { type: 'setSectionOpen', section: 'history' },
  ]) assert.equal(parseUiCommand(c, known), null, JSON.stringify(c));
});

test('parseUiCommand: rejects bad pin and display-name commands', () => {
  for (const c of [
    { type: 'selectPin', key: '' }, { type: 'selectPin', key: 5 }, { type: 'selectPin' }, { type: 'pinMenu', key: 'x'.repeat(2049) },
    { type: 'tabMenu', id: '3' }, { type: 'togglePinTab', id: '3' }, { type: 'togglePinTab' },
    { type: 'setDisplayName', dir: 'Profile 9', name: 'x' }, { type: 'setDisplayName', dir: 'Default', name: 'x'.repeat(201) },
  ]) assert.equal(parseUiCommand(c, known), null, JSON.stringify(c));
});

test('parseUiCommand: toolbarHeight needs a whole number of pixels within 0–4000', () => {
  for (const height of [-1, 4001, 1.5, NaN, '300', null, undefined]) {
    assert.equal(parseUiCommand({ type: 'toolbarHeight', height }, known), null, String(height));
  }
});

test('parseUiCommand: toolbarClickThrough needs whole-pixel coordinates within 0–10000', () => {
  for (const [x, y] of [[-1, 5], [5, -1], [10001, 5], [1.5, 5], ['5', 5], [5, null]]) {
    assert.equal(parseUiCommand({ type: 'toolbarClickThrough', x, y }, known), null, `${x},${y}`);
  }
});

test('parseUiCommand: rejects bad reorderTab and reorderPin', () => {
  for (const raw of [
    { type: 'reorderTab', id: 3 },                     // before missing
    { type: 'reorderTab', id: 1.5, before: null },
    { type: 'reorderTab', id: 3, before: '1' },
    { type: 'reorderTab', id: 3, before: 2.5 },
    { type: 'reorderPin', key: 'Default|a.com' },      // before missing
    { type: 'reorderPin', key: '', before: null },
    { type: 'reorderPin', key: 'Default|a.com', before: '' },
    { type: 'reorderPin', key: 'Default|a.com', before: 3 },
    { type: 'reorderPin', key: 'x'.repeat(2049), before: null },
  ]) assert.equal(parseUiCommand(raw, known), null, JSON.stringify(raw));
});

test('parseUiCommand: settings and panels need known values', () => {
  assert.equal(parseUiCommand({ type: 'setTabsPosition', position: 'bottom' }, known), null);
  assert.equal(parseUiCommand({ type: 'setSharePicker', picker: 'chrome' }, known), null);
  assert.equal(parseUiCommand({ type: 'setProfilesAlign', align: 'center' }, known), null);
  assert.equal(parseUiCommand({ type: 'setProfilesAlign' }, known), null);
  assert.equal(parseUiCommand({ type: 'togglePanel', panel: 'tabs' }, known), null);
  assert.equal(parseUiCommand({ type: 'panelHeight', height: -1 }, known), null);
  assert.equal(parseUiCommand({ type: 'panelHeight', height: 1.5 }, known), null);
});

test('parseUiCommand: sharePick needs a tab or source key and a boolean audio', () => {
  for (const key of ['tab:0', 'tab:x', 'tab:', 'src:', 'src:a b', 'src:<x>', 'screen:1:0', 'tab:12345678901', 5, null]) {
    assert.equal(parseUiCommand({ type: 'sharePick', key, audio: false }, known), null, String(key));
  }
  assert.equal(parseUiCommand({ type: 'sharePick', key: 'tab:1', audio: 'yes' }, known), null);
});

test('parseUiCommand: errorProceed and errorBack need a failure seq', () => {
  for (const seq of [-1, 1.5, '3', null, undefined]) {
    assert.equal(parseUiCommand({ type: 'errorProceed', seq }, known), null, String(seq));
    assert.equal(parseUiCommand({ type: 'errorBack', seq }, known), null, String(seq));
  }
});

test('acceptsCommand: each page sends only its own commands', () => {
  const cmd = (raw: unknown): UiCommand => parseUiCommand(raw, known)!;
  const who = (c: UiCommand): UiSource[] =>
    (['ui', 'toolbar', 'find', 'panel', 'settings', 'share', 'error'] as const).filter((s) => acceptsCommand(s, c));
  assert.deepEqual(who(cmd({ type: 'selectTab', id: 1 })), ['ui']);
  assert.deepEqual(who(cmd({ type: 'navigate', input: 'x' })), ['toolbar']);
  assert.deepEqual(who(cmd({ type: 'togglePanel', panel: 'history' })), ['toolbar']);
  assert.deepEqual(who(cmd({ type: 'back' })), ['ui', 'toolbar']);
  assert.deepEqual(who(cmd({ type: 'reload' })), ['ui', 'toolbar', 'error']);
  assert.deepEqual(who(cmd({ type: 'errorProceed', seq: 1 })), ['error']);
  assert.deepEqual(who(cmd({ type: 'errorBack', seq: 1 })), ['error']);
  assert.deepEqual(who(cmd({ type: 'find', text: 'a', forward: true })), ['find']);
  assert.deepEqual(who(cmd({ type: 'historyPage', seq: 1, query: '', before: null })), ['ui', 'panel']);
  assert.deepEqual(who(cmd({ type: 'openDownload', id: 'd1' })), ['ui', 'panel']);
  assert.deepEqual(who(cmd({ type: 'closePanel' })), ['panel']);
  assert.deepEqual(who(cmd({ type: 'panelHeight', height: 200 })), ['panel']);
  assert.deepEqual(who(cmd({ type: 'setTabsPosition', position: 'top' })), ['settings']);
  assert.deepEqual(who(cmd({ type: 'setSharePicker', picker: 'system' })), ['settings']);
  assert.deepEqual(who(cmd({ type: 'setProfilesAlign', align: 'right' })), ['settings']);
  assert.deepEqual(who(cmd({ type: 'sharePick', key: 'tab:1', audio: true })), ['share']);
  assert.deepEqual(who(cmd({ type: 'shareCancel' })), ['share']);
  assert.deepEqual(who(cmd({ type: 'toggleSidebar' })), ['ui']);
  assert.deepEqual(who(cmd({ type: 'setSectionOpen', section: 'history', open: true })), ['ui']);
});
