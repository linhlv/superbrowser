import type { PanelRequest, Section, TopPanel } from '../shared/types.ts';

export const SECTIONS: readonly Section[] = ['bookmarks', 'history', 'passwords'];

export function isSection(v: unknown): v is Section {
  return typeof v === 'string' && (SECTIONS as readonly string[]).includes(v);
}

/** `open` with `section` set to `isOpen`; unique, in SECTIONS order. */
export function withSection(open: readonly Section[], section: Section, isOpen: boolean): Section[] {
  return SECTIONS.filter((s) => (s === section ? isOpen : open.includes(s)));
}

/** ⌘Y / ⌥⌘B ('toggle') or ⌘D ('show'): the new open list and the request for the UI.
 *  A toggle that had to reveal the hidden sidebar opens the section instead of folding it. */
export function sectionToggle(
  open: readonly Section[], section: Section, mode: 'toggle' | 'show',
  highlight: number | null, revealedSidebar: boolean,
): { open: Section[]; request: PanelRequest } {
  const isOpen = mode === 'show' || revealedSidebar || !open.includes(section);
  return { open: withSection(open, section, isOpen), request: { panel: section, open: isOpen, highlight } };
}

/** With tabs on top: the panels the toolbar buttons open, in button order. */
export const TOP_PANELS: readonly TopPanel[] = [...SECTIONS, 'downloads'];

export function isTopPanel(v: unknown): v is TopPanel {
  return typeof v === 'string' && (TOP_PANELS as readonly string[]).includes(v);
}

/**
 * A panel closes when it loses focus, and a press on its own toolbar button takes the focus first: a toggle of the
 * panel that closed that way less than this long ago is that same press, so the panel stays closed.
 */
export const REOPEN_GUARD_MS = 300;

/**
 * With tabs on top, which panel is open after a toolbar button, ⌘Y / ⌥⌘B / ⌥⌘P ('toggle') or ⌘D ('show').
 * `lastBlurClose` is the panel that last closed because it lost focus, and when.
 */
export function topPanelToggle(
  open: TopPanel | null, panel: TopPanel, mode: 'toggle' | 'show',
  lastBlurClose: { panel: TopPanel; at: number } | null, now: number,
): TopPanel | null {
  if (mode === 'show') return panel;
  if (open === panel) return null;
  if (open === null && lastBlurClose?.panel === panel && now - lastBlurClose.at < REOPEN_GUARD_MS) return null;
  return panel;
}
