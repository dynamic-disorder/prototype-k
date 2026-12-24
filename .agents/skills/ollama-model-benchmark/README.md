# ollama-model-benchmark

Answers one question per purpose for the local models this machine runs: does it do the job, in how long, and can it hold the harness prompt at all. Seven bounded probes — tools, chat, vision, embed, translate, classify — score each model's **fitness** for that purpose out of 100, and a `fit` check rejects a window the server serves but does not honour. A consumer block names the roles one repository weights, so its own model choice is measured by the same probes.

| | |
| :--- | :--- |
| **Problem** | A model's purpose was recorded once, by hand, in a note; the numbers behind it were measured in a session that has since ended, and nobody knows which window the server actually served. |
| **Why** | The expensive failure is silent: a prompt longer than the served context is cut from the front, the task disappears, and the model is blamed. Pass or fail also cannot rank two models that both pass, which is exactly what a model choice needs. |
| **What** | Purpose probes with a 0-100 fitness score and its components, a host probe that predicts VRAM residency before a load, a fit check with the shortfall in tokens, consumer role maps, and a dated server payload and adapter estimate. Not included: quality scoring, cloud providers, tuning, full agent-loop runs. |
| **Verification** | `node --test tests/probes.test.mjs tests/fitness.test.mjs tests/host.test.mjs` (no GPU and no model needed) and one live consumer run that prints a scored table in under two minutes warm. |

## Import for AI

Linux and macOS, from the umbrella checkout:

```bash
cd "$DYNAMIC_DISORDER_ROOT/prototype-k"
node scripts/install-global.mjs --write
node scripts/install-global.mjs
```

Windows PowerShell, same checkout:

```powershell
cd $env:DYNAMIC_DISORDER_ROOT\prototype-k
node scripts/install-global.mjs --write
node scripts/install-global.mjs
```

The installer links `.agents/skills/<name>` into the user's agents home, so the skill is visible to every session on the machine without a copy. A skill added to the checkout is invisible until that command runs.

## Agent Execution Rules

- Run `--list` before `--all`; the map is the contract for which model serves which purpose.
- Treat `skipped` as "not installed or not capable", never as a failure of the model.
- Read the band, not only the pass: correctness gates the band, so a fast wrong answer is still `unfit`.
- Run `--fit` only after a probe has loaded the model; the served context is unknown otherwise.
- Re-measure the server prompt with `--payload` whenever the harness rule set or tool list changes, and update `dsh_adapter_estimate_tokens` from the live DSH session; the fit uses the recorded estimate.
- Never report a probe result as a quality verdict; it is a fitness smoke test for one purpose.
- Hand a consumer its numbers with `--emit <file>` rather than re-typing them into a settings file.
- Keep the output table in the record; a score without its components cannot be aged.

## Tests

Unit, no GPU and no server:

```bash
node --test tests/probes.test.mjs tests/fitness.test.mjs tests/host.test.mjs
```

Live, one small model, after `ollama list` shows it:

```bash
node scripts/benchmark.mjs --purpose chat --model gemma4:12b
node scripts/benchmark.mjs --consumer snaerf
node scripts/benchmark.mjs --fit --model gemma4:12b
```

## Files Index

| Path | Holds |
| :--- | :--- |
| `SKILL.md` | The contract: triggers, prerequisites, requirements, fitness weights, workflow, error playbook, verification |
| `README.md` | This page |
| `models.json` | Purpose-first map, consumer role maps, and the dated server payload and adapter estimate |
| `scripts/benchmark.mjs` | The CLI: arguments, the plan, the table, `--emit`, the exit codes |
| `scripts/lib/probes.mjs` | One runner per purpose, the capability gate, and the pure judges the tests use |
| `scripts/lib/fitness.mjs` | The 0-100 score, its weights, and the band rules |
| `scripts/lib/host.mjs` | `nvidia-smi` and RAM, and the residency a model can expect before it is loaded |
| `scripts/lib/ollama.mjs` | HTTP client, residency from `/api/ps`, the fit arithmetic, the chat-to-generate fallback |
| `scripts/lib/png.mjs` | A dependency-free solid PNG for the vision probe |
| `tests/probes.test.mjs` | Judge tests plus a fake Ollama that proves pass and fail |
| `tests/fitness.test.mjs` | The scoring arithmetic, pinned so a changed weight breaks a test |
| `tests/host.test.mjs` | Card parsing and the spill prediction |
