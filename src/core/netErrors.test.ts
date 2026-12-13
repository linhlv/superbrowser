import test from 'node:test';
import assert from 'node:assert/strict';
import { canProceed, CertExceptions, certErrorCode, errorPage, isCertError, isLocalNetworkHost, type CertError } from './netErrors.ts';

test('local network hosts: private, loopback and link-local addresses, localhost, single-label and local names', () => {
  for (const host of [
    '192.168.5.1', '10.0.0.1', '172.16.0.1', '172.31.255.254', '127.0.0.1', '169.254.1.1', '100.64.0.1', '100.127.255.1',
    'localhost', 'app.localhost', 'router', 'nas.local', 'printer.lan', 'box.home.arpa', 'svc.internal', 'ROUTER.LOCAL',
    '[::1]', '[fe80::1]', '[fd12:3456::1]', '[fc00::1]', '::1',
  ]) assert.equal(isLocalNetworkHost(host), true, host);
});

test('internet hosts are not local', () => {
  for (const host of [
    'example.com', 'mail.google.com', '8.8.8.8', '172.32.0.1', '172.15.0.1', '192.169.0.1', '100.128.0.1', '11.0.0.1',
    '[2001:4860::8888]', '', '999.1.1.1', '1.2.3', 'evil.local.example.com',
  ]) assert.equal(isLocalNetworkHost(host), false, host);
});

test('certificate error codes: Electron reports net::ERR_… or ERR_…', () => {
  assert.equal(certErrorCode('net::ERR_CERT_AUTHORITY_INVALID'), 'ERR_CERT_AUTHORITY_INVALID');
  assert.equal(certErrorCode('ERR_CERT_DATE_INVALID'), 'ERR_CERT_DATE_INVALID');
  assert.equal(isCertError(-202), true);
  assert.equal(isCertError(-200), true);
  assert.equal(isCertError(-299), true);
  assert.equal(isCertError(-105), false);
  assert.equal(isCertError(-300), false);
});

test('Proceed is offered for the errors Chrome lets you bypass, on local network hosts only', () => {
  assert.equal(canProceed('net::ERR_CERT_AUTHORITY_INVALID', '192.168.5.1'), true);
  assert.equal(canProceed('ERR_CERT_COMMON_NAME_INVALID', 'router.lan'), true);
  assert.equal(canProceed('ERR_CERT_DATE_INVALID', 'localhost'), true);
  // Revoked or malformed certificates are never bypassed, even at home.
  assert.equal(canProceed('net::ERR_CERT_REVOKED', '192.168.5.1'), false);
  assert.equal(canProceed('net::ERR_CERT_INVALID', '192.168.5.1'), false);
  assert.equal(canProceed('net::ERR_CERT_CONTAINS_ERRORS', '192.168.5.1'), false);
  // Internet hosts may require HTTPS (HSTS), which Electron doesn't tell us: no Proceed.
  assert.equal(canProceed('net::ERR_CERT_AUTHORITY_INVALID', 'mail.google.com'), false);
});

const ROUTER: CertError = { host: '192.168.5.1', error: 'net::ERR_CERT_AUTHORITY_INVALID', fingerprint: 'sha256/abc' };

test('a certificate exception holds for its profile, host, certificate and error only', () => {
  const ex = new CertExceptions();
  assert.equal(ex.allows('Default', ROUTER), false);
  assert.equal(ex.allow('Default', ROUTER), true);
  assert.equal(ex.allows('Default', ROUTER), true);
  assert.equal(ex.allows('Default', { ...ROUTER, error: 'ERR_CERT_AUTHORITY_INVALID' }), true, 'same error, other spelling');
  assert.equal(ex.allows('Profile 1', ROUTER), false, 'another profile');
  assert.equal(ex.allows('Default', { ...ROUTER, host: '192.168.5.2' }), false, 'another host');
  assert.equal(ex.allows('Default', { ...ROUTER, fingerprint: 'sha256/xyz' }), false, 'another certificate');
  assert.equal(ex.allows('Default', { ...ROUTER, error: 'net::ERR_CERT_DATE_INVALID' }), false, 'another error');
});

