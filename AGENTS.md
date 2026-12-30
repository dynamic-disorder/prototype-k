# AGENTS.md — umbrella, template and agent-configuration home

**TL;DR** — This repository holds no application. It is the one home of the agent configuration this
machine installs — the skills, the shared rules, the style block, the git gates and the scripts that put
them all in place — and it keeps the cross-project documentation, the templates a new repository starts
from, and the history of the projects that were built here before they split out.

**Verify everything:** `node scripts/install-global.mjs` (links, hooks path and the tool-installed
skill version), `node global/install.mjs --check` and `node output-style/install.mjs --check` (the
installed blocks), `node scripts/export-agents.mjs --check` (the portable bundle). Each project
verifies in its own repository.

## Executive summary

| | |
| :--- | :--- |
| **Problem** | The agent configuration existed as copies in six repositories, so every rule edit had to be repeated and a copy that drifted taught the old rule silently. The five projects also shared one working tree, one gate and one ignore list. |
| **Value** | Skills, rules, style and gates now have one physical copy, installed by links, so a rule learned once reaches every repository on the machine. Each project owns its own code, build and history. |
| **What** | The configuration, its installers, the export for a second machine, the canonical templates, the cross-project documentation and the dated plan records. Deliberately not here: product code, project tooling, machine notes. |
| **Verify** | The three `--check` commands above exit 0, and a commit in any repository prints the gate's `PASS` line. |
| **Top risk** | Editing a project file here, or a copy of the configuration in a project repository. Neither exists any more; if one appears, it is the defect. |

## Non-negotiables

- **LF line endings everywhere** — repository *and* working tree (`.gitattributes`: `* text=auto eol=lf`, `core.autocrlf=false`).
- **Never hard-code a machine path** — derive it from the file's own location, or use `DYNAMIC_DISORDER_ROOT` when a sibling checkout is meant. The project repositories carry the same rule.
- **Everything committed is public** — files and commit messages alike. Never a drive letter, home or profile path, account/user/host name, or employer/ticket identifier, masked or not: write `%USERPROFILE%\…` on Windows and `~/…` on Linux/macOS. The gate scans every commit; the rules and the command are in `.agents/skills/git-commit/SKILL.md`.
- **No cross-repository relative paths** — reference another project by repository name or by its package, never by `../`.
- **Match on-disk path case exactly** in every `ProjectReference` / `Include` a template produces — wrong-case paths are silently skipped during restore on Linux.
- **Keep git `core.ignorecase=false`** in this clone.

## Git workflow

No issue tracker is in use as of 2026-12-06: a change set is a planned phase, not a ticket. The full
strategy is [`docs/git-version-control-strategy.md`](docs/git-version-control-strategy.md).

- **Never commit on `main` directly.** A change set lives on a prefixed branch, or in a worktree under the
  git-ignored `.worktrees/` when several are in flight.
- **Prefixes**: `fix/`, `bugfix/`, `feature/`, `chore/`, `refactoring/`, `docs/`, `arch/`, then a lowercase
  kebab topic.
- **Run `git-code-review` once the change set is ready to merge** — `/git-code-review .` in Claude Code,
  "review this branch" in DSH — and close every Must fix and Should fix finding first.
- **No pull request.** One-man projects: the review is local, and the merge commit records its verdict.
- **Land with `git merge --no-ff`**, put the verdict in the merge message, then delete the branch.

## Projects

None of these lives in this repository. Work in the checkout that owns the code, and read that
repository's own `AGENTS.md`.

