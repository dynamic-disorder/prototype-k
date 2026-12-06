# Code reviews across the repositories

**TL;DR** — One living lens for the checks that apply anywhere, one per repository for its own traps, and
a dated report for a whole-tree round. Only the common lens and this page are tracked; the repository lenses
and the reports are git-ignored, because they name code and defects that may be private.

| | |
| :--- | :--- |
| **Need** | Reviews were one-off answers in a chat. The next round re-derived the same checks, rediscovered the same documented defects, and learned nothing from the last one. |
| **Why** | A review is only repeatable if its method is written down. The lens is that method: verified checks, evidence rules, and the traps that cost a debug cycle each time. |
| **What** | The cross-repository lens and the round protocol. The per-repository lenses and the dated reports are deliberately **not** committed: they live outside every checkout, in the umbrella root's `code-review-archive/`, because they name code and defects from repositories that may be private. |
| **DoD** | A new review round can start from `living_lens.md`, find the repository's own lens, apply the checks, and add what it learned without editing another repository's files. |
| **Top risk** | A lens that grows into a copy of the code or a list of stale findings. Each entry states a check or a trap, not a snapshot of the tree. |

## No ticket system: the branch is the review input

As of 2026-12-06 these are one-man projects with no GitHub Issues and no Jira, and no pull request is
opened for a change. The input to a review is therefore the change set on its branch (or in its worktree),
compared with `main`. The `git-code-review` skill runs in `own` mode when the author decides the change set
is ready to merge: it reports to the author, posts no inline comments, and words the verdict as readiness
(`ready`, `fix N things first`). The branch merges only with `ready` and every Must fix and Should fix
closed; `Approve` is the same verdict when reviewing someone else's change. See
[`docs/git-version-control-strategy.md`](../git-version-control-strategy.md) for the branch and merge flow.

The protocol below stays the whole-tree review: it explores a repository beyond any single diff. A
change set uses the skill and the shared lenses; it does not need a dated round report.

## Layout

| Path | Holds |
| :--- | :--- |
| `living_lens.md` | **Tracked.** Cross-repository checks and lessons, generalized: no machine path, no credential, no repository-specific trivia |
| `<umbrella-root>/code-review-archive/<repository>_living_lens.md` | **Not versioned.** What only that repository teaches: build and test traps, known defects carried between rounds, the focus for its next review |
| `<umbrella-root>/code-review-archive/rounds/<YYYY-MM-DD>/<repository>.md` | **Not versioned.** The dated report for one repository in one round: verdict, findings, evidence, what was not checked |

Round reports are history and do not change after the round. Lenses are living and are edited in place.
The two names never swap roles: a finding goes in the report, the lesson it teaches goes in a lens.

The repository lens and the report sit outside every checkout. Both machines read them through the
shared root (`DYNAMIC_DISORDER_ROOT`), but a clone does not carry them and a commit never contains them.
Only the common lens travels: promote the rule that would hold anywhere, never the finding.

The `git-code-review` skill reads the common lens and the private repository lens at the start of a
branch or PR review and writes new lessons back to them in its Learn stage, through
`living-lens-append.mjs`. Its rules and the ones here are the same: a repository-specific trap goes in
that repository's private lens, a rule that would hold anywhere goes in `living_lens.md`.

## Run a review round

1. **Read the lenses.** `living_lens.md`, then the target repository's
   `<umbrella-root>/code-review-archive/<repository>_living_lens.md`. The second one says what the
   last round already proved and which defects are knowingly carried.
2. **Read the repository's own `AGENTS.md`** and its known-drift table. Do not report documented drift as
   a new finding; verify whether it is still true and record it as carried.
3. **Collect evidence before judging.** Build, test, or validate with the repository's own commands.
   Record the command, the date, and the result, including a test run that could not complete and why.
4. **Review the tree, not the commit message.** A clean `git status` hides untracked work; check it.
   For a change set on a branch — the normal case — or a PR, use the `git-code-review` skill instead, not
   this folder's protocol.
5. **Write the report** under
   `<umbrella-root>/code-review-archive/rounds/<date>/<repository>.md`, in the shape below. It sits
   outside every checkout on purpose: a report names code and defects that may belong to a private
   repository. The reusable lesson still goes in the tracked lens.
6. **Fold the lessons** into the repository lens (in the archive), and into `living_lens.md` only when
   the lesson would hold in another repository. Add the round to the log in `living_lens.md`.
7. **The common lens is public; the private files are not a secret store.** State behaviour and a file
   name, never data, a credential, a token or a machine path — not even in `local_user_files/`.

## Report shape

| Section | Carries |
| :--- | :--- |
| Header | Repository, round date, commit reviewed, verdict in one word |
| Scope | What was read and run, and what was deliberately not checked |
| Findings | `Must fix`, `Should fix`, `Worth addressing`, `Out of scope`, each one line with `file:line` and the consequence |
| Carried defects | Known and documented, verified still true, with the document that owns them |
| Evidence | The commands run and their dated results |
| Next | The one action that closes the round, and who acts |

## Severity

| Label | Means |
| :--- | :--- |
| **Must fix** | A defect that loses data, breaks a shipped behavior, leaks a secret, or makes a gate pass when it should fail |
| **Should fix** | A real defect or gap that does not break the main path on its own: a misleading document, an error path that reports success, a missing guard |
| **Worth addressing** | A real improvement that is safe to leave for a later round |
| **Out of scope** | Outside the review target: a drive-by change, a planned feature, a defect already owned by another document |

A review that finds nothing in a category says so in one line. It does not invent findings to fill it.
