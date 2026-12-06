#!/usr/bin/env node
/**
 * Captures a native Windows application window to a PNG, so an agent can look at a UI it cannot otherwise see.
 *
 * Node is the entry point: it parses the arguments, refuses on a platform it cannot serve, and prints one line or one
 * JSON object. The Win32 part is one PowerShell payload, handed to `pwsh` as an encoded command so no shell quoting can
 * mangle it.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const USAGE = `usage: capture-window.mjs --out <file.png> [--process <name>] [--title <wildcard>] [--handle <n>] [--screen] [--json]

  --process   process whose main window is captured; default snaerf.SystemControl
  --title     wildcard matched against the window title, to pick between several windows
  --handle    a window handle, when the process has no usable main window
  --out       where the PNG is written; its folder is created when missing
  --screen    skip PrintWindow and copy the window's rectangle from the screen
  --json      print one JSON object instead of one line`;

const options = {
    process: 'snaerf.SystemControl',
    title: '',
    handle: 0,
    out: '',
    screen: false,
    json: false,
};

for (let index = 2; index < process.argv.length; index += 1) {
    const argument = process.argv[index];

    switch (argument) {
        case '--process':
            options.process = valueAt(argument, ++index);
            break;
        case '--title':
            options.title = valueAt(argument, ++index);
            break;
        case '--handle': {
            const raw = valueAt(argument, ++index);
            options.handle = Number(raw);
            if (!/^[0-9]+$/.test(raw) || !Number.isInteger(options.handle) || options.handle <= 0) {
                refuse(`${argument} needs a positive window handle.`);
            }
            break;
        }
        case '--out':
            options.out = valueAt(argument, ++index);
            break;
        case '--screen':
            options.screen = true;
            break;
        case '--json':
            options.json = true;
            break;
        case '--help':
        case '-h':
            console.log(USAGE);
            process.exit(0);
            break;
        default:
            refuse(`unknown argument '${argument}'.\n\n${USAGE}`);
    }
}

if (!options.out) {
    refuse(`--out is required.\n\n${USAGE}`);
}

if (process.platform !== 'win32') {
    console.error(
        'This capture is Windows only: it asks the window to render itself through user32.dll.\n'
        + 'On Linux use the desktop\'s own tool (`import -window <id> out.png` for X11, `grim` for Wayland), or the\n'
        + 'web-page-inspect skill when what you want to see is a web page.');
    process.exit(64);
}

const outPath = resolve(options.out);
const encoded = Buffer.from(payload(options, outPath), 'utf16le').toString('base64');
const run = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    encoding: 'utf8',
    timeout: 60_000,
});

if (run.error) {
    console.error(`could not start pwsh: ${run.error.message}`);
    process.exit(1);
}

const line = (run.stdout ?? '').trim().split(/\r?\n/).filter(Boolean).at(-1) ?? '';

if (run.status !== 0 || line.startsWith('error=')) {
    console.error(line || (run.stderr ?? '').trim() || `pwsh exited ${run.status}`);
    process.exit(run.status > 0 ? run.status : 1);
}

const fields = new Map(
    line.split(/\s+/).map((part) => {
        const split = part.indexOf('=');
        return split > 0 ? [part.slice(0, split), part.slice(split + 1)] : null;
    }).filter(Boolean),
);

const [width, height] = (fields.get('rect') ?? '0x0').split('x').map(Number);

if (!existsSync(outPath)) {
    console.error(`the capture reported success but '${outPath}' does not exist`);
    process.exit(1);
}

const result = {
    handle: Number(fields.get('handle') ?? 0),
    width,
    height,
    method: fields.get('method') ?? 'unknown',
    out: outPath,
    bytes: statSync(outPath).size,
};

if (options.json) {
    console.log(JSON.stringify(result));
} else {
    console.log(
        `handle=${result.handle} rect=${result.width}x${result.height} `
        + `method=${result.method} saved=${result.out} bytes=${result.bytes}`);
}

/**
 * The one PowerShell run that touches Win32: resolve the window, render it, save the PNG, print one line.
 *
 * @param {typeof options} settings The parsed command line.
 * @param {string} outPath Absolute path the PNG is written to.
 * @returns {string} Script source, safe to pass as an encoded command.
 */
