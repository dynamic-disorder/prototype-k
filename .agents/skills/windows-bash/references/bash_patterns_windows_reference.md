# Bash on Windows - Extended Reference

Examples for `~/.agents/rules/bash_patterns_windows.md`. Not auto-loaded: read when debugging Git Bash and Node path issues.

## Why paths break

Git Bash maps `/tmp` and `/dev/stdin` to drive-rooted folders that do not exist, and Node sees the Windows form.

- **Works**: `$TEMP/file.json`, or `$(mktemp)` converted with `cygpath -m`
- **Fails**: `/tmp/...`, `/dev/stdin`, raw `$(mktemp)` passed to `node`

## Preferred: jq, no temp file

```bash
gh api repos/owner/repo/pulls/123/comments | jq -r '.[] | select(.path == "<PROJECT_ROOT>/file.cs") | .body'
gh api ... | jq '[.[] | select(.status == "open" and .draft == false)] | length'
gh api ... | jq '.[] | {author: .user.login, url: .html_url, text: .body}'
```

## Node needed (complex logic)

```bash
TMPFILE=$(mktemp); gh api ... > "$TMPFILE"
node -e "const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')); console.log(d[0].body)" "$(cygpath -m "$TMPFILE")"
rm "$TMPFILE"
```

For anything longer, put the logic in a script (`node ~/.agents/scripts/<name>.mjs <args>`).

## CRLF that git hides

`text=auto eol=lf` normalizes a file on the way into the index, and `git status` compares after that
normalization — so a tracked file rewritten as CRLF by a Windows tool still reads **clean**. Nothing warns
until a diff or a commit touches that file, and a shell script that expects LF then fails on the other
machine only.

PowerShell writes CRLF by default: `Set-Content`, `Out-File`, `>`, `Add-Content`, `Export-Csv`.

Detect, from Git Bash:

```bash
git ls-files --eol | grep 'w/crlf'    # worktree drift; empty is the pass
git ls-files --eol | grep 'i/crlf'    # a CRLF blob already committed; must always be empty
```

A tracked file written from PowerShell, without the CRLF:

```powershell
[IO.File]::WriteAllText($p, ($lines -join "`n"), [Text.UTF8Encoding]::new($false))
```

Repair after rewriting the file as LF — the `--renormalize` refreshes the index's stat entry, which is
why `git status` keeps calling the file modified until it runs:

```bash
git add --renormalize -- path/to/file.md
```

`git checkout-index -f` does not repair it: git already treats a normalized file as up to date, so it
rewrites nothing.
