/**
 * End-to-end tests: a real fixture page, served by this process, opened by the real Chromium.
 *
 * A machine without Chromium, Chrome or Edge skips them instead of failing, because the unit tests
 * still prove the arguments and the browser lookup.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveChromium } from '../lib/browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inspectScript = path.join(root, 'scripts', 'inspect.mjs');
const fixture = fs.readFileSync(path.join(root, 'tests', 'page.html'));
const browser = resolveChromium();
const skip = browser ? false : 'no Chromium, Chrome or Edge on this machine';

/** Serve the fixture on a free port and hand back its address. */
async function serve() {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(fixture);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    url: `http://127.0.0.1:${port}/`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** Run the CLI as a child process, the way a caller does, without blocking the fixture server. */
function inspect(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [inspectScript, ...args], { cwd: root });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('measures a box and reads text after a click', { skip }, async (t) => {
  const site = await serve();
  t.after(site.close);

  const run = await inspect([
    '--url', site.url,
    '--measure', '#box',
    '--click', '#toggle',
    '--text', '#target',
  ]);

  assert.equal(run.code, 0, run.stderr);
  const report = JSON.parse(run.stdout);

  assert.equal(report.title, 'inspect fixture');
  assert.deepEqual(report.measures['#box'], { x: 10, y: 20, width: 120, height: 40 });
  assert.equal(report.texts['#target'], 'clicked');
});

test('a selector the page does not hold exits 1 with its name', { skip }, async (t) => {
  const site = await serve();
  t.after(site.close);

  const run = await inspect(['--url', site.url, '--measure', '#nope', '--timeout', '500']);

  assert.equal(run.code, 1);
  assert.match(run.stderr, /no element matches "#nope"/);
});

test('scrolls an element and reports where it landed', { skip }, async (t) => {
  const site = await serve();
  t.after(site.close);

  const run = await inspect(['--url', site.url, '--scroll', '#scroller=100', '--text', '#target']);

  assert.equal(run.code, 0, run.stderr);
  const report = JSON.parse(run.stdout);

  assert.deepEqual(report.scrolls['#scroller'], { scrollTop: 100, scrollHeight: 500, clientHeight: 100 });
  assert.equal(report.texts['#target'], 'scrolled');
});

test('reads scroll state without moving the element', { skip }, async (t) => {
  const site = await serve();
  t.after(site.close);

  const run = await inspect([
    '--url', site.url,
    '--scroll', '#scroller=100',
    '--scroll-state', '#scroller',
  ]);

  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout).scrolls['#scroller'], {
    scrollTop: 100,
    scrollHeight: 500,
    clientHeight: 100,
  });
});

test('a scroll past the end is clamped by the page, not by the tool', { skip }, async (t) => {
  const site = await serve();
  t.after(site.close);

  const run = await inspect(['--url', site.url, '--scroll', '#scroller=9999']);

  assert.equal(run.code, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).scrolls['#scroller'].scrollTop, 400);
});

test('writes a PNG when asked', { skip }, async (t) => {
  const site = await serve();
  t.after(site.close);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'web-page-inspect-'));
  const shot = path.join(folder, 'shot.png');
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));

  const run = await inspect(['--url', site.url, '--screenshot', shot]);

  assert.equal(run.code, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).screenshot, shot);
  assert.deepEqual([...fs.readFileSync(shot).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
});

test('collects the console only when asked', { skip }, async (t) => {
  const site = await serve();
  t.after(site.close);

  const quiet = await inspect(['--url', site.url]);
  assert.deepEqual(JSON.parse(quiet.stdout).console, []);

  const heard = await inspect(['--url', site.url, '--console']);
  assert.deepEqual(JSON.parse(heard.stdout).console, [{ type: 'log', text: 'fixture loaded' }]);
});

test('bad arguments exit 2 with the usage text, before any browser starts', async () => {
  const run = await inspect(['--url', 'http://127.0.0.1:1/', '--selenium', 'yes']);

  assert.equal(run.code, 2);
  assert.match(run.stderr, /unknown option "--selenium"/);
  assert.match(run.stderr, /Usage:/);
});
