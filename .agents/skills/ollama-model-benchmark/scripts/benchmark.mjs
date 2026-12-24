#!/usr/bin/env node
// Quick, purpose-driven benchmark for local Ollama models.
//
//   node scripts/benchmark.mjs --purpose tools
//   node scripts/benchmark.mjs --all --json
//   node scripts/benchmark.mjs --fit
//
// One bounded request per purpose, then one arithmetic check that the model's
// declared window can actually hold the DSH payload the server serves.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { client, modelKey, loadedEntry, residency, fitCheck, residentVramBytes, DEFAULT_BASE } from './lib/ollama.mjs';
import { PROBES, PURPOSES, TOOL_BUDGET, capabilityGap } from './lib/probes.mjs';
import { fitness, band } from './lib/fitness.mjs';
import { readHost, predictResidency } from './lib/host.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = join(HERE, '..', 'models.json');
const CONFIG = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));

const USAGE = `Usage: node scripts/benchmark.mjs [options]

  --purpose <name>     run one purpose (repeatable): ${PURPOSES.join(', ')}
  --all                run every purpose in models.json
  --model <name>       force this model (repeatable); overrides the config list
  --consumer <name>    run the roles a repository weights (repeatable): snaerf
  --fit                check the served context against the DSH adapter estimate, reserve and output cap
  --payload <file>     measure the server prompt for the report (the DSH guard uses the recorded adapter estimate)
  --payload-tokens <n> override the reported 23,430-token server payload (not the DSH guard)
  --base <url>         Ollama endpoint (default ${DEFAULT_BASE})
  --timeout <ms>       per-request timeout (default 600000)
  --json               machine-readable output
  --emit <file>        write the JSON report to a file a consumer can pick up
  --host               print the cards and memory this machine reports, then exit
  --assert             exit 1 when any probe fails
  --list               print the purpose map and exit
  -h, --help           this text
`;

function parseArgs(argv) {
  const args = { purposes: [], models: [], consumers: [], fit: false, json: false, assert: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => argv[++i];
    if (a === '--purpose') args.purposes.push(value());
    else if (a === '--model') args.models.push(value());
    else if (a === '--consumer') args.consumers.push(value());
    else if (a === '--all') args.purposes.push(...PURPOSES);
    else if (a === '--fit') args.fit = true;
    else if (a === '--payload') args.payload = value();
    else if (a === '--payload-tokens') args.payloadTokens = Number(value());
    else if (a === '--base') args.base = value();
    else if (a === '--timeout') args.timeout = Number(value());
    else if (a === '--json') args.json = true;
    else if (a === '--emit') args.emit = value();
    else if (a === '--host') args.host = true;
    else if (a === '--assert') args.assert = true;
    else if (a === '--list') args.list = true;
    else if (a === '-h' || a === '--help') args.help = true;
    else throw new Error(`unknown option ${a}`);
  }
  args.timeout = args.timeout ?? 600_000;
  args.purposes = [...new Set(args.purposes)];
  return args;
}

function printMap(config) {
  const rows = [];
  for (const [purpose, entries] of Object.entries(config.purposes)) {
    for (const entry of entries) rows.push(`  ${purpose.padEnd(10)} ${entry.model.padEnd(24)} ${entry.note ?? ''}`);
  }
  console.log('purpose    model                    note');
  console.log(rows.join('\n'));

  const consumers = Object.entries(config.consumers ?? {}).filter(([name]) => !name.startsWith('_'));
  if (consumers.length) {
    console.log('\nconsumer   role        model');
    for (const [name, entry] of consumers) {
      for (const [role, models] of Object.entries(entry.roles ?? {})) {
        rows.length = 0;
        const listed = Array.isArray(models) ? models : [models];
        for (const model of listed) console.log(`  ${name.padEnd(10)} ${role.padEnd(11)} ${model}`);
      }
    }
  }
}

