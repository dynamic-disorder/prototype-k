# TODO list conventions

**TL;DR** — One convention for every machine-scoped TODO list: `todo/v1`, resolve top to bottom,
remove a completed item and keep its dated `history` note.

| | |
| :--- | :--- |
| **Need** | The machine lists each carried a copy of the resolution rules, so one rule edit landed twice and the copies could drift. |
| **Why** | One tracked file means one edit, and every list points a reader at the same rules. |
| **What** | The resolution rules only. The schema skeleton stays in `TODO-template.yaml`; a list keeps its own scope, machine-specific notes, history and open items. |
| **DoD** | Every list carries `convention:` pointing here, and the rule text exists in this file only. |
| **Top risk** | A list copies the rules back "for convenience" and the copies drift again. Each list states that the pointer is the only copy and must not be deleted. |

## Scope

- A machine-scoped list lives in a repository's git-ignored private scratch, one file per machine or
  scope.
- The checkout is one shared tree: work that already exists there is not re-filed per machine.
- The item shape is the skeleton in `prototype-k/global/templates/TODO-template.yaml`: `id`, `title`,
  `status`, `owner`, `opened`, `priority`, `why`, `trigger`, `steps`, `done_when`, `artifacts`,
  `links`, `notes`.
- The file header carries `schema`, `convention`, `scope`, `updated`, `history`, `notes` and `items`.
- Anything specific to one machine — a path, shell, variable or service — stays in that machine's
  list, not here.

## When to file an item

File the item before the reply that reports the work as open — not after someone asks where it is
tracked. The trigger is the moment a session leaves work this machine cannot finish:

- **A cross-machine open.** The other machine must install, rebuild, restart or verify something.
  File it in that machine's list, then name the file and the id in the reply.
- **An owner-only open.** A key, a purchase, an account, a permission or a decision only the owner
  can make.
- **A deferred finding about this machine.** A review item about a local install, hook, link or
  config that is real but not fixed now. A finding about shared-tree code belongs in that
  repository's own backlog, not in a machine list.

Do not file what the shared tree already carries: a commit, a document, a source change or a shared
block's source is on both machines. The class that needs an item is machine state — a home-directory
file, a link, `core.hooksPath`, an installed block, a global package or a service.

Resolve an item on the machine that owns it; a session on the other machine reads it for context and
leaves it open.

## Before suggesting an item

Check the machine before offering an item to run. From any shell:

```bash
node "$HOME/.agents/scripts/todo-platform-check.mjs"
```

It prints the platform, this machine's list and that list's open and blocked ids. Suggest only those.
An item from the other machine's list is reported as that machine's open, with the file and id — never
as an action for this session. Ask where one id lives with:

```bash
node "$HOME/.agents/scripts/todo-platform-check.mjs" --id om-21
```

`belongs=this-machine` with `status=open` means the session may suggest it; `belongs=other` means it
must not, and a `blocked` item names the owner who must act — report it, do not run it.

## The convention — do not delete

- Status moves in one direction: open -> blocked -> closed (or open -> closed). `blocked` names the
  condition and the owner that must act; it is not a lower priority.
- Resolve an item top to bottom: run each step's literal command in the shell the step names, read
  its `expect`, and only then move on. A mismatch leaves the item open and is written into its
  `notes`.
- A step is done when its `expect` was observed, not when its command merely exited 0.
- A completed item is removed from `items`; its dated `history` note is the record, and its id is
  retired, never reused.
- `history` and `notes` are the list's memory and survive every prune.
- Never delete this section, or a list's `convention:` pointer, when completed items are pruned. An
  empty list still needs the convention for the next item.

## How a list points here

Every list carries the pointer and no copy of the rules:

```yaml
convention: "prototype-k/global/templates/TODO-conventions.md"
```

## Changing the convention

Edit this file once. A list changes only if the pointer path moves; the rules are never copied into
a list.
