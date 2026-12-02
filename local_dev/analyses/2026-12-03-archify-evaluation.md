# Archify evaluation — dropped in favour of Mermaid

**TL;DR** — Do not bring archify back. Every diagram change cost a fresh output directory, two post-steps
re-applied by hand, a delivery file deleted, an evidence rewrite and a browser check, while
`snaerf/docs/architecture-diagrams.md` renders its diagrams straight from Mermaid text. Archify was dropped on
2026-12-03; no usage documentation survived, so this file is the record.

## What it did

Archify turned a hand-written `candidate.json` into a generated HTML architecture page:

```bash
node archify.mjs finalize architecture <candidate> <out.html> --quality showcase \
  --repo-root . --out-dir <dir> --json
```

The run ended in four gates — validate, deliver, check and browser-check. Its last page for the snaerf tree
carried 13 crossings and 2 detours on 2026-11-21.

## Why it was not worth it

| Cost | Evidence from the 2026-11 runs |
| :--- | :--- |
| A fresh `--out-dir` for every changed candidate | reusing one failed on an ownership conflict |
| Two post-steps re-applied after every regenerate | the Markdown `<link>` in `<head>` and the source-of-record anchor, which archify dropped each time |
| A file deleted after every run | `docs/archify-snaerf-architecture.delivery.json` |
| Evidence paths rewritten by hand | the scratch preview rewrote five paths that pointed at files newer than the pinned revision |
| A browser check with Playwright and Chromium per run | the page's own gate |
| Its own upkeep | the skill and CLI had disappeared from the checkout by 2026-12-03, leaving dead pointers and two queue items |

The Mermaid alternative is one Markdown file: it diffs in review, renders on GitHub and in editors, has no
generated artefact, no gate and no second source of truth.

## Decision

- `snaerf/docs/architecture-diagrams.md` is the source of record for architecture maps; its diagrams are Mermaid.
- Removed on 2026-12-03: `.archify/` (the 13 November candidates and gate output), `snaerf/verify/archify-shots/`
  (helpers, screenshots, JSON) and items `om-6` and `om-7` in the machine queue.
- Left alone: the candidate inside `snaerf/.claude/worktrees/retrieval-bricks-decision/`, which belongs to a git
  worktree and not to this tree.
- Revisit only if a map needs interactivity or a layout Mermaid cannot express — and evaluate the replacement on
  its maintenance cost before adopting it.

## Why no usage document is kept

The skill directory (`archify`) had already been removed from the checkout when the decision was taken; no
README, `SKILL.md` or usage note remained. The workflow evidence above is recorded here rather than
reconstructed as instructions, so the next session does not need to rediscover why the tool was dropped.