/** Tokens in a captured payload, measured by the server, not estimated from characters. */
async function measurePayload(ollama, file, model, timeoutMs) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  const body = Array.isArray(parsed) ? parsed[0] : parsed;

  // The capture carries the tool list and the system instruction as well as the
  // messages; dropping them would undercount exactly the part the fit check guards.
  const res = await ollama.chat(
    {
      model,
      messages: body.messages ?? body,
      ...(body.tools ? { tools: body.tools } : {}),
      ...(body.system ? { system: body.system } : {}),
      ...(body.format ? { format: body.format } : {}),
      stream: false,
      think: false,
      options: { num_predict: 1, temperature: 0 },
    },
    timeoutMs,
  );

  return res.prompt_eval_count ?? 0;
}

/**
 * Whether a model ever receives the harness instruction payload. An embedding model
 * or a decision model is never handed the chat prompt, so charging it for that
 * window would fail it for a job it does not do.
 */
function carriesPrompt(entry) {
  const caps = (entry?.capabilities ?? []).map((c) => String(c).toLowerCase());
  return caps.includes('completion');
}

/**
 * Loads a model through the endpoint its own capability uses: an embedding model
 * has no chat route, and a decision model has neither. Getting this wrong turns a
 * fit check into a 400 from the server.
 */
