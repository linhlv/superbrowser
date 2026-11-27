import type { ShareGroup, ShareItem } from '../shared/types.ts';

/**
 * The screen-share picker's tab list. Every visible profile's loaded tabs (a tab not loaded yet has no page to share),
 * grouped by profile in bar order; a profile with none is left out. Sharing a tab of another profile than the asking
 * page's is allowed on purpose: the user picks it, and only its pixels (and, if chosen, its sound) go out.
 */

export type ShareableTab = { dir: string; id: number; title: string; url: string; favicon: string | null; thumbnail: string | null };
export type ShareProfile = { dir: string; label: string; color: string };

export const tabKey = (id: number): string => `tab:${id}`;
export const sourceKey = (id: string): string => `src:${id}`;

/** `tab:<id>` → id; anything else null. */
export function tabIdOfKey(key: string): number | null {
  const m = /^tab:([1-9][0-9]*)$/.exec(key);
  return m ? Number(m[1]) : null;
}

/** `src:<id>` → the desktopCapturer source id; anything else null. */
export function sourceIdOfKey(key: string): string | null {
  return key.startsWith('src:') && key.length > 4 ? key.slice(4) : null;
}

function hostOf(url: string): string {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.host : '';
  } catch {
    return '';
  }
}

/**
 * What the picker's Screens and Windows tab shows, after listing them (`listed`: the listing worked). Screen Recording
 * (`access`, Electron's `getMediaAccessStatus('screen')`) must be granted; Electron reports `denied` even before macOS
 * was ever asked, and only the listing itself makes macOS ask and add Superbrowser to its list, so the listing always
 * runs first.
 */
export function screensStatus(access: string, listed: boolean): 'ok' | 'denied' | 'failed' {
  if (access !== 'granted') return 'denied';
  return listed ? 'ok' : 'failed';
}

/** What the picker calls the page asking to share: its host, else its origin as given. */
export function shareSite(securityOrigin: string): string {
  return hostOf(securityOrigin) || securityOrigin || 'This page';
}

export function shareGroups(profiles: ShareProfile[], tabs: ShareableTab[]): ShareGroup[] {
  const out: ShareGroup[] = [];
  for (const p of profiles) {
    const items: ShareItem[] = tabs.filter((t) => t.dir === p.dir).map((t) => {
      const host = hostOf(t.url);
      return { key: tabKey(t.id), title: t.title || host || t.url || 'Untitled', subtitle: host, favicon: t.favicon, thumbnail: t.thumbnail };
    });
    if (items.length > 0) out.push({ dir: p.dir, label: p.label, color: p.color, tabs: items });
  }
  return out;
}

/** The keys a `sharePick` may name: only what this picker was shown. */
export function offeredKeys(groups: ShareGroup[], more: ShareItem[] = []): Set<string> {
  return new Set([...groups.flatMap((g) => g.tabs), ...more].map((i) => i.key));
}

/** A thumbnail's size: `size` scaled down (never up) to fit `max`, aspect kept, whole pixels, at least 1×1. */
export function fitThumbnail(size: { width: number; height: number }, max: { width: number; height: number }): { width: number; height: number } {
  if (size.width <= 0 || size.height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, max.width / size.width, max.height / size.height);
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
}
