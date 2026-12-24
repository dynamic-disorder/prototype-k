---
name: ollama-model-benchmark
description: Quick, purpose-driven benchmark of local Ollama models for the jobs this machine actually gives them - tool calling, chat, vision, embeddings, translation, classification and yes/no or labelled decisions - plus the fit check that proves a model's declared context window can hold the DeepSeek Harness payload the server really serves, and a host probe that predicts whether the weights fit the cards. Use when asked to benchmark an Ollama model, to check whether a local model can do tool calls or vision, to compare local models by purpose, to find which installed model suits a job, or when a local model answers "I don't see a task" inside the harness.
---

# ollama-model-benchmark

## Executive Summary

One bounded request per purpose turns "can this local model do job X" into a pass, a fail, and two numbers, in seconds rather than in a harness session. The `fit` check is the part that matters: a declared context window is worthless when the server serves less, because the prompt is cut silently from the front and the task goes with it.

## When to Use

Use it when:

- a model has just been pulled and its purpose is unproven;
- a local model needs to be compared with another for one job, not overall;
- a harness session failed and the question is whether the model or the plumbing is at fault;
- a window, an output cap or an `OLLAMA_CONTEXT_LENGTH` value changed and every declared model must be re-checked.

Do not use it for:

- proving a full agent loop (that is the harness gate: two files edited, the check passing);
- scoring answer quality, or comparing two models on anything but pass/fail and speed;
- cloud providers, or models the machine does not run;
- tuning: nothing here changes a model, a service setting or a profile.

## Prerequisites & Setup

| Requirement | Version or value | Prove it | Override | When missing |
| :--- | :--- | :--- | :--- | :--- |
| Node.js | 18 or newer (global `fetch`) | `node -e "console.log(typeof fetch)"` prints `function` | none | refuses to start |
| Ollama server | reachable, any recent version | `curl -s http://127.0.0.1:11434/api/tags` returns JSON | `--base <url>` | every probe reports `error`; exit 2 |
| A pulled model | at least one for the chosen purpose | `ollama list` | `--model <name>` | the plan is empty; exit 2 |
| GPU | not required | `ollama ps` shows the placement | none | runs, several times slower; the probe still passes |
| `nvidia-smi` | optional, any driver version | `node scripts/benchmark.mjs --host` prints the cards | none | the memory half of fit is not scored, and the report says why |
| Warm model | optional | `ollama ps` shows it loaded | one `--purpose chat` first | a 36 GB model costs ~97 s of cold load before the first probe |

The script has no dependencies and no `package.json`; `node --test` and `node` are the whole toolchain.

## Functional Requirements

**Inputs.** `--purpose <name>` one or more times, `--all`, `--model <name>` to force a model the config does not list, or `--consumer <name>` to run the roles one repository weights (snaerf: chat, embedding, vision, compare). `--fit` adds the window check, `--emit <file>` writes the JSON a consumer reads, `--assert` turns a failure into an exit code.

**Refusals.** An unknown purpose, consumer or option exits 2 and lists what is allowed. A request the server rejects is reported per row as `error`. A model that does not declare the purpose's capability is `skipped` with the capabilities it does declare, never `fail`.

| Requirement | Check | Failure it prevents |
| :--- | :--- | :--- |
| Only installed models run | the plan is filtered against `/api/tags` | a configured but absent model reported as a model defect instead of `skipped` |
| A purpose needs a capability | `capabilityGap` against the declared capabilities | a `decision`-only model reported as a broken classifier |
| One bounded request per purpose | `num_predict` is capped per probe; `tools` gets 512, because a model may reason in-band before it calls | a runaway generation turning a 2-second probe into minutes, or a working model failed on a budget |
| The window is read from the server | `context_length` in `/api/ps`, after a load | trusting a declared window the server does not serve |
| The server payload is measured, not assumed | `--payload <file>` sends it and reads `prompt_eval_count`; the DSH guard uses the recorded `dsh_adapter_estimate_tokens` | a recorded figure that went stale when the rule set grew |
| A tool call is judged as a call | `tool_calls`, not the text of a call | markdown prose counted as tool support |
| Speed excludes the load | the server's `eval_duration`, not wall time | a cold model scored as slow when it is only large |
| The payload is charged only where it travels | `FIT_PURPOSES` | an embedding model marked unfit for a prompt it never sees |

**Escape hatch.** `--payload-tokens <n>` overrides the reported server payload without sending anything; the DSH guard uses the recorded adapter estimate; `--timeout <ms>` raises the per-request bound; `--model` runs a model the config does not know.

## Fitness, the scored part

Pass or fail ranks nothing when two models both pass, so each run also scores the model for that purpose. The score is a number out of 100 and a band; the components are always shown, so a number cannot be quoted without its reasons.

| Component | Weight | Full credit when |
| :--- | ---: | :--- |
| Correctness | 0.60 | the probe passed; a tools model that only wins turn 1 earns half |
| Speed | 0.25 | generation reaches the purpose's reference (30 tok/s for chat and tools, 60 for classification, 25 for vision), or, for embeddings, two vectors in under 1 s |
| Fit | 0.15 | the served window holds the recorded DSH adapter estimate, its 4,096-token reserve and the output cap for the purposes that carry it **and** the weights fit the cards' free memory after 2 GB of headroom |

Fit is scored from the host, not only from the server: `--host` reads `nvidia-smi` and the operating system, and a model larger than the free VRAM is predicted to spill **before** it is loaded, which is the one estimate that saves a 97-second wait. Memory the resident models hold counts as freeable, because the server evicts one to load the next; the measured model counts too when it is already loaded, since counting its VRAM cancels the free-memory drop its own residency caused, so a warm and a cold estimate agree. The estimate re-reads the cards and the residency list immediately before the load, so a warm model does not make the next one look oversized. A spill of up to a quarter of the model earns half the fit share, because it is a slowdown rather than a different machine; a larger one earns nothing. When the driver cannot be read, memory is simply not scored and the fit line says so.

