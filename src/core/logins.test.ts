import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyLoginStore, decodeLoginStore, loginOrigin, loginsFor, saveDecision, upsertLogin, touchLogin,
  removeLogin, addNever, removeNever, parseSubmitted, parseFieldRect, parseFieldClick, fillAction, MAX_USERNAME, MAX_PASSWORD,
  type LoginStore,
} from './logins.ts';

const dec = (e: string) => (e.startsWith('enc:') ? e.slice(4) : null);
const mk = (origin: string, username: string, pw: string, lastUsed = 1, id = origin + username) =>
  ({ id, origin, username, password: 'enc:' + pw, created: 1, lastUsed });

test('loginOrigin', () => {
  assert.equal(loginOrigin('https://a.test:8443/x?y'), 'https://a.test:8443');
  assert.equal(loginOrigin('https://a.test:443/x'), 'https://a.test');
  assert.equal(loginOrigin('http://münchen.test/'), 'http://xn--mnchen-3ya.test');
  for (const u of ['ftp://a.test', 'file:///x', 'chrome-extension://abc/x', 'garbage', '', 'data:text/html,hi', 'blob:https://a.test/1'])
    assert.equal(loginOrigin(u), null, u);
});

test('decodeLoginStore', () => {
  for (const r of [null, 'x', {}, 5, []]) assert.deepEqual(decodeLoginStore(r), emptyLoginStore());
  const good = mk('https://a.test', 'u', 'p');
  const s = decodeLoginStore({
    version: 1,
    logins: [good, { ...good, id: 'b', password: 5 }, { ...good, id: 'c', origin: 'ftp://a.test' }, null,
      { ...good, id: 5 }, { ...good, id: 'd', username: 1 }, { ...good, id: 'e', created: NaN }, { ...good, id: 'f', lastUsed: 'x' }],
    never: ['https://n.test', 'https://n.test', 'ftp://x', 7],
  });
  assert.deepEqual(s.logins, [good]);
  assert.deepEqual(s.never, ['https://n.test']);
});

test('saveDecision', () => {
  const s: LoginStore = { version: 1, logins: [mk('https://a.test', 'u', 'p')], never: ['https://n.test'] };
  assert.equal(saveDecision(s, 'https://b.test', 'u', 'p', dec), 'save');
  assert.equal(saveDecision(s, 'https://a.test', 'other', 'p', dec), 'save');
  assert.equal(saveDecision(s, 'https://a.test', 'u', 'p', dec), 'none');
  assert.equal(saveDecision(s, 'https://a.test', 'u', 'q', dec), 'update');
  assert.equal(saveDecision(s, 'https://a.test', 'u', 'p', () => null), 'update');
  assert.equal(saveDecision(s, 'https://n.test', 'u', 'p', dec), 'never');
  assert.equal(saveDecision(s, 'http://a.test', 'u', 'p', dec), 'save');
  assert.equal(saveDecision(s, 'https://www.a.test', 'u', 'p', dec), 'save');
});

test('upsertLogin', () => {
  const s0 = emptyLoginStore();
  const s1 = upsertLogin(s0, { origin: 'https://a.test', username: 'u', password: 'x' }, 10, () => 'id1');
  assert.deepEqual(s1.logins, [{ id: 'id1', origin: 'https://a.test', username: 'u', password: 'x', created: 10, lastUsed: 10 }]);
  const s2 = upsertLogin(s1, { origin: 'https://a.test', username: 'u', password: 'y' }, 20, () => 'id2');
  assert.deepEqual(s2.logins, [{ id: 'id1', origin: 'https://a.test', username: 'u', password: 'y', created: 10, lastUsed: 20 }]);
  assert.equal(s1.logins[0]!.password, 'x');
});

test('loginsFor and touchLogin', () => {
  const s: LoginStore = { version: 1, never: [], logins: [mk('https://a.test', 'a', 'p', 5), mk('https://a.test', 'b', 'p', 9), mk('https://c.test', 'z', 'p', 99)] };
  assert.deepEqual(loginsFor(s, 'https://a.test').map(l => l.username), ['b', 'a']);
  const t = touchLogin(s, 'https://a.testa', 50);
  assert.deepEqual(loginsFor(t, 'https://a.test').map(l => l.username), ['a', 'b']);
  assert.equal(t.logins[0]!.id, 'https://a.testa');
  assert.equal(touchLogin(s, 'nope', 50), s);
});

