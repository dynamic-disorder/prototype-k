import assert from 'node:assert/strict';
import test from 'node:test';

import { appendLesson, normaliseLesson, resolveLensRoot, resolvePrivateLensRoot, SECTION } from './living-lens-append-lib.mjs';

test('appendLesson creates the section when the lens has none', () => {
  const result = appendLesson('# Lens\n\nA paragraph.\n', 'Never trust a missing flag as false (review of PR #7).');

  assert.equal(result.status, 'appended');
  assert.match(result.text, new RegExp(`\\n${SECTION}\\n\\n- Never trust`));
  assert.match(result.text, /A paragraph\./);
});

test('appendLesson adds to the end of an existing section and keeps the next heading', () => {
  const input = '# Lens\n\n## Learned patterns\n\n- First lesson.\n\n## Round history\n\n| Date | Result |\n';
  const result = appendLesson(input, 'Second lesson (review of branch fix/x).');

  assert.equal(result.status, 'appended');
  assert.match(result.text, /- First lesson\.\n- Second lesson/);
  assert.match(result.text, /\n## Round history\n/);
});

test('appendLesson treats the same rule with a different source marker as a duplicate', () => {
  const input = '# Lens\n\n## Learned patterns\n\n- A test that cannot fail hides the defect (review of PR #1).\n';
  const result = appendLesson(input, 'A test that cannot fail hides the defect (review of PR #2).');

  assert.equal(result.status, 'duplicate');
  assert.equal(result.text, input);
});

test('appendLesson refuses to grow past the cap', () => {
  const input = `# Lens\n\n## Learned patterns\n\n${Array.from({ length: 6 }, (_, index) => `- lesson ${index}`).join('\n')}\n`;
  const result = appendLesson(input, 'one more', { maxLines: 8 });

  assert.equal(result.status, 'cap');
});

test('normaliseLesson ignores the source marker, case and trailing punctuation', () => {
  assert.equal(
    normaliseLesson('Verify the request, not the field (review of PR #12).'),
    normaliseLesson('verify the request, not the field'),
  );
});

test('resolveLensRoot prefers DYNAMIC_DISORDER_ROOT', () => {
  const root = resolveLensRoot({
    env: { DYNAMIC_DISORDER_ROOT: '/umbrella' },
    cwd: '/elsewhere',
    exists: (candidate) => candidate === '/umbrella/prototype-k/docs/code-reviews',
  });

  assert.equal(root, '/umbrella/prototype-k/docs/code-reviews');
});

test('resolveLensRoot walks up from the current directory', () => {
  const root = resolveLensRoot({
    env: {},
    cwd: '/work/tree/repo/src',
    exists: (candidate) => candidate === '/work/tree/repo/docs/code-reviews',
  });

  assert.equal(root, '/work/tree/repo/docs/code-reviews');
});

test('resolveLensRoot returns null when no umbrella is reachable', () => {
  assert.equal(resolveLensRoot({ env: {}, cwd: '/tmp', exists: () => false }), null);
});

test('resolvePrivateLensRoot prefers CODE_REVIEW_HOME', () => {
  const root = resolvePrivateLensRoot({
    env: { CODE_REVIEW_HOME: '/private/reviews', DYNAMIC_DISORDER_ROOT: '/umbrella' },
    cwd: '/elsewhere',
    exists: (candidate) => candidate === '/private/reviews',
  });

  assert.equal(root, '/private/reviews');
});

test('resolvePrivateLensRoot finds the archive beside the umbrella', () => {
  const root = resolvePrivateLensRoot({
    env: { DYNAMIC_DISORDER_ROOT: '/umbrella' },
    cwd: '/elsewhere',
    exists: (candidate) => candidate === '/umbrella/code-review-archive',
  });

  assert.equal(root, '/umbrella/code-review-archive');
});

test('resolvePrivateLensRoot still finds the legacy private root', () => {
  const root = resolvePrivateLensRoot({
    env: {},
    cwd: '/work/tree/repo/src',
    exists: (candidate) => candidate === '/work/tree/repo/local_user_files/code-reviews',
  });

  assert.equal(root, '/work/tree/repo/local_user_files/code-reviews');
});

test('resolvePrivateLensRoot returns null when the umbrella is not reachable', () => {
  assert.equal(resolvePrivateLensRoot({ env: {}, cwd: '/tmp', exists: () => false }), null);
});
