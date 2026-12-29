// Shared helper of the GitHub kit scripts (spec github-route, ADR 0120): `gh api` REST calls, the file rules for a title or
// body file, and the one output line. Imports only `node:`, `scripts/` and `rails/`: those are under the anchor check.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { TextDecoder } from 'node:util';
import { readAuthority } from '../../rails/hooks/lib/authority-context.mjs';
import { isPinned } from '../../rails/hooks/lib/runner-authority.mjs';
import { WITHOUT_BIN } from './github-evidence.mjs';

const TIMEOUT_MS = 30_000;
const LINE_BYTES = 512;
const MAX_BYTES = 65_536;
const MAX_TITLE = 256;
const SHOWN_NAME = 200;
// The ignored directory for title and body files: out of `git status`, so `pr:verify` accepts it (spec github-route, AC-24).
const TEXT_FILE = /^\.pr-text\/[^/]+$/;
// The scripts run outside the sandbox: a `core.fsmonitor` or hook of the worktree config must not run.
const GIT_CONFIG = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null'];

/** A refusal (exit 1): the message is the whole output line. */
export class Refusal extends Error {}

/** An error from GitHub (exit 2). `status` is the HTTP status, or `timeout`. */
export class GitHubError extends Error {
  /** @param {{ status: number | string, method: string, template: string }} call */
  constructor({ status, method, template }) {
    super(`GitHub ${String(status)} on ${method} ${template}`);
    this.status = status;
  }
}

/** `git` in `root`; throws when git fails. @param {string} root @param {readonly string[]} args */
export function git(root, args) {
  return execFileSync('git', [...GIT_CONFIG, ...args], {
    cwd: root,
    env: WITHOUT_BIN,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** The repository of `origin`; in the template it must be the one the anchor names. @param {string} root @param {string} script */
export function repository(root, script) {
  const authority = readAuthority({ root, base: 'refs/remotes/origin/main' });
  if (authority === null) throw new Error('no readable trusted base');
  if (!isPinned(authority))
    throw new Refusal(`${script}: origin is not the repository that .claude/gates.json on main names`);
  return authority.repository;
}

/** `{name}` in the template from `params`, percent-encoded per path segment. @param {string} template @param {Record<string, string>} params */
function endpoint(template, params) {
  return template.replace(/\{(\w+)\}/g, (_, name) => {
    const value = params[name];
    if (value === undefined) throw new Error(`no value for {${name}}`);
    return name === 'repo' ? value : value.split('/').map(encodeURIComponent).join('/');
  });
}

/** The status of a failed `gh api`, or undefined when GitHub gave none. @param {unknown} error */
function failedStatus(error) {
  if (typeof error !== 'object' || error === null) return undefined;
  if ('code' in error && error.code === 'ETIMEDOUT') return 'timeout';
  const stderr = 'stderr' in error ? String(error.stderr) : '';
  const status = /\(HTTP (\d{3})\)/.exec(stderr)?.[1];
  return status === undefined ? undefined : Number(status);
}

/**
 * One `gh api` call without retry. `template` is the path with `{name}` parts, filled percent-encoded from `params`
 * (`repo` as it is); `query` goes as `-X GET -f key=value`, `body` as JSON on `--input -`. Returns the parsed JSON.
 * @param {{ method: 'GET' | 'POST' | 'PATCH', template: string, params: Record<string, string>, jq: string,
 *   query?: Record<string, string>, body?: Record<string, unknown>, timeoutMs?: number }} call
 * @returns {unknown}
 */
export function call({ method, template, params, jq, query = {}, body, timeoutMs = TIMEOUT_MS }) {
  const fields = Object.entries(query).flatMap(([key, value]) => ['-f', `${key}=${value}`]);
  const input = body === undefined ? [] : ['--input', '-'];
  const args = ['api', endpoint(template, params), '-X', method, ...fields, ...input, '--jq', jq];
  try {
    const out = execFileSync('gh', args, {
      env: WITHOUT_BIN,
      input: body === undefined ? '' : JSON.stringify(body),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: 16 * 1024 * 1024,
    });
    return JSON.parse(out);
  } catch (error) {
    const status = failedStatus(error);
    if (status === undefined) throw error;
    throw new GitHubError({ status, method, template });
  }
}

/** @param {string} parent @param {string} child */
function inside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** A temporary directory is never a source, except when the whole worktree lies in it. @param {string} root @param {string} file */
function underTmp(root, file) {
  const tmp = process.env['TMPDIR'];
  if (tmp === undefined || tmp === '') return false;
  const dir = existsSync(tmp) ? realpathSync(tmp) : path.resolve(tmp);
  return inside(dir, file) && !inside(dir, root);
}

/** The rule the path breaks, or null. @param {string} root @param {string} file absolute */
function pathRule(root, file) {
  const rel = path.relative(root, file);
  if (rel === '' || !inside(root, file)) return 'outside the worktree';
  if (underTmp(root, file)) return 'under TMPDIR';
  const name = path.basename(rel).toLowerCase();
  if (name.startsWith('.env') || name.includes('secret')) return 'a secret by its name';
  let current = root;
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part);
    if (lstatSync(current).isSymbolicLink()) return 'a link in the path';
  }
  const slashed = rel.split(path.sep).join('/');
  if (TEXT_FILE.test(slashed)) return null;
  const listed = git(root, [
    '--literal-pathspecs',
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    slashed,
  ]);
  return listed.split('\0').includes(slashed) ? null : 'not a file of the worktree; put it in .pr-text/';
}

/** The bytes of a regular file with one name, read from one descriptor; a string is the rule it breaks. @param {string} file */
function readOnce(file) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const state = fstatSync(fd);
    if (!state.isFile()) return 'not a regular file';
    if (state.nlink !== 1) return 'a second hard link';
    // A directory of the path swapped for a link after `pathRule`: the open file then lies elsewhere.
    if (realpathSync(`/proc/self/fd/${String(fd)}`) !== file) return 'a link in the path';
    const data = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    for (let read = -1; read !== 0 && size < data.length; size += read)
      read = readSync(fd, data, size, data.length - size, null);
    return size > MAX_BYTES ? `over ${String(MAX_BYTES)} bytes` : data.subarray(0, size);
  } finally {
    closeSync(fd);
  }
}

