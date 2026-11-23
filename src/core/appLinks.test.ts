import test from 'node:test';
import assert from 'node:assert/strict';
import { appLinkKey, appLinkPolicy, appLinkScheme, schemeOfKey } from './appLinks.ts';

const BAMBU = 'bambustudioopen://open?file=https%3A%2F%2Fmakerworld.bblmanager.com%2Fmodel.3mf';

test('appLinkScheme: another app\'s scheme, lower-cased', () => {
  assert.deepEqual(
    [BAMBU, 'BambuStudio://open', 'zoommtg://zoom.us/join?confno=1', 'slack://open', 'mailto:a@b.c', 'tel:+15551234', 'vscode://file/x', 'ms-teams:/l/chat'].map(appLinkScheme),
    ['bambustudioopen', 'bambustudio', 'zoommtg', 'slack', 'mailto', 'tel', 'vscode', 'ms-teams'],
  );
});

test('appLinkScheme: pages the browser loads itself, and non-URLs, are not app links', () => {
  const urls = ['https://makerworld.com/', 'HTTP://x.test', 'about:blank', 'blob:https://a.test/1', 'data:text/html,hi', 'file:///etc/passwd',
    'javascript:alert(1)', 'view-source:https://a.test', 'chrome://settings', 'devtools://devtools', 'wss://a.test', '', 'not a url', '://x'];
  assert.deepEqual(urls.map(appLinkScheme), urls.map(() => null));
});

test('appLinkPolicy: mailto and news open at once, other apps ask, Chrome\'s denylist and browser pages never open', () => {
  const urls = ['mailto:a@b.c', 'news:comp.lang', 'snews:x', BAMBU, 'zoommtg://zoom.us/join', 'tel:+1', 'shell:startup', 'vbscript:x', 'ms-msdt:x', 'search-ms:q', 'https://a.test', 'javascript:alert(1)', 'file:///x', ''];
  assert.deepEqual(urls.map(appLinkPolicy), ['allow', 'allow', 'allow', 'ask', 'ask', 'ask', 'deny', 'deny', 'deny', 'deny', 'deny', 'deny', 'deny', 'deny']);
});

test('appLinkKey and schemeOfKey round-trip; other keys have no scheme', () => {
  assert.deepEqual([schemeOfKey(appLinkKey('bambustudioopen')), schemeOfKey('notifications'), schemeOfKey('media:video')], ['bambustudioopen', null, null]);
});
