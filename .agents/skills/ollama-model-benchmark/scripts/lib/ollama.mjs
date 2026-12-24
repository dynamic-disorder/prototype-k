// Ollama HTTP client and the fit arithmetic. No dependencies: Node 18+ fetch.

export const DEFAULT_BASE = 'http://127.0.0.1:11434';

export function client(base = DEFAULT_BASE) {
  const root = String(base).replace(/\/+$/, '');

  async function post(path, body, timeoutMs) {
    const res = await fetch(root + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}: ${text.slice(0, 200)}`);
    return JSON.parse(text);
  }

  async function get(path) {
    const res = await fetch(root + path, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
    return res.json();
  }

  return {
    base: root,
    chat: (body, timeoutMs = 600_000) => post('/api/chat', body, timeoutMs),
    generate: (body, timeoutMs = 600_000) => post('/api/generate', body, timeoutMs),
    decide: (body, timeoutMs = 600_000) => post('/v1/systemone', body, timeoutMs),
    embed: (body, timeoutMs = 300_000) => post('/api/embed', body, timeoutMs),
    ps: () => get('/api/ps'),
    tags: () => get('/api/tags'),
    show: (name) => post('/api/show', { model: name }, 30_000),
    version: () => get('/api/version'),
  };
}

/** `nomic-embed-text` and `nomic-embed-text:latest` are one model, and so are these keys. */
export function modelKey(name) {
  const text = String(name ?? '');
  return (text.endsWith(':latest') ? text.slice(0, -':latest'.length) : text).toLowerCase();
}

/**
 * Ask a model for text whether or not it supports chat. Completion-only models
 * answer /api/chat with a 400 that names the reason; that is a capability, not a
 * failure, so it falls back to /api/generate and returns the same shape.
 */
const toMs = (ns) => (ns ? Math.round(ns / 1e6) : 0);

export async function askText(clients, body, prompt, timeoutMs) {
  try {
    const res = await clients.chat(body, timeoutMs);
    return {
      text: res.message?.content ?? '',
      tokens: res.eval_count ?? 0,
      mode: 'chat',
      eval_ms: toMs(res.eval_duration),
      load_ms: toMs(res.load_duration),
    };
  } catch (error) {
    if (!/does not support chat|not support chat/i.test(String(error.message))) throw error;
    const res = await clients.generate(
      {
        model: body.model,
        prompt,
        stream: false,
        options: body.options ?? {},
        ...(body.images ? { images: body.images } : {}),
      },
      timeoutMs,
    );
    return {
      text: res.response ?? '',
      tokens: res.eval_count ?? 0,
      mode: 'generate',
      eval_ms: toMs(res.eval_duration),
      load_ms: toMs(res.load_duration),
    };
  }
}

/** Installed model names, in the order the server lists them. */
export function installedModels(tags) {
  return (tags?.models ?? []).map((m) => m.name).sort();
}

/** Loaded model entry, or undefined. Names may carry a `:tag` suffix or not. */
export function loadedEntry(ps, model) {
  const list = ps?.models ?? [];
  return list.find((m) => m.name === model || m.model === model || m.name?.split(':')[0] === model);
}

/** GPU share of a loaded model, as a percentage of its resident size. */
export function residency(entry) {
  if (!entry) return null;
  const total = Number(entry.size) || 0;
  const vram = Number(entry.size_vram) || 0;
  return {
    total_gb: +(total / 1e9).toFixed(1),
    vram_gb: +(vram / 1e9).toFixed(1),
    gpu_pct: total ? Math.round((vram / total) * 100) : 0,
    context_length: entry.context_length ?? null,
  };
}

/**
 * VRAM the resident models hold, which the server frees before it loads the next request's model.
 * The measured model counts too when it is already loaded: its residency lowered the reported free
 * VRAM by the same amount, so counting it here cancels that drop and a warm and a cold estimate
 * agree. Leave it out and a second probe of the same model reads its own VRAM as unavailable and
 * predicts a spill that is not there. `size_vram` is the part resident in VRAM; `size` also counts
 * the CPU share, which was never card memory, so it is not used here.
 */
export function residentVramBytes(ps) {
  return (ps?.models ?? []).reduce((sum, held) => sum + (Number(held?.size_vram) || 0), 0);
}

/**
 * The check this skill exists for: a declared window is worthless when the
 * server serves less, because the prompt is cut silently from the front.
 * `maxTokens` is the output reservation, which shrinks the prompt budget too.
 */
export function fitCheck({ servedContext, promptTokens, maxTokens, reserveTokens = 0 }) {
  if (!Number.isFinite(servedContext) || servedContext <= 0) {
    return { ok: false, reason: 'served context unknown: load the model, then read /api/ps' };
  }
  const available = servedContext - maxTokens - reserveTokens;
  const ok = promptTokens <= available;
  return {
    ok,
    served: servedContext,
    reserved_output: maxTokens,
    reserved_reserve: reserveTokens,
    available,
    required: promptTokens,
    shortfall: ok ? 0 : promptTokens - available,
    reason: ok
      ? `prompt ${promptTokens} + ${reserveTokens} reserve fits the ${available}-token budget`
      : `prompt ${promptTokens} + ${reserveTokens} reserve exceeds the ${available}-token budget by ${promptTokens - available}; the server cuts the front of the prompt, which is where the task sits`,
  };
}
