# windows-window-capture

Captures a native Windows application window to a PNG, then hands the image to the agent so it can say what the window
shows. One Node entry point, one PowerShell payload for the Win32 call, no package and no install. Built for the case
where a UI change has to be verified by an agent with no person at the screen.

| | |
| :--- | :--- |
| **Problem** | An agent cannot see a desktop window. It writes XAML or a view, builds it, and never learns that the list came up empty or the note clipped at the window edge. |
| **Why** | A build proves the markup compiles, and a view-model test proves the state; neither proves what a person sees. A PNG closes that gap in one command. |
| **What** | `scripts/capture-window.mjs` finds a window by process, title or handle, renders it with `PrintWindow`, falls back to a screen copy when the result is blank, and writes a PNG. |
| **Verification** | The run prints `handle=… rect=… method=… saved=… bytes=…`; the PNG is read back and its content quoted. Two captures, before and after a fix, are the proof. |

## Import for AI

Windows only. The machine installer links every skill folder, so the canonical copy stays in this checkout.

**You, execute in PowerShell:**

```powershell
cd $env:DYNAMIC_DISORDER_ROOT\prototype-k
node scripts\install-global.mjs --write
```

Linux and macOS are out of scope: the capture needs `user32.dll`. The script refuses with exit 64 and names the
desktop's own tool.

## Agent Execution Rules

- **Read the PNG back in the same turn.** A capture nobody looked at is not evidence.
- **Prefer `--handle`** when a process owns several windows, and `--title` when the titles differ.
- **Report the method.** `method=printwindow` is a capture of the window; `method=screen` is a capture of the pixels where
  the window was, so check the image is the window and not what covered it.
- **Keep the output outside every checkout** — `$env:TEMP` is the safe default; `verify/` is ignored in the project
  trees but not in this checkout.
- **Never capture a window holding a secret**: a token dialog, a password manager, a terminal with a credential printed.
  The PNG lands in the transcript and in every backup.
- **A defect found this way is a finding**: fix it, capture again, and compare the two images in the report.

## Tests

There is no unit test: the behaviour needs a window. The smoke test starts one, captures it, and stops it.

**You, execute in PowerShell:**

```powershell
cd $env:DYNAMIC_DISORDER_ROOT\prototype-k
$editor = Start-Process notepad -PassThru
Start-Sleep -Seconds 2
$editor.Refresh()
node .agents\skills\windows-window-capture\scripts\capture-window.mjs --handle $editor.MainWindowHandle --out "$env:TEMP\capture-smoke.png"
Stop-Process -Id $editor.Id
```

Pass when it prints one line with a `handle`, a `rect`, either `method`, and a `bytes` above 1 000, and the PNG shows
the editor window.

## Files Index

| Path | What it holds |
| :--- | :--- |
| `SKILL.md` | The contract: when to use it, inputs and refusals, outputs, the error playbook |
| `scripts/capture-window.mjs` | The entry point: arguments, platform refusal, the PowerShell payload, one-line or JSON output |
| `README.md` | This page: the problem, the install, the rules for an agent using it, the smoke test |