Bands: 80-100 `strong`, 60-79 `workable`, 40-59 `weak`, under 40 `unfit`. **Correctness gates the band**: a model that fails its probe is `unfit` however fast it is, so a fast wrong answer never reads as a candidate.

**Where a consumer picks it up.** `--emit <file>` writes the report, and a consumer reads that file rather than re-typing numbers. snaerf reads `snaerf.model-fitness.json` beside its settings file and shows one line per measured role on its model page; the file describes one machine's models, so it is generated per machine and never committed.

## Tolerated losses, each detectable

The `tools` probe proves two turns, not a long loop: a model that passes can still fail step nine. A model that writes its reasoning into the content channel — `lfm2.5:8b` does — spends hundreds of tokens on `<think>` before the call, so its second turn needs the whole 512-token budget; the reply says when a budget, and not the model, ended the test. `vision` asks one solid colour, so a model that reads the colour may still fail a table or a diagram. `translate` is judged as "changed and no longer English", not against a reference translation. `classify` uses one fixed label set. `fit` trusts the recorded adapter estimate until the session is re-measured, and the record is dated for that reason. It compares the served window with the recorded DSH adapter estimate (36,177 tokens for the 2026-12-24 33-tool session), plus the adapter's 4,096-token reserve and the 8,192-token output cap. `--payload` and `--payload-tokens` affect the reported server payload, not this guard; edit `dsh_adapter_estimate_tokens` in `models.json` from a live DSH session when the tool set changes. The score is comparative within a purpose: a `strong` chat model is not a `strong` classifier.

## Execution Workflow

1. Run `node scripts/benchmark.mjs --list` to see which purpose maps to which model, and which consumer owns which role.
2. Run one purpose first: `node scripts/benchmark.mjs --purpose tools --model gemma4:12b`.
3. Read the table. `pass` is usable, `fail` is the model answering but not usably, `error` is the call breaking, `skipped` is a missing model or a missing capability. Read the fitness column beside it: the band is the verdict, the number ranks two models that both pass.
4. Run `--fit` after the model is warm. It compares the served context against the recorded DSH adapter estimate, its 4,096-token reserve and the output cap, and names the shortfall in tokens.
5. For a repository's own model choice, run its consumer: `--consumer snaerf` scores the chat, embedding and vision models that repository uses, plus the model it compares against.
6. When the harness changes, re-measure the server prompt with `--fit --payload <captured request> --model <name>` and update `dsh_adapter_estimate_tokens` in `models.json` from the live DSH session's estimate; the guard uses the recorded estimate.
7. Keep a record with `--json`, or hand one to a consumer with `--emit <file>`; gate a change with `--assert`.

## Error-Handling Playbook

| Error or exit | Cause | Correction |
| :--- | :--- | :--- |
| `benchmark: unknown purpose` | a typo, or a purpose not in the config | `--list` |
| `benchmark: unknown consumer` | a repository the config does not describe | add a `consumers` entry, or use `--purpose` |
| `unknown option` | a flag this version does not have | `--help` |
| every row `error`, `HTTP 404` and `model not found` | the model is not pulled, or the tag is wrong | `ollama list`, then `ollama pull` |
| `skipped`, `declares decision; this purpose needs completion` | the model's capability has no probe | record the capability; do not call it a failure |
| `fail`, `no tool call returned` | the model wrote the call as text, or the budget ended inside an in-band `<think>` block | the message names which; a budget cut is not a capability verdict — raise the cap and re-run before recording it |
| `fail`, `arguments do not carry the tool result` | the model answered from memory instead of the tool output | record it; the model is not usable for tooling |
| `fail` on `fit` with `served 16384` | the server serves less than the model declares | raise the service value, or lower the declared window |
| `fail` on `fit` with `served context unknown` | the model has not been loaded yet | run a probe first, then `--fit` |
| every probe takes a minute or more | cold load, or a heavy model on CPU | warm it first; the fitness speed component already excludes the load |

## Verification & Outputs

The run prints one markdown table and a count line: `N pass, N fail, N error, N skipped | fitness: N strong, N workable`. The header above the table is the metadata a result needs to be aged: the local date and time zone, the Ollama version and endpoint, the cards and free memory, the payload figure with its source, and each model's parameter count and quantisation. `--emit` writes the same facts as JSON.

| Check | Expected |
| :--- | :--- |
| `node --test tests/probes.test.mjs tests/fitness.test.mjs tests/host.test.mjs` | all pass, with no GPU and no model |
| `node scripts/benchmark.mjs --host` | one row per card, free VRAM, and RAM |
| `node scripts/benchmark.mjs --list` | the purposes, and the consumer roles |
| `node scripts/benchmark.mjs --purpose chat --model <small model>` | one row, `pass`, a fitness score, under 60 s warm |
| `node scripts/benchmark.mjs --consumer snaerf` | four rows: chat, embedding, vision and the comparison model |
| `node scripts/benchmark.mjs --fit --payload-tokens 23430 --model <36 GB model>` | `pass` only when the served context holds the recorded adapter estimate (36,177), its 4,096 reserve and the 8,192 output cap (48,465) |
| `node scripts/benchmark.mjs --assert ...` with a failing model | exit 1 |

Exit codes: 0 for a normal run, 1 for `--assert` with a failure or an error, 2 for a usage or connection problem. Nothing is written unless `--emit <file>` names a path.
