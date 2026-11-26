import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Downloaded PDFs open in a tab at `superbrowser-pdf://<token>/<file name>`, never at a file: URL (a file: page can
 * read local files and other sites, so a PDF's link to an HTML file saved beside it would get that power). The scheme
 * is not a standard one, so the page's origin is opaque, and its handler serves only the one named PDF in the
 * downloads folder. The token is an HMAC of the profile and file name under a key kept in the app's data folder:
 * pages can't make one up, a link inside the PDF to another name fails, and tabs still open after a relaunch.
 */
export const PDF_SCHEME = 'superbrowser-pdf';

const TOKEN_HEX = 32;
const PATTERN = new RegExp(`^${PDF_SCHEME}://([0-9a-f]{${TOKEN_HEX}})/([^/?#]+)(?:[?#].*)?$`);

/** A plain file name in the downloads folder: no path separators, no `.`/`..`, no NUL. */
function isPlainName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[/\\\u0000]/.test(name);
}

function token(key: Uint8Array, dir: string, name: string): string {
  return createHmac('sha256', key).update(`${dir}\u0000${name}`).digest('hex').slice(0, TOKEN_HEX);
}

/** The tab URL for downloaded file `name` of profile `dir`. Throws for a name that isn't a plain file name. */
export function pdfUrl(key: Uint8Array, dir: string, name: string): string {
  if (!isPlainName(name)) throw new Error(`not a plain file name: ${JSON.stringify(name)}`);
  return `${PDF_SCHEME}://${token(key, dir, name)}/${encodeURIComponent(name)}`;
}

/** The file name a `pdfUrl` of profile `dir` names, or null when the URL isn't one (wrong token, profile, or shape). */
export function pdfFileOf(key: Uint8Array, dir: string, url: string): string | null {
  const m = PATTERN.exec(url);
  if (!m) return null;
  let name: string;
  try {
    name = decodeURIComponent(m[2]!);
  } catch {
    return null;
  }
  if (!isPlainName(name)) return null;
  const want = Buffer.from(token(key, dir, name));
  const got = Buffer.from(m[1]!);
  return want.length === got.length && timingSafeEqual(want, got) ? name : null;
}
