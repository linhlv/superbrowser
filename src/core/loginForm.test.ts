import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findLoginFields, findUsernameOnly, fieldRole, type FieldInfo } from './loginForm.ts';

function f(type: string, extra: Partial<FieldInfo> = {}): FieldInfo {
  return { type, name: '', id: '', autocomplete: '', visible: true, ...extra };
}

test('plain login', () => {
  const fields = [f('email'), f('password')];
  assert.deepEqual(findLoginFields(fields, 'save'), { username: 0, password: 1 });
  assert.deepEqual(findLoginFields(fields, 'fill'), { username: 0, password: 1 });
});

test('hidden honeypot password is ignored', () => {
  const fields = [f('text'), f('password', { visible: false }), f('password')];
  assert.equal(findLoginFields(fields, 'fill')?.password, 2);
  assert.equal(findLoginFields(fields, 'save')?.password, 2);
});

test('sign-up form: save uses the last, fill the first', () => {
  const fields = [f('email'), f('password'), f('password')];
  assert.equal(findLoginFields(fields, 'save')?.password, 2);
  assert.equal(findLoginFields(fields, 'fill')?.password, 1);
});

test('change-password form uses the first new-password', () => {
  const fields = [
    f('password', { autocomplete: 'current-password' }),
    f('password', { autocomplete: 'new-password' }),
    f('password', { autocomplete: 'NEW-PASSWORD' }),
  ];
  assert.equal(findLoginFields(fields, 'save')?.password, 1);
});

test('username by autocomplete beats position', () => {
  const fields = [f('text', { autocomplete: 'section-x username' }), f('text'), f('password')];
  assert.equal(findLoginFields(fields, 'fill')?.username, 0);
});

test('no username', () => {
  assert.deepEqual(findLoginFields([f('password')], 'fill'), { username: null, password: 0 });
});

test('a field after the password is not the username', () => {
  assert.deepEqual(findLoginFields([f('password'), f('text')], 'fill'), { username: null, password: 0 });
});

test('no visible password', () => {
  const fields = [f('email')];
  assert.equal(findLoginFields(fields, 'fill'), null);
  assert.equal(findLoginFields([f('password', { visible: false })], 'save'), null);
  assert.equal(findUsernameOnly(fields), 0);
  assert.equal(findUsernameOnly([f('email'), f('password')]), null);
  assert.equal(findUsernameOnly([f('search')]), null);
  assert.equal(findUsernameOnly([f('text', { name: 'q' })]), null);
  assert.equal(findUsernameOnly([f('text', { name: 'search' })]), null);
  assert.equal(findUsernameOnly([f('text', { name: 'firstName' })]), null);
  assert.equal(findUsernameOnly([f('text', { name: 'identifier' })]), 0);
  assert.equal(findUsernameOnly([f('text', { visible: false })]), null);
});

test('fieldRole', () => {
  const fields = [f('email'), f('search'), f('password')];
  assert.equal(fieldRole(fields, 0), 'username');
  assert.equal(fieldRole(fields, 1), null);
  assert.equal(fieldRole(fields, 2), 'password');
  assert.equal(fieldRole([f('email')], 0), 'username');
  assert.equal(fieldRole(fields, 9), null);
  assert.equal(fieldRole([f('text', { name: 'q' })], 0), null);
});
