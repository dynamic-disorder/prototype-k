---
name: graphify-init
description: "Initialize graphify in a repository: write the ignore policy, keep graphify-out out of git, run the first code-only build, and verify it. Use when asked to set up graphify, initialize graphify, graph this repository, or add graphify to a new repository. Not for querying an existing graph, refreshing one, or the full semantic docs pass."
---

# graphify-init

## Executive Summary

Set up a repository for graphify with one idempotent command: a managed `.graphifyignore`, a
`graphify-out/` gitignore entry, a code-only graph, a report, and a verification pass. The full semantic
docs pass stays with the `graphify` skill.

## When to Use

- "Set up graphify in this repo", "initialize graphify", "graph this repository", "add graphify to a new repo".
- A repository has no `graphify-out/graph.json` and you expect repeated cross-cutting questions.

Do not use when:

- `graphify-out/graph.json` already exists. Query it, or run `graphify update .` to refresh.
- The repository is small (under ~50 graphable files or ~50k words) and grep answers the question.
- The value is in docs or papers only. Run the `graphify` skill for the full semantic pass;
  `--code-only` produces an empty graph there.

## Prerequisites & Setup

| Requirement | Check | If missing |
| :--- | :--- | :--- |
| Node 20+ | `node --version` | install Node |
| git work tree | `git rev-parse --show-toplevel` in the repo | `git init` first |
| graphify CLI | `graphify --version` | `uv tool install graphifyy` |
| init script | `node ~/.agents/scripts/graphify-init.mjs --help` | `node ~/.agents/scripts/install-global.mjs --write` from the configuration checkout |

The script exits 2 when the repository is not a git work tree, the CLI is missing, or an option is
unknown. When `graphify-out/graph.json` already exists, it reports `already initialized` and exits 0
without needing the CLI.

Graphify's official source is [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify) (PyPI
package `graphifyy`). Upgrade the tool with `uv tool upgrade graphifyy`, then rerun the matching
`graphify install --platform ...` so the skill copy matches the CLI.

## Functional Requirements

Accepted input: `node ~/.agents/scripts/graphify-init.mjs [repo] [--dry-run]`. `repo` defaults to the
current directory; the git work-tree root is used. `--dry-run` prints the plan, writes nothing and runs no
extraction.

Outputs:

- `.graphifyignore` with one managed block from `# BEGIN graphify-init` to `# END graphify-init`. Lines
  outside the block are preserved.
- `/graphify-out/` in `.gitignore`.
- `graphify-out/graph.json` and `graphify-out/GRAPH_REPORT.md` from a code-only extraction and a
  no-label re-cluster.

| Requirement | Check | Failure |
| :--- | :--- | :--- |
| One ignore block | `grep -c 'BEGIN graphify-init' .graphifyignore` is 1 | rerun; the script repairs a missing end marker |
| The graph is ignored | `git check-ignore -v graphify-out/graph.json` exits 0 and names the `.gitignore` rule | add `/graphify-out/` to `.gitignore` and rerun |
| The build exists | `graphify-out/graph.json` is present after the run | read the extract output; a docs-only repository needs the `graphify` skill |
| A repeat is a no-op | the second run prints `already initialized` and the ignore/graph hashes are unchanged | inspect the managed block for hand edits |

Invariants:

- A second run prints `already initialized` and changes no file when the ignore policy is already in
  place. If the ignore files are missing, it recreates them without touching the graph.
- Existing user lines and an existing managed block are updated in place, never duplicated.
- The graph is a code snapshot. Docs, papers and images are not indexed; run the `graphify` skill for them.
- The script never commits, never pushes and never runs the semantic pass.

Tolerated losses: docs, papers and images; generated files not covered by the template still need an
ignore line; community labels stay as `Community N` until the `graphify` skill names them.

## Execution Workflow

1. Confirm the gate: the repository is not tiny, and the graph will be queried more than once.
2. Dry run: `node ~/.agents/scripts/graphify-init.mjs <repo> --dry-run`; read the plan. Run it twice; the
   two outputs must match.
3. Build: `node ~/.agents/scripts/graphify-init.mjs <repo>`.
4. Verify: `graphify-out/graph.json` and `GRAPH_REPORT.md` exist; run the script again and confirm
   `already initialized`; `git status --short` shows only `.graphifyignore` and `.gitignore`.
5. Refresh: `node ~/.agents/scripts/install-global.mjs` confirms the shared `post-commit` hook. Code
   changes refresh after a commit with `graphify update .`; docs need `/graphify . --update`. After a
   branch switch, pull, merge or rebase run `graphify update .` by hand, because the shared hook covers
   commits only. A linked worktree gets its own graph in its own `graphify-out/`; use a different
   `GRAPHIFY_OUT` only with a matching `.gitignore` rule and the same value on every command, and never
   point it at the main checkout's `graphify-out`.
6. Docs pass: run `/graphify <repo>` in an agent session when the docs are worth the tokens.

## Error-Handling Playbook

| Symptom | Correction |
| :--- | :--- |
| `not a git work tree` (exit 2) | `git init` the repository, then rerun. |
| `graphify is not on PATH` (exit 2) | `uv tool install graphifyy`; rerun. |
| `graphify extract failed` (exit 1) | Read the graphify output. A docs-only repository needs `/graphify`, not `--code-only`. |
| `already initialized` (exit 0) | Not an error; use `graphify update .` to refresh. |
| The ignore block has no end marker | Rerun; the script repairs it. If it persists, delete the block and rerun. |
| Report labels are `Community N` | Expected; `/graphify` names them. |

## Verification & Outputs

Done when all pass:

- `--dry-run` twice prints the same plan and writes nothing.
- The first run creates `graphify-out/graph.json` and `graphify-out/GRAPH_REPORT.md`.
- The second run prints `already initialized`; the hashes of `.graphifyignore`, `.gitignore` and
  `graph.json` are unchanged.
- `git check-ignore -v graphify-out/graph.json` exits 0 and names the `.gitignore` rule.
- `graphify update .` in the repository exits 0 with no changes.
- The shared `post-commit` hook runs `graphify update .` only when `graphify-out` exists.
