# Living lens — code review across the repositories

**TL;DR** — The cross-repository half of the review method: the checks that apply anywhere, the way to
classify evidence, and the traps this round proved. A repository's own traps live in
`<repository>_living_lens.md` in the umbrella root's `code-review-archive/`, together with the dated
report, because both name code and defects that may be private.

| | |
| :--- | :--- |
| **Need** | Each review round used to start from memory. The same checks were re-derived, the same known defects were re-reported as new, and a lesson learned in one repository never reached the next. |
| **Why** | A review is repeatable only when its method is written down and the evidence rules are explicit. The lens is that method; the round reports are the proof it was applied. |
| **What** | Cross-repository checks, evidence and severity rules, and the index of repository lenses. Deliberately not here: repository-specific build commands, file inventories, or findings that belong to one tree. |
| **DoD** | A new round can start here, pick the target's lens, apply the checks, and add only what is new — without copying a finding into two places. |
| **Top risk** | The lens turning into a second copy of each repository. An entry that describes today's tree will be wrong next month; an entry that describes a check survives. |

## How to use it

1. Read this file, then the target repository's `<repository>_living_lens.md`.
2. Read the target's own `AGENTS.md` and its known-drift table, then its repository lens from the
   private root. A documented defect is carried, not rediscovered.
3. Run the repository's own evidence commands before judging. A claim in a review needs a command, a
   dated run, or a `file:line`.
4. Write the round report to
   `<umbrella-root>/code-review-archive/rounds/<YYYY-MM-DD>/<repository>.md` (outside every checkout;
   a clone does not carry it).
5. Fold the lessons: a trap that belongs to one repository goes in its lens; a check that would hold in
   another repository goes here. One lesson, one home.

## Evidence before judgment

- **A green build is not a green suite, and a suite that never ran is neither.** Record `exit 0`,
  `failed`, and `aborted before any test` as three different results. A test host can fail to start
  because of the reviewing machine's process restrictions; that says nothing about the repository.
- **Prefer the narrowest proof.** For a rendering or serialization claim, a ten-line probe that prints
  the output is stronger than reading the method. For a gate, a known-bad input that must turn it red is
  stronger than a passing run.
- **A test can pass for the wrong reason.** Look for the case stubbed away, the early return that skips
  the platform under review, the assertion satisfied by the source column instead of the target, and the
  check whose setup already excludes the failing case.
- **A documented defect is a hypothesis too.** Verify it still exists; do not assume the document is
  current. Carry it with the line that owns it.
- **Name what was not checked.** "Diff read only, command not run" and "the 87k-line tree was read by
  risk" are part of the result, not an apology.

## The failure classes this round proved

| Class | What to look for | Why it survives |
| :--- | :--- | :--- |
| **Error reported as success** | A catch that returns an empty result, a missing flag read as `false`, a write failure followed by a "Done" message, a process that exits 0 after logging errors | The happy path is what the test asserts; the failure path has no assertion and no exit code |
| **A test that cannot fail** | The failing condition is stubbed, the platform path returns early, or the assertion checks a value present in both outcomes | The test was written against the implementation, not against the behaviour |
| **Input trusted at the boundary** | A URL parameter changes a rule band, a format string becomes a path, a name becomes a command argument, an archive entry names its own destination | Validation lives at one layer, and a second entry point bypasses it |
| **A limit that is documented but not enforced** | A constant with tests but no production caller; a buffer allocated before the size check | The limit was added to the docs and the test double, not to the endpoint |
| **State compared with the wrong thing** | A collision counter checks the disk while the plan is not applied; a cache checks the caller instead of the payload | The plan and the filesystem diverge exactly during the operation the check guards |
| **A gate that can pass vacuously** | Two readers of one stdin, a process substitution hiding an exit code, a scanned stream that never includes the risky artifact, a fail-open path for a missing gate | The gate is tested with clean input; a negative test is missing |
| **A configuration value that is decorative** | Constructor parameters never assigned, a settings key no code reads, a default that overrides the user's value, a local `.env` hiding the required-variable check | The UI reads the setting; the request reads the field initializer |
| **A guard that exists next door** | One unpacker validates, its sibling does not; one writer is atomic, the other truncates; one endpoint validates, another coerces | The fix was applied at the call site that reported the bug, not at the shared boundary |
| **Docs and installation drift** | The checkout has a skill the installed root lacks; an installed rule block predates the source; a count that would need an edit per commit | Verification is read, not run; a copy is trusted as if it were the source |

