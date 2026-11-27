/**
 * What the address field shows, like Chrome: a load the user started (typed in the field, a bookmark or history row)
 * shows its URL at once, not the old page's until the new one commits. Loads a page starts itself (link clicks,
 * redirects by script) keep the committed URL until they commit, so a page can't make the field show another site.
 * A load that fails keeps its URL shown (the tab shows no page), so a typo can be corrected. Per tab, never saved.
 */

/**
 * `load`: the user started loading `url`; `committed`: a page committed (main frame); `failed`: the main frame's load
 * failed (not aborted); `stopped`: loading ended.
 */
export type AddressEvent = { type: 'load'; url: string } | { type: 'committed' } | { type: 'failed' } | { type: 'stopped' };
export type Pending = { url: string; failed: boolean } | null;

export function nextPending(p: Pending, e: AddressEvent): Pending {
  switch (e.type) {
    case 'load': return { url: e.url, failed: false };
    case 'committed': return null;
    case 'failed': return p && { url: p.url, failed: true };
    // Ended without a page: aborted or a download shows the old page's URL again; a failure keeps its own.
    case 'stopped': return p?.failed ? p : null;
  }
}

export function addressUrl(committed: string, p: Pending): string {
  return p?.url ?? committed;
}
