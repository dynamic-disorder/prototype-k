// Pure helpers for the machine TODO lists: which list belongs to this platform and what a list
// holds. The runner reads the files; nothing here touches the file system.

export const MACHINE_LISTS = {
    win32: { machine: 'Windows', file: 'TODO-windows.yaml' },
    linux: { machine: 'Omarchy', file: 'TODO-omarchy.yaml' },
};

/** The list for a Node process.platform value, or null when the machine has none. */
export function machineFor(platform) {
    return MACHINE_LISTS[platform] ?? null;
}

/** The machine name for a list file name, or 'unknown'. */
export function machineNameForFile(file) {
    return Object.values(MACHINE_LISTS).find((entry) => entry.file === file)?.machine ?? 'unknown';
}

const ITEM_RE = /^ {2}- id:[ \t]*(\S+)[ \t]*$/;
const FIELD_RE = /^ {4}(title|status|owner):[ \t]*(.*?)[ \t]*$/;

// A quoted scalar keeps its hash; an unquoted one ends at a whitespace-prefixed comment.
const scalar = (value) => {
    const trimmed = value.trim();
    const quoted = trimmed.match(/^"(.*?)"(?:\s+#.*)?$/);
    if (quoted) return quoted[1];
    return trimmed.replace(/\s+#.*$/, '').trim();
};

/** Reads the `items:` entries out of a todo/v1 list; history notes are skipped. */
export function parseItems(text) {
    const items = [];
    let current = null;

    for (const line of text.split(/\r?\n/)) {
        const id = line.match(ITEM_RE);
        if (id) {
            if (current) items.push(current);
            current = { id: id[1], title: '', status: '', owner: '' };
            continue;
        }

        if (!current) continue;

        const field = line.match(FIELD_RE);
        if (field) current[field[1]] = scalar(field[2]);
    }

    if (current) items.push(current);
    return items;
}

/** Every list that holds the id: `[{ list, item }]`, empty when none does. */
export function findItem(lists, id) {
    return lists.flatMap((list) =>
        list.items.filter((item) => item.id === id).map((item) => ({ list, item })));
}