## Severity, so two rounds agree

| Label | Test |
| :--- | :--- |
| **Must fix** | Merging or shipping this loses data, breaks a shipped path, leaks a secret or a machine identity, or lets a gate pass while it should fail |
| **Should fix** | A real defect or misleading claim that does not break the main path alone: a failure path that reports success, a missing guard, an input that changes behaviour |
| **Worth addressing** | A real improvement that is safe to leave for the next round |
| **Carried** | Documented, verified still true, owned by a line in the repository's own docs |

A review that finds nothing in a bucket says so. It never fills the bucket to look thorough.

## Learned patterns

Append-only between consolidations: a round adds one line per new rule here through
`living-lens-append.mjs` (from the `git-code-review` skill); a line that repeats a check above is folded
into it and removed. Each line ends with the round that taught it, so a rule can be aged.

- Keep a tool's own backups outside the tree it scans; a copied skill file under references/ is parsed as live text and its relative links fail (review of prototype-k 2026-12-05).
- A change made only to close review findings is verified against the failure it cites and recorded in the round's status file; it is not put through another full review round (owner rule, 2026-12-05).
- A fix that changes a contract (a cache key, a rotated log file, a scanner's input) must have its consumers checked in the same round (review 2026-12-05).
- Before calling a suite un-runnable, retry with the build output outside the checkout: that one change turned four 'cannot run' verdicts into a red suite whose failures were real, so a probe is never the last word (review 2026-12-05).
- A hand-off command is run once before it is written: xargs without -r calls its command with no files when the search matches nothing, which is exactly what a second run hits (review of snaerf 2026-12-05).
- A timeout on a child process must kill the process, not only the wait: disposing the handle leaves the tool running, and the bound holds for the reader while the machine accumulates orphans (review of snaerf 2026-12-06).
- A review finding on a file another uncommitted change set edits is deferred with its owner named, never staged into the branch (review of local-llm-stack 2026-12-06).
- A detector whose refusal keeps one input honest inherits that refusal when the same port is reused for another input; name the residue or add an entry point (review of snaerf 2026-12-06).
- A path handed to a compiler as a literal build property needs forward slashes: a backslash is an ordinary filename character on Linux, where the same solution is built, so the icon or resource fails to open only on the CI leg (review of snaerf console-polish 2026-12-06).
- A page that reads a file the loader owns must tolerate what the loader tolerates: the overlay read while the console was built, outside the start-up catch, turned the loader's warning into a crash (review of snaerf phase 47 2026-12-06).
- A two-way combo-box selection writes null when its list is replaced (reasoned from its binding, not observed), so a lookup that refuses blank input throws on every reload; guard the binding boundary and read blank as 'none named' (review of snaerf phase 47 2026-12-06).
- A packaging claim names the artifact, not the version: npm registry metadata and a GitHub release tarball for the same version can declare different dependency ranges, and both can be true of the artifact each describes (review of local-llm-stack 2026-12-06).
- A verification command in a document is run on the platform the document targets: a placeholder path or a shell that cannot parse the line leaves the only proof of the behaviour un-runnable (review of local-llm-stack 2026-12-06).
- A test that asserts a count inside a fixed time window measures the timer's granularity, not the behaviour: derive the end from the stream, or from a fake clock, and keep only a failure deadline (review of snaerf 2026-12-06).
- Verify a citation by grepping the cited source for the term: a source about the same subject is not a source that defines it (review of presentation-demystify-ai 2026-12-14).
- Score a review-measurement pass against the commit the round reviewed, not the amended commit that closed its findings: the amended diff has the defects deleted, while the handoff's byte counts can still identify the pre-fix state to the byte (review of local-llm-stack 2026-12-14).
- Do not derive a before/after throughput delta from a wall time that includes model load; without a recorded prefill split the sign of the change is unproven (review of docs/gpu-unlock-note 2026-12-23).
- A document that uses another repository's environment variable must define or point at its setup in the same page: an unset $VAR makes cd "$VAR" in bash silently stay put and cd $env:VAR in PowerShell land in the home directory, so the next command fails in the wrong directory (review of cloudflare-tunneling-setup 2026-12-24).
- A local model's one-word answer is a hypothesis about the harness: DSH's pi-ai adapter clamps output to window - estimate - 4,096, the estimate counts the tool catalog and file blocks become handles, so do the window arithmetic before blaming the model (review of fix/qwen4-context-window 2026-12-24).
- A model catalog change reaches its allowlists: when a provider declares new ids, every allowlist and default that names the old ids moves in the same change set, or the route resolves to an undeclared id (review of prototype-k local-model-windows 2026-12-24).
- A threshold computed twice must move in both: when a gate and a score or report share the arithmetic, compute it once or make the override report-only (review of prototype-k local-model-windows 2026-12-24).
- A raised floor is also a documentation change: every restore or setup guide that prints the old value is stale until updated, and an older dated pass is history rather than evidence for the new floor (review of local-llm-stack local-model-windows 2026-12-24).
- A WSL VHDX path template must use the distribution's registration GUID; the folder named for the distro does not exist, and the path is the Lxss `BasePath` value (review of docs/vllm-setup 2026-12-27).
- A facade's advertised capabilities and its accepted request options are one contract: every capability and option it lists needs a translation path or an explicit limits entry (review of local-llm-stack vllm-snaerf 2026-12-27).
- A vendored third-party bundle carries its license notice into the shipped artifact: include the copyright and permission text for the bundle and every bundled dependency, and copy the notice file into the release archive — a source-only THIRD-PARTY.md is not the notice a binary copy received (review of snaerf feature/nexus-markdown 2026-12-28).
- A file-serving guard that promises files stay under one root must also refuse reparse points: a symlink or junction whose path is inside can point outside (review of snaerf feature/nexus-wallpapers 2026-12-28).
- A new viewport-unit declaration needs its older-unit fallback beside it: an ignored height resolves to auto and the element takes its intrinsic size (review of snaerf feature/nexus-media-panel 2026-12-28).
- An img inside a display:none container is still fetched; mark it loading="lazy" or emit it only when the container is displayed (review of snaerf feature/nexus-media-panel 2026-12-28).
- A golden-set expected-source move is a measurement change: compare runs with fixed labels before claiming a retrieval delta (review of snaerf feature/rag-story-cards 2026-12-29).
- A retry policy keyed on an error code retries every cause that code covers: check the code's full definition and the retry cap before enabling it, because one malformed stream can multiply into an hour of attempts (review of prototype-k fix/dsh-stream-retry 2026-12-29).
- A start-up read that runs before the handler treating cancellation as a clean exit, or before an existing refusal catch, turns an operator stop or a corrupt local store into an unhandled exception: check the enclosing catch still covers the new throw site and put every start-up read inside the same guard (review of snaerf fix/compiler-warnings and feature/account-sign-in 2026-12-29).
- An exception list that keeps a tool's warnings out of errors is checked against the installed tool's full code table: .NET 10's NuGet defines NU1905 as well as NU1900–NU1904 (review of snaerf fix/compiler-warnings 2026-12-29).
- An exemption rationale is checked against every entry it exempts: a reason that would apply equally to the entries left as errors explains nothing (review of snaerf chore/audit-vulnerabilities-fail-ci 2026-12-29).
- A migration guard on a merged settings document names no file and is tested only on the merged text: refuse each source file with its own path before merging, and add a Load test with the old key in the overlay, the actual upgrade case (review of snaerf refactoring/model-server-settings 2026-12-29).
- A local CI gate that runs the suite in the working tree certifies whatever is checked out, not the revision being pushed: check each gated commit out in a throwaway worktree outside the checkout and test that (review of snaerf chore/local-ci 2026-12-29).
- A new local state file needs its ignore rule and its lock/write companions in the same change: the lock is created before the first write (review of snaerf feature/account-sign-in 2026-12-29).
- A guide for one service states the boundary that service enforces: the deployed application's login or session behavior belongs in the application's own docs, not in the service's guide (review of cloudflare-tunneling-setup docs/rename-access-guide-with-policies 2026-12-30).
- A regression test for a grace or timeout must run the production wait against a real holder (a detached child holding the pipe) and bound the wait, so deleting the grace fails the test instead of leaving it green or hanging it (review of snaerf feature/model-server-start-stop 2026-12-30).
- A negative claim that no tracked file names X is checked against the whole diff, prose and comments included, and narrowed to what is true (no compiled path or published default) (review of snaerf feature/model-server-start-stop 2026-12-30).
- An argv or identity guard must accept the tool's default when the flag that names it is omitted; requiring the flag rejects a valid process that never needed it (review of local-llm-stack bugfix/vllm-stack-stale-pid 2026-12-30).
- A new state added to one probe must reach every duplicate of that probe; share the parser and make the flag required, or the second copy keeps the old label (review of snaerf bugfix/catalogue-error-not-offline 2026-12-30).
- A view-model property nothing binds is dead surface even when tests assert it; check the view's binding before adding it (review of snaerf bugfix/dashboard-start-note 2026-12-30).
- A change that makes two surfaces state the same fact puts the shared sentence or helper in the change; identical copies drift on the next wording edit (review of snaerf bugfix/dashboard-start-note 2026-12-30).
- A Node command's decisions are unit-tested through its exported functions with injected I/O; a suite that only spawns the CLI leaves the decisions and the coverage unproven (review of snaerf feature/corpus-promote 2026-12-30).
- A Node test command must not rely on shell glob expansion: Windows cmd does not expand it and Node 20 --test does not expand globs; use the runner's discovery or enumerate the files (review of snaerf feature/corpus-promote 2026-12-30).
- A link or path check validates the artifact at its destination, not its source: a relative link that escapes the moved folder passes where it is read now and breaks where it lands (review of snaerf feature/corpus-promote 2026-12-30).

## Repository lenses

One lens per repository, kept in the umbrella root's `code-review-archive/` because it names traps and
defects of that tree. The skill reads it from there; a clone does not carry it.

| Repository | Lens | Reads |
| :--- | :--- | :--- |
| cliutils | `cliutils_living_lens.md` | Published console library; rendering claims need a probe |
| cloudflare-landing-page | `cloudflare-landing-page_living_lens.md` | Static Workers site; Worker name changes are a cutover |
| cloudflare-tunneling-setup | `cloudflare-tunneling-setup_living_lens.md` | A service guide states the service boundary; the deployed app's login and sessions belong in the app's own docs |
| csv-translations | `csv-translations_living_lens.md` | Translation pipeline and CSV contract; capture the request |
| filenametools | `filenametools_living_lens.md` | Destructive renames; the test must be able to fail |
| local-llm-stack | `local-llm-stack_living_lens.md` | Compose contract and one proxy; validate with an empty env file |
| mediarenamer | `mediarenamer_living_lens.md` | Plan-then-apply over real files; collisions |
| no-hype-ai | `no-hype-ai_living_lens.md` | Citation engine and gates; absence is not `false` |
| prototype-k | `prototype-k_living_lens.md` | The machine-wide gate and installers; escaped input and binary files |
| snaerf | `snaerf_living_lens.md` | Large multi-host solution; boundaries and stream contracts |
| presentation-demystify-ai | `presentation-demystify-ai_living_lens.md` | A talk: timing arithmetic, citations and liftable claims, no shipped code yet |

## Round log

| Date | Repositories | Cross-cutting lesson |
| :--- | :--- | :--- |
| 2026-12-05 | cliutils, csv-translations, filenametools, local-llm-stack, mediarenamer, no-hype-ai, prototype-k, snaerf | A failure path with no assertion and no exit code is the most common defect: four repositories reported success after a failed or skipped operation. The review method now requires an executable negative case for every gate and every error path. |
| 2026-12-05 (round 2) | the same eight | The fixes carried their own defects where a contract changed: a cache key without the model, a rotated log the report could not see, a scanner that read git's verbose diff. The independent pass did not return; the round ran on the lenses alone and says so. |
| 2026-12-14 | presentation-demystify-ai | A document's own numbers are claims: a re-scope invalidated a fraction, a cut list contradicted the timing table it paid for, and a slide count appeared where the repository forbids one. The documentation check now starts by recomputing every number the change set states about itself. |
| 2026-12-14 | local-llm-stack | A measured pass is scored on the commit the round reviewed, never the amended commit that closed its findings: the amended diff has the defects deleted, and the handoff's byte counts identify the pre-fix state. A local model measured against the same round found 0 of 2 Must fixes and invented arithmetic, so the skill now records the no-pass fallback. |
| 2026-12-23 | local-llm-stack | A before/after throughput delta derived from a wall time that includes model load, with no prefill split in the log, has an unproven sign. Claims about a third-party tool's route are checked against that project's current guide and limits, not the README summary. |
| 2026-12-24 | local-llm-stack, prototype-k | A one-word local-model answer is a hypothesis about the harness: DSH's pi-ai adapter clamps output to window − estimate − 4,096 and the estimate counts the tool catalog; do the window arithmetic before blaming the model. |
| 2026-12-24 (local model windows) | local-llm-stack, prototype-k | A catalog or floor change reaches its consumers: allowlists naming old model ids fail, restore guides keep the old floor, and a threshold computed twice splits the gate from the score. |
| 2026-12-27 | local-llm-stack | A WSL VHDX path uses the registration GUID, not the distro name; a copy-paste setup block must activate its venv; duplicated Mermaid runtime blocks need a copy note. |
| 2026-12-27 (vllm-snaerf) | local-llm-stack | A facade's advertised capabilities and accepted request options are one contract: every capability and option needs a translation path or an explicit limits entry. |
| 2026-12-28 (vllm-stack-control) | local-llm-stack | A control script's guard can fail open when only one of two listeners answers, and a stop that kills by port can take out a service it did not start. Query every path, scope the kill to the owned process, and prove the stop before reporting success. |
| 2026-12-28 (vllm-stack-powershell-override) | local-llm-stack | A script-policy scope can be the folder that holds the checkout, not the checkout: a copy outside the checkout but under its parent still failed. Test one level above before documenting a workaround. |
| 2026-12-28 (nexus-markdown) | snaerf | A vendored bundle's copyright and permission notices must reach the shipped artifact, including its bundled dependencies; a source-only attribution file is not enough. The review also found a decision-record claim about renderer extensions that package metadata contradicts. |
| 2026-12-28 (nexus-wallpapers) | snaerf | A file-serving guard that promises files stay under one root must also refuse reparse points: a symlink or junction whose path is inside can point outside. |
| 2026-12-28 (nexus-media-panel) | snaerf | A new viewport unit needs its older-unit fallback, and an image in a hidden container is still fetched: the lazy hint or conditional emission is part of the layout. |
| 2026-12-29 (rag-story-cards) | snaerf | A golden-set expected-source move is a measurement change: compare runs with fixed labels before claiming a retrieval delta. |
| 2026-12-29 (dsh-stream-retry) | prototype-k | A retry policy keyed on an error code retries every cause that code covers: check the code's full definition and the retry cap before enabling it, because one malformed stream can multiply into an hour of attempts. |
| 2026-12-29 (compiler-warnings) | snaerf | A cancellation token passed into a start-up read can turn an operator stop into an unhandled exception unless the enclosing catch covers the new throw site; a warnings-as-errors exception list is checked against the installed SDK's full code table, which adds NU1905 to the audit codes. |
| 2026-12-29 (audit-vulnerabilities-fail-ci) | snaerf | An exemption rationale is checked against every entry it exempts: a reason that would apply equally to the entries left as errors explains nothing. |
| 2026-12-29 (account-sign-in) | snaerf | A new local state file must be ignored with its lock/write companions, and a start-up read must sit inside the existing refusal catch. |
| 2026-12-29 (model-server-settings) | snaerf | A migration guard on a merged settings document named no file and was tested only on the merged text: each source file is refused with its own path, and a Load test with the old key in the overlay is the actual upgrade case. |
| 2026-12-29 (local-ci) | snaerf | A local CI gate that ran the suite in the working tree certified whatever was checked out, not the revision being pushed: each gated commit is checked out in a throwaway worktree outside the checkout. |
| 2026-12-30 (model-server-start-stop) | snaerf | A grace/timeout regression test must run the production wait against a real holder and bound it, so deleting the grace fails instead of passing or hanging; a negative "no tracked file names X" claim is checked against the diff's own prose and narrowed to what is true. |
| 2026-12-30 (vllm-stack-stale-pid) | local-llm-stack | An argv or identity guard must accept the tool's default when the flag that names it is omitted; an empty argument fails fast, not as "not running". |
| 2026-12-30 (catalogue-error-not-offline) | snaerf | A new state added to one probe must reach every duplicate of that probe; share the parser and make the flag required. |
| 2026-12-30 (rename-access-guide-with-policies) | cloudflare-tunneling-setup | A guide for one service states the boundary that service enforces; the deployed application's login or session behavior belongs in the app's own docs, not in the service's guide. |
| 2026-12-30 (dashboard-start-note) | snaerf | A view-model property the view never binds is dead surface, and a sentence two surfaces share belongs in one helper. |
| 2026-12-30 (corpus-promote) | snaerf | A Node command's decisions must be testable without spawning the CLI, the test command must not rely on shell globs, and a moved artifact's links are checked at the destination. |
