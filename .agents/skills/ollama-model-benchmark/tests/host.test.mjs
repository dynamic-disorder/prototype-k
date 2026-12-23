// The host probe decides whether a model is worth loading at all, so its parsing
// and its arithmetic are pinned: a wrong byte count would pass a model that spills.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseNvidiaSmi, predictResidency, readHost } from '../scripts/lib/host.mjs';
import { residentVramBytes } from '../scripts/lib/ollama.mjs';

const MIB = 1024 * 1024;
const GIB = 1024 * 1024 * 1024;

test('two cards parse into their sizes and free memory', () => {
  const cards = parseNvidiaSmi(
    '0, NVIDIA GeForce RTX 3060, 12288, 126, 11990\n1, NVIDIA GeForce RTX 3060, 12288, 649, 11467',
  );
  assert.equal(cards.length, 2);
  assert.equal(cards[0].index, 0);
  assert.equal(cards[0].total_bytes, 12288 * MIB);
  assert.equal(cards[0].free_bytes, 11990 * MIB);
  assert.equal(cards[1].name, 'NVIDIA GeForce RTX 3060');
});

test('a driver that prints nothing yields no cards instead of throwing', () => {
  assert.deepEqual(parseNvidiaSmi(''), []);
  assert.deepEqual(parseNvidiaSmi('no devices were found'), []);
});

test('a model that fits the free memory after headroom is predicted on the card', () => {
  const host = { cards: [{ total_bytes: 24 * GIB, free_bytes: 23 * GIB }] };
  const predicted = predictResidency({ modelBytes: 15 * GIB, host });
  assert.equal(predicted.known, true);
  assert.equal(predicted.fits, true);
  assert.equal(predicted.spill_bytes, 0);
  assert.equal(predicted.gpu_share, 1);
});

test('a model larger than the cards is predicted to spill, with the amount', () => {
  const host = { cards: [{ total_bytes: 24 * GIB, free_bytes: 23 * GIB }] };
  const predicted = predictResidency({ modelBytes: 36 * GIB, host });
  assert.equal(predicted.known, true);
  assert.equal(predicted.fits, false);
  assert.equal(predicted.spill_bytes, 15 * GIB); // 36 GB against 23 GB free minus 2 GB of headroom
  assert.match(predicted.reason, /spills to the CPU/);
});

test('memory resident models hold counts as free once the server evicts it', () => {
  const host = { cards: [{ total_bytes: 24 * GIB, free_bytes: 4 * GIB }] };
  const predicted = predictResidency({ modelBytes: 5 * GIB, host, evictableBytes: 17 * GIB });
  assert.equal(predicted.known, true);
  assert.equal(predicted.fits, true);
  assert.equal(predicted.spill_bytes, 0);
  assert.match(predicted.reason, /freed/);
});

test('a warm second probe predicts the cold-case spill, not its own VRAM as unavailable', () => {
  const host = { cards: [{ total_bytes: 24 * GIB, free_bytes: 4 * GIB }] };
  const loaded = { models: [{ name: 'm', size: 36 * GIB, size_vram: 18 * GIB }] };
  const predicted = predictResidency({ modelBytes: 34.4 * GIB, host, evictableBytes: residentVramBytes(loaded) });
  assert.match(predicted.reason, /14\.4 GB spills to the CPU/);
  const ignored = predictResidency({ modelBytes: 34.4 * GIB, host, evictableBytes: 0 });
  assert.match(ignored.reason, /32\.4 GB spills to the CPU/);
});

test('the same model spills when nothing is holding the rest of the card', () => {
  const host = { cards: [{ total_bytes: 24 * GIB, free_bytes: 4 * GIB }] };
  const predicted = predictResidency({ modelBytes: 5 * GIB, host });
  assert.equal(predicted.fits, false);
  assert.ok(predicted.spill_bytes > 0);
});

test('a machine with no card memory says so rather than claiming a fit', () => {
  const predicted = predictResidency({ modelBytes: 36 * GIB, host: { cards: [] } });
  assert.equal(predicted.known, false);
  assert.match(predicted.reason, /cannot be predicted/);
});

test('readHost survives a machine without nvidia-smi', () => {
  const host = readHost(() => {
    throw new Error('nvidia-smi: not found');
  });
  assert.deepEqual(host.cards, []);
  assert.equal(host.source, 'none');
  assert.match(host.failure, /not found/);
  assert.ok(host.ram.total_bytes > 0);
});
