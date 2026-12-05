/**
 * Find the Chromium the skill drives. Playwright's own browser is never downloaded: the machine's
 * Chromium, Chrome or Edge is used, so the install is the package alone.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Environment override, then the usual install locations for the platform. */
export function candidates({ env = process.env, platform = process.platform } = {}) {
  const found = [];

  if (env.CHROMIUM_PATH) {
    found.push(env.CHROMIUM_PATH);
  }

  if (platform === 'win32') {
    for (const root of [env['ProgramFiles'], env['ProgramFiles(x86)'], env.LOCALAPPDATA]) {
      if (!root) continue;
      found.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      found.push(path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
      found.push(path.join(root, 'Chromium', 'Application', 'chrome.exe'));
    }
  } else if (platform === 'darwin') {
    found.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    found.push('/Applications/Chromium.app/Contents/MacOS/Chromium');
    found.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    found.push('/usr/bin/chromium');
    found.push('/usr/bin/chromium-browser');
    found.push('/usr/bin/google-chrome');
    found.push('/usr/bin/google-chrome-stable');
    found.push('/usr/bin/microsoft-edge');
    found.push('/snap/bin/chromium');
  }

  return [...new Set(found)];
}

/**
 * The first candidate that exists, or `null` when none does.
 *
 * @param {{env?: object, platform?: string, exists?: (file: string) => boolean}} [options] Overrides for a test.
 * @returns {string|null}
 */
export function resolveChromium({ env = process.env, platform = process.platform, exists = fs.existsSync } = {}) {
  return candidates({ env, platform }).find((file) => exists(file)) ?? null;
}
