#!/usr/bin/env node
/**
 * Initialize graphify for a repository.
 *
 * Writes the repository's ignore policy, keeps graphify-out/ out of git, runs the first code-only
 * extraction (local AST, no API key) and verifies the graph exists. Doc, paper and image files are
 * skipped by --code-only; run the graphify skill afterwards when the docs are worth the tokens.
 *
 * Usage (from any checkout):
 *   node scripts/graphify-init.mjs [repo] [--dry-run]
 *
 * Exit codes: 0 initialized or already initialized, 1 build or verify failed, 2 usage or environment.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BEGIN = '# BEGIN graphify-init';
const END = '# END graphify-init';
const IGNORE_BODY = [
  'graphify-out/',
  'local_user_files/',
  'logs/',
  'artifacts/',
  'dist/',
  'bin/',
  'obj/',
  'TestResults/',
  '*.trx',
  '*.binlog',
];
const GITIGNORE_BODY = ['# graphify', '/graphify-out/'];

function usage(exitCode = 0) {
  const out = exitCode === 0 ? process.stdout : process.stderr;
  out.write(
    'Usage: node scripts/graphify-init.mjs [repo] [--dry-run]\n' +
      '  repo       defaults to the current directory; the git work-tree root is used\n' +
      '  --dry-run  print the plan; write nothing and run no extraction\n',
  );
  process.exit(exitCode);
}

function fail(message, code = 2) {
  process.stderr.write(`graphify-init: ${message}\n`);
  process.exit(code);
}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) usage(0);
const dryRun = args.includes('--dry-run');
const positional = args.filter((arg) => !arg.startsWith('--'));
const unknown = args.filter((arg) => arg.startsWith('--') && arg !== '--dry-run');
if (unknown.length > 0) fail(`unknown option: ${unknown[0]}`, 2);
if (positional.length > 1) fail('expected at most one repository path', 2);

let repo = path.resolve(positional[0] ?? '.');
if (!fs.existsSync(repo) || !fs.statSync(repo).isDirectory()) fail(`not a directory: ${repo}`, 2);

let gitRoot;
try {
  gitRoot = execFileSync('git', ['-C', repo, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
} catch {
  fail(`not a git work tree: ${repo}`, 2);
}
repo = path.resolve(gitRoot);

const graphJson = path.join(repo, 'graphify-out', 'graph.json');

function readIfExists(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function eolOf(text) {
  return text && text.includes('\r\n') ? '\r\n' : '\n';
}

function blockText(eol) {
  return [BEGIN, ...IGNORE_BODY, END].join(eol) + eol;
}

function planIgnoreBlock(file) {
  const existing = readIfExists(file);
  if (existing === null) return { action: 'create', text: blockText('\n') };
  const eol = eolOf(existing);
  const block = blockText(eol);
  const start = existing.indexOf(BEGIN);
  if (start === -1) {
    const prefix = existing.endsWith('\n') ? existing : existing + eol;
    return { action: 'append', text: prefix + eol + block };
  }
  const stop = existing.indexOf(END, start);
  const before = existing.slice(0, start);
  const after = stop === -1 ? '' : existing.slice(stop + END.length).replace(/^\r?\n/, '');
  return { action: stop === -1 ? 'repair' : 'update', text: before + block + after };
}

function planGitignore(file) {
  const existing = readIfExists(file);
  const has = existing !== null && /^\/?graphify-out\/?\s*$/m.test(existing);
  if (has) return { action: 'present', text: existing };
  const eol = eolOf(existing);
  const block = GITIGNORE_BODY.join(eol) + eol;
  if (existing === null) return { action: 'create', text: block };
  const prefix = existing.endsWith('\n') ? existing : existing + eol;
  return { action: 'append', text: prefix + eol + block };
}

const ignoreFile = path.join(repo, '.graphifyignore');
const gitignoreFile = path.join(repo, '.gitignore');
const ignoreBlock = planIgnoreBlock(ignoreFile);
const gitignore = planGitignore(gitignoreFile);
const initialized = fs.existsSync(graphJson);
const ignoreNeedsWrite = readIfExists(ignoreFile) !== ignoreBlock.text;
const gitignoreNeedsWrite = gitignore.action !== 'present';
const ignoreAction = ignoreNeedsWrite ? ignoreBlock.action : 'present';

function writeIgnorePlan() {
  if (ignoreNeedsWrite) fs.writeFileSync(ignoreFile, ignoreBlock.text, 'utf8');
  if (gitignoreNeedsWrite) fs.writeFileSync(gitignoreFile, gitignore.text, 'utf8');
}

if (initialized) {
  if (!dryRun) writeIgnorePlan();
  process.stdout.write(
    `graphify-init: already initialized at ${repo}\n` +
      `  graph: ${graphJson}\n` +
      `  .graphifyignore: ${ignoreAction}\n` +
      `  .gitignore: ${gitignore.action}\n` +
      '  refresh: graphify update .\n',
  );
  process.exit(0);
}

let version;
try {
  version = execFileSync('graphify', ['--version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
} catch {
  fail('graphify is not on PATH. Install it with: uv tool install graphifyy', 2);
}

if (dryRun) {
  process.stdout.write(
    `graphify-init: dry run for ${repo}\n` +
      `  graphify: ${version}\n` +
      `  .graphifyignore: ${ignoreAction}\n` +
      `  .gitignore: ${gitignore.action}\n` +
      '  build: graphify extract . --code-only\n',
  );
  process.exit(0);
}

writeIgnorePlan();

process.stdout.write(
  `graphify-init: initializing ${repo}\n` +
    `  graphify: ${version}\n` +
    `  .graphifyignore: ${ignoreAction}\n` +
    `  .gitignore: ${gitignore.action}\n` +
    '  building a code-only graph (docs, papers and images are skipped)...\n',
);

try {
  execFileSync('graphify', ['extract', '.', '--code-only'], {
    cwd: repo,
    stdio: 'inherit',
  });
} catch (error) {
  process.stderr.write(
    `graphify-init: graphify extract failed (exit ${error.status ?? '?'}).\n` +
      '  The ignore files were written. If this repository has only docs, run the graphify skill\n' +
      '  instead; --code-only produces an empty graph there.\n',
  );
  process.exit(1);
}

if (!fs.existsSync(graphJson)) {
  process.stderr.write(`graphify-init: graph.json was not created at ${graphJson}\n`);
  process.exit(1);
}

try {
  execFileSync('graphify', ['cluster-only', '.', '--no-label', '--no-viz'], {
    cwd: repo,
    stdio: 'inherit',
  });
} catch (error) {
  process.stderr.write(
    `graphify-init: cluster-only failed (exit ${error.status ?? '?'}); graph.json is still usable.\n`,
  );
}

const report = path.join(repo, 'graphify-out', 'GRAPH_REPORT.md');
const size = fs.statSync(graphJson).size;
process.stdout.write(
  `  graph: ${graphJson} (${size} bytes)\n` +
    (fs.existsSync(report) ? `  report: ${report}\n` : '  report: not generated; run graphify cluster-only .\n') +
    'Next:\n' +
    '  - Query from the repository root: graphify query "<question>"\n' +
    '  - Docs pass: run /graphify in an agent session; --code-only skipped them.\n' +
    '  - Report labels: placeholders; /graphify names the communities.\n' +
    '  - Refresh: the shared post-commit hook runs graphify update . when graphify-out exists.\n',
);
