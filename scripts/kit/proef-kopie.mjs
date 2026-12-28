// Core of the trial copy of check:new-resource (docs/template/specs/een-proefkopie.md): git in the copy, a
// package.json script without pnpm, and a cleanup guard. draai-proef.mjs makes the copy itself. No side effects on
// import. Every child process gets the environment without git's repo variables (`git rev-parse --local-env-vars`, like
// test/setup/git-env.ts), so that a git hook does not make the copy point to the source.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** The name of the check for each prefix, for the notice of the cleanup guard. */
const CHECKNAMEN = new Map([['new-resource-', 'check:new-resource']]);

/** @type {Set<import('node:child_process').ChildProcess>} */
const lopend = new Set();

/** The environment without git's repo variables. Without git itself there is nothing to remove. */
export function schoneEnv() {
  /** @type {string[]} */
  let namen = [];
  try {
    namen = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  const env = { ...process.env };
  for (const naam of namen) Reflect.deleteProperty(env, naam);
  return env;
}

/**
 * A child process with the clean environment, in its own process group so that `stopKinderen()` also reaches the grandchildren.
 * Async: a synchronous call would block signals on this process.
 * @param {string} cwd
 * @param {string} commando
 * @param {readonly string[]} args
 * @returns {Promise<number>} exit code
 */
export function start(cwd, commando, args) {
  return startMetEnv(cwd, [commando, ...args], schoneEnv());
}

/**
 * @param {string} cwd
 * @param {readonly string[]} opdracht command followed by its arguments
 * @param {NodeJS.ProcessEnv} env
 * @returns {Promise<number>}
 */
function startMetEnv(cwd, opdracht, env) {
  const [commando = '', ...args] = opdracht;
  return new Promise((resolve, reject) => {
    const kind = spawn(commando, args, { cwd, env, stdio: 'inherit', detached: true });
    lopend.add(kind);
    kind.on('error', (error) => {
      lopend.delete(kind);
      reject(error);
    });
    kind.on('close', (code, signaal) => {
      lopend.delete(kind);
      resolve(code ?? (signaal === null ? 1 : 128));
    });
  });
}

/** Stops all running child processes (and their process group). */
export function stopKinderen() {
  for (const kind of lopend) {
    try {
      if (kind.pid !== undefined) process.kill(-kind.pid, 'SIGKILL');
    } catch {
      kind.kill('SIGKILL');
    }
  }
  lopend.clear();
}

/**
 * Git in the copy, with a fixed identity and without hooks (a hook is no safeguard here but noise).
 * @param {string} cwd
 * @param {readonly string[]} args
 */
export function git(cwd, args) {
  const instellingen = [
    '-c',
    'user.name=check',
    '-c',
    'user.email=check@example.test',
    '-c',
    'core.hooksPath=/dev/null',
  ];
  execFileSync('git', [...instellingen, ...args], { cwd, stdio: 'inherit', env: schoneEnv() });
}

/**
 * A script from package.json, without pnpm: in the copy (node_modules as a link) pnpm wants to install first. Extra
 * arguments (like `--shard=1/2`, ADR 0076) go as separate arguments to a one-step script, as pnpm does.
 * @param {string} root
 * @param {string} naam
 * @param {readonly string[]} [args]
 * @returns {Promise<void>}
 */
export async function script(root, naam, args = []) {
  /** @type {{ scripts: Record<string, string> }} */
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const regel = pkg.scripts[naam];
  if (regel === undefined) throw new Error(`package.json: no script ${naam}`);
  const bin = path.join(root, 'node_modules/.bin');
  const env = { ...schoneEnv(), PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}` };
  const stappen = regel.split(' && ');
  if (args.length > 0 && stappen.length > 1) throw new Error(`${naam}: extra arguments only with a script of one step`);
  for (const stap of stappen) {
    if (stap.startsWith('pnpm ')) await script(root, stap.slice('pnpm '.length), args);
    else if ((await startMetEnv(root, ['sh', '-c', `${stap} "$@"`, 'sh', ...args], env)) !== 0)
      throw new Error(`${naam}: "${stap}" faalde`);
  }
}

/** @param {string} pad */
function echt(pad) {
  try {
    return realpathSync(pad);
  } catch {
    return path.resolve(pad);
  }
}

/**
 * Removes only a directory directly under os.tmpdir() with its own prefix; otherwise refuses. rmSync does not follow
 * the node_modules link, so the source stays intact.
 * @param {string} pad
 * @param {string} prefix
 * @returns {boolean} true = removed
 */
export function ruimOp(pad, prefix) {
  const absoluut = path.resolve(pad);
  const eigen = echt(path.dirname(absoluut)) === echt(tmpdir()) && path.basename(absoluut).startsWith(prefix);
  if (!eigen) {
    console.error(
      `✗ ${CHECKNAMEN.get(prefix) ?? 'check:new-resource'}: refuses to remove ${pad}: not its own temporary directory`,
    );
    return false;
  }
  // A child that just stopped can still write a file; a few retries catch ENOTEMPTY.
  rmSync(absoluut, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  return true;
}

/**
 * Cleans up the copy on SIGINT/SIGTERM (exit 130/143) and first stops the running children. Install it before the copy
 * is made and report its directory with `zet()` before filling it: a signal during the synchronous copy is only handled
 * after that, so the directory is known by then. `ontkoppel()` removes the handlers again.
 * @param {string} prefix
 * @param {boolean} bewaar
 * @returns {{ zet: (doel: string) => void, ontkoppel: () => void }}
 */
export function bijSignaal(prefix, bewaar) {
  /** @type {string | undefined} */
  let doel;
  /** @type {ReadonlyArray<readonly [NodeJS.Signals, number]>} */
  const signalen = [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ];
  const handlers = signalen.map(([signaal, code]) => {
    const handler = () => {
      stopKinderen();
      if (doel !== undefined && !bewaar) ruimOp(doel, prefix);
      process.exit(code);
    };
    process.once(signaal, handler);
    return { signaal, handler };
  });
  return {
    zet(pad) {
      doel = pad;
    },
    ontkoppel() {
      for (const { signaal, handler } of handlers) process.off(signaal, handler);
    },
  };
}
