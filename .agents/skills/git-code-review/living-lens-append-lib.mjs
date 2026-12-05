/**
 * Append one learned lesson to a living lens, without creating a second copy.
 *
 * The common lens lives at `<umbrella>/docs/code-reviews/living_lens.md`; a repository's lens is
 * `<umbrella-root>/code-review-archive/<repository>_living_lens.md`, outside every checkout, because it
 * names that tree's traps. Both are plain Markdown; the lesson lands under `## Learned patterns`, which
 * this module creates when it is absent.
 *
 * The rules that make the lens useful over many rounds:
 *   - one line per lesson, starting with `- `;
 *   - a duplicate is detected after stripping the trailing `(review of ...)` marker and case;
 *   - the file is capped, so an unconsolidated lens fails loudly instead of growing forever.
 */

export const SECTION = '## Learned patterns';
export const MAX_LINES = 260;

/**
 * Normalise a lesson for duplicate detection.
 * @param {string} line
 * @returns {string}
 */
export function normaliseLesson(line) {
  return line
    .replace(/[.;:,]+\s*$/, '')
    .replace(/\s*\((?:review of|round)[^)]*\)\s*$/i, '')
    .toLowerCase()
    .replace(/[`*_]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.;:,]+$/, '')
    .trim();
}

/**
 * Append a lesson to a lens document.
 * @param {string} text The current file contents.
 * @param {string} lesson The one-line lesson, without the leading `- `.
 * @param {{maxLines?: number}} [options]
 * @returns {{status: 'appended'|'duplicate'|'cap', text: string}}
 */
export function appendLesson(text, lesson, options = {}) {
  const maxLines = options.maxLines ?? MAX_LINES;
  const cleaned = lesson.trim().replace(/^-\s*/, '');
  if (!cleaned) throw new Error('a lesson cannot be empty');

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const wanted = normaliseLesson(cleaned);
  for (const existing of lines) {
    if (existing.startsWith('- ') && normaliseLesson(existing.slice(2)) === wanted) {
      return { status: 'duplicate', text };
    }
  }

  const heading = lines.findIndex((line) => line.trim() === SECTION);
  let next;
  if (heading === -1) {
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    next = [...lines, '', SECTION, '', `- ${cleaned}`, ''];
  } else {
    let end = lines.length;
    for (let index = heading + 1; index < lines.length; index += 1) {
      if (/^##\s/.test(lines[index])) {
        end = index;
        break;
      }
    }

    const body = lines.slice(heading + 1, end);
    while (body.length > 0 && body[0].trim() === '') body.shift();
    while (body.length > 0 && body[body.length - 1].trim() === '') body.pop();

    const after = lines.slice(end);
    while (after.length > 0 && after[0].trim() === '') after.shift();

    const continuesList = body.length === 0 || body[body.length - 1].startsWith('- ');

    next = [
      ...lines.slice(0, heading + 1),
      '',
      ...body,
      ...(body.length > 0 && !continuesList ? [''] : []),
      `- ${cleaned}`,
      '',
      ...after,
    ];
  }

  const output = next.join('\n').replace(/\n+$/, '\n');
  if (output.split('\n').length > maxLines) return { status: 'cap', text };

  return { status: 'appended', text: output };
}

/**
 * Find the code-review lens root on this machine.
 *
 * Order: the umbrella variable, then the current tree (a review started from the umbrella), then
 * the checkout the skill itself is linked from (a review started in a project repository).
 *
 * @param {{env?: Record<string, string|undefined>, cwd?: string, skillDir?: string|null, exists?: (path: string) => boolean}} [options]
 * @returns {string|null}
 */
export function resolveLensRoot(options = {}) {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const exists = options.exists ?? (() => false);
  const candidates = [];

  if (env.DYNAMIC_DISORDER_ROOT) {
    candidates.push(`${env.DYNAMIC_DISORDER_ROOT}/prototype-k/docs/code-reviews`);
  }

  const walk = (start) => {
    let dir = start;
    for (let depth = 0; depth < 8; depth += 1) {
      candidates.push(`${dir}/docs/code-reviews`);
      const parent = dir.replace(/[\\/][^\\/]*$/, '');
      if (parent === dir || !parent) break;
      dir = parent;
    }
  };

  walk(cwd);
  if (options.skillDir) walk(options.skillDir);

  return candidates.find((candidate) => exists(candidate)) ?? null;
}

/**
 * Find the private review root: the per-repository lenses and the dated round reports.
 *
 * The root sits outside every repository, beside the umbrella clones:
 *   $CODE_REVIEW_HOME, or $DYNAMIC_DISORDER_ROOT/code-review-archive.
 * The legacy `local_user_files/code-reviews` path is still accepted so an older checkout keeps working.
 * A clone never carries this material.
 *
 * @param {{env?: Record<string, string|undefined>, cwd?: string, skillDir?: string|null, exists?: (path: string) => boolean}} [options]
 * @returns {string|null}
 */
export function resolvePrivateLensRoot(options = {}) {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const exists = options.exists ?? (() => false);
  const candidates = [];

  if (env.CODE_REVIEW_HOME) candidates.push(env.CODE_REVIEW_HOME);
  if (env.DYNAMIC_DISORDER_ROOT) {
    candidates.push(`${env.DYNAMIC_DISORDER_ROOT}/code-review-archive`);
  }

  const walk = (start) => {
    let dir = start;
    for (let depth = 0; depth < 8; depth += 1) {
      candidates.push(`${dir}/code-review-archive`);
      candidates.push(`${dir}/local_user_files/code-reviews`);
      const parent = dir.replace(/[\\/][^\\/]*$/, '');
      if (parent === dir || !parent) break;
      dir = parent;
    }
  };

  walk(cwd);
  if (options.skillDir) walk(options.skillDir);

  return candidates.find((candidate) => exists(candidate)) ?? null;
}
