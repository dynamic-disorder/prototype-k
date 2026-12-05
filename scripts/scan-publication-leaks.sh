#!/usr/bin/env bash
# Publication gate: keep machine-specific identifiers out of the public repository.
#
# Every commit is public text. A home or profile path, an account, user, owner or host name, an
# employer or ticket identifier — none of it may land in a file, a doc, a config, a path example or
# a commit message. This script is the mechanical check behind that rule; the rule itself is stated
# in this repository's output-style/documentation-style.md and injected into every session by
# output-style/managed-block.md.
#
# The canonical copy lives in this checkout and is installed as a machine-level link:
#   ~/.agents/scripts/scan-publication-leaks.sh  ->  <this checkout>/scripts/scan-publication-leaks.sh
# so it runs from any repository, and this file is the only copy.
#
# Usage, from any repository root:
#   bash scripts/scan-publication-leaks.sh            # staged changes (the pre-commit gate)
#   bash scripts/scan-publication-leaks.sh --diff     # unstaged working tree
#   bash scripts/scan-publication-leaks.sh --all      # every tracked file
#   bash scripts/scan-publication-leaks.sh --message <file>   # one commit message (the commit-msg gate)
#   bash scripts/scan-publication-leaks.sh --help
# (through the machine-level link: bash ~/.agents/scripts/scan-publication-leaks.sh …)
#
# Two tiers, because the two classes differ in kind:
#   FAIL  An identity or mount leak — a profile path, a home directory, a mounted drive tree.
#         Always a defect: rewrite it as %USERPROFILE%\, ~/ or the root variable.
#   WARN  A drive-letter path. Sometimes a deliberate illustration ("C:\data\input.csv"). Review
#         it: an example is fine, a path that exists on one machine only is a leak.
#
# Exit codes: 0 = no FAIL hits, 1 = FAIL hits found, 2 = usage or environment error.
# WARN hits do not change the exit code; they are printed for review either way.
#
# This file is the one exemption: it necessarily contains the patterns it searches for, so every mode
# excludes it — `--all` skips it by name, and the staged/diff modes use a pathspec to leave it out of
# the stream. Keep the pattern list here and nowhere else — a hand-copied duplicate drifts, and an
# inline copy in a document matches its own prose.

set -u

# The scanner's own path, relative to the repository being scanned. It carries the patterns it
# searches for, so every mode exempts it. Derived from where this file actually is, so the one copy
# works from the checkout and from the machine-level link alike; empty when the running file lives
# outside the scanned repository, where there is nothing to exempt.
SELF=''