/** The content under the rules of its kind; a string in `rule` is what it breaks. @param {Buffer} data @param {'title' | 'body'} kind */
function content(data, kind) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    return { rule: 'not UTF-8' };
  }
  if (kind === 'body') return { text };
  const title = text.replace(/\n$/, '');
  if (title === '') return { rule: 'an empty title' };
  if (/\p{Cc}/u.test(title)) return { rule: 'a title of more than one line or with control characters' };
  return [...title].length > MAX_TITLE ? { rule: `a title over ${String(MAX_TITLE)} characters` } : { text: title };
}

/** @param {string} root @param {string} file @param {'title' | 'body'} kind @returns {{ text?: string, rule?: string }} */
function readChecked(root, file, kind) {
  try {
    const top = realpathSync(root);
    const absolute = path.resolve(top, file);
    const rule = pathRule(top, absolute);
    if (rule !== null) return { rule };
    const data = readOnce(absolute);
    return typeof data === 'string' ? { rule: data } : content(data, kind);
  } catch {
    return { rule: 'cannot be read' };
  }
}

/**
 * The content of a title or body file under the file rules, read once. Breaking a rule is a `Refusal`.
 * @param {{ root: string, file: string, kind: 'title' | 'body', script: string }} input
 * @returns {string}
 */
export function readInput({ root, file, kind, script }) {
  const { text, rule } = readChecked(root, file, kind);
  if (text !== undefined) return text;
  const shown = file.length > SHOWN_NAME ? `…${file.slice(-SHOWN_NAME)}` : file;
  throw new Refusal(`${script}: ${shown} is not allowed (${String(rule)})`);
}

/** One line of at most 512 bytes with its newline. @param {string} text */
function oneLine(text) {
  let line = text.replace(/\p{Cc}/gu, '?');
  while (Buffer.byteLength(line) >= LINE_BYTES) line = line.slice(0, -1);
  return `${line}\n`;
}

/**
 * Runs `main` and writes exactly one line of at most 512 bytes: its result on stdout (exit 0), a refusal (exit 1) or an
 * error (exit 2) on stderr.
 * @param {string} script @param {() => string} main
 */
export function run(script, main) {
  try {
    process.stdout.write(oneLine(main()));
  } catch (error) {
    if (error instanceof Refusal) process.stderr.write(oneLine(error.message));
    else if (error instanceof GitHubError) process.stderr.write(oneLine(`${script}: ${error.message}`));
    else process.stderr.write(oneLine(`${script}: failed (${error instanceof Error ? error.name : 'unknown'})`));
    process.exitCode = error instanceof Refusal ? 1 : 2;
  }
}