test('removeLogin and never list', () => {
  const s: LoginStore = { version: 1, never: [], logins: [mk('https://a.test', 'a', 'p')] };
  assert.equal(removeLogin(s, 'nope'), s);
  assert.deepEqual(removeLogin(s, 'https://a.testa').logins, []);
  const n = addNever(s, 'https://n.test');
  assert.deepEqual(n.never, ['https://n.test']);
  assert.equal(addNever(n, 'https://n.test'), n);
  assert.deepEqual(removeNever(n, 'https://n.test').never, []);
  assert.equal(removeNever(n, 'https://x.test'), n);
});

test('parseSubmitted', () => {
  assert.deepEqual(parseSubmitted({ username: 'a', password: 'p' }), { username: 'a', password: 'p' });
  assert.deepEqual(parseSubmitted({ username: 'a', password: 'p', extra: 1 }), { username: 'a', password: 'p' });
  assert.equal(parseSubmitted({ username: 'a', password: '' }), null);
  assert.equal(parseSubmitted({ username: 'a', password: 'x'.repeat(MAX_PASSWORD + 1) }), null);
  assert.equal(parseSubmitted({ username: 'x'.repeat(MAX_USERNAME + 1), password: 'p' }), null);
  assert.equal(parseSubmitted({ username: 1, password: 'p' }), null);
  assert.equal(parseSubmitted({ username: 'a', extra: 'p' }), null);
  assert.equal(parseSubmitted(null), null);
  assert.equal(parseSubmitted('x'), null);
});

test('parseSubmitted strips control characters and line separators from the username', () => {
  // A page must not be able to fake a second line (the profile) on the save sheet.
  assert.deepEqual(parseSubmitted({ username: 'me@x.com\nProfile: Work', password: 'p' }), { username: 'me@x.comProfile: Work', password: 'p' });
  assert.deepEqual(parseSubmitted({ username: 'a\r\tb\u0000c\u007fd\u0085e\u2028f\u2029g', password: 'p' }), { username: 'abcdefg', password: 'p' });
  assert.deepEqual(parseSubmitted({ username: 'ann ö 😀', password: 'p' }), { username: 'ann ö 😀', password: 'p' });
});

test('parseFieldRect', () => {
  assert.deepEqual(parseFieldRect({ x: 1, y: -2, width: 10, height: 0, z: 1 }), { x: 1, y: -2, width: 10, height: 0 });
  assert.equal(parseFieldRect({ x: NaN, y: 0, width: 1, height: 1 }), null);
  assert.equal(parseFieldRect({ x: 0, y: 0, width: -1, height: 1 }), null);
  assert.equal(parseFieldRect({ x: 0, y: 0, width: 20000, height: 1 }), null);
  assert.equal(parseFieldRect({ x: 0, y: 0, width: 1 }), null);
  assert.equal(parseFieldRect(null), null);
});

test('parseFieldClick: a field rect plus whether a one-click fill may happen (anything but true is no)', () => {
  assert.deepEqual(parseFieldClick({ x: 1, y: 2, width: 3, height: 4, quick: true }), { x: 1, y: 2, width: 3, height: 4, quick: true });
  assert.deepEqual(parseFieldClick({ x: 1, y: 2, width: 3, height: 4 }), { x: 1, y: 2, width: 3, height: 4, quick: false });
  assert.deepEqual(parseFieldClick({ x: 1, y: 2, width: 3, height: 4, quick: 'yes' }), { x: 1, y: 2, width: 3, height: 4, quick: false });
  assert.equal(parseFieldClick({ x: 0, y: 0, width: -1, height: 1, quick: true }), null);
  assert.equal(parseFieldClick(undefined), null);
});

test('fillAction: one saved login fills at once when quick; otherwise the menu, or nothing when none is saved', () => {
  assert.equal(fillAction(0, true), 'none');
  assert.equal(fillAction(0, false), 'none');
  assert.equal(fillAction(1, true), 'fill');
  assert.equal(fillAction(1, false), 'menu'); // typed already, faded out, in a subframe, or filled once: let the user choose
  assert.equal(fillAction(2, true), 'menu');
  assert.equal(fillAction(3, false), 'menu');
});
