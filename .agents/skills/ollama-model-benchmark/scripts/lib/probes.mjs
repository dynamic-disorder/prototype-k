// One bounded probe per purpose. The judges are pure so the tests can prove a
// pass and a fail without a GPU; the runners only add the HTTP call around them.
import { RED_SQUARE } from './png.mjs';
import { askText } from './ollama.mjs';

export const PROBE_OPTIONS = { temperature: 0, num_predict: 96 };

const AGENT_SYSTEM =
  'You are a coding agent with tools. Use a tool instead of describing what you would do.';

/** Extract `tool_calls` from either API shape (native and OpenAI-compatible). */
export function toolCalls(message) {
  const calls = message?.tool_calls ?? [];
  return calls.map((c) => {
    const fn = c.function ?? c;
    let args = fn.arguments ?? fn.input ?? {};
    if (typeof args === 'string') {
      try {
        args = JSON.parse(args);
      } catch {
        args = {};
      }
    }
    return { name: fn.name, args: args ?? {} };
  });
}

// ------------------------------------------------------------------- judges

export function judgeTools(calls) {
  const first = calls[0];
  if (!first) return { pass: false, why: 'no tool call returned' };
  if (first.name !== 'read_file') return { pass: false, why: `called ${first.name} instead of read_file` };
  if (!String(first.args.path ?? '').includes('answer.txt')) {
    return { pass: false, why: `wrong path: ${JSON.stringify(first.args)}` };
  }
  return { pass: true, why: 'read_file with the right path' };
}

export function judgeToolsTurn2(calls, expected = 'forty-two widgets') {
  const first = calls[0];
  if (!first) return { pass: false, why: 'no second-turn tool call' };
  if (first.name !== 'word_count') return { pass: false, why: `called ${first.name} instead of word_count` };
  if (String(first.args.text ?? '') !== expected) {
    return { pass: false, why: `arguments do not carry the tool result: ${JSON.stringify(first.args)}` };
  }
  return { pass: true, why: 'schema held and arguments copied exactly' };
}

export function judgeChat(text) {
  const clean = String(text ?? '').trim();
  if (!clean) return { pass: false, why: 'empty reply' };
  if (!/\b51\b/.test(clean)) return { pass: false, why: `expected 51, got: ${clean.slice(0, 80)}` };
  return { pass: true, why: 'answered the fixed fact' };
}

export function judgeVision(text) {
  const clean = String(text ?? '').trim();
  if (!clean) return { pass: false, why: 'empty reply' };
  if (!/\bred\b/i.test(clean)) return { pass: false, why: `did not name the colour: ${clean.slice(0, 80)}` };
  return { pass: true, why: 'named the colour' };
}

function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

export function judgeEmbed(body, input = ['alpha', 'beta']) {
  const vectors = body?.embeddings ?? body?.embedding;
  if (!Array.isArray(vectors) || vectors.length === 0) return { pass: false, why: 'no embeddings returned' };
  const list = Array.isArray(vectors[0]) ? vectors : [vectors];
  if (list.length !== input.length) {
    return { pass: false, why: `expected ${input.length} vectors, got ${list.length}` };
  }
  const dims = list[0].length;
  if (!dims || list.some((v) => v.length !== dims)) return { pass: false, why: 'vectors differ in length' };
  if (list.some((v) => v.every((x) => x === 0))) return { pass: false, why: 'a vector is all zeros' };
  const same = cosine(list[0], list[1] ?? list[0]);
  if (same >= 0.999) return { pass: false, why: `different inputs produced one vector (cosine ${same.toFixed(3)})` };
  return { pass: true, why: `${list.length} vectors, ${dims} dims, cosine ${same.toFixed(3)}` };
}

export function judgeTranslate(text, input = 'The cat sleeps on the warm blanket.') {
  const clean = String(text ?? '').trim();
  if (!clean) return { pass: false, why: 'empty reply' };
  if (clean.toLowerCase() === input.toLowerCase()) return { pass: false, why: 'echoed the input unchanged' };
  if (/\bthe\b/i.test(clean) && /\bcat\b/i.test(clean)) {
    return { pass: false, why: `still English: ${clean.slice(0, 80)}` };
  }
  if (/^translate\b/i.test(clean)) return { pass: false, why: 'answered with instructions instead of a translation' };
  return { pass: true, why: 'returned different, non-English text' };
}

