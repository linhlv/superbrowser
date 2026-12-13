import type { ErrorPageInfo } from '../shared/types.ts';

/**
 * What a tab shows when its page fails to load (Electron has no Chrome error page): Chrome's titles and messages for
 * network errors, and its "Your connection is not private" page for a certificate it doesn't trust, with Proceed when
 * the error may be bypassed.
 *
 * Chrome refuses Proceed on sites that require HTTPS (HSTS) and for hard failures (revoked, malformed). Electron
 * doesn't say whether a site requires HTTPS, so Proceed is offered only on the local network (a router, a NAS, a dev
 * server), where that doesn't apply, and only for the errors Chrome lets you bypass.
 */

/** A certificate error the page's profile saw for `host` (Electron's `certificate-error`). */
export type CertError = { host: string; error: string; fingerprint: string };
/** A main-frame load that failed: `did-fail-load`'s code, its short name (`ERR_…`) and the URL. */
export type LoadFailure = { code: number; description: string; url: string };

/** `net::ERR_CERT_…` (certificate-error) or `ERR_CERT_…` (did-fail-load): the `ERR_…` name. */
export function certErrorCode(error: string): string {
  return error.replace(/^net::/, '');
}

/** Chromium's certificate errors are -200 to -299. */
export function isCertError(code: number): boolean {
  return code <= -200 && code >= -299;
}

/** Those Chrome lets you bypass when the site doesn't require HTTPS (content/browser/ssl/ssl_manager.cc). */
const BYPASSABLE: ReadonlySet<string> = new Set([
  'ERR_CERT_COMMON_NAME_INVALID', 'ERR_CERT_DATE_INVALID', 'ERR_CERT_AUTHORITY_INVALID', 'ERR_CERT_WEAK_SIGNATURE_ALGORITHM',
  'ERR_CERT_WEAK_KEY', 'ERR_CERT_NAME_CONSTRAINT_VIOLATION', 'ERR_CERT_VALIDITY_TOO_LONG', 'ERR_CERTIFICATE_TRANSPARENCY_REQUIRED',
  'ERR_CERT_SYMANTEC_LEGACY',
]);

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const LOCAL_SUFFIXES = ['.localhost', '.local', '.lan', '.home.arpa', '.internal'];

/**
 * A host on the local network (a URL's `hostname`; IPv6 in brackets or not): private, loopback, link-local and
 * shared (100.64/10) IPv4, IPv6 loopback, unique-local and link-local, `localhost`, a single-label name (`router`), or
 * a name under `.local`, `.lan`, `.home.arpa`, `.internal` or `.localhost`.
 */
export function isLocalNetworkHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (h === '') return false;
  const v4 = IPV4.exec(h);
  if (v4) {
    const [a = 0, b = 0, c = 0, d = 0] = v4.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n > 255)) return false;
    return a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127);
  }
  if (h.includes(':')) {
    const v6 = h.replace(/^\[|\]$/g, '');
    return v6 === '::1' || /^f[cd][0-9a-f]{2}:/.test(v6) || /^fe[89ab][0-9a-f]:/.test(v6);
  }
  if (/^[0-9.]+$/.test(h)) return false; // not an IPv4 address after all
  if (!h.includes('.')) return true;
  return LOCAL_SUFFIXES.some((s) => h.endsWith(s));
}

/** Whether the not-private page offers Proceed for `error` on `host`. */
export function canProceed(error: string, host: string): boolean {
  return BYPASSABLE.has(certErrorCode(error)) && isLocalNetworkHost(host);
}

/**
 * Certificates the user chose to trust after all (Proceed), per profile, for this run only: the exact host,
 * certificate and error. Never one `canProceed` refuses.
 */
export class CertExceptions {
  private readonly keys = new Set<string>();

  /** Returns false (and trusts nothing) when this error may not be bypassed. */
  allow(dir: string, cert: CertError): boolean {
    if (!canProceed(cert.error, cert.host)) return false;
    this.keys.add(keyOf(dir, cert));
    return true;
  }

  allows(dir: string, cert: CertError): boolean {
    return this.keys.has(keyOf(dir, cert));
  }
}