async function warmUp(ollama, model, entry, timeoutMs) {
  const caps = (entry?.capabilities ?? []).map((c) => String(c).toLowerCase());
  const has = (name) => caps.includes(name);

  if (has('embedding') && !has('completion')) {
    await ollama.embed({ model, input: ['warm'] }, timeoutMs);
    return;
  }

  if (has('decision') && !has('completion')) {
    await ollama.decide(
      {
        model,
        state: 'warm',
        questions: {
          warm: {
            type: 'noul',
            instructions: 'Is this text warm?',
            options: [
              { label: 'A', key: 'true' },
              { label: 'B', key: 'false' },
            ],
          },
        },
      },
      timeoutMs,
    );
    return;
  }

  await ollama.chat({ model, messages: [{ role: 'user', content: 'ok' }], stream: false, options: { num_predict: 1 } }, timeoutMs);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (args.list) {
    printMap(CONFIG);
    return 0;
  }

  const ollama = client(args.base);
  const tags = await ollama.tags();
  const installed = new Map((tags?.models ?? []).map((m) => [modelKey(m.name), m]));
  const sizes = new Map((tags?.models ?? []).map((m) => [modelKey(m.name), Number(m.size) || 0]));
  const host = readHost();
  const version = await ollama.version().catch(() => null);

  if (args.host) {
    const free = host.cards.reduce((sum, card) => sum + card.free_bytes, 0);
    const total = host.cards.reduce((sum, card) => sum + card.total_bytes, 0);
    console.log(`| card | name | total | used | free |`);
    console.log(`| ---: | :--- | ---: | ---: | ---: |`);
    for (const card of host.cards) {
      const gb = (n) => `${(n / 1024 ** 3).toFixed(1)} GB`;
      console.log(`| ${card.index} | ${card.name} | ${gb(card.total_bytes)} | ${gb(card.used_bytes)} | ${gb(card.free_bytes)} |`);
    }
    console.log(
      `\n${host.cards.length} card(s), ${(free / 1024 ** 3).toFixed(1)} GB free of ${(total / 1024 ** 3).toFixed(1)} GB; ` +
        `RAM ${(host.ram.free_bytes / 1024 ** 3).toFixed(1)} free of ${(host.ram.total_bytes / 1024 ** 3).toFixed(1)} GB` +
        `${host.failure ? ` (${host.failure})` : ''}`,
    );
    return 0;
  }

  const plan = [];

  // A consumer states which roles one repository weights; the roles reuse the
  // same probes, so its model choice is measured the same way as everything else.
  const ROLE_PURPOSE = { chat: 'chat', compare: 'chat', embedding: 'embed', vision: 'vision' };
  for (const consumer of args.consumers) {
    const entry = CONFIG.consumers?.[consumer];
    if (!entry || !entry.roles) throw new Error(`unknown consumer ${consumer}; known: ${Object.keys(CONFIG.consumers ?? {}).filter((k) => !k.startsWith('_')).join(', ')}`);
    for (const [role, models] of Object.entries(entry.roles)) {
      const purpose = ROLE_PURPOSE[role];
      if (!purpose) throw new Error(`consumer ${consumer} names an unknown role ${role}`);
      for (const model of Array.isArray(models) ? models : [models]) {
        plan.push({ purpose, model, role });
      }
    }
  }

  for (const purpose of args.purposes) {
    if (!PROBES[purpose]) throw new Error(`unknown purpose ${purpose}; known: ${PURPOSES.join(', ')}`);
    const configured = (CONFIG.purposes[purpose] ?? []).map((e) => e.model);
    const models = args.models.length ? args.models : configured;
    for (const model of models) {
      plan.push({ purpose, model });
    }
  }

  // `--fit --model X` asks one question about one model; there is no probe to run,
  // and demanding a purpose would make the documented command impossible.
  if (args.fit && args.models.length) {
    for (const model of args.models) {
      plan.push({ purpose: 'fit', model, fitOnly: true });
    }
  }

  const deduped = [];
  const seen = new Set();
  for (const item of plan) {
    const key = `${item.purpose}|${modelKey(item.model)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const entry = installed.get(modelKey(item.model));
    if (!entry) {
      deduped.push({ ...item, skipped: 'not installed' });
      continue;
    }

    // A fit-only row is about memory and the window, which every model has.
    if (item.fitOnly) {
      deduped.push({ ...item, model: entry.name });
      continue;
    }

    const gap = capabilityGap(item.purpose, entry.capabilities ?? []);
    deduped.push(gap ? { ...item, model: entry.name, skipped: gap } : { ...item, model: entry.name });
  }
  if (!deduped.length) throw new Error('nothing to run: pass --purpose, --all, --consumer, or --model');
  plan.length = 0;
  plan.push(...deduped);

  const results = [];
  for (const item of plan) {
    if (item.skipped) {
      results.push({ purpose: item.purpose, model: item.model, status: 'skipped', detail: item.skipped });
      continue;
    }
    if (item.fitOnly) {
      continue;
    }
    try {
      // Read the cards and the resident list before the probe loads this model: the fit third of the
      // score needs what was free at load time, and what the resident models hold counts as freeable.
      const hostBeforeProbe = readHost();
      const evictableBeforeProbe = residentVramBytes(await ollama.ps());

      const outcome = await PROBES[item.purpose](
        { chat: ollama.chat, embed: ollama.embed, generate: ollama.generate, decide: ollama.decide },
        item.model,
        args.timeout,
      );

      // The window the server actually serves, for the fit third of the score.
      let servedContext = null;
      try {
        servedContext = residency(loadedEntry(await ollama.ps(), item.model))?.context_length ?? null;
      } catch {
        servedContext = null;
      }

      const scored = fitness({
        purpose: item.purpose,
        part: outcome.part ?? (outcome.pass ? 1 : 0),
        ms: outcome.ms ?? 0,
        evalMs: outcome.eval_ms ?? 0,
        tokens: outcome.tokens ?? 0,
        servedContext,
        requiredContext:
          CONFIG.fit.dsh_adapter_estimate_tokens + CONFIG.fit.adapter_reserve_tokens + CONFIG.fit.max_tokens,
        memory:
          (sizes.get(modelKey(item.model)) ?? 0) > 0
            ? predictResidency({
                modelBytes: sizes.get(modelKey(item.model)),
                host: hostBeforeProbe.cards?.length ? hostBeforeProbe : host,
                evictableBytes: evictableBeforeProbe,
              })
            : null,
      });

      results.push({
        purpose: item.purpose,
        role: item.role,
        model: item.model,
        status: outcome.pass ? 'pass' : 'fail',
        fitness: scored,
        ms: outcome.ms,
        tokens: outcome.tokens ?? 0,
        detail: item.role ? `${item.role}: ${outcome.why}` : outcome.why,
      });
    } catch (error) {
      results.push({ purpose: item.purpose, role: item.role, model: item.model, status: 'error', detail: String(error.message ?? error) });
    }
  }

  // Measured once: the figure the fit check and the run metadata both report.
  const payloadTokens =
    args.payloadTokens ??
    (args.payload
      ? await measurePayload(ollama, resolve(args.payload), args.models[0] ?? plan.find((p) => !p.skipped)?.model, args.timeout)
      : CONFIG.fit.dsh_payload_tokens);

  if (args.fit) {
    const maxTokens = CONFIG.fit.max_tokens;
    const reserveTokens = CONFIG.fit.adapter_reserve_tokens;
    const fitPromptTokens = CONFIG.fit.dsh_adapter_estimate_tokens;
    const models = [...new Set(plan.filter((p) => !p.skipped).map((p) => p.model))];
    for (const model of models) {
      try {
        // Re-read the cards and the residency list just before the load: the probes above have
        // loaded and evicted models, so the start-of-run snapshot no longer describes free VRAM.
        // Memory the resident models hold counts as freeable, because the server evicts it to make
        // room; the measured model counts too, cancelling the free-memory drop its own residency
        // caused. Without that, a warm 27B made a 5 GB model read "2.6 GB spills" and then measure
        // "100% on GPU" in the same row.
        const hostBefore = readHost();
        const evictable = residentVramBytes(await ollama.ps());
        await warmUp(ollama, model, installed.get(modelKey(model)), args.timeout);
        const entry = loadedEntry(await ollama.ps(), model);
        const live = residency(entry);
        const promptFit = carriesPrompt(installed.get(modelKey(model)));
        const verdict = promptFit
          ? fitCheck({ servedContext: live?.context_length, promptTokens: fitPromptTokens, maxTokens, reserveTokens })
          : { ok: true, served: live?.context_length, reason: 'carries no harness prompt, so only memory applies' };
        const prediction = predictResidency({
          modelBytes: sizes.get(modelKey(model)) ?? 0,
          host: hostBefore.cards?.length ? hostBefore : host,
          evictableBytes: evictable,
        });
        results.push({
          purpose: 'fit',
          model,
          status: verdict.ok ? 'pass' : 'fail',
          ms: 0,
          tokens: 0,
          detail: [
            prediction.known ? `before load: ${prediction.reason}` : null,
            !promptFit
              ? verdict.reason
              : verdict.ok
                ? `window ${verdict.served} holds ${fitPromptTokens} + ${maxTokens} + ${reserveTokens} reserve`
                : verdict.served == null
                  ? `no served context was reported, so ${fitPromptTokens} + ${maxTokens} + ${reserveTokens} cannot be checked`
                  : `${verdict.reason} (served ${verdict.served})`,
            live ? `measured ${live.gpu_pct}% on GPU` : null,
          ]
            .filter(Boolean)
            .join('; '),
          context: live?.context_length ?? null,
          gpu_pct: live?.gpu_pct ?? null,
          predicted_gpu_share: prediction.known ? prediction.gpu_share : null,
          predicted_spill_bytes: prediction.known ? prediction.spill_bytes : null,
        });
      } catch (error) {
        results.push({ purpose: 'fit', model, status: 'error', detail: String(error.message ?? error) });
      }
    }
  }

  // A result without its run is a number nobody can age: the date, the server, the
  // settings and the models' own details travel with it.
  const now = new Date();
  const used = new Set(plan.map((item) => modelKey(item.model)));
  const report = {
    generated: now.toISOString(),
    run: {
      at_local: now.toString(),
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      ollama_version: version?.version ?? null,
      base: ollama.base,
      settings: {
        payload_tokens: payloadTokens,
        payload_source: args.payload ? resolve(args.payload) : args.payloadTokens ? 'flag' : CONFIG.fit.measured,
        adapter_estimate_tokens: CONFIG.fit.dsh_adapter_estimate_tokens,
        adapter_estimate_measured: CONFIG.fit.adapter_estimate_measured,
        reserve_tokens: CONFIG.fit.adapter_reserve_tokens,
        output_cap: CONFIG.fit.max_tokens,
        tool_output_cap: TOOL_BUDGET,
        temperature: 0,
        timeout_ms: args.timeout,
      },
    },
    host: {
      source: host.source,
      cards: host.cards.map((card) => ({ index: card.index, name: card.name, total_bytes: card.total_bytes, free_bytes: card.free_bytes })),
      ram_bytes: host.ram.total_bytes,
      ram_free_bytes: host.ram.free_bytes,
      failure: host.failure,
    },
    models: [...installed.values()]
      .filter((entry) => used.has(modelKey(entry.name)))
      .map((entry) => ({
        name: entry.name,
        size_bytes: Number(entry.size) || null,
        parameter_size: entry.details?.parameter_size ?? null,
        quantization: entry.details?.quantization_level ?? null,
        declared_context: entry.details?.context_length ?? null,
        capabilities: entry.capabilities ?? [],
      })),
    results,
  };
  if (args.emit) {
    writeFileSync(resolve(args.emit), JSON.stringify(report, null, 2) + '\n', 'utf8');
  }

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const free = host.cards.reduce((sum, card) => sum + card.free_bytes, 0);
    const total = host.cards.reduce((sum, card) => sum + card.total_bytes, 0);
    const gb = (n) => `${(n / 1024 ** 3).toFixed(1)} GB`;

    // The header is the metadata: a table of scores with no date and no machine
    // cannot be aged, and the same model measures differently on another box.
    console.log(`run ${report.run.at_local} (${report.run.time_zone})`);
    console.log(
      `server ollama ${report.run.ollama_version ?? 'unknown'} at ${report.run.base}; ` +
        `host ${host.cards.length} card(s), ${gb(free)} free of ${gb(total)}, RAM ${gb(host.ram.free_bytes)} free of ${gb(host.ram.total_bytes)}`,
    );
    console.log(
      `settings payload ${payloadTokens} tokens (${report.run.settings.payload_source}), DSH adapter estimate ${CONFIG.fit.dsh_adapter_estimate_tokens} (${CONFIG.fit.adapter_estimate_measured}), reserve ${CONFIG.fit.adapter_reserve_tokens}, output cap ${CONFIG.fit.max_tokens}, temperature 0`,
    );
    if (report.models.length) {
      console.log(`models ${report.models.map((m) => `${m.name} ${m.parameter_size ?? '?'} ${m.quantization ?? '?'}`).join('; ')}`);
    }
    console.log('');

    console.log('| purpose | model | result | fitness | band | ms | tokens | detail |');
    console.log('| :--- | :--- | :--- | ---: | :--- | ---: | ---: | :--- |');
    for (const r of results) {
      const ms = r.ms ? `${r.ms}` : '-';
      const tokens = r.tokens ? `${r.tokens}` : '-';
      const score = r.fitness ? `${r.fitness.score}` : '-';
      const label = r.fitness ? r.fitness.band : '-';
      console.log(`| ${r.purpose} | ${r.model} | ${r.status} | ${score} | ${label} | ${ms} | ${tokens} | ${r.detail} |`);
    }
    const failed = results.filter((r) => r.status === 'fail').length;
    const errored = results.filter((r) => r.status === 'error').length;
    const skipped = results.filter((r) => r.status === 'skipped').length;
    const passed = results.filter((r) => r.status === 'pass').length;
    const bands = {};
    for (const r of results) if (r.fitness) bands[r.fitness.band] = (bands[r.fitness.band] ?? 0) + 1;
    const bandLine = Object.entries(bands).map(([b, n]) => `${n} ${b}`).join(', ');
    console.log(`\n${passed} pass, ${failed} fail, ${errored} error, ${skipped} skipped${bandLine ? ` | fitness: ${bandLine}` : ''}`);
  }

  const bad = results.some((r) => r.status === 'fail' || r.status === 'error');
  return args.assert && bad ? 1 : 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`benchmark: ${error.message}`);
    process.exitCode = 2;
  });
