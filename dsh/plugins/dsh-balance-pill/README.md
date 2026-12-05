# dsh-balance-pill

A composer-dock pill for the DSH Web GUI showing the DeepSeek Platform account wallet balance, plus a `Google: n/a` marker while a Google provider is selected.

| | |
| :--- | :--- |
| **Need** | See the remaining platform balance while working, not only behind Settings → Account, and know whether the selected model's provider can report a balance at all. |
| **Why** | The built-in composer pills report tokens and context; the wallet number otherwise needs a trip to the settings page, and a spent balance only surfaces when a task fails. |
| **What** | Two client plugin rows on the `conversation.composer.dock` slot: the wallet (order 2) and the Google marker (order 3). Balance only — no token, cost, or history. |
| **DoD** | The pill renders the topped-up balance and any positive bonus credit, matching Settings → Account read at the same moment, and survives a page reload. Selecting a Google model adds `Google: n/a` beside it; the marker never appears for another provider. |
| **Top risk** | The bundle is written against the client loader of one DSH release; an upgrade can break it, and the failure is visible in the GUI, not in a log. |

## Install

The package declares a bundle patch, so the DSH plugin manager installs it: **Plugins → Add plugin** with this folder, or `plugin_manager` `install_bundle` with the absolute path as `target`. That links the package into the profile and enables its row; a running page hot-loads it.

The older hand-installed form still works and is what the Windows profile carries: a link or junction into the profile's `node_modules` plus one hand-written row in the profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: dsh-balance-pill
      name: 'dsh-balance-pill'
```

Use one form per profile, never both — the bundle insertion and the hand row name the same package, and two active rows for one package are a composition error.

```powershell
# Windows, once, when using the hand-installed form
cd "$env:USERPROFILE\.dsh\profiles\web"
New-Item -ItemType Junction -Path node_modules\dsh-balance-pill -Target "$env:DYNAMIC_DISORDER_ROOT\prototype-k\dsh\plugins\dsh-balance-pill"
```

```bash
# Bash, once, when using the hand-installed form
cd "$DYNAMIC_DISORDER_ROOT/prototype-k/dsh/plugins"
ln -s "$PWD/dsh-balance-pill" ~/.dsh/profiles/web/node_modules/dsh-balance-pill
```

If the pill does not appear, reload the page once.

## Why the profile row is not in `install-dsh.mjs`

That installer only renders the tracked model tiers into the profile's `cordis.patch.yml`, and a top-level `- id: … / name: …` row is a *patch for an existing entry*; a new package needs an `insert:` row. The package therefore carries its own `cordis.patch.yml`, which the plugin manager applies as a bundle, and the installer leaves hand-written rows alone because they have no `id` to match.

This mistake is cheap to make and silent: the first attempt on Windows wrote a bare row, the harness printed a warning to stderr and otherwise did nothing. The pill appeared only after the row moved inside `insert:`.

## How it works

- `lib/client.js` registers both dock entries. The balance entry reads `account.getBalance` on mount, every three minutes while the tab is visible, and when the window regains focus; the Google entry reads the Session's `modelSelection` projection and issues no request.
- `lib/index.js` is an empty host half; the plugin has no host behavior.
- The balance read uses the same Host method and client metadata as Settings → Account, so the figures agree with that page; the client version comes from `window.__DSH_BOOT__.release.version`.
- Currencies are shown as returned and never converted or summed. Positive sub-cent amounts render as `<0.01`. A positive granted (bonus) wallet is appended as `· <amount> bonus`.
- The balance entry is hidden while signed out or when the read fails; it never shows zero in place of a missing answer.

## Tests

Offline component test, from this folder — no browser and no Host:

```bash
node test/balance-pill.test.mjs
```

It loads `lib/client.js` in a VM with fake React hooks and asserts both dock registrations, the paid + bonus text, the client metadata version taken from the boot manifest, and the Google marker appearing only for a Google selection. Expected last line: `ok balance=$12.34 · $0.50 bonus google=Google: n/a version=0.2.2-rc.5`.

## Limits

- **Google has no balance API.** The Gemini API returns no prepaid or postpaid balance for an API key; the figure lives in AI Studio → Billing, and the Cloud Billing API exposes accounts and SKUs, not the Prepay balance. The marker says `n/a` instead of inventing a number. See the [Gemini API feature request](https://discuss.ai.google.dev/t/feature-request-api-endpoint-to-read-prepay-credit-balance-or-low-balance-alerts/206124).
- **Release-pinned.** Written against the `0.2.2` client loader (`window.__ModuleLoader__.load`). After a DSH upgrade, reload once; if the pill is missing, the bundle needs porting to the new loader.
- **A profile `pnpm install` may prune the hand-installed link.** The row then fails to resolve; recreate the link, or switch the profile to the bundle form.
- **Not a billing record.** It displays the account wallet, which is what the platform usage page reports, not a per-request cost.

## Remove

Deselect or remove the bundle in Plugins, or delete the hand-written row and the link. The package stays in this checkout for the next machine.
