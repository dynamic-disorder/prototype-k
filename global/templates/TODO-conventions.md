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
