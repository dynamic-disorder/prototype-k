---
name: web-page-inspect
description: Open a web page in the machine's Chromium, act on it, measure elements, read text, capture console messages and save a screenshot as JSON plus PNG. Use when asked to look at or inspect a page or running web app, measure a layout, check what a UI renders, click through a route, take a screenshot for evidence, or debug a page's console, and when a session needs to prove a visual change rather than describe it. Not for recording video, driving a real device, or editing page source.
---

# web-page-inspect

## Executive Summary

One command opens a page in the browser already installed, runs a short sequence of fill/click/wait
actions, and prints one JSON report with every element's box, its text, the console messages and
where the screenshot was written. The report is the evidence; the PNG is what a reader looks at.

## When to Use

Use it when the answer to a question is "what does the page actually show or measure":

- "look at this page", "open the app", "check the UI", "does it render", "take a screenshot";
- "measure the layout", "why is this element in the wrong place", "is the button still aligned";
- "click through to the profile", "fill this form and see what happens";
- "what is in the console", "did the page throw";
- a session that claims a visual fix and needs a number and a picture to stand behind it.

**Not for**: recording a video or a narrated walkthrough (use `deck-card-video-generate`), driving a
phone or a real device, editing the page's source or injecting JavaScript, load testing, or an
interactive DevTools session with breakpoints.

## Prerequisites & Setup

| Requirement | Proved by | Override | If missing |
| :--- | :--- | :--- | :--- |
| Node.js 20 or newer | `node -v` prints `v20` or higher | — | Install Node LTS and reopen the terminal |
| `playwright-core` installed in this folder | `node -e "require('playwright-core')"` prints nothing | — | `cd ~/.agents/skills/web-page-inspect && npm install` |
| A Chromium, Chrome or Edge browser | `node scripts/inspect.mjs --url about:blank` exits 0 | `CHROMIUM_PATH=/path/to/browser` | Install the browser, or point `CHROMIUM_PATH` at it |

The package is installed beside the skill (`node_modules/`, git-ignored), so the install is one
command and no browser download. Playwright's own downloaded browsers are never used.

## Functional Requirements

**Inputs.** `--url` is required. `--width` and `--height` set the viewport (1280 × 800 by default).
`--fill <selector>=<text>`, `--click <selector>`, `--scroll <selector>=<px>`, `--wait-for <selector>`
and `--wait <ms>` run in the order they appear on the command line. `--scroll` sets an element's
`scrollTop` to that absolute pixel offset, which fires the page's own scroll listeners — the way a
transcript's "the reader scrolled up" logic is exercised. `--measure <selector>`,
`--text <selector>` and `--scroll-state <selector>` are repeatable and read the page **after** every
action, the last one reporting scroll state without moving anything; `--screenshot <path>`
saves the viewport, creating missing folders; `--console` collects console and page errors.

**Refusals.** A missing `--url`, an unknown option, a non-positive size or a `--fill` without `=`
exits 2 with the usage text, before a browser starts. A selector the page does not hold exits 1 and
names it. Nothing is written to stdout on either path.

**Output.** One JSON object on stdout: `url`, `finalUrl`, `title`, `viewport`, `measures` (selector
to `{x, y, width, height}`, `null` when the element is not rendered), `texts` (whitespace-collapsed
inner text), `scrolls` (selector to `{scrollTop, scrollHeight, clientHeight}` as it landed after the
last scroll of that element), `console` (type and text, empty unless asked), `screenshot` (absolute
path or `null`).

| Requirement | Check | Failure |
| :--- | :--- | :--- |
| Selectors are found, not guessed | A missing selector exits 1 | Exit 0 with an empty box would hide the bug |
| Numbers are the browser's, not a parser's | `#box` is 10/20/120/40 in the fixture | A wrong box fails `npm test` |
| Actions happen in order | Fill, click, then measure reads the changed text | Out-of-order actions fail the fixture test |
| Failures are loud | Bad arguments exit 2, a missing selector exits 1 | A silent success is a defect |
| The picture is a real PNG | First four bytes are 89 50 4E 47 | A truncated file fails the test |
| Scrolling is the page's, not a guess | A scroll to 100 reports `scrollTop: 100`, and to 9999 reports the clamped 400 | A tool-side clamp would hide the page's own layout |

**Escape hatch.** `CHROMIUM_PATH` names the browser to use; `--timeout <ms>` changes the per-action
wait (10000 by default); `--wait <ms>` pauses when a page settles late.

**Tolerated losses, named.** One page per run, one browser context per run: no cookie, profile or
local-storage state carries over, so a page that asks a first-visit question must have it answered
in the same run. The screenshot is the viewport, not the full page. There is no network waterfall,
no video, no JavaScript evaluation and no way to wait on a condition other than an element or a
fixed pause. A page that keeps animating between the last action and the measurement gets whatever
the frame showed at that moment. `--scroll` sets one element's `scrollTop`; it does not simulate a
gesture, smooth scrolling, inertia or a pointer wheel, so a handler that only listens for a real
wheel event will not run.

## Execution Workflow

1. Decide the question: a box, a text, a click-through, or a picture. Name the selectors from the
   page's markup, or read them with `--measure body --text body` first.
2. Run one command with the actions in order, writing the screenshot under a scratch folder.
3. Read the JSON: exit code first, then `measures` and `texts`. Compare the numbers with the claim
   under test.
4. Read the PNG when the question is visual. The JSON proves the geometry; the picture proves what
   it looks like.
5. Quote the numbers and the path in the answer, so the next reader can re-run the same command.

## Error-Handling Playbook

| Symptom | Correction |
| :--- | :--- |
| Exit 2, `no Chromium, Chrome or Edge was found` | Install a browser or set `CHROMIUM_PATH`; the message lists the paths it tried |
| Exit 2, `unknown option` or `--url is required` | Fix the command line; the usage text follows the error |
| Exit 1, `no element matches "<selector>"` | The selector is wrong or the element is not in the page yet; add `--wait-for` on a stable element, or check the markup |
| Exit 1, `page.goto: Timeout` | The page did not finish loading; raise `--timeout`, or the server is not reachable |
| Click times out, `intercepts pointer events` | A dialog, overlay or banner is covering it; dismiss it in the same run, before the click |
| `measures` holds `null` | The element is not rendered: hidden, off-screen or `display:none` — the box is absent on purpose |
| `scrolls` reports `scrollTop: 0` after `--scroll` | The element does not scroll: no `overflow`, or content no taller than the box |
| Screenshot missing | The path could not be created; the error names it and the exit code is non-zero |

## Verification & Outputs

- `npm test` runs the unit suite (arguments, browser lookup) and the end-to-end suite against a
  fixture page served by the test itself. All tests pass on a machine with a browser; the browser
  tests skip themselves when none is installed.
- Exit criteria for a run: exit 0, one JSON object, every requested selector present, and the
  screenshot file readable.
- Files produced: the JSON on stdout, one PNG per `--screenshot`, and nothing else. No temporary
  state, no run folder, no files beside the page under test.