function payload(settings, outPath) {
    return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

if (-not ('SnaerfWindowCapture' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class SnaerfWindowCapture
{
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
'@
}

function Test-Blank([System.Drawing.Bitmap] $map) {
    $seen = @{}

    foreach ($fractionX in @(0.1, 0.3, 0.5, 0.7, 0.9)) {
        foreach ($fractionY in @(0.1, 0.5, 0.9)) {
            $x = [int]($map.Width * $fractionX)
            $y = [int]($map.Height * $fractionY)
            $seen[$map.GetPixel($x, $y).ToArgb()] = 1

            if ($seen.Count -gt 1) { return $false }
        }
    }

    return $true
}

$wanted = ${settings.handle}
if ($wanted -gt 0) {
    $handle = [IntPtr]$wanted
}
else {
    $found = @(Get-Process -Name '${quote(settings.process)}' -ErrorAction SilentlyContinue |
        Where-Object { $_.MainWindowHandle -ne 0 })

    if (-not [string]::IsNullOrEmpty('${quote(settings.title)}')) {
        $found = @($found | Where-Object { $_.MainWindowTitle -like '${quote(settings.title)}' })
    }

    if ($found.Count -eq 0) {
        'error=no-window'
        exit 2
    }

    if ($found.Count -gt 1) {
        $titles = ($found | ForEach-Object { "$($_.Id):$($_.MainWindowTitle)" }) -join ' | '
        "error=ambiguous $titles"
        exit 3
    }

    $handle = $found[0].MainWindowHandle
}

$rect = New-Object SnaerfWindowCapture+RECT
if ([SnaerfWindowCapture]::IsIconic($handle)) {
    'error=minimized'
    exit 5
}

if (-not [SnaerfWindowCapture]::GetWindowRect($handle, [ref]$rect)) {
    'error=window-gone'
    exit 4
}

$width = [int]$rect.Right - [int]$rect.Left
$height = [int]$rect.Bottom - [int]$rect.Top

if ($width -le 0 -or $height -le 0) {
    'error=empty-rectangle'
    exit 5
}

$bitmap = New-Object System.Drawing.Bitmap($width, $height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$method = 'printwindow'

try {
    $captured = $false

    if (-not ${settings.screen ? '$true' : '$false'}) {
        $dc = $graphics.GetHdc()
        try {
            $captured = [SnaerfWindowCapture]::PrintWindow($handle, $dc, 2)
        }
        finally {
            $graphics.ReleaseHdc($dc)
        }

        if ($captured -and (Test-Blank $bitmap)) { $captured = $false }
    }

    if (-not $captured) {
        $method = 'screen'
        [void][SnaerfWindowCapture]::SetForegroundWindow($handle)
        Start-Sleep -Milliseconds 250
        $graphics.CopyFromScreen(
            [int]$rect.Left, [int]$rect.Top, 0, 0,
            (New-Object System.Drawing.Size($width, $height)))
    }

    $folder = [System.IO.Path]::GetDirectoryName('${quote(outPath)}')
    if (-not [string]::IsNullOrEmpty($folder)) {
        [void][System.IO.Directory]::CreateDirectory($folder)
    }

    $bitmap.Save('${quote(outPath)}', [System.Drawing.Imaging.ImageFormat]::Png)
}
finally {
    $graphics.Dispose()
    $bitmap.Dispose()
}

$bytes = (Get-Item -LiteralPath '${quote(outPath)}').Length
"handle=$($handle.ToInt64()) rect=\${width}x\${height} method=$method bytes=$bytes"
`;
}

/**
 * Reads the value of an option and refuses when it is missing.
 *
 * @param {string} option The option being read.
 * @param {number} at The index the value should sit at.
 * @returns {string} The value.
 */
function valueAt(option, at) {
    const value = process.argv[at];
    if (!value || value.startsWith('--')) {
        refuse(`${option} needs a value.`);
    }

    return value;
}

/**
 * Quotes a value for a single-quoted PowerShell string.
 *
 * @param {string} value The literal.
 * @returns {string} The literal with its quotes doubled.
 */
function quote(value) {
    return String(value).replaceAll("'", "''");
}

/**
 * Prints a usage refusal and exits.
 *
 * @param {string} message What was wrong.
 */
function refuse(message) {
    console.error(message);
    process.exit(64);
}
