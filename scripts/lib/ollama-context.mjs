import { execFileSync } from 'node:child_process';

/**
 * The machine-scope Ollama context window this gate expects for models that carry no per-model
 * `num_ctx`.
 *
 * Recorded 2026-12-23 in the benchmark skill's `models.json`: the DSH payload is 23,430 tokens
 * (Ollama's `prompt_eval_count` on a headless session's first turn), and the model entry reserves
 * an 8,192-token output cap, so a window under 32,768 leaves no room.
 * This is the server-window floor for that payload plus the output cap. The pi-ai adapter reserves
 * another 4,096 tokens on top of its own estimate, and the DSH model tier declares per-model
 * windows (a derived tag can serve 65,536); this gate checks the machine-scope default only.
 * A smaller window does not fail loudly — the server keeps the tail, cuts the front, and the model
 * answers "no user message containing a task" while being blamed for the server's setting.
 */
export const REQUIRED_OLLAMA_CONTEXT = 32768;

/** The machine-scope environment block on Windows, which is the value the desktop app passes on. */
export const MACHINE_ENV_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment';

/**
 * Reads a machine-scope environment value on Windows.
 *
 * @param {string} name the variable
 * @returns {string|null} its value, or null when it is not set
 */
export function readMachineEnv(name) {
  try {
    const output = execFileSync('reg', ['query', MACHINE_ENV_KEY, '/v', name], {
      encoding: 'utf8',
      timeout: 15_000,
    });
    const match = output.match(new RegExp(`${name}\\s+REG_[A-Z_]+\\s+(\\S+)`));
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

/**
 * Judges one observed value. Pure, so the failing side is a test rather than a machine.
 *
 * @param {string|null} value what the machine reports, or null when unset
 * @param {{required?: number, platform?: string}} [options]
 * @returns {{status: string, message: string}}
 */
export function judgeOllamaContext(value, { required = REQUIRED_OLLAMA_CONTEXT, platform = process.platform } = {}) {
  if (platform !== 'win32') {
    return {
      status: 'skipped',
      message: 'OLLAMA_CONTEXT_LENGTH lives in the service unit on this platform; not checked here',
    };
  }

  const command = `setx /M OLLAMA_CONTEXT_LENGTH ${required}`;
  const number = Number(value);

  if (!value) {
    return {
      status: 'ollama-env',
      message: `OLLAMA_CONTEXT_LENGTH is not set at machine scope; run in an elevated shell: ${command}`,
    };
  }

  if (!Number.isFinite(number) || number < required) {
    return {
      status: 'ollama-env',
      message: `OLLAMA_CONTEXT_LENGTH is ${value} at machine scope, below the ${required} this gate expects for the server default (per-model windows are declared in the DSH template; the adapter's reserve is separate); run in an elevated shell: ${command}`,
    };
  }

  return { status: 'ok', message: `OLLAMA_CONTEXT_LENGTH = ${number} at machine scope` };
}

/**
 * The check as the installer runs it: platform, then the machine value.
 *
 * @returns {{status: string, message: string}}
 */
export function checkOllamaContext() {
  if (process.platform !== 'win32') return judgeOllamaContext(null);

  return judgeOllamaContext(readMachineEnv('OLLAMA_CONTEXT_LENGTH'));
}
