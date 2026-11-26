import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { profileDataDir } from '../core/bookmarkStore.ts';
import {
  addNever,
  decodeLoginStore,
  emptyLoginStore,
  loginsFor,
  removeLogin,
  removeNever,
  saveDecision,
  touchLogin,
  upsertLogin,
  type LoginStore,
  type SaveDecision,
} from '../core/logins.ts';
import { writeFileAtomic } from '../core/store.ts';
import type { LoginRow } from '../shared/types.ts';

export type LoginCrypto = {
  available(): boolean;
  encrypt(plain: string): string;
  /** Throws if it can't. */
  decrypt(enc: string): string;
};

/** Each profile's saved logins: `<baseDir>/Profiles/<dir>/logins.json`, passwords encrypted by `crypto`. Loaded on first use, cached, written at once on every change. */
export class Logins {
  private readonly baseDir: string;
  private readonly log: (msg: string) => void;
  private readonly crypto: LoginCrypto;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly stores = new Map<string, LoginStore>();

  constructor(baseDir: string, log: (msg: string) => void, crypto: LoginCrypto, now: () => number = Date.now, newId: () => string = randomUUID) {
    this.baseDir = baseDir;
    this.log = log;
    this.crypto = crypto;
    this.now = now;
    this.newId = newId;
  }

  canSave(): boolean {
    try {
      return this.crypto.available();
    } catch {
      return false;
    }
  }

  list(dir: string): LoginRow[] {
    return this.store(dir)
      .logins.map(toRow)
      .sort((a, b) => b.lastUsed - a.lastUsed);
  }

  forOrigin(dir: string, origin: string): LoginRow[] {
    return loginsFor(this.store(dir), origin).map(toRow);
  }

  decision(dir: string, origin: string, username: string, password: string): SaveDecision {
    if (!this.canSave()) return 'none';
    return saveDecision(this.store(dir), origin, username, password, (enc) => this.tryDecrypt(enc));
  }

  save(dir: string, origin: string, username: string, password: string): boolean {
    if (!this.canSave()) return false;
    let enc: string;
    try {
      enc = this.crypto.encrypt(password);
    } catch (e) {
      this.log(`Could not encrypt a login: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    this.update(dir, (s) => upsertLogin(s, { origin, username, password: enc }, this.now(), this.newId));
    return true;
  }

  never(dir: string, origin: string): void {
    this.update(dir, (s) => addNever(s, origin));
  }

  neverList(dir: string): string[] {
    return this.store(dir).never.slice();
  }

  removeNever(dir: string, origin: string): void {
    this.update(dir, (s) => removeNever(s, origin));
  }

  password(dir: string, id: string): string | null {
    const l = this.store(dir).logins.find((x) => x.id === id);
    return l ? this.tryDecrypt(l.password) : null;
  }

  markUsed(dir: string, id: string): void {
    this.update(dir, (s) => touchLogin(s, id, this.now()));
  }

  remove(dir: string, id: string): boolean {
    const before = this.store(dir);
    this.update(dir, (s) => removeLogin(s, id));
    return this.store(dir) !== before;
  }

  private tryDecrypt(enc: string): string | null {
    try {
      return this.crypto.decrypt(enc);
    } catch {
      return null;
    }
  }

  private file(dir: string): string {
    return path.join(profileDataDir(this.baseDir, dir), 'logins.json');
  }

  private store(dir: string): LoginStore {
    let s = this.stores.get(dir);
    if (!s) {
      s = this.load(this.file(dir));
      this.stores.set(dir, s);
    }
    return s;
  }

  private update(dir: string, fn: (s: LoginStore) => LoginStore): void {
    const current = this.store(dir);
    const next = fn(current);
    if (next === current) return;
    writeFileAtomic(this.file(dir), JSON.stringify(next, null, 2));
    this.stores.set(dir, next);
  }

  private load(file: string): LoginStore {
    const setAside = (): void => {
      try {
        fs.renameSync(file, `${file}.corrupt-${this.now()}`);
      } catch {
        // best effort
      }
    };
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.log(`Could not read ${file}`);
        setAside();
      }
      return emptyLoginStore();
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      this.log(`Corrupt ${file}, set aside`);
      setAside();
      return emptyLoginStore();
    }
    // A newer app's store is kept whole, not decoded and rewritten as version 1.
    if (typeof raw === 'object' && raw !== null && 'version' in raw && raw.version !== 1) {
      this.log(`${file} has unknown version ${JSON.stringify(raw.version)}, set aside`);
      setAside();
      return emptyLoginStore();
    }
    return decodeLoginStore(raw);
  }
}

const toRow = (l: { id: string; origin: string; username: string; lastUsed: number }): LoginRow => ({
  id: l.id,
  origin: l.origin,
  username: l.username,
  lastUsed: l.lastUsed,
});
