// Core of the trial copy of check:new-resource (docs/template/specs/een-proefkopie.md): git in the copy, a
// package.json script without pnpm, and a cleanup guard. draai-proef.mjs makes the copy itself. No side effects on
// import. Every child process gets the environment without git's repo variables (`git rev-parse --local-env-vars`, like
// test/setup/git-env.ts), so that a git hook does not make the copy point to the source.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** The name of the check for each prefix, for the notice of the cleanup guard. */
const CHECK_NAMES = new Map([['new-resource-', 'check:new-resource']]);

/** @type {Set<import('node:child_process').ChildProcess>} */
const running = new Set();

/** The environment without git's repo variables. Without git itself there is nothing to remove. */
export function cleanEnv() {
  /** @type {string[]} */
  let names = [];
  try {
    names = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  const env = { ...process.env };
  for (const name of names) Reflect.deleteProperty(env, name);
  return env;
}

/**
 * A child process with the clean environment, in its own process group so that `stopKinderen()` also reaches the grandchildren.
 * Async: a synchronous call would block signals on this process.
 * @param {string} cwd
 * @param {string} program
 * @param {readonly string[]} args
 * @returns {Promise<number>} exit code
 */
export function start(cwd, program, args) {
  return startWithEnv(cwd, [program, ...args], cleanEnv());
}

/**
 * @param {string} cwd
 * @param {readonly string[]} command command followed by its arguments
 * @param {NodeJS.ProcessEnv} env
 * @returns {Promise<number>}
 */
function startWithEnv(cwd, command, env) {
  const [program = '', ...args] = command;
  return new Promise((resolve, reject) => {
    const kind = spawn(program, args, { cwd, env, stdio: 'inherit', detached: true });
    running.add(kind);
    kind.on('error', (error) => {
      running.delete(kind);
      reject(error);
    });
    kind.on('close', (code, signal) => {
      running.delete(kind);
      resolve(code ?? (signal === null ? 1 : 128));
    });
  });
}

/** Stops all running child processes (and their process group). */
export function stopChildren() {
  for (const kind of running) {
    try {
      if (kind.pid !== undefined) process.kill(-kind.pid, 'SIGKILL');
    } catch {
      kind.kill('SIGKILL');
    }
  }
  running.clear();
}

/**
 * Git in the copy, with a fixed identity and without hooks (a hook is no safeguard here but noise).
 * @param {string} cwd
 * @param {readonly string[]} args
 */
export function git(cwd, args) {
  const settings = ['-c', 'user.name=check', '-c', 'user.email=check@example.test', '-c', 'core.hooksPath=/dev/null'];
  execFileSync('git', [...settings, ...args], { cwd, stdio: 'inherit', env: cleanEnv() });
}

/**
 * A script from package.json, without pnpm: in the copy (node_modules as a link) pnpm wants to install first. Extra
 * arguments (like `--shard=1/2`, ADR 0076) go as separate arguments to a one-step script, as pnpm does.
 * @param {string} root
 * @param {string} name
 * @param {readonly string[]} [args]
 * @returns {Promise<void>}
 */
export async function script(root, name, args = []) {
  /** @type {{ scripts: Record<string, string> }} */
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const line = pkg.scripts[name];
  if (line === undefined) throw new Error(`package.json: no script ${name}`);
  const bin = path.join(root, 'node_modules/.bin');
  const env = { ...cleanEnv(), PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}` };
  const steps = line.split(' && ');
  if (args.length > 0 && steps.length > 1) throw new Error(`${name}: extra arguments only with a script of one step`);
  for (const step of steps) {
    if (step.startsWith('pnpm ')) await script(root, step.slice('pnpm '.length), args);
    else if ((await startWithEnv(root, ['sh', '-c', `${step} "$@"`, 'sh', ...args], env)) !== 0)
      throw new Error(`${name}: "${step}" faalde`);
  }
}

/** @param {string} filePath */
function real(filePath) {
  try {
    return realpathSync(filePath);
  } catch {
    return path.resolve(filePath);
  }
}

/**
 * Removes only a directory directly under os.tmpdir() with its own prefix; otherwise refuses. rmSync does not follow
 * the node_modules link, so the source stays intact.
 * @param {string} filePath
 * @param {string} prefix
 * @returns {boolean} true = removed
 */
export function cleanUp(filePath, prefix) {
  const absolute = path.resolve(filePath);
  const own = real(path.dirname(absolute)) === real(tmpdir()) && path.basename(absolute).startsWith(prefix);
  if (!own) {
    console.error(
      `✗ ${CHECK_NAMES.get(prefix) ?? 'check:new-resource'}: refuses to remove ${filePath}: not its own temporary directory`,
    );
    return false;
  }
  // A child that just stopped can still write a file; a few retries catch ENOTEMPTY.
  rmSync(absolute, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  return true;
}

/**
 * Cleans up the copy on SIGINT/SIGTERM (exit 130/143) and first stops the running children. Install it before the copy
 * is made and report its directory with `zet()` before filling it: a signal during the synchronous copy is only handled
 * after that, so the directory is known by then. `ontkoppel()` removes the handlers again.
 * @param {string} prefix
 * @param {boolean} keep
 * @returns {{ put: (target: string) => void, unlink: () => void }}
 */
export function onSignal(prefix, keep) {
  /** @type {string | undefined} */
  let target;
  /** @type {ReadonlyArray<readonly [NodeJS.Signals, number]>} */
  const signals = [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ];
  const handlers = signals.map(([signal, code]) => {
    const handler = () => {
      stopChildren();
      if (target !== undefined && !keep) cleanUp(target, prefix);
      process.exit(code);
    };
    process.once(signal, handler);
    return { signal, handler };
  });
  return {
    put(filePath) {
      target = filePath;
    },
    unlink() {
      for (const { signal, handler } of handlers) process.off(signal, handler);
    },
  };
}