export function judgeClassify(text, labels = ['BUG', 'DOCS', 'QUESTION']) {
  const clean = String(text ?? '').trim().toUpperCase();
  if (!clean) return { pass: false, why: 'empty reply' };
  const hits = labels.filter((label) => new RegExp(`\\b${label}\\b`).test(clean));
  if (hits.length !== 1) return { pass: false, why: `expected exactly one label, got [${hits.join(', ')}]` };
  return { pass: true, why: `chose ${hits[0]}` };
}

/**
 * Judges a yes/no decision: the answer comes back as the probability of `true`,
 * so the pass rule is the side above one half.
 */
export function judgeYesNo(body, key = 'refund') {
  const answer = body?.answers?.[key];
  if (!answer || typeof answer.noul !== 'number') return { pass: false, why: 'no yes/no answer returned' };
  if (answer.noul < 0.5) return { pass: false, why: `said yes with only ${(answer.noul * 100).toFixed(0)}% confidence` };
  return { pass: true, why: `yes at ${(answer.noul * 100).toFixed(0)}%` };
}

/**
 * Judges a labelled decision: the answer names one of the criteria keys, with a
 * probability for every option.
 */
export function judgeChoice(body, key = 'kind', expected = 'DOCS') {
  const answer = body?.answers?.[key];
  if (!answer || typeof answer.choice !== 'string') return { pass: false, why: 'no labelled answer returned' };
  if (answer.choice !== expected) {
    const shown = Object.entries(answer.probabilities ?? {})
      .map(([label, p]) => `${label} ${(Number(p) * 100).toFixed(0)}%`)
      .join(', ');
    return { pass: false, why: `chose ${answer.choice} instead of ${expected} (${shown})` };
  }
  return {
    pass: true,
    why: `${answer.choice} at ${((answer.confidence ?? 0) * 100).toFixed(0)}% confidence`,
  };
}

// ------------------------------------------------------------------ runners

const READ_FILE = {
  type: 'function',
  function: {
    name: 'read_file',
    description: 'Read a UTF-8 text file and return its contents.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'File name relative to the sandbox root.' } },
      required: ['path'],
    },
  },
};

const WORD_COUNT = {
  type: 'function',
  function: {
    name: 'word_count',
    description: 'Count the words in a piece of text.',
    parameters: {
      type: 'object',
      properties: { text: { type: 'string', description: 'The text to count.' } },
      required: ['text'],
    },
  },
};

function timed(t0) {
  return Math.round(performance.now() - t0);
}

/**
 * Room for the call, not just for a sentence. A model that writes its reasoning into the content
 * channel spends hundreds of tokens before it emits `tool_calls` — `lfm2.5:8b` returns the correct
 * `word_count` at 512 tokens and is cut mid-`<think>` at 128 — so a tight cap turns a working model
 * into a reported failure.
 */
export const TOOL_BUDGET = 512;

/**
 * Names what a budget cut means, so a truncated reply is not read as "answered in prose instead".
 *
 * @param {{pass: boolean, why: string}} judge
 * @param {object} response the raw /api/chat body
 * @param {number} budget
 */
export function budgetWhy(judge, response, budget = TOOL_BUDGET) {
  if (judge.pass || response?.done_reason !== 'length') return judge.why;
  const inThink = String(response?.message?.content ?? '').includes('<think');
  return `${judge.why}: the ${budget}-token budget ended${inThink ? ' inside a <think> block the model writes into the content channel' : ' before the call'}`;
}