test('an exception that may not be made is refused', () => {
  const ex = new CertExceptions();
  assert.equal(ex.allow('Default', { ...ROUTER, host: 'mail.google.com' }), false);
  assert.equal(ex.allows('Default', { ...ROUTER, host: 'mail.google.com' }), false);
  assert.equal(ex.allow('Default', { ...ROUTER, error: 'net::ERR_CERT_REVOKED' }), false);
});

test('a certificate failure shows the not-private page, with Proceed when it may be bypassed', () => {
  const page = errorPage({ code: -202, description: 'ERR_CERT_AUTHORITY_INVALID', url: 'https://192.168.5.1/' }, ROUTER);
  assert.equal(page.kind, 'cert');
  assert.equal(page.title, 'Your connection is not private');
  assert.equal(page.host, '192.168.5.1');
  assert.equal(page.code, 'NET::ERR_CERT_AUTHORITY_INVALID');
  assert.equal(page.proceed, true);
  assert.match(page.details, /not trusted by your computer/);
});

test('a certificate failure on an internet host explains why there is no Proceed', () => {
  const cert = { ...ROUTER, host: 'bank.example.com' };
  const page = errorPage({ code: -202, description: 'ERR_CERT_AUTHORITY_INVALID', url: 'https://bank.example.com/' }, cert);
  assert.equal(page.proceed, false);
  assert.match(page.details, /only on your local network/);
});

test('a certificate failure without the certificate (not recorded) has no Proceed', () => {
  const page = errorPage({ code: -201, description: 'ERR_CERT_DATE_INVALID', url: 'https://192.168.5.1/' }, null);
  assert.equal(page.kind, 'cert');
  assert.equal(page.proceed, false);
  assert.match(page.details, /expired/);
});

test('a certificate recorded for another URL host is not used', () => {
  const page = errorPage({ code: -202, description: 'ERR_CERT_AUTHORITY_INVALID', url: 'https://10.0.0.1/' }, ROUTER);
  assert.equal(page.proceed, false);
});

test('network failures get Chrome-like titles and messages', () => {
  const at = (code: number, description: string) => errorPage({ code, description, url: 'https://shop.example.com/cart' }, null);
  assert.deepEqual(
    [at(-105, 'ERR_NAME_NOT_RESOLVED').title, at(-105, 'ERR_NAME_NOT_RESOLVED').message],
    ['This site can’t be reached', 'Check if there is a typo in shop.example.com.'],
  );
  assert.equal(at(-106, 'ERR_INTERNET_DISCONNECTED').title, 'No internet');
  assert.equal(at(-102, 'ERR_CONNECTION_REFUSED').message, 'shop.example.com refused to connect.');
  assert.equal(at(-118, 'ERR_CONNECTION_TIMED_OUT').message, 'shop.example.com took too long to respond.');
  assert.equal(at(-310, 'ERR_TOO_MANY_REDIRECTS').title, 'This page isn’t working');
  assert.equal(at(-113, 'ERR_SSL_VERSION_OR_CIPHER_MISMATCH').title, 'This site can’t provide a secure connection');
  const other = at(-999, 'ERR_SOMETHING');
  assert.equal(other.kind, 'net');
  assert.equal(other.title, 'This site can’t be reached');
  assert.match(other.message, /https:\/\/shop\.example\.com\/cart might be temporarily down/);
  assert.equal(other.code, 'ERR_SOMETHING');
  assert.equal(other.proceed, false);
});

test('a URL without a host is named whole', () => {
  const page = errorPage({ code: -105, description: 'ERR_NAME_NOT_RESOLVED', url: 'not a url' }, null);
  assert.equal(page.host, 'not a url');
});
