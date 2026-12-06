---
name: windows-window-capture
description: Capture a native Windows application window to a PNG so an agent can look at a UI it cannot otherwise see — Avalonia, WPF, WinForms, a dialog, a console window. Trigger on "see the window", "screenshot the app", "capture the console window", "the app is running but I cannot see it", "verify the UI renders", "check the window looks right". Not for web pages (use web-page-inspect) and not for video (use deck-card-video-generate).
---

# windows-window-capture

**Executive Summary** — Turns a running Windows window into a PNG an agent can read, and prints one line naming the
window, its size, and whether the image came from the window itself or a screen copy. The image is the verification: the
agent reads it back and says what it shows.

## When to Use

Use it when a desktop UI must be checked and no person is looking at the screen: a console or editor window that was just
changed, a dialog whose text is wrong, a layout that clips at a width nobody noticed.

- **Use it for:** an Avalonia / WPF / WinForms window, a native dialog, an app that is running on this machine.
- **Do not use it for:** a web page or a running web host — `web-page-inspect` drives Chromium and reads the DOM, which
  is strictly more than a picture. A video or a narrated recording — `deck-card-video-generate`.
- **Out of scope:** Linux and macOS. The script refuses with exit 64 and names the desktop's own tool.

## Prerequisites & Setup

| Need | Why | Prove it | If missing |
| :--- | :--- | :--- | :--- |
| Windows | the capture is `user32.dll` + GDI | `node -e "console.log(process.platform)"` prints `win32` | exit 64, with the alternative named |
| Node 20 or later | the entry point, argument parsing, JSON output | `node --version` | the script does not start |
| PowerShell 7 (`pwsh`) on `PATH` | the one Win32 payload | `pwsh -NoProfile -Command '$PSVersionTable.PSVersion'` | `could not start pwsh` on stderr, exit 1 |
| `System.Drawing` (ships with the Windows runtime) | the bitmap and the PNG encoder | the run itself | the `Add-Type` failure reaches stderr |

No package is installed and nothing is written outside the output file.

## Functional Requirements

**Inputs.** `--out <file.png>` is required. `--process <name>` defaults to `snaerf.SystemControl`. `--title <wildcard>`
narrows several processes of one name by their main-window title; a second window or dialog of one process is not
listed — capture it by handle. `--handle <n>` captures a window by handle, which is the escape hatch when the
process reports no main window. `--screen` forces the screen copy, and `--json` prints one object instead of one line.

**Refusals.** No `--out`; an unknown argument; a value missing after an option; `--handle` that is not a positive integer;
a non-Windows platform. Each exits 64 with the usage.

**Outputs.** One line, `handle=<n> rect=<w>x<h> method=<printwindow|screen> saved=<path> bytes=<n>`, or one JSON object
`{handle, width, height, method, out, bytes}`. The PNG is written at `--out`, and its folder is created when missing.

| Requirement | Check | Failure it prevents |
| :--- | :--- | :--- |
| The window is the one asked for | the printed `handle` matches the process, and `--title` disambiguates | capturing the editor instead of the app |
| The image holds the window, not the desktop | `method=printwindow` renders it even when obscured | a screenshot of whatever window was on top |
| A blank `PrintWindow` falls back to the screen copy | `Test-Blank` samples fifteen points, and the fallback is reported as `method=screen` | a black `PrintWindow` taken as the window |
| The caller can tell what happened | exit code plus one line, or JSON | a silent no-op |

**Escape hatch.** `--screen` skips `PrintWindow` for a window that refuses to render itself. It needs the window visible
and unobscured.

**Tolerated losses.** The capture is pixels, not structure: no control names, no text, no accessibility tree. A window
that is minimised is refused (`error=minimized`, exit 5), not restored. DPI is physical pixels, so a 150 % display
yields a larger image than the window's DIP size.

## Execution Workflow

1. **Find the process.** `Get-Process -Name <name> | Select-Object Id, MainWindowTitle, MainWindowHandle`. No main
   window? The app may still be starting, or it may be a background host with no window: stop here.
2. **Capture.**
   `node <skill>/scripts/capture-window.mjs --process <name> --out <path>.png`
3. **Read the image back** with the image-reading tool. State what it shows in one sentence: the page, the clipped text,
   the empty list. A capture nobody read is not a verification.
4. **Act on what it shows.** A defect found this way is a finding: fix it, then capture again and compare the two images.

## Error-Handling Playbook

| Error | Cause | Correction the agent takes |
| :--- | :--- | :--- |
| `exit 2`, `error=no-window` | the process is not running, or has no main window | start the app, or pass `--handle` |
| `exit 3`, `error=ambiguous` | several processes of one name | narrow with `--title`, or choose with `--handle` |
| `exit 4`, `error=window-gone` | the window closed between listing and capture | list again |
| `exit 5`, `error=minimized` | the window is minimised | restore it, then capture |
| `exit 5`, `error=empty-rectangle` | the window reports no area | restore or resize it, then capture |
| `method=screen` and the image shows another window | `PrintWindow` came back blank and the window was obscured | bring it to the front, capture again; the next run should print `printwindow` |
| the PNG is a uniform colour | the window refused both methods | run again with `--screen` after clicking the window |
| `could not start pwsh` | PowerShell 7 is not on `PATH` | install it, or run the equivalent on the machine that has it |

## Verification & Outputs

- The line names a `handle`, a `rect`, a `method` and a `bytes` count; `bytes` above about 5 000 for a real window.
- The PNG opens and shows the expected page; the reading is quoted in the report.
- Two captures of the same window before and after a change are the proof a UI fix did what it claims.
- Nothing is written outside `--out`.
