// Fitness of a model for one purpose, as a 0-100 score with its parts shown.
// Binary pass/fail cannot rank two models that both pass; a score can, and the
// components say why, so a number is never trusted without its reasons.

export const WEIGHTS = Object.freeze({
  correctness: 0.6,
  speed: 0.25,
  fit: 0.15,
});

/** Observed generation speed that earns full speed credit, per purpose. */
export const SPEED_REFERENCE = Object.freeze({
  tools: 30,
  chat: 30,
  vision: 25,
  translate: 30,
  classify: 60,
});

/** Embedding has no token stream: its credit is latency, full under 1 s, zero at 5 s. */
export const EMBED_LATENCY = Object.freeze({ full_ms: 1000, zero_ms: 5000 });

/**
 * The purposes the harness prompt travels through. Only these are charged for the
 * window: an embedding model is never handed the DSH instruction payload, and
 * charging it would mark a perfectly good embedder unfit.
 */
export const FIT_PURPOSES = Object.freeze(['tools', 'chat', 'translate', 'classify']);

const clamp01 = (n) => Math.min(1, Math.max(0, n));

/**
 * Scores one measurement.
 *
 * @param {object} input
 * @param {string} input.purpose    which probe produced the evidence
 * @param {number} input.part       1 when the probe's whole job passed, 0.5 for a first half only, 0 otherwise
 * @param {number} input.ms         wall time of the probe
 * @param {number} input.evalMs     generation time from the server's own counter, zero when unread
 * @param {number} input.tokens     generated tokens, zero when the purpose has none
 * @param {number|null} input.servedContext  the context the server served, when measured
 * @param {number|null} input.requiredContext  payload plus output cap, when the fit matters
 * @param {{known: boolean, fits: boolean, spill_bytes: number, model_bytes: number, reason: string}|null} input.memory
 *        what the driver says about the cards, from `predictResidency`
 */
export function fitness({ purpose, part, ms, tokens, evalMs = 0, servedContext = null, requiredContext = null, memory = null }) {
  const components = [];

  const correctness = clamp01(part ?? 0);
  components.push({
    name: 'correctness',
    weight: WEIGHTS.correctness,
    value: +correctness.toFixed(2),
    points: Math.round(WEIGHTS.correctness * correctness * 100),
    reason: correctness === 1 ? 'probe passed' : correctness > 0 ? 'probe passed its first half only' : 'probe failed',
  });

  // Speed over generation only: a cold call's wall time is mostly the weights
  // arriving, and reporting that as throughput makes a warm model look faster.
  const reference = SPEED_REFERENCE[purpose] ?? 30;
  let speed = 0;
  let speedReason;
  if (purpose === 'embed') {
    const { full_ms, zero_ms } = EMBED_LATENCY;
    speed = clamp01((zero_ms - ms) / (zero_ms - full_ms));
    speedReason = `${ms} ms for two vectors`;
  } else {
    const generationMs = evalMs > 0 ? evalMs : ms;
    const perSecond = generationMs > 0 ? (tokens / generationMs) * 1000 : 0;
    speed = clamp01(perSecond / reference);
    speedReason = `${perSecond.toFixed(1)} tok/s against a ${reference} tok/s reference, load excluded`;
  }
  components.push({
    name: 'speed',
    weight: WEIGHTS.speed,
    value: +speed.toFixed(2),
    points: Math.round(WEIGHTS.speed * speed * 100),
    reason: speedReason,
  });

  // Fit has two halves: the window the prompt travels through, and the cards the
  // weights have to sit on. The weaker half is the answer.
  let fit = 1;
  const fitReasons = [];

  if (FIT_PURPOSES.includes(purpose)) {
    if (servedContext != null && requiredContext != null) {
      const windowFits = servedContext >= requiredContext;
      fit = Math.min(fit, windowFits ? 1 : 0);
      fitReasons.push(
        windowFits
          ? `serves ${servedContext}, needs ${requiredContext}`
          : `serves ${servedContext}, needs ${requiredContext}: the prompt would be cut`,
      );
    } else {
      fitReasons.push('no window measured for this purpose');
    }
  } else {
    fitReasons.push('the harness prompt does not travel through this purpose');
  }

  if (memory?.known) {
    // A small spill is a slowdown; a large one is a different machine. Half credit keeps the
    // difference visible without pretending a model that spills 40% is fit.
    const memoryValue = memory.fits ? 1 : memory.spill_bytes <= 0.25 * memory.model_bytes ? 0.5 : 0;
    fit = Math.min(fit, memoryValue);
    fitReasons.push(memory.reason);
  }

  components.push({
    name: 'fit',
    weight: WEIGHTS.fit,
    value: fit,
    points: Math.round(WEIGHTS.fit * fit * 100),
    reason: fitReasons.join('; '),
  });

  const score = Math.round(components.reduce((sum, c) => sum + c.points, 0));
  // A model that cannot do the job is never workable, however fast it is: the
  // band is gated on correctness, and the number alone is not a verdict.
  const verdict = correctness === 0 ? 'unfit' : band(score);
  return { score, band: verdict, components };
}

export function band(score) {
  if (score >= 80) return 'strong';
  if (score >= 60) return 'workable';
  if (score >= 40) return 'weak';
  return 'unfit';
}

/** One row per model and purpose, sorted so the best candidate reads first. */
export function rank(rows) {
  return [...rows].sort((a, b) => (b.fitness?.score ?? -1) - (a.fitness?.score ?? -1));
}
