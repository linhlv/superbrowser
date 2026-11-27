import type { Rect } from './appState.ts';
import type { TabsPosition } from './settings.ts';

/** Sidebar width, page inset at the sides, profile bar height, toolbar (back/forward/reload/address) height. */
export const SIDEBAR_W = 240, GAP = 8, BOTTOM_H = 44, TOP_H = 44;
/** With tabs on top: the tab strip's height, above the toolbar (the traffic lights sit in it). */
export const TABSTRIP_H = 40;

/**
 * How the window is arranged: tabs in a sidebar on the left or right (shown or hidden), or in a strip on top (no
 * sidebar).
 */
export type LayoutMode = { tabsPosition: TabsPosition; sidebarVisible: boolean };

type Size = { width: number; height: number };

export const tabsOnTop = (mode: LayoutMode): boolean => mode.tabsPosition === 'top';

/** The sidebar takes the window's left or right side: tabs on that side and the sidebar shown. */
export const showsSidebar = (mode: LayoutMode): boolean => mode.tabsPosition !== 'top' && mode.sidebarVisible;

/**
 * The traffic lights show when there is room for them: in the left sidebar's top, in the tab strip, or (sidebar on the
 * right) at the toolbar's left end, which leaves them room (toolbar.css). Only a hidden left sidebar hides them.
 */
export const showsWindowButtons = (mode: LayoutMode): boolean => mode.tabsPosition !== 'left' || mode.sidebarVisible;

/** Where the traffic lights go: centred in the tab strip, or in the top 44 px (the sidebar's top or the toolbar). */
export const windowButtonPosition = (mode: LayoutMode): { x: number; y: number } =>
  (tabsOnTop(mode) ? { x: 14, y: 14 } : { x: 14, y: 16 });

/** The toolbar's top: under the tab strip when tabs are on top, else the window's top. */
const toolbarTop = (mode: LayoutMode): number => (tabsOnTop(mode) ? TABSTRIP_H : 0);

/** Where the active tab's page goes, in window content coordinates: between the sidebar (if shown) and the gaps. */
export function tabBounds(size: Size, mode: LayoutMode): Rect {
  const side = showsSidebar(mode) ? SIDEBAR_W : GAP;
  const x = mode.tabsPosition === 'left' ? side : GAP;
  const right = mode.tabsPosition === 'right' ? side : GAP;
  const y = toolbarTop(mode) + TOP_H;
  return { x, y, width: size.width - x - right, height: size.height - y - BOTTOM_H };
}

/**
 * The toolbar view: the strip above the page, as wide as the page. While the address suggestions are open it is
 * `height` tall (over the page, its empty part transparent), never shorter than the strip nor over the profile bar.
 */
export function toolbarBounds(size: Size, mode: LayoutMode, height: number): Rect {
  const tab = tabBounds(size, mode);
  const y = toolbarTop(mode);
  return { x: tab.x, y, width: tab.width, height: Math.min(Math.max(height, TOP_H), size.height - BOTTOM_H - y) };
}

export const FIND_W = 320, FIND_H = 44, FIND_INSET = 8;

/** The find-in-page bar: top-right inside the tab rect. */
export function findBarBounds(tab: Rect): Rect {
  return { x: tab.x + tab.width - FIND_W - FIND_INSET, y: tab.y + FIND_INSET, width: FIND_W, height: FIND_H };
}

export const PANEL_W = 380, PANEL_MIN_H = 120, PANEL_INSET = 8;

/**
 * With tabs on top, the Bookmarks, History, Passwords or Downloads panel drops down over the page's top-right corner,
 * under the toolbar buttons: `height` tall (what its page asked for), within the page and at least PANEL_MIN_H.
 */
export function panelBounds(tab: Rect, height: number): Rect {
  const width = Math.min(PANEL_W, Math.max(0, tab.width - 2 * PANEL_INSET));
  const room = Math.max(0, tab.height - 2 * PANEL_INSET);
  return {
    x: tab.x + tab.width - width - PANEL_INSET,
    y: tab.y + PANEL_INSET,
    width,
    height: Math.min(room, Math.max(PANEL_MIN_H, Math.round(height))),
  };
}

const MIN_VISIBLE = 100;

/** Saved bounds are kept only if at least 100×100 px of them lie on one work area; else the fallback size (window centers itself). */
export function restoreBounds(saved: Rect | null, workAreas: Rect[], fallback: { width: number; height: number }): Rect | { width: number; height: number } {
  if (!saved) return fallback;
  const visible = workAreas.some((a) => {
    const w = Math.min(saved.x + saved.width, a.x + a.width) - Math.max(saved.x, a.x);
    const h = Math.min(saved.y + saved.height, a.y + a.height) - Math.max(saved.y, a.y);
    return w >= MIN_VISIBLE && h >= MIN_VISIBLE;
  });
  return visible ? saved : fallback;
}
