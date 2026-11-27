import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSettings, defaultSettings } from './settings.ts';

test('defaultSettings: tabs on the left, Superbrowser picker, profiles on the left', () => {
  assert.deepEqual(defaultSettings(), { tabsPosition: 'left', sharePicker: 'superbrowser', profilesAlign: 'left' });
});

test('decodeSettings keeps good fields and defaults bad ones', () => {
  const base = { profilesAlign: 'left' } as const;
  assert.deepEqual(decodeSettings({ tabsPosition: 'top', sharePicker: 'system' }), { ...base, tabsPosition: 'top', sharePicker: 'system' });
  assert.deepEqual(decodeSettings({ tabsPosition: 'bottom', sharePicker: 'system' }), { ...base, tabsPosition: 'left', sharePicker: 'system' });
  assert.deepEqual(decodeSettings({ tabsPosition: 'right' }), { ...base, tabsPosition: 'right', sharePicker: 'superbrowser' });
  assert.deepEqual(decodeSettings({ tabsPosition: 'top', sharePicker: 3 }), { ...base, tabsPosition: 'top', sharePicker: 'superbrowser' });
  assert.deepEqual(decodeSettings({ profilesAlign: 'right' }), { tabsPosition: 'left', sharePicker: 'superbrowser', profilesAlign: 'right' });
  assert.deepEqual(decodeSettings({ profilesAlign: 'center', sharePicker: 'system' }), { tabsPosition: 'left', sharePicker: 'system', profilesAlign: 'left' });
});

test('decodeSettings: anything but an object is the default', () => {
  for (const v of [undefined, null, 'top', [], 4]) assert.deepEqual(decodeSettings(v), defaultSettings(), String(v));
});
