import type { AppState, Decision } from './appState.ts';
import { schemeOfKey } from './appLinks.ts';

/**
 * Site permissions: what is granted silently, what asks the user (per profile, per site, remembered)
 * and what is always refused. Electron's default would grant everything.
 */
export type Policy = 'allow' | 'ask' | 'deny';
export type Verdict = 'allow' | 'deny' | 'ask';

const ALLOW = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'automatic-fullscreen']);
const ASK = new Set(['media', 'notifications', 'geolocation', 'clipboard-read', 'display-capture', 'window-management']);

export function policyFor(permission: string): Policy {
  if (ALLOW.has(permission)) return 'allow';
  if (ASK.has(permission)) return 'ask';
  return 'deny';
}

/**
 * The keys a decision is stored under. Camera and microphone are remembered separately
 * (`media:video`, `media:audio`); a media request without types asks for both.
 */
export function permissionKeys(permission: string, mediaTypes?: string[]): string[] {
  if (permission !== 'media') return [permission];
  const types = mediaTypes && mediaTypes.length > 0 ? mediaTypes : ['video', 'audio'];
  return types.map((t) => `media:${t}`);
}

/** The policy decides unless it is 'ask'; then every key must be allowed, and any denied key denies. */
export function decide(
  stored: Record<string, Record<string, Decision>> | undefined,
  origin: string,
  keys: string[],
  policy: Policy,
): Verdict {
  if (policy !== 'ask') return policy;
  const site = stored?.[origin];
  if (!site || keys.length === 0) return 'ask';
  if (keys.some((k) => site[k] === 'deny')) return 'deny';
  return keys.every((k) => site[k] === 'allow') ? 'allow' : 'ask';
}

/** `perms` with `d` stored for every key; the input is left untouched. */
export function remember(perms: AppState['permissions'], dir: string, origin: string, keys: string[], d: Decision): AppState['permissions'] {
  const profile = perms[dir] ?? {};
  const site = { ...profile[origin] };
  for (const k of keys) site[k] = d;
  return { ...perms, [dir]: { ...profile, [origin]: site } };
}

const WHAT: Record<string, string> = {
  notifications: 'show notifications',
  geolocation: 'know your location',
  'clipboard-read': 'read your clipboard',
  'display-capture': 'share your screen',
  'window-management': 'manage windows on all your displays',
};

function hostOf(origin: string): string {
  try { return new URL(origin).host || origin; } catch { return origin; }
}

/** What a request asks for, e.g. `use your camera and microphone` or `open Bambu Studio`. */
function wantsOf(keys: string[], appName: (scheme: string) => string): string {
  const devices = [keys.includes('media:video') && 'camera', keys.includes('media:audio') && 'microphone'].filter(Boolean);
  const wants = devices.length > 0 ? [`use your ${devices.join(' and ')}`] : [];
  for (const k of keys) {
    const scheme = schemeOfKey(k);
    if (scheme !== null) wants.push(`open ${appName(scheme).replace(/\.app$/i, '') || 'another app'}`); // macOS says `BambuStudio.app`
    else if (k === 'display-capture') wants.push('ask to share your screen');
    else if (!k.startsWith('media:')) wants.push(WHAT[k] ?? `use ${k}`);
  }
  return wants.join(' and ');
}

const defaultAppName = (s: string): string => `${s}: links`;

/**
 * A request in a line, for the log, e.g. `meet.google.com wants to use your camera and microphone` or, for an app
 * link, `makerworld.com wants to open Bambu Studio` (`appName` names the app macOS opens for a scheme).
 */
export function describeRequest(origin: string, keys: string[], appName: (scheme: string) => string = defaultAppName): string {
  return `${hostOf(origin)} wants to ${wantsOf(keys, appName).replace('ask to share your screen', 'share your screen')}`;
}

/**
 * The permission sheet: a question naming the site, then which profile asked and what the answer keeps. Screen
 * sharing says the picker comes next (the site only gets what is picked there). Only Allow with the box ticked is
 * saved (`storeAnswer`); the rest lasts for this run.
 */
export function permissionSheet(
  origin: string, keys: string[], profile: string, appName: (scheme: string) => string = defaultAppName,
): { message: string; detail: string; checkboxLabel: string } {
  const host = hostOf(origin);
  const lines = [
    ...(keys.includes('display-capture') ? ['You pick what to share next: a tab, a window or a whole screen. Nothing is shared until you do.'] : []),
    `Profile: ${profile}`,
    'Allow with the box ticked is kept. Block, or Allow without it, lasts until you quit Superbrowser.',
  ];
  return {
    message: `Allow ${host} to ${wantsOf(keys, appName)}?`,
    detail: lines.join('\n'),
    checkboxLabel: `Always allow on ${host} in this profile`,
  };
}

