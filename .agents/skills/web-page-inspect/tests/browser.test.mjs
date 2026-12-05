import test from 'node:test';
import assert from 'node:assert/strict';
import { candidates, resolveChromium } from '../lib/browser.mjs';

test('CHROMIUM_PATH is tried first', () => {
  const found = candidates({ env: { CHROMIUM_PATH: '/custom/chrome' }, platform: 'linux' });

  assert.equal(found[0], '/custom/chrome');
});

test('linux looks for the packaged names', () => {
  const found = candidates({ env: {}, platform: 'linux' });

  assert.ok(found.includes('/usr/bin/chromium'));
  assert.ok(found.includes('/usr/bin/google-chrome'));
});

test('windows looks under the program folders, for Chrome and Edge', () => {
  const found = candidates({ env: { ProgramFiles: 'C:/Program Files' }, platform: 'win32' });

  assert.ok(found.some((file) => file.endsWith('chrome.exe')));
  assert.ok(found.some((file) => file.endsWith('msedge.exe')));
});

test('the first candidate that exists wins', () => {
  const exists = (file) => file === '/usr/bin/google-chrome';

  assert.equal(resolveChromium({ env: {}, platform: 'linux', exists }), '/usr/bin/google-chrome');
});

test('no browser on the machine resolves to null, not a guess', () => {
  assert.equal(resolveChromium({ env: {}, platform: 'linux', exists: () => false }), null);
});