| Project | Where the code is | What it is |
| :--- | :--- | :--- |
| **CliUtils** | [dynamic-disorder/cliutils](https://github.com/dynamic-disorder/cliutils) | Console output utilities — coloured output, Spectre.Console wrappers, an in-memory logger. Packaged as `DynamicDisorder.CliUtils` |
| **CsvTranslations** | [dynamic-disorder/csv-translations](https://github.com/dynamic-disorder/csv-translations) (**private**) | English–Finnish dictionary tooling — Ollama translation, cross-platform Piper TTS, CSV management |
| **FilenameTools** | [dynamic-disorder/filenametools](https://github.com/dynamic-disorder/filenametools) | Filename sanitization — invalid characters, Unicode normalization, batch CLI |
| **MediaRenamer** | [dynamic-disorder/mediarenamer](https://github.com/dynamic-disorder/mediarenamer) | WPF tool that renames media files from their EXIF metadata |
| **local-llm-stack** | [dynamic-disorder/local-llm-stack](https://github.com/dynamic-disorder/local-llm-stack) (**private**) | Locally hosted LLM stacks — Ollama, Open WebUI and an OpenAI-compatible proxy, with compose files and GPU tuning guides |

## Code reviews across the projects

A whole-tree review round is a dated report per repository plus a lens that carries what the round
learned. A change set on a branch is reviewed with `git-code-review` instead and does not need a dated
report. The method, the severity rule and the report shape live once, in
[`docs/code-reviews/README.md`](docs/code-reviews/README.md).

- **Before reviewing any repository**, read [`docs/code-reviews/living_lens.md`](docs/code-reviews/living_lens.md)
  and that repository's lens in the review archive outside this checkout:
  `<umbrella-root>/code-review-archive/<repository>_living_lens.md`. The first holds the checks that
  apply anywhere; the second holds its build and test commands, its traps, and the defects already
  carried.
- **After the round**, write the report to
  `<umbrella-root>/code-review-archive/rounds/<YYYY-MM-DD>/<repository>.md` (outside every checkout,
  so a report about a private repository never enters a public commit) and fold the lessons into the
  lenses: the repository lens for a trap specific to it, `living_lens.md` only when the lesson would
  hold in another repository. One lesson, one home.
- **A documented known defect is carried, not rediscovered.** Verify it is still true and name the line
  that owns it.
- **The common lens is public text; the repository lens is private, not a secret store.** No machine path,
  credential, host or account name, and no customer data in either; describe the behaviour and name the
  file, not the data.
- **A round proves what it ran.** Record a build, a test run, a validation, and the case that did not run,
  as three different results.

## What lives here

| Path | Purpose |
| :--- | :--- |
| `.agents/skills/` | The canonical **authored** agent skills — one copy; `scripts/install-global.mjs` links each into `~/.agents/skills/<name>` for every repository on the machine. Tool-installed skills are the exception below |
| `.agents/hooks/` | The build gate, run by the git gate and by harness tool-call hooks |
| `.githooks/` | `pre-commit` (publication scan, then the build gate), `post-commit` (refreshes a repository's graphify graph when one exists) and `pre-push` (forwards to a repository's own `git_tools/pre-push`) |
| `global/`, `output-style/` | The shared rules and the style block, with the installers that upsert them into `~/.agents/AGENTS.md` |
| `scripts/` | `install-global.mjs` (the links and `core.hooksPath`), `graphify-init.mjs` (first graph for a repository), `export-agents.mjs` and its planner (the portable bundle), `scan-publication-leaks.sh`, and the shared libraries |
| `export/` | The portable bundle's own inputs: its `settings.json`, its `README.md` and the `project-seed/` templates |
| `.editorconfig`, `.gitattributes`, `Directory.Build.props`, `LICENSE` | The canonical templates a new project repository starts from |
| `docs/` | The public documentation tier: the skill-authoring specs, the dated plans, the version-control strategy, and the cross-repository code-review lens. The per-repository lenses and dated reports are outside every checkout, under `<umbrella-root>/code-review-archive/` |
| `local_dev/` | The harness notes, the cross-platform build audit, the plan records and the working TODOs — documentation about this repository, not tooling |
| `local_user_files/` | Git-ignored private scratch: machine notes, open items and the machine TODO lists. Never committed |

## How the configuration reaches a machine

One checkout, many links. Authored configuration is never copied, so it cannot drift:

```
~/.agents/skills/<name>  ->  <this checkout>/.agents/skills/<name>
~/.agents/hooks          ->  <this checkout>/.agents/hooks
~/.agents/scripts        ->  <this checkout>/scripts
~/.agents/githooks       ->  <this checkout>/.githooks
git config --global core.hooksPath  ->  ~/.agents/githooks
```

`node scripts/install-global.mjs --write` creates them and writes the global hooks path; run the same
command with no option to check. The rules and the style block are installed separately by
`node global/install.mjs` and `node output-style/install.mjs`, which own one managed block each in
`~/.agents/AGENTS.md`.

### Tool-installed skills

A skill whose own CLI writes and refreshes a platform-specific copy is the exception. `graphify` is
the current one: the Claude/Windows target writes `skill-windows.md` (it lands in
`~/.agents/skills/graphify` here through the `~/.claude/skills` junction), the generic agents target
writes `skill-agents.md` on Linux, and the CLI refreshes the copy when the package is upgraded. One
linked copy cannot be correct on both machines, so this one stays a real directory in the shared root.

- **Official source**: [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify) — the PyPI
  package is `graphifyy`, the command is `graphify`. It builds a local tree-sitter AST code graph (no
  LLM) plus a semantic pass for docs, papers and images, writes
  `graphify-out/{graph.json,GRAPH_REPORT.md,graph.html}` and answers through `graphify query`, `path`
  and `explain`. The [v8 README](https://github.com/Graphify-Labs/graphify/blob/v8/README.md) is the
  install and CLI reference.
- Install it after the tool: `uv tool install graphifyy`, then `graphify install --platform windows`
  on Windows/Claude or `graphify install --platform agents` on Linux.
- **Upgrade the tool**: `uv tool upgrade graphifyy`, then rerun the matching
  `graphify install --platform ...` so the skill copy and its `.graphify_version` match the CLI;
  `graphify --version` prints the version.
- `node scripts/install-global.mjs` reports the copy and compares its `.graphify_version` with
  `graphify --version`; a mismatch exits 1 with the refresh command.
- `node scripts/graphify-init.mjs <repo>` writes the ignore policy, keeps `graphify-out/` out of git,
  and runs the first code-only extraction. The post-commit hook then refreshes code; docs still need
  `/graphify . --update`.
- **Refresh a repository's graph**: `graphify update .` re-extracts changed code (AST only, no model or
  key); `/graphify . --update` re-extracts changed docs, papers and images semantically; after deleting
  code, `graphify update . --force`; `graphify cluster-only .` re-clusters and regenerates the report;
  `graphify label --missing-only` fills missing community names with the configured model backend. The
  shared `post-commit` hook already runs `graphify update .`; after a branch switch, pull, merge or
  rebase run it by hand, because the shared hook covers commits only.
- **Git hooks**: `graphify hook install` adds Graphify's own `post-commit`, `post-checkout`,
  `post-merge` and `post-rewrite` hooks plus the `graph.json` merge driver; `graphify hook status` lists
  them. On this machine `core.hooksPath` points at `~/.agents/githooks`, the shared `.githooks/` checkout.
  From another repository Graphify refuses that outside path and writes `.git/hooks/`, which git does not
  consult; in this umbrella checkout the path resolves inside the repository and `hook install` would edit
  the shared tracked hooks. Do not run it here: the shared `post-commit` hook is the refresh path.
- **Worktrees**: Graphify's own hooks skip linked worktrees. A worktree gets its own graph in its own
  `graphify-out/`, and the shared `post-commit` hook refreshes that folder after a commit. A different
  output folder is optional: set `GRAPHIFY_OUT` to the same name for every command and add that folder
  to `.gitignore`, and remember the shared hook still checks only `graphify-out/`. Never point a
  worktree's `GRAPHIFY_OUT` at the main checkout's `graphify-out`: the worktree's files overwrite the
  main graph and manifest entries, so the main graph can silently show the worktree's code.
- The portable bundle does not carry it; the receiving machine runs the CLI install.

A machine that cannot see this checkout copies the portable bundle instead:
`node scripts/export-agents.mjs --archive` writes `dist/.agents-generic-<date>/` and its `.tar.gz`, and
the receiving machine copies that folder to `~/.agents` and sets `core.hooksPath` to its `githooks`.

## Verify

Run in Bash, from this repository:

```bash
node scripts/install-global.mjs            # links, hooks path and the tool-skill version; exit 0 when installed
node global/install.mjs --check            # shared rules block current
node output-style/install.mjs --check      # style block current
node scripts/export-agents.mjs --check     # the newest export matches the checkout
node scripts/check-skills.mjs              # skill frontmatter, references, names and leftovers
bash scripts/rehearse-linux-install.sh     # the whole install path against a throwaway HOME (Linux or WSL)
node --test scripts/lib/*.test.mjs         # the planner and block libraries
```

The git gate runs `scripts/scan-publication-leaks.sh` and then the build gate on every commit. A
repository with no staged C# costs a scan only; the gate exits 0 and prints `PASS`.

## Where to look next

- **Installing or repairing a machine**: `scripts/install-global.mjs` and the `global/` and `output-style/` installers; the machine notes in `~/.agents/AGENTS.md` cover what differs per box.
- **The portable bundle**: `export/README.md` — what it holds, what it refuses, and how to install it.
- **Skill authoring**: `docs/agents/README.md` — the four specs, not a paraphrase.
- **Engineering concepts**: `.agents/skills/engineering-concepts/SKILL.md` — the rules-engine, identity, event-sourcing, fitness-function and process-model decisions, each with its counter-case.
- **The split and its rationale**: `local_dev/plans/2026-10-15_consolidation-and-multi-repo-plan.md`.
- **The merge, the export and the move**: `docs/plans/2026-11-11_umbrella-to-template-and-agents-export-plan.md` and its neighbours in `docs/plans/`.
- **Cross-platform build facts**: `local_dev/analyses/linux-build-audit.md`.
- **Reviewing a repository**: `docs/code-reviews/living_lens.md` — the checks that apply anywhere, the
  repository index, and the last round's lessons; then its private lens under
  `<umbrella-root>/code-review-archive/`.
- **Preparing a change set**: [`docs/git-version-control-strategy.md`](docs/git-version-control-strategy.md)
  — worktrees, branch prefixes, and the review that must pass before `main`.
- **Harness details**: `local_dev/deepseek-harness.md` — what the harnesses read here, and how the gate is activated.
- **Git-ignored files**: `local_dev/git-ignored-local-files.md` — what stays out of version control and why.
- **Working on a project**: clone the repository and read its own `AGENTS.md`.

## Environment & style

- **Platforms**: Omarchy Linux (Arch-based, primary since Oct 2026) and Windows 10.
- **SDK**: .NET 10.0.x. The templates target `net10.0`; the project repositories carry their own target frameworks.
- **Shell**: bash on Linux; PowerShell (preferred) or Git Bash on Windows. Every installer here is Node, so it runs in any of them.
- **Node**: 20 or newer — the installers, the exporter and the planner tests all use it.
- **Line endings**: **LF everywhere** per `.gitattributes` with `core.autocrlf=false`. The old Windows-first CRLF-for-`.cs` policy was dropped in Oct 2026.

Machine- and user-level notes — tools missing on a box, environment workarounds, mount points — live in
the machine notes of `~/.agents/AGENTS.md`, never in this repository.

## History

This is the original working tree. It built all five projects until the split on 2026-10-15, merged
`CsvTranslations` back on 2026-10-16, moved it out again on 2026-11-13, and became the single home of the
agent configuration the same day. How and why: `local_dev/plans/2026-10-15_consolidation-and-multi-repo-plan.md`.
