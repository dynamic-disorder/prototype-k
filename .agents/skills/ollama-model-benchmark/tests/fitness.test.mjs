// The fitness score is the only opinionated number in the skill, so its
// arithmetic is pinned: a changed weight must break a test, not a report.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fitness, band, WEIGHTS, SPEED_REFERENCE } from '../scripts/lib/fitness.mjs';

const strong = { purpose: 'chat', part: 1, ms: 1000, tokens: 40, servedContext: 32768, requiredContext: 30996 };

test('the published weights add up to one', () => {
  const total = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  assert.equal(Math.round(total * 100), 100);
});

test('a full pass at reference speed with a fitting window scores 100', () => {
  const scored = fitness(strong);
  assert.equal(scored.score, 100);
  assert.equal(scored.band, 'strong');
  assert.deepEqual(scored.components.map((c) => c.name), ['correctness', 'speed', 'fit']);
});

test('failure zeroes correctness and can never be workable', () => {
  const failed = fitness({ ...strong, part: 0 });
  assert.equal(failed.components[0].points, 0);
  assert.equal(failed.score, 40); // speed and window alone
  assert.equal(failed.band, 'unfit'); // gated on correctness, not on the number
});

test('half credit lands between pass and fail', () => {
  const half = fitness({ ...strong, part: 0.5 });
  assert.equal(half.components[0].points, 30);
  assert.ok(half.score > 40 && half.score < 100);
});

test('a window that cannot hold the prompt zeroes fit and names the cut', () => {
  const cut = fitness({ ...strong, servedContext: 16384, requiredContext: 30996 });
  const fit = cut.components.find((c) => c.name === 'fit');
  assert.equal(fit.value, 0);
  assert.match(fit.reason, /would be cut/);
  assert.equal(cut.score, 85);
});

test('slow generation costs the speed share, not correctness', () => {
  const slow = fitness({ ...strong, ms: 4000, tokens: 40 }); // 10 tok/s against a 30 tok/s reference
  assert.equal(slow.components[1].value, 0.33);
  assert.equal(slow.components[1].points, 8);
  assert.equal(slow.components[0].points, 60);
  assert.equal(slow.score, 83);
  assert.equal(slow.band, 'strong');
});

test('embedding is scored on latency because it has no token stream', () => {
  const fast = fitness({ purpose: 'embed', part: 1, ms: 900, tokens: 0 });
  const slow = fitness({ purpose: 'embed', part: 1, ms: 5000, tokens: 0 });
  assert.equal(fast.components[1].value, 1);
  assert.equal(slow.components[1].value, 0);
});

test('generation speed excludes the load, which is most of a cold call', () => {
  const cold = fitness({ ...strong, ms: 15000, evalMs: 1000, tokens: 30 });
  assert.equal(cold.components[1].value, 1);
  assert.match(cold.components[1].reason, /load excluded/);
  assert.equal(cold.score, 100);
});

test('an embedding model is not charged for the harness payload', () => {
  const embed = fitness({ purpose: 'embed', part: 1, ms: 900, tokens: 0, servedContext: 2048, requiredContext: 30996 });
  const fit = embed.components.find((c) => c.name === 'fit');
  assert.equal(fit.value, 1);
  assert.match(fit.reason, /does not travel/);
});

test('a model that cannot sit on the cards loses the fit share', () => {
  const onCard = { known: true, fits: true, spill_bytes: 0, model_bytes: 8_000_000_000, reason: 'fits' };
  const smallSpill = { known: true, fits: false, spill_bytes: 800_000_000, model_bytes: 8_000_000_000, reason: 'spills a little' };
  const bigSpill = { known: true, fits: false, spill_bytes: 4_000_000_000, model_bytes: 8_000_000_000, reason: 'spills a lot' };

  const fits = fitness({ ...strong, memory: onCard });
  const spills = fitness({ ...strong, memory: smallSpill });
  const buries = fitness({ ...strong, memory: bigSpill });

  assert.equal(fits.components[2].value, 1);
  assert.equal(spills.components[2].value, 0.5);
  assert.equal(buries.components[2].value, 0);
  assert.match(buries.components[2].reason, /spills a lot/);
});

test('the window and the cards are both required for a full fit', () => {
  const host = { known: true, fits: true, spill_bytes: 0, model_bytes: 8_000_000_000, reason: 'fits the cards' };
  const cut = fitness({ ...strong, servedContext: 16384, requiredContext: 30996, memory: host });
  assert.equal(cut.components[2].value, 0);
  assert.match(cut.components[2].reason, /would be cut/);
  assert.match(cut.components[2].reason, /fits the cards/);
});

test('an unmeasured window leaves fit neutral instead of guessing', () => {
  const unknown = fitness({ ...strong, servedContext: null, requiredContext: null });
  assert.equal(unknown.components[2].value, 1);
  assert.match(unknown.components[2].reason, /no window measured/);
});

test('bands are ordered and total', () => {
  assert.equal(band(100), 'strong');
  assert.equal(band(80), 'strong');
  assert.equal(band(79), 'workable');
  assert.equal(band(60), 'workable');
  assert.equal(band(59), 'weak');
  assert.equal(band(40), 'weak');
  assert.equal(band(39), 'unfit');
  assert.ok(SPEED_REFERENCE.chat > 0);
});
