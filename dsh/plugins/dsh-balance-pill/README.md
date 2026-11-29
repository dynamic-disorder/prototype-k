# dsh-balance-pill

A composer-dock pill for the DSH Web GUI showing the DeepSeek account wallet balance.

| | |
| :--- | :--- |
| **Need** | See the remaining platform balance while working, not only behind Settings → Account. |
| **Why** | The built-in composer pills report tokens and context; the wallet number otherwise needs a trip to the settings page, and a spent balance only surfaces when a task fails. |
| **What** | One client plugin row on the `conversation.composer.dock` slot, order 2, after the activity and usage pills. Balance only — no token, cost, or history. |
| **DoD** | The pill renders the topped-up balance and any positive bonus credit, matching Settings → Account read at the same moment, and survives a page reload. |
| **Top risk** | The bundle is written against the client loader of one DSH release; an upgrade can break it, and the failure is visible in the GUI, not in a log. |

## Why this is not in `install-dsh.mjs`

That installer merges `patches` entries by `id`, and a top-level `- id: … / name: …` row is a *patch for an existing entry*. A new package needs an `insert:` row, which the installer does not render. The row therefore stays hand-written in the profile patch, and the installer carries it through untouched because it has no `id` to match.

This mistake is cheap to make and silent: the first attempt on Windows wrote a bare row, the harness printed a warning to stderr and otherwise did nothing. The pill appeared only after the row moved inside `insert:`.

## How it works

- `lib/client.js` registers the dock entry and reads `account.getBalance` on mount, every three minutes while the tab is visible, and when the window regains focus.
- `lib/index.js` is an empty host half; the plugin has no host behavior.
- The read uses the same Host method and client metadata as Settings → Account, so the figures agree with that page.
- Currencies are shown as returned and never converted or summed. Positive sub-cent amounts render as `<0.01`.

## Install on a machine

Two machine-local pieces: a link from the profile into this folder, and one profile row.

**You, execute in PowerShell:**

```powershell
cd "$env:USERPROFILE\.dsh\profiles\web"
New-Item -ItemType Junction -Path node_modules\dsh-balance-pill -Target "$env:DYNAMIC_DISORDER_ROOT\prototype-k\dsh\plugins\dsh-balance-pill"
```

**You, execute in Bash:**

```bash
cd "$DYNAMIC_DISORDER_ROOT/prototype-k/dsh/plugins"
ln -s "$PWD/dsh-balance-pill" ~/.dsh/profiles/web/node_modules/dsh-balance-pill
```

Append this to `~/.dsh/profiles/web/cordis.patch.yml` — nested under `insert:`, not a bare row:

```yaml
- insert:
    - id: dsh-balance-pill
      name: 'dsh-balance-pill'
```

The running harness recomposes on the patch change. If the pill does not appear, reload the page once.

## Verify

From the profile directory, prove the link resolves to the shared tree and not a home copy:

**You, execute in Bash:**

```bash
cd ~/.dsh/profiles/web
node -e "console.log(require.resolve('dsh-balance-pill/package.json'))"
```

The output must name the `prototype-k` checkout. A path under `~/.dsh/plugins` is a stale copy — remove it and recreate the link.

Then confirm the pill shows the same topped-up and bonus figures as Settings → Account.

## Remove

Delete the `insert` row; live reload unloads the pill. Then delete the link. The shared package stays for the next machine.

## Limits

- **Release-pinned.** Written against the `0.2.2-rc.1` client loader (`window.__ModuleLoader__.load`). After a DSH upgrade, reload once; if the pill is missing, the bundle needs porting to the new loader.
- **A profile `pnpm install` may prune the link.** The row then fails to resolve; recreate the link.
- **Hidden while signed out.** The pill renders nothing when no account credential is stored or the read fails.
- **Not a billing record.** It displays the account wallet, which is what the platform usage page reports, not a per-request cost.
