import { randomBytes } from 'node:crypto';
import { closeSync, createReadStream, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { protocol, type Session } from 'electron';
import { isPdfFile } from '../core/downloads.ts';
import { PDF_SCHEME, pdfFileOf, pdfUrl } from '../core/pdfUrl.ts';

/*
 * Downloaded PDFs open in tabs at superbrowser-pdf: URLs (see core/pdfUrl.ts), served from the downloads folder by
 * each profile session's own handler. Never at file: URLs, which can read local files.
 */

const KEY_BYTES = 32;
let key: Uint8Array | null = null;
let downloadsDir: () => string = () => '';
let log: (msg: string) => void = () => {};

/** Call before the app is ready: the scheme serves PDFs to the viewer, with an opaque origin (not a standard scheme). */
export function registerPdfScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: PDF_SCHEME, privileges: { stream: true } }]);
}

/** Call once at startup, before the first profile session: loads (or makes) the URL key in `userData`. */
export function configurePdfFiles(userData: string, downloads: () => string, logger: (msg: string) => void): void {
  downloadsDir = downloads;
  log = logger;
  const file = path.join(userData, 'pdf-url.key');
  try {
    const existing = readFileSync(file);
    if (existing.length === KEY_BYTES) {
      key = new Uint8Array(existing);
      return;
    }
  } catch {
    // none yet
  }
  key = new Uint8Array(randomBytes(KEY_BYTES));
  try {
    writeFileSync(file, key, { mode: 0o600 });
  } catch (e) {
    log(`could not save the PDF URL key (PDF tabs won't reopen after a relaunch): ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Whether `file` is a regular file holding a PDF (name and header); false when it can't be read. */
export function isPdfOnDisk(file: string): boolean {
  let fd: number | null = null;
  try {
    if (!statSync(file).isFile()) return false;
    fd = openSync(file, 'r');
    const head = new Uint8Array(1024);
    const n = readSync(fd, head, 0, head.length, 0);
    return isPdfFile(path.basename(file), head.subarray(0, n));
  } catch {
    return false;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/** The tab URL of downloaded PDF `file` (in the downloads folder) for profile `dir`, or null. */
export function pdfUrlFor(dir: string, file: string): string | null {
  if (!key || path.dirname(file) !== downloadsDir()) return null;
  try {
    return pdfUrl(key, dir, path.basename(file));
  } catch {
    return null;
  }
}

const notFound = (): Response =>
  new Response('This PDF is no longer in your Downloads folder.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });

/** Serves profile `dir`'s PDF URLs in session `s`: only a valid token's PDF in the downloads folder, else 404. */
export function servePdfFiles(s: Session, dir: string): void {
  s.protocol.handle(PDF_SCHEME, (request) => {
    const name = key && request.method === 'GET' ? pdfFileOf(key, dir, request.url) : null;
    const file = name === null ? null : path.join(downloadsDir(), name);
    if (file === null || !isPdfOnDisk(file)) {
      log(`refused ${request.url.slice(0, 200)} (profile ${dir}): not a downloaded PDF`);
      return notFound();
    }
    const body = Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>;
    return new Response(body, { headers: { 'content-type': 'application/pdf', 'x-content-type-options': 'nosniff' } });
  });
}
