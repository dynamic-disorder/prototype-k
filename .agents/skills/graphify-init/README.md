# graphify-init

Initializes graphify in a repository with one idempotent command. It writes the ignore policy, keeps
`graphify-out/` out of git, builds a code-only graph and report, and leaves the semantic docs pass to the
`graphify` skill.

## Problem / Why / What / Verification

| | |
| :--- | :--- |
| **Problem** | A new repository has no graph, no ignore policy and no refresh path. A build that stops there goes stale, and a stale graph is worse than grep. |
| **Why** | One command makes the setup repeatable: the ignore block cannot duplicate, the second run is a no-op, and the shared post-commit hook keeps code fresh. |
| **What** | A router (`SKILL.md`) and one script (`~/.agents/scripts/graphify-init.mjs`). Deliberately not here: the extraction pipeline, community naming, the semantic docs pass, or a per-repository copy of the graph. |
| **Verification** | `node scripts/check-skills.mjs .agents/skills/graphify-init` reports `hard findings: 0`; a dry run twice is identical; the first run creates `graph.json` and `GRAPH_REPORT.md`; the second prints `already initialized` with unchanged hashes. |

## Import for AI

The skill ships with the shared configuration checkout. On a machine that sees the checkout, install it
as a link, never a copy:

```bash
cd "$DYNAMIC_DISORDER_ROOT/prototype-k"
node scripts/install-global.mjs --write
node scripts/check-skills.mjs .agents/skills/graphify-init
```

`install-global.mjs` links every skill folder into the machine-wide agents root, so this one reaches
every repository on the machine without a per-project copy. The `post-commit` hook it links is the
refresh path.

## Agent execution rules

- **Dry run first, twice.** The two plans must match and no file may change.
- **One build, code only.** The script runs `graphify extract . --code-only`; docs, papers and images
  are the `graphify` skill's job.
- **Never edit the managed block by hand.** The script owns the lines between its markers; user lines
  outside them are preserved.
- **The graph stays ignored.** `graphify-out/` is in `.gitignore`; never commit it.
- **A second run is a no-op.** `already initialized` is success, not a failure.
- **Do not run `graphify install` here.** That installs the tool's skill, not a repository.
- **Refresh is code only.** `graphify update .` re-extracts code; docs, papers and images need
  `/graphify . --update`. A branch switch, pull, merge or rebase needs `graphify update .` by hand
  because the shared hook covers commits only. A linked worktree has its own `graphify-out/`; a
  different `GRAPHIFY_OUT` needs an ignore rule and the same value on every command, and never points at
  the main checkout's `graphify-out`.
- **The tool is [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify)**, the PyPI package
  `graphifyy`; upgrade it with `uv tool upgrade graphifyy` and refresh the skill copy with
  `graphify install --platform ...`.

## Tests

```bash
node scripts/check-skills.mjs .agents/skills/graphify-init
node scripts/check-skills.mjs
node scripts/export-agents.mjs --check
```

The first exits 0 with `hard findings: 0`. The second checks the whole skill tree. The third compares the
portable bundle; run `node scripts/export-agents.mjs` first after adding a skill.
