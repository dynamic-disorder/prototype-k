#!/usr/bin/env node
/**
 * Install the canonical configuration into the shared user-global agents root.
 *
 * One physical copy lives in this repository; the installer points the shared root at it, so
 * nothing is duplicated and nothing drifts:
 *
 *   ~/.agents/skills/<name>  ->  <repo>/.agents/skills/<name>
 *   ~/.agents/hooks          ->  <repo>/.agents/hooks
 *   ~/.agents/scripts        ->  <repo>/scripts
 *   ~/.agents/githooks       ->  <repo>/.githooks
 *   core.hooksPath (global)  ->  <absolute ~/.agents/githooks>
 *
 * The last line is what makes the gate machine-level: every repository on the machine runs the
 * same pre-commit hook, and a repository keeps no hook file of its own.
 *
 * Directory links are junctions on Windows (no administrator right needed) and symlinks elsewhere.
 * A real directory at the destination is never replaced: the installer reports it as a conflict and
 * leaves it alone.
 *
 * Tool-installed skills are the one exception: their CLI owns a real directory in the shared root and
 * refreshes it on upgrade, so this installer reports its version instead of linking it.
 *
 * Usage (from this repository):
 *   node scripts/install-global.mjs            # check only; exit 1 when anything is missing or stale
 *   node scripts/install-global.mjs --write    # create or refresh the links and the git setting
 *   node scripts/install-global.mjs --remove   # remove the links and the setting this installer owns
 *
 * Environment:
 *   DSH_AGENTS_HOME   overrides ~/.agents  (the shared agents root)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkBash, describeBash, gitBashDir } from './lib/bash-check.mjs';
import { checkOllamaContext } from './lib/ollama-context.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillsSource = path.join(root, '.agents', 'skills');
const agentsHome = process.env.DSH_AGENTS_HOME ?? path.join(os.homedir(), '.agents');
const store = path.join(agentsHome, 'skills');
const args = new Set(process.argv.slice(2));
const mode = args.has('--write') ? 'write' : args.has('--remove') ? 'remove' : 'check';

if (args.has('--help') || args.has('-h')) {
  process.stdout.write(
    'Usage: node scripts/install-global.mjs [--write|--remove]\n' +
      '  (no option)  check the global links, the machine-level hooks path and the Ollama window\n' +
      '  --write      create or refresh the links and set core.hooksPath\n' +
      '  --remove     remove the links and unset core.hooksPath when this installer owns it\n' +
      '\n' +
      'The Ollama window is a machine value this installer cannot set without elevation; it reports\n' +
      'the exact command to run in an elevated shell when OLLAMA_CONTEXT_LENGTH is missing or below\n' +
      '49152, the machine-scope floor for the recorded DSH adapter estimate (36,177) plus its 4,096\n' +
      'reserve and the 8,192 output cap; the DSH local tier carries per-model derived tags at 65,536.\n',
  );
  process.exit(0);
}

if (!fs.existsSync(skillsSource)) {
  console.error(`source not found: ${skillsSource}`);
  process.exit(2);
}

// The one-line directories: whole subdirectories linked into the shared root. `skills` is handled
// per skill below, so a project-only skill is never exposed machine-wide.
const directoryLinks = [
  ['hooks', path.join(root, '.agents', 'hooks')],
  ['scripts', path.join(root, 'scripts')],
  ['githooks', path.join(root, '.githooks')],
];

const linkType = process.platform === 'win32' ? 'junction' : 'dir';


function readLink(link) {
  const stat = fs.lstatSync(link);
  if (!stat.isSymbolicLink()) return null;
  return path.resolve(path.dirname(link), fs.readlinkSync(link));
}

function removeLink(link) {
  // A junction to a directory is a symbolic link to the lstat, but Windows refuses DeleteFileW on
  // it; RemoveDirectoryW (rmdirSync) is the call that works there. POSIX unlinks a directory
  // symlink with unlink().
  try {
    fs.unlinkSync(link);
  } catch {
    fs.rmdirSync(link);
  }
}

function inspect(link, target) {
  try {
    fs.lstatSync(link);
  } catch {
    return { status: 'missing' };
  }
  const current = readLink(link);
  if (current === null) return { status: 'conflict' };
  return { status: current === path.resolve(target) ? 'ok' : 'stale', current };
}

function install(link, target) {
  const state = inspect(link, target);

  if (mode === 'remove') {
    if (state.status === 'missing') return 'missing';
    if (state.status === 'conflict') return 'conflict';
    removeLink(link);
    return 'removed';
  }

  if (state.status === 'ok') return state.status;
  if (state.status === 'conflict') return state.status;
  if (mode === 'check') return state.status;

  fs.mkdirSync(path.dirname(link), { recursive: true });
  if (state.status === 'stale') removeLink(link);
  fs.symlinkSync(path.resolve(target), link, linkType);
  return state.status === 'stale' ? 'updated' : 'created';
}

// git accepts a Windows path, but the backslashes would be read as escapes in some config contexts;
// forward slashes are valid in every git config value and on every platform.
function gitConfigValue(key) {
  try {
    const out = execFileSync('git', ['config', '--global', '--get', key], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.trim();
  } catch {
    return '';
  }
}

// Tool-installed skills are the one exception to the link rule: their CLI writes a
// platform-specific SKILL.md and refreshes it on upgrade, so one linked copy cannot be correct on
// both machines. They stay real directories in the shared root. Report each one and compare its
// version stamp with the CLI's own version; a stale stamp means the agent reads instructions for a
// different tool build.
const toolSkills = [{ name: 'graphify', command: 'graphify' }];

function toolVersion(command) {
  try {
    const output = execFileSync(command, ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const match = output.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
    return match ? match[0] : null;
  } catch {
    return null;
  }
}

function toolInstallHint() {
  return process.platform === 'win32'
    ? 'graphify install --platform windows'
    : 'graphify install --platform agents';
}

function inspectToolSkill({ name, command }) {
  const dir = path.join(store, name);
  let stat;
  try {
    stat = fs.lstatSync(dir);
  } catch {
    return { status: 'absent', message: `${name}: not installed (optional tool)` };
  }
  const linked = stat.isSymbolicLink();
  if (!linked && !stat.isDirectory()) {
    return { status: 'unverified', message: `${name}: not a skill directory` };
  }
  const where = linked ? ' (linked)' : '';
  let stamp = null;
  try {
    stamp = fs.readFileSync(path.join(dir, '.graphify_version'), 'utf8').trim();
  } catch {
    // reported below
  }
  if (!stamp) {
    return { status: 'unverified', message: `${name}: no .graphify_version${where}` };
  }
  const cli = toolVersion(command);
  if (!cli) {
    return { status: 'unverified', message: `${name} ${stamp}: ${command} CLI not found${where}` };
  }
  if (stamp !== cli) {
    return {
      status: 'stale',
      message: `${name}: skill ${stamp}, CLI ${cli} — run '${toolInstallHint()}'${where}`,
    };
  }
  return { status: 'ok', message: `${name} ${stamp} (matches CLI)${where}` };
}

const toolReports = [];
let toolFailed = false;
if (mode !== 'remove') {
  for (const tool of toolSkills) {
    const report = inspectToolSkill(tool);
    toolReports.push(report);
    if (mode === 'check' && (report.status === 'stale' || report.status === 'unverified')) {
      toolFailed = true;
    }
  }
}

const hooksPath = path.join(agentsHome, 'githooks');
const hookFile = path.join(hooksPath, 'pre-commit');
const hooksPathValue = hooksPath.split(path.sep).join('/');

// A hooks path is only useful when git can find a hook through it. A dangling link or a missing
// `.githooks` makes git skip the gate silently, and a hand-run `bash <path>` fails with
// "No such file or directory"; so the setting is written only when the file it names exists.
function applyHooksPath() {
  const current = gitConfigValue('core.hooksPath');
  if (mode === 'remove') {
    if (current === '') return { status: 'missing' };
    if (current !== hooksPathValue) return { status: 'foreign', current };
    execFileSync('git', ['config', '--global', '--unset', 'core.hooksPath'], { stdio: 'ignore' });
    return { status: 'removed' };
  }
  if (!fs.existsSync(hookFile)) return { status: 'incomplete', current };
  if (current === hooksPathValue) return { status: 'ok' };
  if (mode === 'check') return { status: current === '' ? 'missing' : 'stale', current };
  execFileSync('git', ['config', '--global', 'core.hooksPath', hooksPathValue], { stdio: 'ignore' });
  return { status: current === '' ? 'created' : 'updated', current };
}

// Bash resolution lives in lib/bash-check.mjs so the linked installer and the bundle installer cannot
// disagree about it.

const skills = fs
  .readdirSync(skillsSource, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(skillsSource, entry.name, 'SKILL.md')))
  .map((entry) => entry.name)
  .sort();

if (skills.length === 0) {
  console.error(`no skills found under ${skillsSource}`);
  process.exit(2);
}

const counts = {};
const problems = [];
function record(status, subject) {
  counts[status] = (counts[status] ?? 0) + 1;
  if (
    status === 'conflict' ||
    status === 'incomplete' ||
    (mode === 'check' && (status === 'missing' || status === 'stale'))
  ) {
    problems.push(`${status} ${subject}`);
  }
}

for (const name of skills) {
  const link = path.join(store, name);
  const target = path.join(skillsSource, name);
  record(install(link, target), link);
}

for (const [name, target] of directoryLinks) {
  const link = path.join(agentsHome, name);
  record(install(link, target), link);
}

const hooksPathState = applyHooksPath();
record(hooksPathState.status, `core.hooksPath = ${hooksPathValue}`);

// Removal leaves the interpreter alone: the machine had a bash before this installer existed.
const bashState = mode === 'remove' ? { status: 'ok', found: '' } : checkBash();
if (mode !== 'remove') {
  record(
    bashState.status === 'ok' ? 'ok' : `bash-${bashState.status}`,
    `bash = ${bashState.found || 'not found'}`,
  );
}

// The Ollama window is reported beside bash because both need a machine-level step this installer
// cannot take: bash needs a PATH entry, the window needs an elevated setx.
const ollamaContext = mode === 'remove' ? { status: 'ok', message: '' } : checkOllamaContext();
if (mode !== 'remove') record(ollamaContext.status, ollamaContext.message);

process.stdout.write(`source : ${root}\n`);
process.stdout.write(`agents : ${agentsHome}\n`);
process.stdout.write(`mode   : ${mode}\n\n`);
for (const [status, count] of Object.entries(counts)) process.stdout.write(`  ${status.padEnd(8)} ${count}\n`);

if (toolReports.length > 0) {
  process.stdout.write('\n');
  for (const report of toolReports) process.stdout.write(`  tool     ${report.message}\n`);
}

if (hooksPathState.current && hooksPathState.current !== hooksPathValue) {
  process.stdout.write(`\ncore.hooksPath was ${hooksPathState.current}\n`);
}

const bashNotice = describeBash(bashState, gitBashDir());
if (bashNotice) process.stdout.write(`\n${bashNotice}\n`);

const bashOk = mode === 'remove' || bashState.status === 'ok';
const ollamaOk = mode === 'remove' || ollamaContext.status === 'ok';

if (mode !== 'remove' && ollamaContext.message) {
  process.stdout.write(`\n  ollama   ${ollamaContext.message}\n`);
}

if (problems.length > 0) {
  process.stdout.write('\n');
  for (const problem of problems) process.stdout.write(`${problem}\n`);
}

if ((counts.incomplete ?? 0) > 0) {
  process.stdout.write(
    `\ncore.hooksPath was not written: ${hookFile} does not exist.\n` +
      'The gate would be skipped on every commit. Repair the githooks link, then run this with --write.\n',
  );
  process.exit(1);
}

// A conflict is a real file or directory where a link belongs: `--write` leaves it untouched, so the
// machine is not installed. Exit 1 instead of reporting success over a stale or missing skill.
if (mode !== 'remove' && (counts.conflict ?? 0) > 0) {
  process.stdout.write(
    '\nA real file or directory occupies a link destination; the installer left it unchanged.\n' +
      'Move it aside, then run this with --write.\n',
  );
  process.exit(1);
}

if (mode === 'check') {
  const failed = (counts.missing ?? 0) + (counts.stale ?? 0) + (counts.conflict ?? 0);
  if (failed > 0) {
    process.stdout.write('\nSome links or the hooks path are not in place — run with --write.\n');
    process.exit(1);
  }
  if (toolFailed) {
    process.stdout.write('\nA tool-installed skill is stale or unverifiable; see the tool line above.\n');
    process.exit(1);
  }
  if (!bashOk) {
    process.stdout.write('\nLinks and the hooks path are in place; the bash check is not.\n');
    process.exit(1);
  }
  if (!ollamaOk) {
    process.stdout.write('\nLinks and the hooks path are in place; the Ollama window is not.\n');
    process.exit(1);
  }
  process.stdout.write('\nAll links and the machine-level hooks path are in place.\n');
}

// The Windows PATH step needs elevation, so --write stops short of claiming success rather than
// leaving a machine where the gate cannot be run by hand. The Ollama window needs the same and is
// reported the same way.
if (!bashOk) process.exit(1);
if (!ollamaOk) process.exit(1);