# FAIL — identity and mount leaks. No legitimate illustration uses these forms.
#   [A-Za-z]:[\/]Users[\/]   a Windows profile directory
#   /<letter>/Users/         the same profile through an MSYS mount
#   /mnt/ + a drive or label  a mounted volume, e.g. a project root under /mnt:
#                             a single lowercase letter (the WSL drive form), or a
#                             component carrying a digit or hyphen, or one that is
#                             all uppercase (the volume-label forms)
#   /home/<name>             a POSIX home directory
#   (^|space|quote)/<letter>/<name>   a mounted drive tree, e.g. the Git Bash form of a project root
#   drive + a checkout directory name    a drive-rooted source tree, e.g. a Windows project root
# The anchored alternative keeps a URL from matching, since a URL has ":" before "//".
# A plain word component (lowercase, no digit, no hyphen) is deliberately NOT matched: it is the
# shape of an illustration, and flagging it would train the reader to ignore the gate.
# One or more separators follow the drive colon: a path inside JSON, JavaScript, YAML or a PowerShell
# string is written with a doubled backslash, and requiring exactly one let that form through.
read -r -d '' FAIL_PATTERN <<'PATTERN' || true
([A-Za-z]:[\\/]+Users[\\/]|/[a-z]/Users/|/mnt/([a-z]/[A-Za-z]|[^/[:space:]]*([0-9]|-)|[A-Z]{2,})|/home/[a-z]|(^|[[:space:](["'])/[a-z]/[A-Za-z]|[A-Za-z]:[\\/]+(code|src|dev|repos|projects|GitHub)[\\/])
PATTERN
FAIL_PATTERN="${FAIL_PATTERN%$'\n'}"

# WARN — any drive-letter path. Review; illustration or leak. Backslash only on purpose: a forward
# slash after a letter is what "https://" looks like, so matching "/" would flag every URL.
read -r -d '' WARN_PATTERN <<'PATTERN' || true
([A-Za-z]:\\)
PATTERN
WARN_PATTERN="${WARN_PATTERN%$'\n'}"

usage() {
    cat <<'USAGE'
Publication gate — scan for machine-specific identifiers before committing.

  bash scripts/scan-publication-leaks.sh            staged changes (default)
  bash scripts/scan-publication-leaks.sh --diff     unstaged working tree
  bash scripts/scan-publication-leaks.sh --all      every tracked file
  bash scripts/scan-publication-leaks.sh --message <file>   one commit message
  bash scripts/scan-publication-leaks.sh --help

Exit 0 = no FAIL hits, 1 = FAIL hits found, 2 = usage or environment error.

What to write instead of a machine path:
  %USERPROFILE%\...                      on Windows
  ~/...                                  on Linux and macOS
  $REPO_ROOT / $RepoRoot / %REPO_ROOT%    the root variable the repository exports
USAGE
}

mode='staged'
message_file=''
case "${1:-}" in
    --staged | '') mode='staged' ;;
    --diff) mode='diff' ;;
    --all) mode='all' ;;
    --message)
        mode='message'
        message_file="${2:-}"
        if [ -z "$message_file" ]; then
            echo "error: --message needs a file" >&2
            exit 2
        fi
        if [ ! -f "$message_file" ]; then
            echo "error: no such message file: $message_file" >&2
            exit 2
        fi
        ;;
    -h | --help) usage; exit 0 ;;
    *) echo "error: unknown argument: $1" >&2; usage >&2; exit 2 ;;
esac

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "error: not inside a git work tree" >&2
    exit 2
fi