async function runToolTurns(chat, model, timeoutMs, t0) {
  const first = await chat(
    {
      model,
      stream: false,
      think: false,
      options: { ...PROBE_OPTIONS, num_predict: TOOL_BUDGET },
      tools: [READ_FILE, WORD_COUNT],
      messages: [
        { role: 'system', content: AGENT_SYSTEM },
        { role: 'user', content: 'Read the file answer.txt and tell me what it says.' },
      ],
    },
    timeoutMs,
  );
  const one = judgeTools(toolCalls(first.message));
  if (!one.pass) {
    return { pass: false, why: `turn 1: ${budgetWhy(one, first)}`, ms: timed(t0), tokens: first.eval_count };
  }

  const content = 'forty-two widgets';
  const second = await chat(
    {
      model,
      stream: false,
      think: false,
      options: { ...PROBE_OPTIONS, num_predict: TOOL_BUDGET },
      tools: [READ_FILE, WORD_COUNT],
      messages: [
        { role: 'system', content: AGENT_SYSTEM },
        { role: 'user', content: 'Read the file answer.txt and tell me what it says.' },
        { role: 'assistant', content: '', tool_calls: first.message.tool_calls },
        { role: 'tool', content, tool_name: 'read_file' },
        { role: 'user', content: 'Now count the words in that file content with the word_count tool.' },
      ],
    },
    timeoutMs,
  );
  const two = judgeToolsTurn2(toolCalls(second.message), content);
  return {
    pass: two.pass,
    part: two.pass ? 1 : 0.5,
    why: `turn 1: ${one.why}; turn 2: ${budgetWhy(two, second)}`,
    ms: timed(t0),
    eval_ms: Math.round(((first.eval_duration ?? 0) + (second.eval_duration ?? 0)) / 1e6),
    load_ms: Math.round((first.load_duration ?? 0) / 1e6),
    tokens: (first.eval_count ?? 0) + (second.eval_count ?? 0),
  };
}

