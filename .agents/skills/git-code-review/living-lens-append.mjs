#!/usr/bin/env node
/**
 * CLI for the living lens.
 *
 *   node living-lens-append.mjs --root
 *       Print the public code-review root (`docs/code-reviews`), or exit 1.
 *
 *   node living-lens-append.mjs --private-root
 *       Print the private review root (`$CODE_REVIEW_HOME`, else `$DYNAMIC_DISORDER_ROOT/code-review-archive`), or exit 1.
 *
 *   node living-lens-append.mjs <lens-file> "<one-line lesson>"
 *       Append the lesson under `## Learned patterns`; exits 3 on a duplicate and 4 at the cap.
 *
 * The skill calls this in its Learn stage. A lesson belongs in the common lens when it would hold in
 * another repository, and in `<repository>_living_lens.md` when it is a trap of that tree.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { appendLesson, resolveLensRoot, resolvePrivateLensRoot } from './living-lens-append-lib.mjs';

const skillDir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

if (args.length === 1 && (args[0] === '--root' || args[0] === '--private-root')) {
  const resolve = args[0] === '--root' ? resolveLensRoot : resolvePrivateLensRoot;
  const root = resolve({ skillDir, exists: fs.existsSync });
  if (!root) process.exit(1);
  process.stdout.write(`${root}\n`);
  process.exit(0);
}

if (args.length !== 2) {
  process.stderr.write('usage: living-lens-append.mjs --root|--private-root | <lens-file> "<lesson>"\n');
  process.exit(2);
}

const [lensPath, lesson] = args;
if (!fs.existsSync(lensPath)) {
  process.stderr.write(`lens not found: ${lensPath}\n`);
  process.exit(2);
}

const current = fs.readFileSync(lensPath, 'utf8');
const result = appendLesson(current, lesson);

if (result.status === 'duplicate') {
  process.stdout.write(`duplicate: ${lesson.trim()}\n`);
  process.exit(3);
}

if (result.status === 'cap') {
  process.stderr.write(
    `the lens is at the ${result.text.split('\n').length - 1}-line cap; fold repeated lessons before adding another\n`,
  );
  process.exit(4);
}

fs.writeFileSync(lensPath, result.text, 'utf8');
process.stdout.write(`appended to ${path.basename(lensPath)}: ${lesson.trim()}\n`);
