import type { SuperbrowserApi } from '../preload/ui.ts';
import type { ErrorPageInfo } from '../shared/types.ts';
import { icon } from './parts/icons.ts';

declare global {
  interface Window { superbrowser: SuperbrowserApi }
}

/**
 * The error page over a tab whose page failed to load (main's ErrorView). A network error offers Reload; an untrusted
 * certificate offers Back to safety, and under Advanced, Proceed when main says it may be bypassed. Every button
 * names the failure it was shown for (`seq`), so main ignores a click meant for an older one.
 */
const sb = window.superbrowser;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const page = el('page');
const iconBox = el('icon');
const advanced = el<HTMLButtonElement>('advanced');
const reload = el<HTMLButtonElement>('reload');
const back = el<HTMLButtonElement>('back');
const details = el('details');
const proceed = el<HTMLButtonElement>('proceed');
let shown: ErrorPageInfo | null = null;

function showDetails(open: boolean): void {
  details.hidden = !open;
  advanced.setAttribute('aria-expanded', String(open));
  advanced.textContent = open ? 'Hide advanced' : 'Advanced';
}

function render(info: ErrorPageInfo | null): void {
  const same = shown !== null && info !== null && shown.seq === info.seq;
  shown = info;
  page.hidden = info === null;
  if (info === null || same) return;
  const cert = info.kind === 'cert';
  page.classList.toggle('cert', cert);
  iconBox.replaceChildren(icon(cert ? 'alert' : 'pageError'));
  el('title').textContent = info.title;
  el('message').textContent = info.message;
  el('code').textContent = info.code;
  el('details-text').textContent = info.details;
  proceed.textContent = `Proceed to ${info.host} (unsafe)`;
  proceed.hidden = !info.proceed;
  advanced.hidden = back.hidden = !cert;
  reload.hidden = cert;
  showDetails(false);
  window.scrollTo(0, 0);
}

advanced.addEventListener('click', () => showDetails(details.hidden));
reload.addEventListener('click', () => sb.send({ type: 'reload' }));
back.addEventListener('click', () => { if (shown) sb.send({ type: 'errorBack', seq: shown.seq }); });
proceed.addEventListener('click', () => { if (shown?.proceed) sb.send({ type: 'errorProceed', seq: shown.seq }); });

sb.onErrorPage(render);