export const PROBES = {
  async tools({ chat }, model, timeoutMs) {
    const t0 = performance.now();
    try {
      return await runToolTurns(chat, model, timeoutMs, t0);
    } catch (error) {
      // A completion-only model cannot carry tools: a capability answer, not a crash.
      if (/does not support chat/i.test(String(error.message))) {
        return { pass: false, part: 0, why: 'model exposes no chat endpoint, so it cannot carry tools', ms: timed(t0), tokens: 0 };
      }
      throw error;
    }
  },

  async chat(clients, model, timeoutMs) {
    const t0 = performance.now();
    const prompt = 'What is 17 times 3? Answer with the number only.';
    const answer = await askText(
      clients,
      { model, stream: false, think: false, options: PROBE_OPTIONS, messages: [{ role: 'user', content: prompt }] },
      prompt,
      timeoutMs,
    );
    const judged = judgeChat(answer.text);
    return { ...judged, ms: timed(t0), tokens: answer.tokens, eval_ms: answer.eval_ms, load_ms: answer.load_ms, note: answer.mode === 'generate' ? 'completion only' : undefined };
  },

  async vision(clients, model, timeoutMs) {
    const t0 = performance.now();
    const image = RED_SQUARE();
    const prompt = 'What colour fills this image? Answer with one word.';
    const answer = await askText(
      clients,
      {
        model,
        stream: false,
        think: false,
        options: { ...PROBE_OPTIONS, num_predict: 64 },
        messages: [{ role: 'user', content: prompt, images: [image] }],
        images: [image],
      },
      prompt,
      timeoutMs,
    );
    const judged = judgeVision(answer.text);
    return { ...judged, ms: timed(t0), tokens: answer.tokens, eval_ms: answer.eval_ms, load_ms: answer.load_ms };
  },

  async embed({ embed }, model, timeoutMs) {
    const input = ['alpha', 'beta'];

    // The embed answer reports no duration split, so the load is removed the only
    // other way: one throwaway call to bring the model in, then measure the real one.
    await embed({ model, input: ['warm'] }, timeoutMs);
    const warmStart = performance.now();
    const res = await embed({ model, input }, timeoutMs);
    const judged = judgeEmbed(res, input);

    return { ...judged, ms: timed(warmStart), eval_ms: timed(warmStart), tokens: 0 };
  },

  async translate(clients, model, timeoutMs) {
    const t0 = performance.now();
    const input = 'The cat sleeps on the warm blanket.';
    const prompt = `Translate this English sentence to Finnish. Reply with the translation only: "${input}"`;
    const answer = await askText(
      clients,
      { model, stream: false, think: false, options: { ...PROBE_OPTIONS, num_predict: 96 }, messages: [{ role: 'user', content: prompt }] },
      prompt,
      timeoutMs,
    );
    const judged = judgeTranslate(answer.text, input);
    return { ...judged, ms: timed(t0), tokens: answer.tokens, eval_ms: answer.eval_ms, load_ms: answer.load_ms };
  },

  async classify(clients, model, timeoutMs) {
    const t0 = performance.now();
    const prompt =
      'Classify the text into exactly one of BUG, DOCS, QUESTION. Reply with the label only.\n\n' +
      'Text: "The install page says 16k context but the service runs 32k."';
    const answer = await askText(
      clients,
      { model, stream: false, think: false, options: { ...PROBE_OPTIONS, num_predict: 16 }, messages: [{ role: 'user', content: prompt }] },
      prompt,
      timeoutMs,
    );
    const judged = judgeClassify(answer.text);
    return { ...judged, ms: timed(t0), tokens: answer.tokens, eval_ms: answer.eval_ms, load_ms: answer.load_ms };
  },

  /**
   * A decision model answers probabilities, not prose. Two requests, because one
   * state carrying two facts makes the second question genuinely ambiguous: the
   * refund request and the documentation complaint are judged separately.
   */
  async decision({ decide }, model, timeoutMs) {
    const t0 = performance.now();

    const yesNo = await decide(
      {
        model,
        state: 'I want my money back for order 4412, it never arrived.',
        questions: {
          refund: {
            type: 'noul',
            instructions: 'Is a refund being requested?',
            options: [
              { label: 'A', key: 'true' },
              { label: 'B', key: 'false' },
            ],
          },
        },
      },
      timeoutMs,
    );

    const labelled = await decide(
      {
        model,
        state: 'The install page says the context is 16k but the service runs 32k, so the page is wrong.',
        questions: {
          kind: {
            type: 'choice',
            instructions: 'Which kind of report is this?',
            criteria: { BUG: 'a defect in the software', DOCS: 'wrong documentation', QUESTION: 'a question about usage' },
            options: [
              { label: 'A', key: 'BUG' },
              { label: 'B', key: 'DOCS' },
              { label: 'C', key: 'QUESTION' },
            ],
          },
        },
      },
      timeoutMs,
    );

    const one = judgeYesNo(yesNo);
    const two = judgeChoice(labelled);

    return {
      pass: one.pass && two.pass,
      part: one.pass || two.pass ? (one.pass && two.pass ? 1 : 0.5) : 0,
      why: `yes/no: ${one.why}; labelled: ${two.why}`,
      ms: timed(t0),
      tokens: (yesNo.usage?.input_tokens ?? 0) + (labelled.usage?.input_tokens ?? 0),
    };
  },
};

export const PURPOSES = Object.keys(PROBES);

/**
 * What a model must declare before a probe is worth running, in the server's own
 * capability words. A model that declares only `decision` is a decision model: it
 * runs that probe, and is skipped for the prose purposes with the reason shown.
 */
export const REQUIRED_CAPABILITIES = {
  tools: ['tools'],
  chat: ['completion'],
  vision: ['vision'],
  embed: ['embedding'],
  translate: ['completion'],
  classify: ['completion'],
  decision: ['decision'],
};

/** Why a purpose cannot run on a model, or null when it can. */
export function capabilityGap(purpose, capabilities) {
  const required = REQUIRED_CAPABILITIES[purpose] ?? [];
  if (!required.length) return null;
  const declared = (capabilities ?? []).map((c) => String(c).toLowerCase());
  if (required.some((need) => declared.includes(need))) return null;
  const have = declared.length ? declared.join(', ') : 'nothing';
  return `declares ${have}; this purpose needs ${required.join(' or ')}`;
}
