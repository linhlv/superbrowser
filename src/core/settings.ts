/**
 * What the Settings window (⌘,) changes. Saved in state.json under `settings`, decoded field by field like the rest of
 * the state: a bad or missing value falls back to its default.
 */

/** Where the tab list and the Bookmarks, History, Passwords (and Downloads) lists go: a sidebar on either side, or on top. */
export type TabsPosition = 'left' | 'right' | 'top';
/**
 * What `getDisplayMedia` shows. 'superbrowser': our picker, with every visible profile's open tabs plus screens and
 * windows. 'system': the macOS picker (screens and windows only); our picker still stands in where macOS has none.
 */
export type SharePicker = 'superbrowser' | 'system';
/**
 * Which end of the bottom bar the profile pills go to. 'right': the pills sit at the right end with the + button
 * just left of them, and the pinned tabs move to the left end, after the sidebar button.
 */
export type ProfilesAlign = 'left' | 'right';
export type Settings = { tabsPosition: TabsPosition; sharePicker: SharePicker; profilesAlign: ProfilesAlign };

export const TABS_POSITIONS: readonly TabsPosition[] = ['left', 'right', 'top'];
export const SHARE_PICKERS: readonly SharePicker[] = ['superbrowser', 'system'];
export const PROFILES_ALIGNS: readonly ProfilesAlign[] = ['left', 'right'];

export const isTabsPosition = (v: unknown): v is TabsPosition => typeof v === 'string' && (TABS_POSITIONS as readonly string[]).includes(v);
export const isSharePicker = (v: unknown): v is SharePicker => typeof v === 'string' && (SHARE_PICKERS as readonly string[]).includes(v);
export const isProfilesAlign = (v: unknown): v is ProfilesAlign => typeof v === 'string' && (PROFILES_ALIGNS as readonly string[]).includes(v);

export function defaultSettings(): Settings {
  return { tabsPosition: 'left', sharePicker: 'superbrowser', profilesAlign: 'left' };
}

export function decodeSettings(v: unknown): Settings {
  const d = defaultSettings();
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return d;
  const o = v as Record<string, unknown>;
  return {
    tabsPosition: isTabsPosition(o['tabsPosition']) ? o['tabsPosition'] : d.tabsPosition,
    sharePicker: isSharePicker(o['sharePicker']) ? o['sharePicker'] : d.sharePicker,
    profilesAlign: isProfilesAlign(o['profilesAlign']) ? o['profilesAlign'] : d.profilesAlign,
  };
}
