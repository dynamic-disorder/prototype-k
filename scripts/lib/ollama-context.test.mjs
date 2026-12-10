import { test } from 'node:test';
import assert from 'node:assert/strict';

import { judgeOllamaContext, REQUIRED_OLLAMA_CONTEXT } from './ollama-context.mjs';

test('a machine at or above the required window passes', () => {
  assert.equal(judgeOllamaContext('32768', { platform: 'win32' }).status, 'ok');
  assert.equal(judgeOllamaContext('40960', { platform: 'win32' }).status, 'ok');
});

test('a smaller window fails and names the command', () => {
  const result = judgeOllamaContext('16384', { platform: 'win32' });
  assert.equal(result.status, 'ollama-env');
  assert.match(result.message, /below the 32768/);
  assert.match(result.message, /setx \/M OLLAMA_CONTEXT_LENGTH 32768/);
});

test('an unset or unreadable value fails rather than passing quietly', () => {
  assert.equal(judgeOllamaContext(null, { platform: 'win32' }).status, 'ollama-env');
  assert.equal(judgeOllamaContext('', { platform: 'win32' }).status, 'ollama-env');
  assert.equal(judgeOllamaContext('lots', { platform: 'win32' }).status, 'ollama-env');
});

test('another platform is reported as not checked, never as a pass', () => {
  const result = judgeOllamaContext(null, { platform: 'linux' });
  assert.equal(result.status, 'skipped');
  assert.match(result.message, /service unit/);
});

test('the requirement is the payload plus the output cap', () => {
  // 22,804 tokens of harness prompt and an 8,192-token cap cannot fit fewer than 32,768.
  assert.ok(REQUIRED_OLLAMA_CONTEXT >= 22804 + 8192);
  assert.ok(REQUIRED_OLLAMA_CONTEXT < 22804 + 8192 + 4096);
});