const keyOf = (dir: string, c: CertError): string => JSON.stringify([dir, c.host.toLowerCase(), certErrorCode(c.error), c.fingerprint]);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** Why the certificate isn't trusted, after "This server could not prove that it is <host>; ". */
function certReason(error: string): string {
  switch (error) {
    case 'ERR_CERT_AUTHORITY_INVALID': return 'its security certificate is not trusted by your computer’s operating system';
    case 'ERR_CERT_COMMON_NAME_INVALID': return 'its security certificate is for another site';
    case 'ERR_CERT_DATE_INVALID': return 'its security certificate has expired or isn’t valid yet';
    case 'ERR_CERT_WEAK_SIGNATURE_ALGORITHM':
    case 'ERR_CERT_WEAK_KEY': return 'its security certificate uses weak security';
    case 'ERR_CERT_REVOKED': return 'its security certificate has been revoked';
    default: return `its security certificate has a problem (${error})`;
  }
}

/** Title and message per network error (Chrome's wording); anything else gets the generic "can't be reached". */
const NET_TEXT: Record<number, (host: string, url: string) => [string, string]> = {
  [-106]: () => ['No internet', 'Try checking the network cables, modem and router, or reconnecting to Wi‑Fi.'],
  [-105]: (h) => ['This site can’t be reached', `Check if there is a typo in ${h}.`],
  [-137]: (h) => ['This site can’t be reached', `Check if there is a typo in ${h}.`],
  [-102]: (h) => ['This site can’t be reached', `${h} refused to connect.`],
  [-118]: (h) => ['This site can’t be reached', `${h} took too long to respond.`],
  [-7]: (h) => ['This site can’t be reached', `${h} took too long to respond.`],
  [-101]: () => ['This site can’t be reached', 'The connection was reset.'],
  [-109]: (h) => ['This site can’t be reached', `${h} is unreachable.`],
  [-104]: (h) => ['This site can’t be reached', `${h} is unreachable.`],
  [-21]: () => ['Your connection was interrupted', 'A network change was detected.'],
  [-100]: (h) => ['This page isn’t working', `${h} didn’t send any data.`],
  [-324]: (h) => ['This page isn’t working', `${h} didn’t send any data.`],
  [-310]: (h) => ['This page isn’t working', `${h} redirected you too many times.`],
  [-107]: (h) => ['This site can’t provide a secure connection', `${h} sent an invalid response.`],
  [-113]: (h) => ['This site can’t provide a secure connection', `${h} uses an unsupported protocol.`],
};

/**
 * The error page for a failed load. `cert` is the certificate error recorded for the tab, used only when it is for the
 * failed URL's host.
 */
export function errorPage(f: LoadFailure, cert: CertError | null): Omit<ErrorPageInfo, 'seq'> {
  const urlHost = hostOf(f.url);
  const host = urlHost || f.url;
  if (isCertError(f.code)) {
    const c = cert && urlHost !== '' && cert.host.toLowerCase() === urlHost.toLowerCase() ? cert : null;
    const error = certErrorCode(c?.error ?? f.description);
    const proceed = c !== null && canProceed(c.error, c.host);
    const clock = error === 'ERR_CERT_DATE_INVALID' ? ', an attacker intercepting your connection, or your computer’s clock being wrong' : ' or an attacker intercepting your connection';
    let details = `This server could not prove that it is ${host}; ${certReason(error)}. This may be caused by a misconfiguration${clock}.`;
    if (!BYPASSABLE.has(error)) details += ` You can’t continue to ${host}: this problem can’t be bypassed.`;
    else if (!isLocalNetworkHost(urlHost)) {
      details += ` Superbrowser offers to continue only on your local network (a router, a NAS, a local server), because it can’t tell whether ${host} requires a secure connection.`;
    }
    return {
      kind: 'cert',
      title: 'Your connection is not private',
      message: `Attackers might be trying to steal your information from ${host} (for example, passwords, messages, or credit cards).`,
      details,
      host,
      code: `NET::${error}`,
      proceed,
    };
  }
  const text = NET_TEXT[f.code];
  const [title, message] = text
    ? text(host, f.url)
    : ['This site can’t be reached', `The webpage at ${f.url} might be temporarily down or it may have moved permanently to a new web address.`];
  return { kind: 'net', title, message, details: '', host, code: f.description, proceed: false };
}
