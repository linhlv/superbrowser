import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSettings, defaultSettings } from './settings.ts';

test('defaultSettings: tabs on the left, Superbrowser picker', () => {
  assert.deepEqual(defaultSettings(), { tabsPosition: 'left', sharePicker: 'superbrowser' });
});

test('decodeSettings keeps good fields and defaults bad ones', () => {
  assert.deepEqual(decodeSettings({ tabsPosition: 'top', sharePicker: 'system' }), { tabsPosition: 'top', sharePicker: 'system' });
  assert.deepEqual(decodeSettings({ tabsPosition: 'bottom', sharePicker: 'system' }), { tabsPosition: 'left', sharePicker: 'system' });
  assert.deepEqual(decodeSettings({ tabsPosition: 'right' }), { tabsPosition: 'right', sharePicker: 'superbrowser' });
  assert.deepEqual(decodeSettings({ tabsPosition: 'top', sharePicker: 3 }), { tabsPosition: 'top', sharePicker: 'superbrowser' });
});

test('decodeSettings: anything but an object is the default', () => {
  for (const v of [undefined, null, 'top', [], 4]) assert.deepEqual(decodeSettings(v), defaultSettings(), String(v));
});
