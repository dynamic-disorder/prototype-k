// The host the models run on: the cards as the driver reports them, and whether a
// model can be expected to sit in their memory before anything is loaded.
import { execFileSync } from 'node:child_process';
import { totalmem, freemem } from 'node:os';

const BYTES_PER_MIB = 1024 * 1024;

/** Kept clear for the KV cache: a model that fills the last byte of VRAM cannot run a prompt. */
export const HEADROOM_BYTES = 2 * 1024 * 1024 * 1024;

/**
 * Parses `nvidia-smi --query-gpu=index,name,memory.total,memory.used,memory.free --format=csv,noheader,nounits`.
 *
 * @param {string} text the command's output
 * @returns {Array<{index: number, name: string, total_bytes: number, used_bytes: number, free_bytes: number}>}
 */
export function parseNvidiaSmi(text) {
  const cards = [];

  for (const line of String(text ?? '').split(/\r?\n/)) {
    const cells = line.split(',').map((cell) => cell.trim());
    if (cells.length < 5) continue;

    const [index, name, total, used, free] = cells;
    const read = (value) => {
      const number = Number(value);
      return Number.isFinite(number) ? Math.round(number * BYTES_PER_MIB) : null;
    };

    const totalBytes = read(total);
    if (totalBytes === null) continue;

    cards.push({
      index: Number(index),
      name,
      total_bytes: totalBytes,
      used_bytes: read(used) ?? 0,
      free_bytes: read(free) ?? totalBytes,
    });
  }

  return cards;
}

/**
 * Reads the driver and the operating system. A machine without `nvidia-smi` is a
 * normal answer, not an error: the probe records that the cards are unknown.
 *
 * @param {(command: string, args: string[]) => string} [run] a runner, for tests
 */
export function readHost(run = defaultRun) {
  const ram = { total_bytes: totalmem(), free_bytes: freemem() };
  try {
    const cards = parseNvidiaSmi(
      run('nvidia-smi', [
        '--query-gpu=index,name,memory.total,memory.used,memory.free',
        '--format=csv,noheader,nounits',
      ]),
    );
    return { cards, ram, source: cards.length ? 'nvidia-smi' : 'none', failure: null };
  } catch (error) {
    return { cards: [], ram, source: 'none', failure: `nvidia-smi did not run: ${error.message}` };
  }
}

function defaultRun(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', timeout: 15_000 });
}

/**
 * Whether a model can be expected to sit on the cards, given what the driver reports now.
 *
 * `evictableBytes` is the VRAM resident models hold that the server frees to make room. The
 * measured model counts too when it is already loaded: its residency lowered the reported free
 * VRAM by the same amount, so counting it cancels that drop and a warm and a cold estimate agree.
 * Free VRAM alone answers the wrong question: on a machine that holds one model at a time, a warm
 * 27B leaves 4 GB free, so a 5 GB model is predicted to spill and then loads at 100% GPU anyway.
 *
 * @param {{modelBytes: number, host: object, headroomBytes?: number, evictableBytes?: number}} input
 */
export function predictResidency({ modelBytes, host, headroomBytes = HEADROOM_BYTES, evictableBytes = 0 }) {
  const freeBytes = (host?.cards ?? []).reduce((sum, card) => sum + (card.free_bytes ?? 0), 0);
  const totalBytes = (host?.cards ?? []).reduce((sum, card) => sum + (card.total_bytes ?? 0), 0);

  if (!freeBytes) {
    return {
      known: false,
      reason: 'no card memory was reported, so residency cannot be predicted',
      free_bytes: 0,
      total_bytes: totalBytes,
    };
  }

  const available = Math.max(freeBytes + evictableBytes - headroomBytes, 0);
  const spill = Math.max(modelBytes - available, 0);
  const fits = spill === 0;

  return {
    known: true,
    fits,
    model_bytes: modelBytes,
    free_bytes: freeBytes,
    evictable_bytes: evictableBytes,
    total_bytes: totalBytes,
    available_bytes: available,
    spill_bytes: spill,
    gpu_share: modelBytes > 0 ? +(Math.min(available / modelBytes, 1)).toFixed(2) : 0,
    reason: fits
      ? `${gib(modelBytes)} fits ${gib(available)} of free memory after ${gib(headroomBytes)} of headroom${evictableBytes ? `, once ${gib(evictableBytes)} held by resident models is freed` : ''}`
      : `${gib(modelBytes)} needs ${gib(available)} of free memory after headroom${evictableBytes ? ` and eviction (${gib(evictableBytes)} held by resident models)` : ''}, so about ${gib(spill)} spills to the CPU`,
  };
}

function gib(bytes) {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
