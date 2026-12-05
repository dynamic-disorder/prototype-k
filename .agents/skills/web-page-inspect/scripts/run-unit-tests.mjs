#!/usr/bin/env node
/** Run the unit suite. `node --test` finds `tests/*.test.mjs`; a browser test skips itself when none exists. */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = spawnSync(process.execPath, ['--test'], { cwd: root, stdio: 'inherit' });

process.exit(result.status ?? 1);
