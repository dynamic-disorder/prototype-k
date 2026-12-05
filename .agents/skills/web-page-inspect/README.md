# web-page-inspect

## Executive summary

Open a page in the browser the machine already has, run a short fill/click/wait sequence, and print
one JSON report: every requested element's box, its text, the console messages and the path of a
screenshot. The report is the evidence a layout or behaviour claim can rest on; the PNG is what a
person looks at.

## Problem / Why / What / Verification

| | |
| :--- | :--- |
| **Problem** | "Look at the page" and "the button is aligned now" are claims, not evidence. A hand screenshot proves nothing about geometry, and a headless script written per question dies with the question. |
| **Why** | One command turns a page into numbers and a picture, so the same question can be asked again tomorrow and a fix can be re-proved instead of re-described. |
| **What** | `scripts/inspect.mjs`: `--url` plus ordered `--fill`/`--click`/`--scroll`/`--wait-for`/`--wait` actions, repeatable `--measure`/`--text`, scroll state after each `--scroll` and on request with `--scroll-state`, one `--screenshot`, optional `--console`. JSON on stdout, exit codes as the contract. |
| **Verification** | `npm test` — argument and browser-lookup units, plus an end-to-end run against a fixture page served by the test: a known box, a click that changes text, a PNG header, a missing selector that exits 1. |

## Import for AI

Copy the whole folder, not only `SKILL.md`. Keep `SKILL.md` at the folder root.

### Global skill

**Linux / macOS**

```bash
cp -R "<path-to-this-folder>" ~/.dsh/skills/web-page-inspect
cd ~/.dsh/skills/web-page-inspect
npm install
```

Then check that a browser exists: `node scripts/inspect.mjs --url about:blank` exits 0.

## Agent Execution Rules

- **Ask a question the page can answer.** A box, a text, a click-through or a picture. Name the
  selectors; `--measure body --text body` is how to find them the first time.
- **Keep the actions in order.** Fill the field, click the button, then measure; the tool runs them
  in the order given and measures afterwards.
- **Read the exit code first.** 0 means every selector existed; 1 means one did not (the message names
  it); 2 means the command line or the browser is wrong.
- **Never fake a result.** If a selector is missing, the run fails; do not fall back to a guess about
  what the page would have looked like.
- **Keep the picture.** Write the screenshot under a scratch folder and read it back; the JSON proves
  the geometry, the PNG proves the look.
- **One page per run, no carried state.** A dialog that asks on a first visit must be answered in
  the same run, before the click that it would otherwise block.
- **Never commit the scratch.** Screenshots and JSON reports go to a git-ignored folder, not into the
  project under test.

## Tests

```bash
cd ~/.agents/skills/web-page-inspect
npm test
```

`node --test` runs both files: `tests/args.test.mjs` and `tests/browser.test.mjs` need no browser;
`tests/inspect.test.mjs` skips itself when no Chromium, Chrome or Edge is installed.

## Files Index

| Path | Contents |
| :--- | :--- |
| `SKILL.md` | The skill contract: triggers, prerequisites, inputs and refusals, workflow, error playbook |
| `package.json`, `package-lock.json` | The one dependency, `playwright-core`, pinned |
| `lib/args.mjs` | The pure command-line parser and the usage text |
| `lib/browser.mjs` | Chromium candidate paths per platform and the resolution order |
| `scripts/inspect.mjs` | The CLI: launch, act, measure, screenshot, report |
| `scripts/run-unit-tests.mjs` | `npm test`, which runs `node --test` |
| `tests/args.test.mjs` | Parser rules, defaults and refusals |
| `tests/browser.test.mjs` | Override, platform names and the "no browser" answer |
| `tests/inspect.test.mjs` | End-to-end: fixture page, measurement, click, PNG, exit codes |
| `tests/page.html` | The fixture the end-to-end tests serve |
| `required_install-web-page-inspect.txt` | The install steps a person runs once |
