import { app, type WebContents } from 'electron';
import { CertExceptions, type CertError } from '../core/netErrors.ts';
import { profileOfSession } from './sessions.ts';

/**
 * Certificates pages don't trust. Electron refuses them; a page's profile accepts one only after the user chose Proceed
 * on its not-private page (`core/netErrors.ts`), for this run. Chromium then remembers that choice in the profile's own
 * session, so the exception here is checked again only when it asks.
 */
const exceptions = new CertExceptions();
/** The last main-frame certificate error per page, for its error page (`did-fail-load` follows it). */
const lastError = new WeakMap<WebContents, CertError>();

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** Call once at startup. */
export function handleCertificateErrors(log: (msg: string) => void): void {
  app.on('certificate-error', (event, wc, url, error, certificate, callback, isMainFrame) => {
    event.preventDefault();
    const dir = profileOfSession(wc.session);
    const cert: CertError = { host: hostOf(url), error, fingerprint: certificate.fingerprint };
    if (dir !== null && cert.host !== '' && exceptions.allows(dir, cert)) {
      callback(true);
      return;
    }
    if (isMainFrame) lastError.set(wc, cert);
    else log(`refused a subresource with ${error} from ${cert.host || url}`);
    callback(false);
  });
}

/** The certificate error `wc`'s main frame last met, if it was for `url`'s host. */
export function certErrorFor(wc: WebContents, url: string): CertError | null {
  const cert = lastError.get(wc);
  return cert && cert.host === hostOf(url) ? cert : null;
}

/** Proceed on `wc`'s not-private page: trusts `cert` in the page's own profile. False if it may not be bypassed. */
export function trustCertificate(wc: WebContents, cert: CertError): boolean {
  const dir = profileOfSession(wc.session);
  return dir !== null && exceptions.allow(dir, cert);
}