# Resolve this file physically, then ask whether that lands inside the scanned repository. A
# symlinked or junctioned invocation (~/.agents/scripts/...) resolves to the checkout; a file run
# from somewhere else leaves SELF empty.
top="$(git rev-parse --show-toplevel)"
self_file="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)/$(basename -- "${BASH_SOURCE[0]}")"
top_real="$(cd -- "$top" && pwd -P)"
case "$self_file" in
    "$top_real"/*) SELF="${self_file#"$top_real"/}" ;;
esac
# Belt and braces for a link that does not resolve: when this very file is also the tracked one at
# the conventional name, exempt that name.
if [ -z "$SELF" ] && [ -f "$top/scripts/scan-publication-leaks.sh" ] \
    && cmp -s "$self_file" "$top/scripts/scan-publication-leaks.sh"; then
    SELF='scripts/scan-publication-leaks.sh'
fi
readonly SELF

# The pathspec that leaves the scanner out of a diff stream; always non-empty, because an empty
# array trips `set -u` on older bash.
if [ -n "$SELF" ]; then
    scan_path=('--' '.' ":(exclude)$SELF")
else
    scan_path=('--' '.')
fi

count() { printf '%s\n' "$1" | grep -c . || true; }

fails=0
warns=0
scanned=0

report() {
    local label="$1" text="$2"
    [ -n "$text" ] || return 0
    printf '\n%s\n' "$label"
    printf '%s\n' "$text" | sed 's/^/  line /'
}

# scan_diff <label> <diff text> — added lines of a captured diff.
# The diff is carried in a variable, not on stdin: two `grep` substitutions used to read one stream,
# so the first consumed it and the WARN tier was always empty. A failed `git diff` is an error, not an
# empty stream that ends in PASS.
scan_diff() {
    local label="$1" diff="$2" failed warned
    failed="$(printf '%s\n' "$diff" | grep -E '^\+' | grep -nE "$FAIL_PATTERN" || true)"
    warned="$(printf '%s\n' "$diff" | grep -E '^\+' | grep -nE "$WARN_PATTERN" || true)"
    report "$label FAIL — rewrite before committing:" "$failed"
    report "$label WARN — drive-letter path, review:" "$warned"
    fails=$((fails + $(count "$failed")))
    warns=$((warns + $(count "$warned")))
}

# scan_message <file> — every message line, stopping at git's verbose-diff scissors and skipping
# comment lines. `git commit -v` puts the staged diff below the scissors; scanning it would report
# a path the pre-commit gate already handled, or fail a commit for a deliberate illustration.
scan_message() {
    local file="$1" failed warned numbered
    numbered="$(awk -v scissors='# ------------------------ >8 ------------------------' '
        $0 == scissors { exit }
        /^#/ { next }
        { printf "%d:%s\n", NR, $0 }
    ' "$file")"
    failed="$(printf '%s\n' "$numbered" | grep -E "$FAIL_PATTERN" || true)"
    warned="$(printf '%s\n' "$numbered" | grep -E "$WARN_PATTERN" || true)"
    report 'commit message FAIL — rewrite before committing:' "$failed"
    report 'commit message WARN — drive-letter path, review:' "$warned"
    fails=$((fails + $(count "$failed")))
    warns=$((warns + $(count "$warned")))
}

case "$mode" in
    staged)
        if git diff --cached --quiet 2>/dev/null; then
            echo 'nothing staged — pass --diff or --all to scan something else'
            exit 0
        fi
        scanned=$(git diff --cached --name-only "${scan_path[@]}" | grep -c . || true)
        if ! diff="$(git diff --cached -U0 "${scan_path[@]}")"; then
            echo 'error: git diff --cached failed — nothing was scanned' >&2
            exit 2
        fi
        scan_diff 'staged changes:' "$diff"
        ;;
    diff)
        scanned=$(git diff --name-only "${scan_path[@]}" | grep -c . || true)
        if ! diff="$(git diff -U0 "${scan_path[@]}")"; then
            echo 'error: git diff failed — nothing was scanned' >&2
            exit 2
        fi
        scan_diff 'working tree (unstaged):' "$diff"
        ;;
    message)
        scanned=1
        scan_message "$message_file"
        ;;
    all)
        skipped=0
        while IFS= read -r file; do
            [ -n "$SELF" ] && [ "$file" = "$SELF" ] && continue
            # A binary file has no lines to quote and `grep` reports only its name; the text pattern
            # then matches arbitrary bytes (a PDF font table matched the mount alternative). Skip it
            # by name instead of failing the sweep on a file no one can rewrite.
            if ! grep -Iq . -- "$file" 2>/dev/null; then
                skipped=$((skipped + 1))
                printf 'skip binary or empty: %s\n' "$file"
                continue
            fi
            scanned=$((scanned + 1))
            failed="$(grep -nE "$FAIL_PATTERN" -- "$file" 2>/dev/null || true)"
            warned="$(grep -nE "$WARN_PATTERN" -- "$file" 2>/dev/null || true)"
            if [ -n "$failed" ] || [ -n "$warned" ]; then
                printf '\n%s\n' "$file"
                [ -n "$failed" ] && printf '%s\n' "$failed" | sed 's/^/  FAIL line /'
                [ -n "$warned" ] && printf '%s\n' "$warned" | sed 's/^/  warn line /'
                fails=$((fails + $(count "$failed")))
                warns=$((warns + $(count "$warned")))
            fi
        done < <(git ls-files)
        ;;
esac

if [ "$fails" -gt 0 ]; then
    printf '\nFAIL: %s identity/mount leak(s), %s drive path(s) to review, %s item(s) scanned.\n' \
        "$fails" "$warns" "$scanned"
    printf 'Rewrite each FAIL line as %%USERPROFILE%%\\..., ~/..., or the root variable\n'
    printf 'the repository exports. Do not commit.\n'
    exit 1
fi

printf 'PASS: 0 identity/mount leaks, %s drive path(s) to review, %s item(s) scanned.\n' "$warns" "$scanned"
exit 0
