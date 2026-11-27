import test from 'node:test';
import assert from 'node:assert/strict';
import {
  tabBounds, restoreBounds, findBarBounds, toolbarBounds, panelBounds, showsSidebar, showsWindowButtons, windowButtonPosition,
  SIDEBAR_W, GAP, BOTTOM_H, TOP_H, TABSTRIP_H,
} from './layout.ts';

const LEFT = { tabsPosition: 'left', sidebarVisible: true } as const;
const COLLAPSED = { tabsPosition: 'left', sidebarVisible: false } as const;
const RIGHT = { tabsPosition: 'right', sidebarVisible: true } as const;
const RIGHT_COLLAPSED = { tabsPosition: 'right', sidebarVisible: false } as const;
const TOP = { tabsPosition: 'top', sidebarVisible: true } as const;

test('layout constants', () => {
  assert.deepEqual([SIDEBAR_W, GAP, BOTTOM_H, TOP_H], [240, 8, 44, 44]);
});

test('tabBounds with the sidebar visible', () => {
  assert.deepEqual(tabBounds({ width: 1400, height: 900 }, LEFT), { x: 240, y: 44, width: 1152, height: 900 - 44 - 44 });
});

test('tabBounds with the sidebar hidden', () => {
  assert.deepEqual(tabBounds({ width: 1400, height: 900 }, COLLAPSED), { x: 8, y: 44, width: 1384, height: 900 - 44 - 44 });
});

const screens = [{ x: 0, y: 25, width: 1512, height: 920 }, { x: 1512, y: 0, width: 1920, height: 1055 }];
const fallback = { width: 1400, height: 900 };

test('restoreBounds keeps an on-screen rect', () => {
  const saved = { x: 1600, y: 100, width: 1200, height: 800 };
  assert.deepEqual(restoreBounds(saved, screens, fallback), saved);
});

test('restoreBounds drops an off-screen rect', () => {
  assert.deepEqual(restoreBounds({ x: 5000, y: 3000, width: 1200, height: 800 }, screens, fallback), fallback);
});

test('restoreBounds drops a rect with only a 50-px sliver on screen', () => {
  assert.deepEqual(restoreBounds({ x: -1150, y: 100, width: 1200, height: 800 }, screens, fallback), fallback);
});

test('restoreBounds without saved bounds uses the fallback', () => {
  assert.deepEqual(restoreBounds(null, screens, fallback), fallback);
});

test('findBarBounds: 320×44, 8 px from the tab rect\'s top and right edges', () => {
  assert.deepEqual(findBarBounds({ x: 240, y: 44, width: 1152, height: 812 }), { x: 1064, y: 52, width: 320, height: 44 });
  assert.deepEqual(findBarBounds({ x: 8, y: 44, width: 1384, height: 812 }), { x: 1064, y: 52, width: 320, height: 44 });
});

test('toolbarBounds: the strip above the page, as wide as the page', () => {
  assert.deepEqual(toolbarBounds({ width: 1400, height: 900 }, LEFT, 0), { x: 240, y: 0, width: 1152, height: 44 });
  assert.deepEqual(toolbarBounds({ width: 1400, height: 900 }, COLLAPSED, 0), { x: 8, y: 0, width: 1384, height: 44 });
});

test('toolbarBounds: grows over the page for the suggestions, never past the profile bar', () => {
  assert.deepEqual(toolbarBounds({ width: 1400, height: 900 }, LEFT, 300).height, 300);
  assert.equal(toolbarBounds({ width: 1400, height: 900 }, LEFT, 5000).height, 900 - 44);
  assert.equal(toolbarBounds({ width: 1400, height: 900 }, LEFT, 10).height, 44);
});

test('tabs on top: no sidebar, the page under the tab strip and toolbar, whatever sidebarVisible says', () => {
  assert.equal(TABSTRIP_H, 40);
  for (const sidebarVisible of [true, false]) {
    const mode = { tabsPosition: 'top', sidebarVisible } as const;
    assert.equal(showsSidebar(mode), false);
    assert.deepEqual(tabBounds({ width: 1400, height: 900 }, mode), { x: 8, y: 84, width: 1384, height: 900 - 84 - 44 });
    assert.deepEqual(toolbarBounds({ width: 1400, height: 900 }, mode, 0), { x: 8, y: 40, width: 1384, height: 44 });
  }
});

test('tabs on top: the toolbar grows from under the tab strip, never past the profile bar', () => {
  assert.equal(toolbarBounds({ width: 1400, height: 900 }, TOP, 5000).height, 900 - 44 - 40);
  assert.equal(toolbarBounds({ width: 1400, height: 900 }, TOP, 300).height, 300);
});

test('window buttons: shown with the sidebar or the tab strip; centred in the strip', () => {
  assert.equal(showsWindowButtons(LEFT), true);
  assert.equal(showsWindowButtons(COLLAPSED), false);
  assert.equal(showsWindowButtons({ tabsPosition: 'top', sidebarVisible: false }), true);
  assert.deepEqual(windowButtonPosition(LEFT), { x: 14, y: 16 });
  assert.deepEqual(windowButtonPosition(RIGHT), { x: 14, y: 16 });
  assert.deepEqual(windowButtonPosition(TOP), { x: 14, y: 14 });
});

test('sidebar on the right: the page and toolbar from the left gap to the sidebar', () => {
  assert.equal(showsSidebar(RIGHT), true);
  assert.deepEqual(tabBounds({ width: 1400, height: 900 }, RIGHT), { x: 8, y: 44, width: 1152, height: 900 - 44 - 44 });
  assert.deepEqual(toolbarBounds({ width: 1400, height: 900 }, RIGHT, 0), { x: 8, y: 0, width: 1152, height: 44 });
});

test('sidebar on the right, hidden: the page fills the width like a hidden left sidebar', () => {
  assert.equal(showsSidebar(RIGHT_COLLAPSED), false);
  assert.deepEqual(tabBounds({ width: 1400, height: 900 }, RIGHT_COLLAPSED), tabBounds({ width: 1400, height: 900 }, COLLAPSED));
});

test('sidebar on the right: the traffic lights stay, at the toolbar\'s left end, even with the sidebar hidden', () => {
  assert.equal(showsWindowButtons(RIGHT), true);
  assert.equal(showsWindowButtons(RIGHT_COLLAPSED), true);
});

test('panelBounds: 380 wide at the page\'s top-right, as tall as asked within the page', () => {
  const tab = { x: 8, y: 84, width: 1384, height: 772 };
  assert.deepEqual(panelBounds(tab, 500), { x: 8 + 1384 - 380 - 8, y: 92, width: 380, height: 500 });
  assert.equal(panelBounds(tab, 10).height, 120);
  assert.equal(panelBounds(tab, 5000).height, 772 - 16);
});

test('panelBounds: a narrow page gives a narrower panel', () => {
  const r = panelBounds({ x: 8, y: 84, width: 300, height: 400 }, 200);
  assert.deepEqual(r, { x: 16, y: 92, width: 284, height: 200 });
});
