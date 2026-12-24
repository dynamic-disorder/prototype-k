import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { judgeOllamaContext, REQUIRED_OLLAMA_CONTEXT } from './ollama-context.mjs';

// One copy of the recorded payload: the benchmark skill's models.json, not a literal here.
const fit = JSON.parse(
  readFileSync(new URL('../../.agents/skills/ollama-model-benchmark/models.json', import.meta.url), 'utf8'),
).fit;

test('a machine at or above the required window passes', () => {
  assert.equal(judgeOllamaContext('49152', { platform: 'win32' }).status, 'ok');
  assert.equal(judgeOllamaContext('65536', { platform: 'win32' }).status, 'ok');
});

test('a smaller window fails and names the command', () => {
  const result = judgeOllamaContext('32768', { platform: 'win32' });
  assert.equal(result.status, 'ollama-env');
  assert.match(result.message, /below the 49152/);
  assert.match(result.message, /setx \/M OLLAMA_CONTEXT_LENGTH 49152/);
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

test('the requirement covers the adapter estimate, its reserve and the output cap', () => {
  // The pi-ai adapter's own estimate plus its 4,096 reserve and the 8,192 cap must fit; the gate
  // must not be padded far past that.
  const needed = fit.dsh_adapter_estimate_tokens + fit.adapter_reserve_tokens + fit.max_tokens;
  assert.ok(REQUIRED_OLLAMA_CONTEXT >= needed);
  assert.ok(REQUIRED_OLLAMA_CONTEXT < needed + 4096);
});
