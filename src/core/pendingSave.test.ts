import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  idleSave, sheetAnswer, stepSave, SAVE_WINDOW_MS, SETTLE_MS, SPA_SUCCESS_MS,
  type PendingLogin, type SaveEvent, type SaveState,
} from './pendingSave.ts';

const login = (over: Partial<PendingLogin> = {}): PendingLogin =>
  ({ origin: 'https://a.example', username: 'u', password: 'p', at: 0, ...over });

function run(events: Array<[SaveEvent, number]>): { state: SaveState; offers: Array<PendingLogin | null> } {
  let state = idleSave;
  const offers: Array<PendingLogin | null> = [];
  for (const [e, now] of events) {
    const r = stepSave(state, e, now);
    state = r.state;
    offers.push(r.offer);
  }
  return { state, offers };
}

test('constants', () => {
  assert.equal(SAVE_WINDOW_MS, 60_000);
  assert.equal(SETTLE_MS, 1000);
  assert.equal(SPA_SUCCESS_MS, 5000);
});

test('submit, navigate, settle offers the login', () => {
  const l = login();
  const { state, offers } = run([[{ kind: 'submitted', login: l }, 0], [{ kind: 'navigated' }, 10], [{ kind: 'settled' }, 1500]]);
  assert.deepEqual(offers, [null, null, l]);
  assert.deepEqual(state, idleSave);
});

test('a login form on the same origin after navigating means a failed login', () => {
  const { state, offers } = run([
    [{ kind: 'submitted', login: login() }, 0], [{ kind: 'navigated' }, 10],
    [{ kind: 'formSeen', origin: 'https://a.example' }, 20], [{ kind: 'settled' }, 1500],
  ]);
  assert.equal(offers[3], null);
  assert.deepEqual(state, idleSave);
});

test('a form from another origin does not block', () => {
  const l = login();
  const { offers } = run([
    [{ kind: 'submitted', login: l }, 0], [{ kind: 'navigated' }, 10],
    [{ kind: 'formSeen', origin: 'https://ads.example' }, 20], [{ kind: 'settled' }, 1500],
  ]);
  assert.equal(offers[3], l);
});

test('a form seen before navigation is ignored', () => {
  const l = login();
  const { offers } = run([
    [{ kind: 'submitted', login: l }, 0], [{ kind: 'formSeen', origin: 'https://a.example' }, 5],
    [{ kind: 'navigated' }, 10], [{ kind: 'settled' }, 1500],
  ]);
  assert.equal(offers[3], l);
});

test('navigating again resets a seen form', () => {
  const l = login();
  const { offers } = run([
    [{ kind: 'submitted', login: l }, 0], [{ kind: 'navigated' }, 10],
    [{ kind: 'formSeen', origin: 'https://a.example' }, 20], [{ kind: 'navigated' }, 30], [{ kind: 'settled' }, 1500],
  ]);
  assert.equal(offers[4], l);
});

test('submit then succeeded (SPA) offers', () => {
  const l = login();
  const { state, offers } = run([[{ kind: 'submitted', login: l }, 0], [{ kind: 'succeeded' }, 2000]]);
  assert.equal(offers[1], l);
  assert.deepEqual(state, idleSave);
});

test('succeeded after a navigation offers nothing', () => {
  const { offers } = run([[{ kind: 'submitted', login: login() }, 0], [{ kind: 'navigated' }, 10], [{ kind: 'succeeded' }, 20]]);
  assert.equal(offers[2], null);
});

test('settle after the window offers nothing', () => {
  const { state, offers } = run([[{ kind: 'submitted', login: login() }, 0], [{ kind: 'navigated' }, 10], [{ kind: 'settled' }, 61_000]]);
  assert.equal(offers[2], null);
  assert.deepEqual(state, idleSave);
});

test('popup close hands the login off; a plain close does not', () => {
  const l = login();
  assert.equal(run([[{ kind: 'submitted', login: l }, 0], [{ kind: 'closed', handOff: true, formOnPage: false }, 100]]).offers[1], l);
  const r = run([[{ kind: 'submitted', login: l }, 0], [{ kind: 'closed', handOff: false, formOnPage: false }, 100]]);
  assert.equal(r.offers[1], null);
  assert.deepEqual(r.state, idleSave);
});

test('hand-off is withheld when a login form was seen', () => {
  const { offers } = run([
    [{ kind: 'submitted', login: login() }, 0], [{ kind: 'navigated' }, 10],
    [{ kind: 'formSeen', origin: 'https://a.example' }, 20], [{ kind: 'closed', handOff: true, formOnPage: true }, 30],
  ]);
  assert.equal(offers[3], null);
});

test('popup failed SPA login then close: no offer', () => {
  // The form was reported at document load, before the submit; the page never navigated.
  const { state, offers } = run([
    [{ kind: 'submitted', login: login() }, 0], [{ kind: 'closed', handOff: true, formOnPage: true }, 3000],
  ]);
  assert.equal(offers[1], null);
  assert.deepEqual(state, idleSave);
});

test('popup that navigated away from its form, then closed, hands the login off', () => {
  const l = login();
  const { offers } = run([
    [{ kind: 'submitted', login: l }, 0], [{ kind: 'navigated' }, 10], [{ kind: 'closed', handOff: true, formOnPage: false }, 3000],
  ]);
  assert.equal(offers[2], l);
});

test('a second submit replaces the first', () => {
  const first = login({ username: 'one' });
  const second = login({ username: 'two', at: 50 });
  const { offers } = run([
    [{ kind: 'submitted', login: first }, 0], [{ kind: 'navigated' }, 10],
    [{ kind: 'formSeen', origin: 'https://a.example' }, 20],
    [{ kind: 'submitted', login: second }, 50], [{ kind: 'navigated' }, 60], [{ kind: 'settled' }, 1500],
  ]);
  assert.equal(offers[5], second);
});

test('without a pending login every other event is idle with no offer', () => {
  for (const e of [{ kind: 'navigated' }, { kind: 'formSeen', origin: 'x' }, { kind: 'settled' }, { kind: 'succeeded' }, { kind: 'closed', handOff: true, formOnPage: false }] as SaveEvent[]) {
    assert.deepEqual(stepSave(idleSave, e, 5), { state: idleSave, offer: null });
  }
});

test('stepSave does not mutate its input', () => {
  const s: SaveState = { login: login(), navigated: true, formSeen: false };
  const copy = structuredClone(s);
  stepSave(s, { kind: 'formSeen', origin: 'https://a.example' }, 5);
  stepSave(s, { kind: 'settled' }, 5);
  stepSave(s, { kind: 'navigated' }, 5);
  assert.deepEqual(s, copy);
});

test('sheetAnswer: Save and Never are answers; Not Now only while the window is open; else ask again', () => {
  assert.equal(sheetAnswer({ response: 0, windowClosed: false }), 'save');
  assert.equal(sheetAnswer({ response: 1, windowClosed: false }), 'never');
  assert.equal(sheetAnswer({ response: 2, windowClosed: false }), 'notNow');
  // The user closed the popup: its close event fires, then the sheet resolves with the cancel button.
  assert.equal(sheetAnswer({ response: 2, windowClosed: true }), 'reask');
  // The page closed the popup (window.close()): the sheet never resolves.
  assert.equal(sheetAnswer({ response: null, windowClosed: true }), 'reask');
  // Out of range: ended, not answered.
  assert.equal(sheetAnswer({ response: -1, windowClosed: true }), 'reask');
  assert.equal(sheetAnswer({ response: 7, windowClosed: false }), 'notNow');
});
