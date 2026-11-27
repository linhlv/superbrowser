import test from 'node:test';
import assert from 'node:assert/strict';
import { isTopPanel, REOPEN_GUARD_MS, sectionToggle, topPanelToggle, withSection } from './sections.ts';

test('withSection keeps SECTIONS order and no duplicates', () => {
  assert.deepEqual(withSection([], 'history', true), ['history']);
  assert.deepEqual(withSection(['history'], 'bookmarks', true), ['bookmarks', 'history']);
  assert.deepEqual(withSection(['bookmarks', 'history'], 'history', true), ['bookmarks', 'history']);
  assert.deepEqual(withSection(['bookmarks', 'history'], 'bookmarks', false), ['history']);
  assert.deepEqual(withSection([], 'history', false), []);
});
test('sectionToggle: toggle opens a folded section and folds an open one', () => {
  assert.deepEqual(sectionToggle([], 'history', 'toggle', null, false),
    { open: ['history'], request: { panel: 'history', open: true, highlight: null } });
  assert.deepEqual(sectionToggle(['bookmarks', 'history'], 'history', 'toggle', null, false),
    { open: ['bookmarks'], request: { panel: 'history', open: false, highlight: null } });
});
test('sectionToggle: a revealed sidebar never folds', () => {
  assert.deepEqual(sectionToggle(['history'], 'history', 'toggle', null, true),
    { open: ['history'], request: { panel: 'history', open: true, highlight: null } });
});
test('sectionToggle: show always opens and carries the highlight', () => {
  assert.deepEqual(sectionToggle(['bookmarks'], 'bookmarks', 'show', 7, false),
    { open: ['bookmarks'], request: { panel: 'bookmarks', open: true, highlight: 7 } });
});

test('passwords is a section, ordered after bookmarks and history', () => {
  assert.deepEqual(withSection([], 'passwords', true), ['passwords']);
  assert.deepEqual(withSection(['passwords', 'history'], 'bookmarks', true), ['bookmarks', 'history', 'passwords']);
});

test('topPanelToggle: show opens, toggle opens a closed panel and closes the open one', () => {
  assert.equal(topPanelToggle(null, 'history', 'show', null, 0), 'history');
  assert.equal(topPanelToggle('history', 'history', 'show', null, 0), 'history');
  assert.equal(topPanelToggle(null, 'history', 'toggle', null, 0), 'history');
  assert.equal(topPanelToggle('history', 'history', 'toggle', null, 0), null);
  assert.equal(topPanelToggle('bookmarks', 'downloads', 'toggle', null, 0), 'downloads');
});

test('topPanelToggle: the button press that just blurred its panel closed keeps it closed', () => {
  const closed = { panel: 'bookmarks' as const, at: 1000 };
  assert.equal(topPanelToggle(null, 'bookmarks', 'toggle', closed, 1000 + REOPEN_GUARD_MS - 1), null);
  assert.equal(topPanelToggle(null, 'bookmarks', 'toggle', closed, 1000 + REOPEN_GUARD_MS), 'bookmarks');
  assert.equal(topPanelToggle(null, 'history', 'toggle', closed, 1001), 'history');
  assert.equal(topPanelToggle(null, 'bookmarks', 'show', closed, 1001), 'bookmarks');
});

test('isTopPanel: the three sections and downloads', () => {
  for (const p of ['bookmarks', 'history', 'passwords', 'downloads']) assert.equal(isTopPanel(p), true);
  for (const p of ['tabs', '', null, 3]) assert.equal(isTopPanel(p), false);
});
