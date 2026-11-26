// Heuristics that pick the username and password fields of a login form.
// Pure: the frame preload builds the FieldInfo list from a form's inputs.

export type FieldInfo = { type: string; name: string; id: string; autocomplete: string; visible: boolean };
export type LoginFields = { username: number | null; password: number };

const TEXT_LIKE = new Set(['text', 'email', 'tel', '']);

function tokens(field: FieldInfo): string[] {
  return field.autocomplete.toLowerCase().split(/\s+/).filter(Boolean);
}

function isPassword(field: FieldInfo): boolean {
  return field.visible && field.type.toLowerCase() === 'password';
}

function isTextLike(field: FieldInfo): boolean {
  return field.visible && TEXT_LIKE.has(field.type.toLowerCase());
}

function hasUsernameHint(field: FieldInfo): boolean {
  if (!field.visible || isPassword(field)) return false;
  const t = tokens(field);
  return t.includes('username') || t.includes('email');
}

function choosePassword(fields: readonly FieldInfo[], purpose: 'save' | 'fill'): number | null {
  const passwords: number[] = [];
  fields.forEach((field, i) => { if (isPassword(field)) passwords.push(i); });
  if (passwords.length === 0) return null;
  const fresh = passwords.find((i) => tokens(fields[i]).includes('new-password'));
  if (fresh !== undefined) return fresh;
  return purpose === 'save' ? passwords[passwords.length - 1] : passwords[0];
}

export function findLoginFields(fields: readonly FieldInfo[], purpose: 'save' | 'fill'): LoginFields | null {
  const password = choosePassword(fields, purpose);
  if (password === null) return null;
  let hinted: number | null = null;
  let nearest: number | null = null;
  for (let i = 0; i < password; i++) {
    if (hasUsernameHint(fields[i])) hinted = i;
    if (isTextLike(fields[i])) nearest = i;
  }
  return { username: hinted ?? nearest, password };
}

const SEARCHY = /search|query|^q$/i;
const USERNAMEY = /user|email|e-mail|login|account|identifier|phone/i;

// Without a password field a field needs a hint, so a search box never counts.
function isUsernameOnlyCandidate(field: FieldInfo): boolean {
  if (!isTextLike(field) && !hasUsernameHint(field)) return false;
  if (!field.visible || field.type.toLowerCase() === 'search') return false;
  if (SEARCHY.test(field.name) || SEARCHY.test(field.id)) return false;
  return field.type.toLowerCase() === 'email' || hasUsernameHint(field)
    || USERNAMEY.test(field.name) || USERNAMEY.test(field.id);
}

// Username-first step of a two-step login: no visible password field yet.
export function findUsernameOnly(fields: readonly FieldInfo[]): number | null {
  if (fields.some(isPassword)) return null;
  const found = fields.findIndex(isUsernameOnlyCandidate);
  return found >= 0 ? found : null;
}

export function fieldRole(fields: readonly FieldInfo[], index: number): 'username' | 'password' | null {
  if (index < 0 || index >= fields.length) return null;
  const found = findLoginFields(fields, 'fill');
  if (found) {
    if (found.password === index) return 'password';
    return found.username === index ? 'username' : null;
  }
  return findUsernameOnly(fields) === index ? 'username' : null;
}
