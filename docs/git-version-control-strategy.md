# Git version-control strategy

| | |
| :--- | :--- |
| **Need** | Changes reached `main` with no review step, and one checkout had to hold every change set at once. |
| **Why** | A defect on `main` costs a debug cycle; a separate change set costs one branch. The review supplies what a pull request gives a team — a fresh-context pass and a recorded verdict — without the ceremony. |
| **What** | How a change set is named, where it lives (worktree or branch), and the `git-code-review` run that must pass before it merges into `main`. Deliberately not here: commit-message shape (the `git-commit` skill), the review method (`docs/code-reviews/`), and the publication/build hooks (`.githooks/`). |
| **DoD** | A change set starts on a prefixed branch, gets one review when it is ready to merge, and lands with a merge commit that records the verdict. `git log --merges` answers "was this reviewed?". |
| **Top risk** | The gate becomes a ritual: a review run after the merge, or a verdict recorded without the findings closed. The merge message is the evidence; an empty or stale verdict is a defect. |

**TL;DR** — Since 2026-12-06 these are one-man projects with no issue tracker: a change set is a planned
phase on a prefixed branch (or a worktree when several are in flight), reviewed with `git-code-review` when
it is ready to merge, and landed on `main` with a merge commit that records the verdict.

## Change sets replace tickets

As of 2026-12-06 no issue tracker is in use — no GitHub Issues, no Jira. Do not invent a ticket id and do not
wait for one. A change set is one of:

- a phase in a dated plan under [`docs/plans/`](plans/README.md) or `local_dev/plans/`,
- an item in the machine TODO list under `local_user_files/` (`TODO-windows.yaml` or
  `TODO-omarchy.yaml`), or
- a small, self-contained correction with no plan — the branch prefix and the review still apply.

One change set is one branch, one review and one merge into `main`. Work that needs two unrelated reviews is
two change sets.

**No pull request.** These are one-man projects: a PR would duplicate the review without a second person to
read it. The branch stays local unless a backup on `origin` is wanted, and the review runs in the checkout
that holds it.

## Where the change set lives

**Default: a worktree per concurrent change set.** The primary checkout stays on `main` and each change set
gets its own tree. Use a worktree when more than one change set is in flight, when a build or test run must
not block the main tree, or when the change must be compared against untouched `main`.

```bash
git switch main
git pull --ff-only
mkdir -p .worktrees
git worktree add .worktrees/<topic> -b <prefix>/<topic>
```

`.worktrees/` is git-ignored and never committed. A repository that has not ignored it adds the entry before
the first worktree.

**Fallback: one branch in the primary checkout.** A worktree is not suitable when only one change set is in
flight, when a tool is bound to the checkout path, or for a short single-file change. The branch and the
review are the same.

```bash
git switch main
git pull --ff-only
git switch -c <prefix>/<topic>
```

Never commit on `main` directly. A commit on `main` has no reviewed diff to point at, and `git-code-review .`
refuses the base branch by design.

## Branch prefixes

`<prefix>/<topic>`: lowercase, kebab-case, three to five words, no date, no name, no ticket id.

| Prefix | For | Example |
| :--- | :--- | :--- |
| `fix/` | A contained correction that restores intended behaviour: a typo, a wrong value, a broken link, one guard | `fix/voice-catalog-null` |
| `bugfix/` | A reported defect with a reproduction and a root cause; ships the regression test | `bugfix/rename-keeps-extension` |
| `feature/` | A new capability the caller can use | `feature/batch-rename` |
| `chore/` | Maintenance with no behaviour change: dependencies, tooling, housekeeping | `chore/bump-dotnet-sdk` |
| `refactoring/` | A behaviour-preserving restructure | `refactoring/split-settings-file` |
| `docs/` | General documentation updates | `docs/readme-install-steps` |
| `arch/` | Architecture documentation, or a change that alters the architecture | `arch/plugin-boundary` |

`fix/` and `bugfix/` differ in evidence, not size: a `bugfix/` names the failing case and the test that now
passes; a `fix/` corrects something visible without a reproduction.

## The review gate

Run the review once, when the change set is finished and ready to merge — not after every commit.

1. Commit the whole change set on its branch. Use the `git-commit` skill; Conventional Commits, one logical
   change per commit.
2. Run the `git-code-review` skill on the branch: `/git-code-review .` in Claude Code, "review this branch"
   in DSH. It diffs `origin/main...HEAD`, so the work must be committed, not sitting in the working tree.
3. Close every **Must fix** and **Should fix** finding before merging. A **Worth addressing** item may be
   deferred, but record it in the private TODO list under `local_user_files/` and name it in the merge
   message.
4. Fix only what a finding cites. Verify each fix against the failure it names and record that
   verification; a fix made only to close a finding is not put through another full review round (owner
   rule, 2026-12-05). A fix that adds behaviour outside the findings is a new change set.
5. Merge only when every Must fix and Should fix finding is closed and the verdict is `ready`.

The skill runs an independent pass in a separate session, then its own review against the living lenses. That
independent pass is the fresh-context reader a one-man review otherwise lacks; `own` mode (self-check, no
inline comments, verdict worded as readiness) is the normal path here. `ready` means merge; `fix N things
first` means fixes are required.

The review is a process gate, not a hook. `pre-commit` scans for publication leaks and builds staged C#, and
no git hook can run an agent skill. The merge message is what makes the gate auditable.

## Land on main

```bash
git switch main
git pull --ff-only
git merge --no-ff <prefix>/<topic> -m "merge: <topic> - reviewed, ready after 2 fixes"
```

Then delete the branch. A change set that lived in a worktree is removed first, because git will not
delete a branch that is still checked out:

```bash
git worktree remove .worktrees/<topic>   # only for a worktree change set
git branch -d <prefix>/<topic>
```

- `--no-ff` keeps one reviewed change set visible as one boundary. A fast-forward erases it.
- The merge message carries the verdict: `reviewed, ready`, `reviewed, ready after 2 fixes`, or
  `review: waived by owner - <why>`.
- If `main` moved after the review, merge `origin/main` into the branch and resolve conflicts there. A
  conflict resolution is new code, so review the resolution before landing.
- Pushing `main` is not part of this step. The shared rules keep `main` pushes with the owner; the session
  reports the merge hash.

## What is not repeated here

| Rule | Home |
| :--- | :--- |
| Commit message shape, grouping, staging | [`.agents/skills/git-commit/SKILL.md`](../.agents/skills/git-commit/SKILL.md) |
| Draft, approve, push what was approved | `~/.agents/AGENTS.md`, section "Commits" |
| Publication scan and build gate | [`.githooks/pre-commit`](../.githooks/pre-commit) |
| Review method, severity, lenses | [`docs/code-reviews/`](code-reviews/README.md) and the `git-code-review` skill |
| Line endings and public text | [`AGENTS.md`](../AGENTS.md), "Non-negotiables" |

Documentation: this page is the strategy; `AGENTS.md` and `docs/README.md` link to it, and the project seed
carries the same rule for a new repository.
