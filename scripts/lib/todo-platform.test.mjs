import { test } from 'node:test';
import assert from 'node:assert/strict';

import { findItem, machineFor, machineNameForFile, parseItems } from './todo-platform.mjs';

test('machineFor maps Windows and Linux and refuses the rest', () => {
    // Given/When/Then: the two machine lists, then a platform with none
    assert.deepEqual(machineFor('win32'), { machine: 'Windows', file: 'TODO-windows.yaml' });
    assert.deepEqual(machineFor('linux'), { machine: 'Omarchy', file: 'TODO-omarchy.yaml' });
    assert.equal(machineFor('darwin'), null);
});

test('parseItems reads the item fields and skips history notes', () => {
    // Given: a list whose history also uses two-space list entries
    const text = [
        'history:',
        '  - date: 2026-12-06',
        '    note: |',
        '      filed the item',
        'items:',
        '  - id: om-21',
        '    title: "Install the update"',
        '    status: open',
        '    owner: session-on-omarchy',
        '',
        '  - id: win-1',
        '    title: "Do the thing"',
        '    status: closed',
        '    owner: you',
    ].join('\n');

    // When/Then: only the items are read
    assert.deepEqual(parseItems(text), [
        { id: 'om-21', title: 'Install the update', status: 'open', owner: 'session-on-omarchy' },
        { id: 'win-1', title: 'Do the thing', status: 'closed', owner: 'you' },
    ]);
});

test('parseItems keeps a quoted title that carries a colon', () => {
    const text = ['items:', '  - id: om-1', '    title: "Note: keep the colon"'].join('\n');
    assert.equal(parseItems(text)[0].title, 'Note: keep the colon');
});

test('parseItems returns nothing for an empty items list', () => {
    assert.deepEqual(parseItems('items: []\n'), []);
});

test('findItem reports the list and the item, and nothing when absent', () => {
    // Given: one list with the id and one without
    const lists = [
        { name: 'TODO-omarchy.yaml', items: [{ id: 'om-21', status: 'open' }] },
        { name: 'TODO-windows.yaml', items: [] },
    ];

    // When/Then: the hit names its list; an unknown id has no hits
    assert.deepEqual(findItem(lists, 'om-21'), [
        { list: lists[0], item: lists[0].items[0] },
    ]);
    assert.deepEqual(findItem(lists, 'win-9'), []);
});

test('machineNameForFile names the known lists and says unknown otherwise', () => {
    assert.equal(machineNameForFile('TODO-omarchy.yaml'), 'Omarchy');
    assert.equal(machineNameForFile('TODO-windows.yaml'), 'Windows');
    assert.equal(machineNameForFile('TODO-other.yaml'), 'unknown');
});
