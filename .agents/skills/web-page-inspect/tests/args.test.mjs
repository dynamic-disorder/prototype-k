import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, parseFill, parseScroll, usage } from '../lib/args.mjs';

test('the defaults describe a 1280 by 800 page and no actions', () => {
  const { plan, error } = parseArgs(['--url', 'http://127.0.0.1:1/']);

  assert.equal(error, null);
  assert.equal(plan.url, 'http://127.0.0.1:1/');
  assert.equal(plan.width, 1280);
  assert.equal(plan.height, 800);
  assert.equal(plan.timeout, 10_000);
  assert.deepEqual(plan.actions, []);
  assert.deepEqual(plan.measures, []);
  assert.deepEqual(plan.texts, []);
  assert.equal(plan.screenshot, '');
  assert.equal(plan.console, false);
});

test('a missing url is an error, and the usage text names every option', () => {
  const { plan, error } = parseArgs(['--width', '390']);

  assert.equal(plan, null);
  assert.match(error, /--url is required/);
  for (const flag of ['--url', '--width', '--height', '--fill', '--click', '--wait-for', '--wait', '--measure', '--text', '--screenshot', '--console', '--timeout']) {
    assert.match(usage, new RegExp(flag));
  }
});

test('--help wins over a missing url', () => {
  const { plan, error, help } = parseArgs(['--help']);

  assert.equal(plan, null);
  assert.equal(error, null);
  assert.equal(help, true);
});

test('acts keep their command-line order', () => {
  const { plan, error } = parseArgs([
    '--url', 'http://127.0.0.1:1/',
    '--fill', '#name=Ada',
    '--click', '#save',
    '--wait', '250',
    '--wait-for', '#done',
  ]);

  assert.equal(error, null);
  assert.deepEqual(plan.actions, [
    { kind: 'fill', selector: '#name', text: 'Ada' },
    { kind: 'click', selector: '#save' },
    { kind: 'wait', milliseconds: 250 },
    { kind: 'waitFor', selector: '#done' },
  ]);
});

test('a fill value may contain = and spaces', () => {
  const { plan } = parseArgs(['--url', 'http://127.0.0.1:1/', '--fill', '#q=a = b']);

  assert.deepEqual(plan.actions, [{ kind: 'fill', selector: '#q', text: 'a = b' }]);
});

test('a fill without a selector is an error', () => {
  const { plan, error } = parseArgs(['--url', 'http://127.0.0.1:1/', '--fill', '=text']);

  assert.equal(plan, null);
  assert.match(error, /--fill needs <selector>=<text>/);
});

test('the numbers must be whole and positive', () => {
  for (const [flag, value] of [['--width', '0'], ['--height', '-5'], ['--timeout', '1.5'], ['--width', 'wide']]) {
    const { plan, error } = parseArgs(['--url', 'http://127.0.0.1:1/', flag, value]);
    assert.equal(plan, null, `${flag} ${value} should be refused`);
    assert.match(error, /whole number/);
  }
});

test('an unknown option is refused instead of ignored', () => {
  const { plan, error } = parseArgs(['--url', 'http://127.0.0.1:1/', '--selenium', 'yes']);

  assert.equal(plan, null);
  assert.match(error, /unknown option "--selenium"/);
});

test('--scroll-state is repeatable and sets no action', () => {
  const { plan } = parseArgs(['--url', 'http://127.0.0.1:1/', '--scroll-state', '#a', '--scroll-state', '#b']);

  assert.deepEqual(plan.scrollStates, ['#a', '#b']);
  assert.deepEqual(plan.actions, []);
});

test('every selector option is repeatable', () => {
  const { plan } = parseArgs([
    '--url', 'http://127.0.0.1:1/',
    '--measure', '#a',
    '--measure', '#b',
    '--text', '#c',
  ]);

  assert.deepEqual(plan.measures, ['#a', '#b']);
  assert.deepEqual(plan.texts, ['#c']);
});

test('a flag without its value is refused', () => {
  const { plan, error } = parseArgs(['--url']);

  assert.equal(plan, null);
  assert.match(error, /--url needs a value/);
});

test('--scroll becomes an action with a pixel offset', () => {
  const { plan, error } = parseArgs(['--url', 'http://127.0.0.1:1/', '--scroll', '#list=250']);

  assert.equal(error, null);
  assert.deepEqual(plan.actions, [{ kind: 'scroll', selector: '#list', top: 250 }]);
});

test('the usage text names --scroll', () => {
  assert.match(usage, /--scroll <selector>=<px>/);
});

test('a scroll needs a selector and a pixel count at 0 or more', () => {
  for (const value of ['#list', '=100', '#list=-1', '#list=down']) {
    assert.match(parseScroll(value).error, /--scroll needs/, `${value} should be refused`);
  }
});

test('parseFill splits on the first = only', () => {
  assert.deepEqual(parseFill('#q=a=b'), { value: { selector: '#q', text: 'a=b' }, error: null });
  assert.equal(parseFill('a=b').value.selector, 'a');
  assert.match(parseFill('no-equals').error, /selector/);
});