/** The origin decisions are stored under, or null for pages that are not http(s) (file:, about:, data:…), which are never asked. */
export function siteOrigin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null;
  } catch {
    return null;
  }
}

type Permissions = AppState['permissions'];

/**
 * What is decided without asking. Saved decisions only ever allow: a saved 'deny' (written by earlier
 * versions) counts as not stored, so a stray Return on a sheet never blocks a site for good.
 * Then this run's answers, which do deny.
 */
export function verdictFor(saved: Permissions, run: Permissions, dir: string, origin: string, keys: string[]): Verdict {
  if (decide(saved[dir], origin, keys, 'ask') === 'allow') return 'allow';
  return decide(run[dir], origin, keys, 'ask');
}

/**
 * Where a sheet's answer goes: Allow with "Always allow" ticked is saved; Block (remembered or not)
 * and an Allow for this time only last for this run. Inputs are left untouched.
 */
export function storeAnswer(
  stores: { saved: Permissions; run: Permissions },
  dir: string, origin: string, keys: string[], d: Decision, rememberChecked: boolean,
): { saved: Permissions; run: Permissions } {
  if (d === 'allow' && rememberChecked) return { saved: remember(stores.saved, dir, origin, keys, d), run: stores.run };
  return { saved: stores.saved, run: remember(stores.run, dir, origin, keys, d) };
}

/**
 * One permission request. `source` is the requesting tab (its web contents id); `navigation` counts
 * that tab's page loads when it asked, so a request from a page that has since gone is dropped.
 */
export type PermissionPrompt = { dir: string; origin: string; keys: string[]; source: number; navigation: number };

type Waiter = { prompt: PermissionPrompt; resolve: (d: Decision) => void };
type Entry = { id: string; waiters: Waiter[] };

/**
 * Shows permission sheets one at a time, at most one waiting per tab: a tab's further requests are
 * refused at once (nothing stored), so a page can't chain sheets that lock the window.
 * A request identical to one already waiting or showing (same profile, origin and keys) gets that
 * sheet's answer instead of a second sheet. When an entry's turn comes, requests whose page is gone
 * (`wanted` false: tab closed or navigated) are refused without a sheet, and the rest are checked again
 * (`current`), as an earlier sheet may have answered them.
 * `ask` shows the sheet and stores the answer; if anything fails, the request is refused.
 */
export class PromptQueue {
  private readonly ask: (p: PermissionPrompt) => Promise<Decision>;
  private readonly current: (p: PermissionPrompt) => Verdict;
  private readonly wanted: (p: PermissionPrompt) => boolean;
  private readonly pending: Entry[] = [];
  private running = false;

  constructor(
    ask: (p: PermissionPrompt) => Promise<Decision>,
    current: (p: PermissionPrompt) => Verdict,
    wanted: (p: PermissionPrompt) => boolean,
  ) {
    this.ask = ask;
    this.current = current;
    this.wanted = wanted;
  }

  request(prompt: PermissionPrompt): Promise<Decision> {
    const id = JSON.stringify([prompt.dir, prompt.origin, [...prompt.keys].sort()]);
    return new Promise((resolve) => {
      const waiter = { prompt, resolve };
      const same = this.pending.find((e) => e.id === id);
      if (same) {
        same.waiters.push(waiter);
      } else if (this.pending.some((e) => e.waiters.some((w) => w.prompt.source === prompt.source))) {
        resolve('deny');
      } else {
        this.pending.push({ id, waiters: [waiter] });
        void this.drain();
      }
    });
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let entry = this.pending[0]; entry; entry = this.pending[0]) {
        const gone = new Set<Waiter>();
        let d: Decision = 'deny';
        try {
          for (const w of entry.waiters) if (!this.wanted(w.prompt)) gone.add(w);
          const live = entry.waiters.find((w) => !gone.has(w));
          if (live) {
            const now = this.current(live.prompt);
            d = now !== 'ask' ? now : await this.ask(live.prompt);
          }
        } catch {
          d = 'deny';
        }
        this.pending.shift(); // only now: while its sheet shows, identical requests join it
        for (const w of entry.waiters) w.resolve(gone.has(w) ? 'deny' : d);
      }
    } finally {
      this.running = false;
    }
  }
}
