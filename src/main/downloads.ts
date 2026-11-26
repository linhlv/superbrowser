import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { shell, type DownloadItem } from 'electron';
import { allowAutoOpen, recordDownload, removeDownload, uniqueDownloadPath } from '../core/downloads.ts';
import { isPdfOnDisk } from './pdfFiles.ts';
import type { DownloadState } from '../shared/types.ts';

export type DownloadsContext = {
  log: (msg: string) => void;
  /** Where downloads are saved (`app.getPath('downloads')`). */
  downloadsDir(): string;
  profileName(dir: string): string;
  /** The sidebar's list changed (a copy; at most ~4 calls a second while bytes arrive). */
  onDownloadsChanged(list: DownloadState[]): void;
  notify(title: string, body: string): void;
  /** Opens saved PDF `file` in a new tab of profile `dir` (at a superbrowser-pdf: URL, never file:). */
  openPdf(dir: string, file: string): void;
  /** The profile whose tabs are on screen, if any. */
  shownProfile(): string | null;
};

/** Progress pushes to the UI are coalesced to one per this many ms; starts, ends and cancels go at once. */
const PUSH_INTERVAL_MS = 250;

/**
 * Every profile's downloads: saved without asking into the downloads folder under a unique name, kept in
 * one list (each profile's newest 20 of this run, hidden profiles included; the sidebar shows the shown
 * profile's), with a notification naming the profile when one completes.
 */
export class Downloads {
  private readonly ctx: DownloadsContext;
  private list: DownloadState[] = [];
  /** Save paths of downloads still running: taken, though the file may not exist yet. */
  private readonly reserved = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Per profile, when PDFs last opened on their own (`allowAutoOpen`). */
  private readonly autoOpened = new Map<string, number[]>();

  constructor(ctx: DownloadsContext) {
    this.ctx = ctx;
  }

  /**
   * Call from the session's `will-download`, synchronously (the save path must be set before it returns). `pageUrl` is
   * the URL of the page that started it: a PDF the page itself is (the viewer's Download button) is saved, not reopened.
   */
  track(item: DownloadItem, dir: string, pageUrl: string | null): void {
    const savePath = uniqueDownloadPath(this.ctx.downloadsDir(), item.getFilename(), (p) => existsSync(p) || this.reserved.has(p));
    item.setSavePath(savePath);
    this.reserved.add(savePath);
    const id = randomUUID();
    const filename = path.basename(savePath);
    let pdf = false; // known once it is saved
    const snapshot = (): DownloadState => ({
      id, dir, filename, path: savePath, state: item.getState(), received: item.getReceivedBytes(), total: item.getTotalBytes(), pdf,
    });
    this.ctx.log(`downloading ${item.getURL().slice(0, 200)} to ${savePath} (profile ${dir})`);
    this.record(snapshot(), true);
    item.on('updated', () => this.record(snapshot(), false));
    item.once('done', (_e, state) => {
      this.reserved.delete(savePath);
      pdf = state === 'completed' && isPdfOnDisk(savePath);
      this.record(snapshot(), true);
      if (state !== 'completed') {
        this.ctx.log(`download of ${filename} ${state}`);
        return;
      }
      // A downloaded PDF opens in a tab, like a PDF link; a page saving itself doesn't (it is already open). The
      // notification is left out only when the PDF opened on screen.
      const opened = pdf && item.getURL() !== pageUrl && this.mayAutoOpen(dir);
      if (opened) this.ctx.openPdf(dir, savePath);
      if (!opened || this.ctx.shownProfile() !== dir) this.ctx.notify(`Downloaded ${filename}`, `Profile: ${this.ctx.profileName(dir)}`);
    });
  }

  /** A finished PDF in the list was clicked: opens it in a new tab of its profile. Anything else is ignored. */
  open(id: string): void {
    const d = this.list.find((x) => x.id === id);
    if (!d || !d.pdf || !isPdfOnDisk(d.path)) {
      this.ctx.log(`ignored opening download ${id.slice(0, 64)} (unknown, unfinished, gone or not a PDF)`);
      return;
    }
    this.ctx.openPdf(d.dir, d.path);
  }

  private mayAutoOpen(dir: string): boolean {
    const next = allowAutoOpen(this.autoOpened.get(dir) ?? [], Date.now());
    if (!next) {
      this.ctx.log(`not opening another downloaded PDF in profile ${dir}: too many in a minute`);
      return false;
    }
    this.autoOpened.set(dir, next);
    return true;
  }

  /** Shows a listed download in Finder; ids not in the list (unknown, or older than its profile's newest 20) are ignored. */
  reveal(id: string): void {
    const d = this.list.find((x) => x.id === id);
    if (!d) {
      this.ctx.log(`ignored reveal of unknown download ${id.slice(0, 64)}`);
      return;
    }
    if (existsSync(d.path)) shell.showItemInFolder(d.path);
    else void shell.openPath(path.dirname(d.path)); // cancelled or not written yet: the folder it would be in
  }

  /** Takes a finished download off the list (its file stays); running and unknown ids are ignored. */
  remove(id: string): void {
    const next = removeDownload(this.list, id);
    if (next === this.list) {
      this.ctx.log(`ignored removal of download ${id.slice(0, 64)} (unknown or still running)`);
      return;
    }
    this.list = next;
    this.push();
  }

  private record(d: DownloadState, now: boolean): void {
    this.list = recordDownload(this.list, d);
    if (now) this.push();
    else this.timer ??= setTimeout(() => this.push(), PUSH_INTERVAL_MS);
  }

  private push(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.ctx.onDownloadsChanged([...this.list]);
  }
}
