import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPrimaryClick, isSubmitControl, isTextEntry, isVisibleBox, submittedUsername } from './loginWatch.ts';

const ctl = (over: Partial<Parameters<typeof isSubmitControl>[0]> = {}) =>
  ({ tag: 'button', type: 'submit', role: '', label: 'Sign in', ...over });

test('isSubmitControl: buttons and submit inputs count', () => {
  assert.equal(isSubmitControl(ctl()), true);
  assert.equal(isSubmitControl(ctl({ type: 'button', label: 'Next' })), true);
  assert.equal(isSubmitControl(ctl({ tag: 'BUTTON', label: '' })), true);
  assert.equal(isSubmitControl(ctl({ tag: 'input', type: 'submit', label: 'Log in' })), true);
  assert.equal(isSubmitControl(ctl({ tag: 'input', type: 'image', label: '' })), true);
  assert.equal(isSubmitControl(ctl({ tag: 'div', type: '', role: 'button', label: 'Continue' })), true);
});

test('isSubmitControl: other controls do not', () => {
  assert.equal(isSubmitControl(ctl({ type: 'reset' })), false);
  assert.equal(isSubmitControl(ctl({ tag: 'input', type: 'text' })), false);
  assert.equal(isSubmitControl(ctl({ tag: 'input', type: 'checkbox' })), false);
  assert.equal(isSubmitControl(ctl({ tag: 'div', type: '', role: '' })), false);
  assert.equal(isSubmitControl(ctl({ tag: 'a', type: '', role: 'link' })), false);
});

test('isSubmitControl: password toggles, back, cancel and forgot links do not', () => {
  for (const label of ['Show password', 'Hide', 'Reveal password', 'Toggle password visibility', 'visibility_off',
    'Cancel', 'Back', 'Close', 'Forgot password?']) {
    assert.equal(isSubmitControl(ctl({ type: 'button', label })), false, label);
    assert.equal(isSubmitControl(ctl({ tag: 'div', type: '', role: 'button', label })), false, label);
  }
  assert.equal(isSubmitControl(ctl({ label: 'Send feedback' })), true); // "back" only as a word
});

test('submittedUsername: field value, else remembered username-first value, else empty', () => {
  assert.equal(submittedUsername('ann', 'bob'), 'ann');
  assert.equal(submittedUsername('', 'bob'), 'bob');
  assert.equal(submittedUsername(null, 'bob'), 'bob');
  assert.equal(submittedUsername(null, null), '');
  assert.equal(submittedUsername('', null), '');
});

test('isVisibleBox: laid out, non-zero size, not visibility:hidden', () => {
  const box = { boxes: 1, width: 200, height: 30, visibility: 'visible' };
  assert.equal(isVisibleBox(box), true);
  assert.equal(isVisibleBox({ ...box, boxes: 0 }), false); // display: none
  assert.equal(isVisibleBox({ ...box, width: 0 }), false);
  assert.equal(isVisibleBox({ ...box, height: 0 }), false);
  assert.equal(isVisibleBox({ ...box, visibility: 'hidden' }), false);
  assert.equal(isVisibleBox({ ...box, visibility: 'collapse' }), false); // same as hidden outside tables
});

test('isTextEntry: text-like and password inputs', () => {
  for (const type of ['text', 'email', 'tel', '', 'TEXT', 'password']) assert.equal(isTextEntry(type), true, type);
  for (const type of ['hidden', 'checkbox', 'submit', 'search', 'number', 'radio']) assert.equal(isTextEntry(type), false, type);
});

test('isPrimaryClick: left button without ⌃ (⌃-click is a context click on macOS)', () => {
  assert.equal(isPrimaryClick({ button: 0, ctrlKey: false }), true);
  assert.equal(isPrimaryClick({ button: 0, ctrlKey: true }), false);
  assert.equal(isPrimaryClick({ button: 2, ctrlKey: false }), false);
  assert.equal(isPrimaryClick({ button: 1, ctrlKey: false }), false);
});
