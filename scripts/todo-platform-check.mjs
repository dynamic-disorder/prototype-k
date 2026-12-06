#!/usr/bin/env node
/**
 * Reports the machine's TODO list and checks where an item id belongs.
 *
 * Usage:
 *   node scripts/todo-platform-check.mjs            this machine's list and its open ids
 *   node scripts/todo-platform-check.mjs --id om-21 which machine's list holds the id
 *   node scripts/todo-platform-check.mjs --json     one JSON object instead of two lines
 *   node scripts/todo-platform-check.mjs --help
 *
 * Exit: 0 printed; 1 no list for this platform or the list file is missing; 2 usage; 3 id not found.
 *
 * The run is read-only. It resolves the list directory from this script's checkout, so it works
 * through the machine-level link at ~/.agents/scripts as well as from the checkout.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { findItem, machineFor, machineNameForFile, parseItems } from './lib/todo-platform.mjs';

const USAGE = `usage: todo-platform-check.mjs [--id <id>] [--json] [--help]

  no option   print this machine's list and its open item ids
  --id <id>   say which machine's list holds the id, and whether it belongs here
  --json      print one JSON object instead of lines

  Lists: TODO-windows.yaml on win32, TODO-omarchy.yaml on linux.`;

const here = path.dirname(fileURLToPath(import.meta.url));

/** The first checkout that carries local_user_files, from this script or the umbrella. */
function resolveRepoRoot() {
    const candidates = [path.resolve(here, '..')];
    if (process.env.DYNAMIC_DISORDER_ROOT) {
        candidates.push(path.join(process.env.DYNAMIC_DISORDER_ROOT, 'prototype-k'));
    }

    return candidates.find((candidate) => fs.existsSync(path.join(candidate, 'local_user_files')))
        ?? candidates[0];
}

function usage(message) {
    console.error(`${message}\n\n${USAGE}`);
    process.exit(2);
}

function parseArgs(argv) {
    const options = { id: '', json: false, help: false };

    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];
        if (argument === '--help' || argument === '-h') {
            options.help = true;
        } else if (argument === '--json') {
            options.json = true;
        } else if (argument === '--id') {
            options.id = argv[++index] ?? '';
            if (!options.id || options.id.startsWith('--')) usage('--id needs an item id.');
        } else {
            usage(`unknown argument '${argument}'.`);
        }
    }

    return options;
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
    console.log(USAGE);
    process.exit(0);
}

const listsDir = path.join(resolveRepoRoot(), 'local_user_files');
const machine = machineFor(process.platform);
const files = fs.existsSync(listsDir)
    ? fs.readdirSync(listsDir).filter((name) => /^TODO-.*\.yaml$/.test(name)).sort()
    : [];
const lists = files.map((name) => ({
    name,
    file: path.join(listsDir, name),
    items: parseItems(fs.readFileSync(path.join(listsDir, name), 'utf8')),
}));

if (options.id) {
    const hits = findItem(lists, options.id);
    if (hits.length === 0) {
        console.error(`id '${options.id}' is in no TODO list under ${listsDir}`);
        process.exit(3);
    }

    const output = hits.map(({ list, item }) => ({
        id: item.id,
        list: list.file,
        machine: machineNameForFile(list.name),
        belongs: machine && list.name === machine.file ? 'this-machine' : 'other',
        status: item.status || 'unknown',
        owner: item.owner || 'unknown',
    }));

    if (options.json) {
        console.log(JSON.stringify(output.length === 1 ? output[0] : output));
    } else {
        for (const entry of output) {
            console.log(`id=${entry.id} list=${entry.list} machine=${entry.machine} `
                + `belongs=${entry.belongs} status=${entry.status} owner=${entry.owner}`);
        }
    }

    process.exit(0);
}

if (!machine) {
    console.error(`platform=${process.platform} machine=none: no TODO list for this platform under ${listsDir}`);
    process.exit(1);
}

const currentFile = path.join(listsDir, machine.file);
if (!fs.existsSync(currentFile)) {
    console.error(`platform=${process.platform} machine=${machine.machine} list=${currentFile} exists=no`);
    process.exit(1);
}

const current = lists.find((list) => list.name === machine.file);
const open = current.items.filter((item) => item.status === 'open').map((item) => item.id);
const blocked = current.items.filter((item) => item.status === 'blocked').map((item) => item.id);
const result = { platform: process.platform, machine: machine.machine, list: currentFile, open, blocked };

if (options.json) {
    console.log(JSON.stringify(result));
} else {
    console.log(`platform=${result.platform} machine=${result.machine} list=${result.list}`);
    console.log(`open=${open.length > 0 ? open.join(',') : 'none'}`);
    console.log(`blocked=${blocked.length > 0 ? blocked.join(',') : 'none'}`);
}
