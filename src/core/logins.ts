// Pure logic for a profile's saved logins. No node: or electron imports: the main-process store,
// the page preload and the UI all import this.

export type StoredLogin = {
  id: string;
  origin: string;
  username: string;
  password: string; // encrypted, base64
  created: number;
  lastUsed: number;
};
export type LoginStore = { version: 1; logins: StoredLogin[]; never: string[] };
export type SaveDecision = 'save' | 'update' | 'none' | 'never';
export type FieldRect = { x: number; y: number; width: number; height: number };

export const MAX_USERNAME = 1024;
export const MAX_PASSWORD = 4096;
const MAX_RECT = 10000;

export function emptyLoginStore(): LoginStore {
  return { version: 1, logins: [], never: [] };
}

/** The http(s) origin of `url` as the URL API writes it (default port dropped, IDN as punycode), else null. */
export function loginOrigin(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  return u.origin === 'null' ? null : u.origin;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function decodeLoginStore(raw: unknown): LoginStore {
  if (!isObj(raw)) return emptyLoginStore();
  const logins: StoredLogin[] = [];
  if (Array.isArray(raw.logins)) {
    for (const e of raw.logins) {
      if (!isObj(e)) continue;
      const { id, origin, username, password, created, lastUsed } = e;
      if (typeof id !== 'string' || typeof origin !== 'string' || typeof username !== 'string' || typeof password !== 'string') continue;
      if (!isNum(created) || !isNum(lastUsed)) continue;
      const o = loginOrigin(origin);
      if (o === null) continue;
      logins.push({ id, origin: o, username, password, created, lastUsed });
    }
  }
  const never: string[] = [];
  if (Array.isArray(raw.never)) {
    for (const n of raw.never) {
      const o = typeof n === 'string' ? loginOrigin(n) : null;
      if (o !== null && !never.includes(o)) never.push(o);
    }
  }
  return { version: 1, logins, never };
}

export function loginsFor(store: LoginStore, origin: string): StoredLogin[] {
  return store.logins.filter((l) => l.origin === origin).sort((a, b) => b.lastUsed - a.lastUsed);
}

export function saveDecision(
  store: LoginStore,
  origin: string,
  username: string,
  password: string,
  decrypt: (enc: string) => string | null,
): SaveDecision {
  if (store.never.includes(origin)) return 'never';
  const existing = store.logins.find((l) => l.origin === origin && l.username === username);
  if (!existing) return 'save';
  return decrypt(existing.password) === password ? 'none' : 'update';
}

export function upsertLogin(
  store: LoginStore,
  l: { origin: string; username: string; password: string },
  now: number,
  newId: () => string,
): LoginStore {
  const i = store.logins.findIndex((x) => x.origin === l.origin && x.username === l.username);
  if (i < 0) {
    const added: StoredLogin = { id: newId(), origin: l.origin, username: l.username, password: l.password, created: now, lastUsed: now };
    return { ...store, logins: [added, ...store.logins] };
  }
  const logins = store.logins.slice();
  logins[i] = { ...logins[i]!, password: l.password, lastUsed: now };
  return { ...store, logins };
}

export function touchLogin(store: LoginStore, id: string, now: number): LoginStore {
  const i = store.logins.findIndex((l) => l.id === id);
  if (i < 0) return store;
  const touched = { ...store.logins[i]!, lastUsed: now };
  return { ...store, logins: [touched, ...store.logins.filter((_, j) => j !== i)] };
}

export function removeLogin(store: LoginStore, id: string): LoginStore {
  if (!store.logins.some((l) => l.id === id)) return store;
  return { ...store, logins: store.logins.filter((l) => l.id !== id) };
}

export function addNever(store: LoginStore, origin: string): LoginStore {
  return store.never.includes(origin) ? store : { ...store, never: [...store.never, origin] };
}

export function removeNever(store: LoginStore, origin: string): LoginStore {
  return store.never.includes(origin) ? { ...store, never: store.never.filter((o) => o !== origin) } : store;
}

/** A form submission reported by a page: both fields strings, password non-empty, both within limits. */
export function parseSubmitted(raw: unknown): { username: string; password: string } | null {
  if (!isObj(raw)) return null;
  const { username, password } = raw;
  if (typeof username !== 'string' || typeof password !== 'string') return null;
  if (username.length > MAX_USERNAME || password.length === 0 || password.length > MAX_PASSWORD) return null;
  // The username is shown on the save sheet: no control characters or line separators, so no fake extra lines.
  return { username: username.replace(/[\p{Cc}\u2028\u2029]/gu, ''), password };
}

/**
 * A clicked login field: where it is, and whether a one-click fill may happen (every field the fill would write is empty,
 * and the field is plainly shown: not faded out under something else).
 */
export type FieldClick = FieldRect & { quick: boolean };

/** `parseFieldRect` plus `quick`, which is true only when the page sent exactly true. */
export function parseFieldClick(raw: unknown): FieldClick | null {
  const rect = parseFieldRect(raw);
  return rect && isObj(raw) ? { ...rect, quick: raw['quick'] === true } : null;
}

/**
 * What a click on a login field does: with exactly one login saved for the site and `quick` (an empty, plainly shown
 * field in the page's main frame, not yet filled this way on this page), it fills that login at once; with more, or
 * otherwise, it shows the menu; with none, nothing (the page learns nothing). The form is never submitted.
 */
export function fillAction(saved: number, quick: boolean): 'none' | 'fill' | 'menu' {
  if (saved === 0) return 'none';
  return saved === 1 && quick ? 'fill' : 'menu';
}

export function parseFieldRect(raw: unknown): FieldRect | null {
  if (!isObj(raw)) return null;
  const { x, y, width, height } = raw;
  if (!isNum(x) || !isNum(y) || !isNum(width) || !isNum(height)) return null;
  if (width < 0 || height < 0 || width > MAX_RECT || height > MAX_RECT) return null;
  return { x, y, width, height };
}
