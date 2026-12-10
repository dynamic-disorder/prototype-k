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

import { client, installedModels, loadedEntry, residency, fitCheck, DEFAULT_BASE } from './lib/ollama.mjs';
import { PROBES, PURPOSES, capabilityGap } from './lib/probes.mjs';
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
  --fit                check the served context against the DSH payload
  --payload <file>     measure the payload instead of using the recorded figure
  --payload-tokens <n> override the recorded DSH payload size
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
}

/** Tokens in a captured payload, measured by the server, not estimated from characters. */
async function measurePayload(ollama, file, model, timeoutMs) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  const body = Array.isArray(parsed) ? parsed[0] : parsed;
  const messages = body.messages ?? body;
  const res = await ollama.chat(
    { model, messages, stream: false, think: false, options: { num_predict: 1, temperature: 0 } },
    timeoutMs,
  );
  return res.prompt_eval_count ?? 0;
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
  const installed = new Set(installedModels(tags));
  const sizes = new Map((tags?.models ?? []).map((m) => [m.name, Number(m.size) || 0]));
  const host = readHost();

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
  const caps = new Map(
    (tags?.models ?? []).map((m) => [m.name, (m.capabilities ?? []).map((c) => String(c).toLowerCase())]),
  );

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

  const deduped = [];
  const seen = new Set();
  for (const item of plan) {
    const key = `${item.purpose}|${item.model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!installed.has(item.model)) {
      deduped.push({ ...item, skipped: 'not installed' });
      continue;
    }
    const gap = capabilityGap(item.purpose, caps.get(item.model) ?? []);
    deduped.push(gap ? { ...item, skipped: gap } : item);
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
    try {
      const outcome = await PROBES[item.purpose](
        { chat: ollama.chat, embed: ollama.embed, generate: ollama.generate },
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
        requiredContext: CONFIG.fit.dsh_payload_tokens + CONFIG.fit.max_tokens,
        memory: (sizes.get(item.model) ?? 0) > 0 ? predictResidency({ modelBytes: sizes.get(item.model), host }) : null,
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

  if (args.fit) {
    const payloadTokens =
      args.payloadTokens ??
      (args.payload
        ? await measurePayload(ollama, resolve(args.payload), args.models[0] ?? plan.find((p) => !p.skipped)?.model, args.timeout)
        : CONFIG.fit.dsh_payload_tokens);
    const maxTokens = CONFIG.fit.max_tokens;
    const models = [...new Set(plan.filter((p) => !p.skipped).map((p) => p.model))];
    for (const model of models) {
      try {
        await ollama.chat({ model, messages: [{ role: 'user', content: 'ok' }], stream: false, options: { num_predict: 1 } }, args.timeout);
        const entry = loadedEntry(await ollama.ps(), model);
        const live = residency(entry);
        const verdict = fitCheck({ servedContext: live?.context_length, promptTokens: payloadTokens, maxTokens });
        const prediction = predictResidency({ modelBytes: sizes.get(model) ?? 0, host });
        results.push({
          purpose: 'fit',
          model,
          status: verdict.ok ? 'pass' : 'fail',
          ms: 0,
          tokens: 0,
          detail: [
            prediction.known ? `before load: ${prediction.reason}` : null,
            verdict.ok ? null : `${verdict.reason} (served ${verdict.served})`,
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

  const report = {
    generated: new Date().toISOString(),
    base: ollama.base,
    host: {
      source: host.source,
      cards: host.cards.map((card) => ({ index: card.index, name: card.name, total_bytes: card.total_bytes, free_bytes: card.free_bytes })),
      ram_bytes: host.ram.total_bytes,
      ram_free_bytes: host.ram.free_bytes,
      failure: host.failure,
    },
    results,
  };
  if (args.emit) {
    writeFileSync(resolve(args.emit), JSON.stringify(report, null, 2) + '\n', 'utf8');
  }

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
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
