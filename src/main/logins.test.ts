import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Logins, type LoginCrypto } from './logins.ts';

const fake = (available = true): LoginCrypto => ({
  available: () => available,
  encrypt: (s) => 'E:' + Buffer.from(s).toString('base64'),
  decrypt: (e) => {
    if (!e.startsWith('E:')) throw new Error('bad');
    return Buffer.from(e.slice(2), 'base64').toString();
  },
});

function setup(available = true) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'logins-'));
  let t = 1000;
  let n = 0;
  const logins = new Logins(base, () => {}, fake(available), () => ++t, () => `id${++n}`);
  return { base, logins };
}
const file = (base: string, dir: string) => path.join(base, 'Profiles', dir, 'logins.json');
const O = 'https://example.com';

test('save then forOrigin; no plaintext on disk', () => {
  const { base, logins } = setup();
  assert.equal(logins.save('Default', O, 'ann', 'hunter2secret'), true);
  assert.deepEqual(logins.forOrigin('Default', O).map((r) => r.username), ['ann']);
  assert.ok(!fs.readFileSync(file(base, 'Default'), 'utf8').includes('hunter2secret'));
  assert.equal(logins.password('Default', logins.list('Default')[0]!.id), 'hunter2secret');
});

test('profiles are isolated', () => {
  const { logins } = setup();
  logins.save('Profile 1', O, 'ann', 'pw');
  assert.deepEqual(logins.list('Profile 2'), []);
  assert.deepEqual(logins.forOrigin('Profile 2', O), []);
});

test('unavailable encryption: no save, no file, decision none', () => {
  const { base, logins } = setup(false);
  assert.equal(logins.canSave(), false);
  assert.equal(logins.save('Default', O, 'ann', 'pw'), false);
  assert.equal(fs.existsSync(file(base, 'Default')), false);
  assert.equal(logins.decision('Default', O, 'ann', 'pw'), 'none');
});

test('corrupt file is set aside and saving still works', () => {
  const { base, logins } = setup();
  fs.mkdirSync(path.dirname(file(base, 'Default')), { recursive: true });
  fs.writeFileSync(file(base, 'Default'), '{not json');
  assert.deepEqual(logins.list('Default'), []);
  assert.ok(fs.readdirSync(path.dirname(file(base, 'Default'))).some((f) => f.startsWith('logins.json.corrupt-')));
  assert.equal(logins.save('Default', O, 'ann', 'pw'), true);
  assert.equal(logins.list('Default').length, 1);
});

test('a store from a future version is set aside, not decoded and rewritten', () => {
  const { base, logins } = setup();
  const f = file(base, 'Default');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const future = JSON.stringify({ version: 2, logins: [{ id: 'x', origin: O, username: 'ann', password: 'E:cHc=', created: 1, lastUsed: 1 }], never: [] });
  fs.writeFileSync(f, future);
  assert.deepEqual(logins.list('Default'), []);
  const aside = fs.readdirSync(path.dirname(f)).filter((n) => n.startsWith('logins.json.corrupt-'));
  assert.equal(aside.length, 1);
  assert.equal(fs.readFileSync(path.join(path.dirname(f), aside[0]!), 'utf8'), future);
  assert.equal(logins.save('Default', O, 'bob', 'pw'), true);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).version, 1);
});

test('a store without a version field still loads', () => {
  const { base, logins } = setup();
  const f = file(base, 'Default');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ logins: [{ id: 'x', origin: O, username: 'ann', password: 'E:cHc=', created: 1, lastUsed: 1 }] }));
  assert.deepEqual(logins.list('Default').map((r) => r.username), ['ann']);
});

test('a bad entry is dropped, the good one survives an unrelated save', () => {
  const { base, logins } = setup();
  fs.mkdirSync(path.dirname(file(base, 'Default')), { recursive: true });
  const good = { id: 'g', origin: O, username: 'ann', password: 'E:eA==', created: 1, lastUsed: 2 };
  fs.writeFileSync(file(base, 'Default'), JSON.stringify({ version: 1, logins: [{ id: 5 }, good], never: [] }));
  logins.save('Default', 'https://other.org', 'bob', 'pw');
  const onDisk = JSON.parse(fs.readFileSync(file(base, 'Default'), 'utf8'));
  assert.deepEqual(onDisk.logins.map((l: { id: string }) => l.id).sort(), ['g', 'id1']);
});

test('password is null when ciphertext fails or id unknown', () => {
  const { base, logins } = setup();
  fs.mkdirSync(path.dirname(file(base, 'Default')), { recursive: true });
  fs.writeFileSync(file(base, 'Default'), JSON.stringify({ version: 1, logins: [{ id: 'x', origin: O, username: 'a', password: 'garbage', created: 1, lastUsed: 1 }], never: [] }));
  assert.equal(logins.password('Default', 'x'), null);
  assert.equal(logins.password('Default', 'nope'), null);
  assert.equal(logins.decision('Default', O, 'a', 'pw'), 'update');
});

test('never and removeNever', () => {
  const { logins } = setup();
  logins.never('Default', O);
  assert.deepEqual(logins.neverList('Default'), [O]);
  assert.equal(logins.decision('Default', O, 'a', 'pw'), 'never');
  logins.removeNever('Default', O);
  assert.equal(logins.decision('Default', O, 'a', 'pw'), 'save');
});

test('update, markUsed and remove', () => {
  const { logins } = setup();
  logins.save('Default', O, 'ann', 'one');
  logins.save('Default', O, 'bob', 'two');
  const ann = logins.forOrigin('Default', O).find((r) => r.username === 'ann')!;
  assert.equal(logins.decision('Default', O, 'ann', 'three'), 'update');
  logins.markUsed('Default', ann.id);
  assert.equal(logins.list('Default')[0]!.username, 'ann');
  assert.equal(logins.remove('Default', ann.id), true);
  assert.equal(logins.remove('Default', ann.id), false);
});

test('an unsafe dir throws', () => {
  const { logins } = setup();
  assert.throws(() => logins.list('../x'));
});
