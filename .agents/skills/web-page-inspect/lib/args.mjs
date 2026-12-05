/**
 * Parse the command line into an inspection plan. Pure: no filesystem, no browser, no process.
 *
 * The actions keep their command-line order, because filling one field, clicking a button and then
 * waiting for the result is a sequence; measurements are taken once, after every action has run.
 */

export const DEFAULT_WIDTH = 1280;
export const DEFAULT_HEIGHT = 800;
export const DEFAULT_TIMEOUT = 10_000;

export const usage = `Usage: node scripts/inspect.mjs --url <url> [options]

  --url <url>              the page to open (required)
  --width <px>             viewport width (default ${DEFAULT_WIDTH})
  --height <px>            viewport height (default ${DEFAULT_HEIGHT})
  --fill <selector>=<text> type into an element
  --click <selector>       click an element
  --scroll <selector>=<px> set an element's scrollTop
  --scroll-state <selector> report an element's scroll state, repeatable
  --wait-for <selector>    wait until the element is visible
  --wait <ms>              pause for that many milliseconds
  --measure <selector>     report the element's box, repeatable
  --text <selector>        report the element's inner text, repeatable
  --screenshot <path>      save a PNG of the viewport
  --console                collect the page's console messages
  --timeout <ms>           per-action timeout (default ${DEFAULT_TIMEOUT})
  --help                   print this text
`;

const NUMBER_FLAGS = new Map([
  ['--width', 'width'],
  ['--height', 'height'],
  ['--timeout', 'timeout'],
]);

function positiveInteger(flag, value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return { value: null, error: `${flag} needs a whole number of at least 1, got "${value}"` };
  }
  return { value: parsed, error: null };
}

/** Parse one `--scroll <selector>=<pixels>` value. The pixels are an absolute scrollTop. */
export function parseScroll(value) {
  const at = value.lastIndexOf('=');
  if (at <= 0) {
    return { value: null, error: `--scroll needs <selector>=<pixels>, got "${value}"` };
  }

  const top = Number(value.slice(at + 1));
  if (!Number.isFinite(top) || top < 0) {
    return { value: null, error: `--scroll needs a pixel count at 0 or more, got "${value}"` };
  }

  return { value: { selector: value.slice(0, at), top }, error: null };
}

/** Parse one `--fill <selector>=<text>` value. */
export function parseFill(value) {
  const at = value.indexOf('=');
  if (at <= 0) {
    return { value: null, error: `--fill needs <selector>=<text>, got "${value}"` };
  }
  return { value: { selector: value.slice(0, at), text: value.slice(at + 1) }, error: null };
}

/**
 * Turn the argument vector (without `node` and the script) into a plan.
 *
 * @param {string[]} argv The arguments the script was started with.
 * @returns {{plan: object|null, error: string|null, help: boolean}}
 */
export function parseArgs(argv) {
  const plan = {
    url: '',
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    timeout: DEFAULT_TIMEOUT,
    actions: [],
    measures: [],
    texts: [],
    scrollStates: [],
    screenshot: '',
    console: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];

    if (flag === '--help') {
      return { plan: null, error: null, help: true };
    }

    if (flag === '--console') {
      plan.console = true;
      continue;
    }

    if (NUMBER_FLAGS.has(flag)) {
      const value = argv[index + 1];
      if (value === undefined) {
        return { plan: null, error: `${flag} needs a value`, help: false };
      }
      const parsed = positiveInteger(flag, value);
      if (parsed.error) {
        return { plan: null, error: parsed.error, help: false };
      }
      plan[NUMBER_FLAGS.get(flag)] = parsed.value;
      index += 1;
      continue;
    }

    const value = argv[index + 1];
    if (value === undefined) {
      return { plan: null, error: `${flag} needs a value`, help: false };
    }

    switch (flag) {
      case '--url':
        plan.url = value;
        break;
      case '--click':
        plan.actions.push({ kind: 'click', selector: value });
        break;
      case '--scroll': {
        const parsed = parseScroll(value);
        if (parsed.error) {
          return { plan: null, error: parsed.error, help: false };
        }
        plan.actions.push({ kind: 'scroll', selector: parsed.value.selector, top: parsed.value.top });
        break;
      }
      case '--fill': {
        const parsed = parseFill(value);
        if (parsed.error) {
          return { plan: null, error: parsed.error, help: false };
        }
        plan.actions.push({ kind: 'fill', selector: parsed.value.selector, text: parsed.value.text });
        break;
      }
      case '--wait-for':
        plan.actions.push({ kind: 'waitFor', selector: value });
        break;
      case '--wait':
        plan.actions.push({ kind: 'wait', milliseconds: Number(value) });
        break;
      case '--measure':
        plan.measures.push(value);
        break;
      case '--scroll-state':
        plan.scrollStates.push(value);
        break;
      case '--text':
        plan.texts.push(value);
        break;
      case '--screenshot':
        plan.screenshot = value;
        break;
      default:
        return { plan: null, error: `unknown option "${flag}"`, help: false };
    }

    index += 1;
  }

  if (!plan.url) {
    return { plan: null, error: '--url is required', help: false };
  }

  for (const action of plan.actions) {
    if (action.kind === 'wait' && (!Number.isFinite(action.milliseconds) || action.milliseconds < 0)) {
      return { plan: null, error: `--wait needs milliseconds, got "${action.milliseconds}"`, help: false };
    }
  }

  return { plan, error: null, help: false };
}
