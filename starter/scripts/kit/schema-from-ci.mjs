#!/usr/bin/env node
// `pnpm schema:from-ci`: without docker, takes db/schema.snapshot.sql and src/api/db/schema.ts from the job log of the
// red check:snapshot on the local HEAD (scripts/check-snapshot.sh prints them there). It reads GitHub with `gh api` and
// writes those two files only; it commits, pushes and lands nothing. The sha256 in the log proves that the content
// arrived whole, not where it comes from: the green check:snapshot on the next commit is the proof.
// Only `node:` imports: the script ships by itself.
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '../..');
/** The only files this script writes. A path from the log is compared with these, never used. */
const WRITTEN = /** @type {const} */ (['db/schema.snapshot.sql', 'src/api/db/schema.ts']);
/** Generated too, but a kit file: compared, never written. */
const CORE = 'src/core/api/db/schema.ts';
const GENERATED = [...WRITTEN, CORE];
/** What the generated files are made from; scripts/check-snapshot.sh prints the ids in this order. */
const INPUTS = ['db/migrations', 'db/ids.json', 'db/init', 'scripts/db', 'scripts/db-introspect.mjs'];
const WORKFLOW = '.github/workflows/ci.yml';
const JOB = 'check:snapshot';
const LOG_LIMIT = 64 * 1024 * 1024;
const GH_TIMEOUT = 120_000;
const ESCAPE_REFUSAL =
  'the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway';

// Only absolute folders, and no node_modules/.bin: pnpm puts that one first and a package could bring its own `gh`.
const SAFE_PATH = (process.env.PATH ?? '')
  .split(path.delimiter)
  .filter((entry) => path.isAbsolute(entry) && !/(^|[/\\])node_modules[/\\]\.bin[/\\]*$/.test(entry))
  .join(path.delimiter);
const OWN_ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'PATH'));
const ENV = SAFE_PATH === '' ? OWN_ENV : { ...OWN_ENV, PATH: SAFE_PATH };

/** A reason to stop before anything is written. */
class Refusal extends Error {}
/** A write that failed halfway, so "Nothing was written" would not be true. */
class WriteFailure extends Error {}

const E2 = 'this is not a checkout of an app with a commit and an origin on github.com.';
const E6 = (/** @type {string} */ sha) =>
  `there is no CI run on ${sha} for a PR from this repository. Push this commit and open a PR for this branch. ` +
  'GitHub starts no run while the PR conflicts with main: bring main in first ("Merge conflicts" in docs/golden-path.md).';
const E7 = (/** @type {string} */ sha) =>
  `${JOB} is not finished on ${sha}. Wait until it is done, then run this again.`;
const E9 = (/** @type {string} */ sha) =>
  `${JOB} is red on ${sha}, but its log holds no schema to take over. Read that log ("Red CI" in .claude/repo.md).`;
const E10 =
  'CI made the schema from other files than this branch has (migrations, db/ids.json, roles or generator), because it ' +
  'builds the branch together with main. Bring main in ("Merge conflicts" in docs/golden-path.md), push, wait for ' +
  'check:snapshot, then run this again.';
const E11 =
  `${CORE} would change, and that file is the kit's: a migration of this app changed a table of the kit. Undo that ` +
  'with a new migration. If this PR brings a kit release, or that file was changed here, put it back as the release has it.';

/** @param {string} why */
const unreadable = (why) =>
  new Refusal(
    `GitHub cannot be read with gh (${why}). Check that gh is installed and signed in to github.com, and run this ` +
      'command bare, as the only command: otherwise it stays in the sandbox.',
  );
/** @param {string} sha @param {string} why */
const noResult = (sha, why) =>
  new Refusal(
    `${JOB} has no usable result on ${sha}: ${why}. Run it again on GitHub or push a new commit, wait until it is ` +
      'done, then run this again.',
  );
/** @param {string} sha @param {string} why */
const badLog = (sha, why) => noResult(sha, `its log is incomplete or changed, ${why}`);

/** @param {unknown} value @param {...string} keys */
function at(value, ...keys) {
  return keys.reduce((current, key) => {
    if (typeof current !== 'object' || current === null) return undefined;
    return Object.entries(current).find(([name]) => name === key)?.[1];
  }, value);
}

/** @param {unknown} value @returns {value is number} */
const isId = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Which `origin` is a repository on github.com. @param {string} remote @returns {string | null} */
export function repositoryName(remote) {
  const ssh = /^git@github\.com:([\w-]+\/[\w.-]+?)(?:\.git)?$/.exec(remote)?.[1];
  if (ssh !== undefined) return ssh;
  try {
    const url = new URL(remote);
    const name = url.pathname.replace(/^\//, '').replace(/\.git$/, '');
    return url.hostname === 'github.com' && ['https:', 'ssh:'].includes(url.protocol) && /^[\w-]+\/[\w.-]+$/.test(name)
      ? name
      : null;
  } catch {
    return null;
  }
}

/** @param {string[]} args @returns {string} */
function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    throw new Refusal(E2);
  }
}

function checkout() {
  const repository = repositoryName(git(['config', '--get', 'remote.origin.url']).trim());
  const head = git(['rev-parse', '--verify', 'HEAD']).trim();
  if (repository === null) throw new Refusal(E2);
  return { repository, head, sha: head.slice(0, 7) };
}

/** @param {string} file @returns {import('node:fs').Stats | null | undefined} null: not there; undefined: unreadable */
function stateOf(file) {
  try {
    return lstatSync(path.join(ROOT, file));
  } catch (error) {
    return at(error, 'code') === 'ENOENT' ? null : undefined;
  }
}

/** Every folder on the way is a real folder, and the file is a regular file or not there. @param {string} file */
function requireRegular(file) {
  const parts = file.split('/');
  for (let count = 1; count <= parts.length; count += 1) {
    const part = parts.slice(0, count).join('/');
    const state = stateOf(part);
    if (state === null) return;
    if (state === undefined || !(count === parts.length ? state.isFile() : state.isDirectory()))
      throw new Refusal(`${part} is a symlink, or not a regular file or folder. Put a regular one back first.`);
  }
}

/** The paths under `names` that differ from HEAD, new files included. @param {string[]} names */
function changedFiles(names) {
  return git(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--', ...names])
    .split('\0')
    .filter((entry) => entry !== '')
    .map((entry) => entry.slice(3).replace(/[\p{Cc}\p{Cf}]/gu, '?'));
}

/** The ids of the inputs in HEAD; refuses when one is not committed. @returns {string[]} */
function committedInputs() {
  const ids = git(['rev-parse', ...INPUTS.map((name) => `HEAD:${name}`)])
    .trim()
    .split('\n');
  const changed = changedFiles(INPUTS);
  if (changed.length > 0)
    throw new Refusal(
      `${changed.join(', ')} not committed. CI builds only what is pushed: commit and push, wait for ${JOB}, then run ` +
        'this again.',
    );
  return ids;
}

/** @param {string} endpoint @param {string[]} [extra] */
function gh(endpoint, extra = []) {
  return spawnSync('gh', ['api', '--hostname', 'github.com', endpoint, ...extra], {
    cwd: ROOT,
    env: ENV,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: GH_TIMEOUT,
    maxBuffer: LOG_LIMIT,
  });
}

/** @param {ReturnType<typeof gh>} result */
function httpStatus(result) {
  return /\bHTTP (\d{3})\b/.exec(result.stderr ?? '')?.[1];
}

/** The refusal for a call to `gh` that gave nothing. @param {ReturnType<typeof gh>} result @param {string} endpoint */
function ghFailure(result, endpoint) {
  if (at(result.error, 'code') === 'ENOENT') return unreadable('gh not found');
  const status = httpStatus(result);
  if (result.status === 4 || status === '401') return unreadable('not signed in');
  return unreadable(status === undefined ? `no usable answer on ${endpoint}` : `HTTP ${status} on ${endpoint}`);
}

/** The list `key` in the answer on `endpoint`. @param {string} endpoint @param {string} key @returns {unknown[]} */
function list(endpoint, key) {
  const result = gh(endpoint);
  if (result.error !== undefined || result.status !== 0) throw ghFailure(result, endpoint);
  let found;
  try {
    found = at(JSON.parse(result.stdout), key);
  } catch {
    found = undefined;
  }
  if (!Array.isArray(found)) throw unreadable(`no usable answer on ${endpoint}`);
  return found;
}

/** The newest run of the CI workflow for a PR from this repository on HEAD. An older one is never a fallback. */
function newestRun(/** @type {ReturnType<typeof checkout>} */ { repository, head, sha }) {
  const endpoint = `repos/${repository}/actions/runs?head_sha=${head}&event=pull_request&per_page=100`;
  const own = (/** @type {unknown} */ name) =>
    typeof name === 'string' && name.toLowerCase() === repository.toLowerCase();
  const runs = list(endpoint, 'workflow_runs').filter(
    (run) =>
      at(run, 'path') === WORKFLOW &&
      at(run, 'event') === 'pull_request' &&
      at(run, 'head_sha') === head &&
      own(at(run, 'repository', 'full_name')) &&
      own(at(run, 'head_repository', 'full_name')),
  );
  const ids = runs.map((run) => at(run, 'id'));
  if (!ids.every(isId)) throw unreadable(`no usable answer on ${endpoint}`);
  if (ids.length === 0) throw new Refusal(E6(sha));
  const id = Math.max(...ids);
  return { id, status: at(runs[ids.indexOf(id)], 'status') };
}

/**
 * The finished check:snapshot job of the run: its id when it is red, null when it is green.
 * @param {ReturnType<typeof checkout>} here @returns {number | null}
 */
function redJob(here) {
  const run = newestRun(here);
  const endpoint = `repos/${here.repository}/actions/runs/${String(run.id)}/jobs?per_page=100`;
  const jobs = list(endpoint, 'jobs').filter((job) => at(job, 'name') === JOB);
  if (jobs.length > 1) throw noResult(here.sha, 'the run has that job twice');
  const [job] = jobs;
  if (job === undefined) {
    if (run.status === 'completed') throw noResult(here.sha, 'the run has no such job');
    throw new Refusal(E7(here.sha));
  }
  if (at(job, 'status') !== 'completed') throw new Refusal(E7(here.sha));
  const conclusion = at(job, 'conclusion');
  if (conclusion === 'success') return null;
  const id = at(job, 'id');
  if (typeof conclusion !== 'string' || !/^[a-z_]+$/.test(conclusion) || !isId(id))
    throw unreadable(`no usable answer on ${endpoint}`);
  if (conclusion !== 'failure') throw noResult(here.sha, `it ended as ${conclusion}`);
  return id;
}

/** The log of the job. It is never printed. @param {ReturnType<typeof checkout>} here @param {number} job */
function jobLog(here, job) {
  const endpoint = `repos/${here.repository}/actions/jobs/${String(job)}/logs`;
  let result = gh(endpoint);
  if (result.status === 1 && result.stderr.replace(/\r?\n$/, '') === ESCAPE_REFUSAL)
    result = gh(endpoint, ['--allow-escape-sequences']);
  if (at(result.error, 'code') === 'ENOBUFS') throw badLog(here.sha, 'it is larger than 64 MiB');
  if (result.error === undefined && result.status === 0) return result.stdout;
  if (['404', '410'].includes(httpStatus(result) ?? '')) throw noResult(here.sha, 'its log is gone');
  throw ghFailure(result, endpoint);
}

/** The lines of a job log without BOM, CR and the timestamp of GitHub. @param {string} log */
function logLines(log) {
  return log
    .replace(/^\uFEFF/u, '')
    .split('\n')
    .map((line) => line.replace(/\r$/, '').replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/, ''));
}

const BEGIN = '>>> schema-from-ci begin ';
const INPUT_LINE = 'schema-from-ci inputs ';

/**
 * The bytes of one block: only the lines with its prefix count, because GitHub mixes other lines in.
 * @param {string[]} lines @param {string} file @param {string} sha
 */
function blockOf(lines, file, sha) {
  const begins = lines.flatMap((line, index) => (line.startsWith(`${BEGIN}${file} sha256=`) ? [index] : []));
  const [begin] = begins;
  if (begin === undefined) throw badLog(sha, `${file} is missing`);
  if (begins.length > 1) throw badLog(sha, `${file} is there twice`);
  const end = lines.indexOf(`<<< schema-from-ci end ${file}`, begin + 1);
  if (end === -1) throw badLog(sha, `${file} has no end`);
  const prefix = `schema-from-ci b64 ${file} `;
  const parts = lines
    .slice(begin + 1, end)
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.slice(prefix.length).split(' '))
    .sort((a, b) => Number(a[0]) - Number(b[0]));
  if (!parts.every(([number, text], index) => number === String(index) && text !== undefined))
    throw badLog(sha, `${file} misses a line or has one twice`);
  const content = Buffer.from(parts.map(([, text]) => text).join(''), 'base64');
  const expected = lines[begin]?.slice(`${BEGIN}${file} sha256=`.length);
  if (createHash('sha256').update(content).digest('hex') !== expected)
    throw badLog(sha, `the content of ${file} does not have its sha256`);
  return content;
}

/** The inputs line and the three blocks of a red log. @param {string} log @param {string} sha */
function readLog(log, sha) {
  const lines = logLines(log);
  const inputs = lines.filter((line) => line.startsWith(INPUT_LINE));
  const begins = lines.filter((line) => line.startsWith(BEGIN));
  if (inputs.length === 0 && begins.length === 0) throw new Refusal(E9(sha));
  const ids = inputs[0]?.slice(INPUT_LINE.length).split(' ') ?? [];
  if (inputs.length !== 1 || ids.length !== INPUTS.length || !ids.every((id) => /^[0-9a-f]{40,64}$/.test(id)))
    throw badLog(sha, 'the line with the inputs is missing, double or odd');
  const known = (/** @type {string} */ line) => GENERATED.some((file) => line.startsWith(`${BEGIN}${file} sha256=`));
  if (!begins.every(known)) throw badLog(sha, 'it names a file that this command does not write');
  return { ids, blocks: new Map(GENERATED.map((file) => [file, blockOf(lines, file, sha)])) };
}

/** @param {Buffer} content */
function requireSameCore(content) {
  requireRegular(CORE);
  if (stateOf(CORE) === null || !readFileSync(path.join(ROOT, CORE)).equals(content)) throw new Refusal(E11);
}

/** Writes one of the two files, never through a link. @param {string} file @param {Buffer} content */
function write(file, content) {
  try {
    requireRegular(file);
    const target = path.join(ROOT, file);
    mkdirSync(path.dirname(target), { recursive: true });
    const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;
    const handle = openSync(target, flags, 0o644);
    try {
      writeFileSync(handle, content);
    } finally {
      closeSync(handle);
    }
  } catch {
    throw new WriteFailure(`${file} could not be written. Run this again: it writes both files whole.`);
  }
}

/** A green check proves the files of the commit, so those here must be the same. @param {string} sha */
function greenText(sha) {
  const changed = changedFiles(GENERATED);
  if (changed.length > 0)
    throw new Refusal(
      `${JOB} is green on ${sha}, but ${changed.join(', ')} here differ from that commit. Put back what the commit has.`,
    );
  return `${JOB} is green on ${sha}, so the generated files already match. Nothing was written.`;
}

/** All checks come before the first write. @param {string[]} args @returns {string} what happened */
function run(args) {
  if (args.length > 0) throw new Refusal('this command takes no arguments: pnpm schema:from-ci.');
  const here = checkout();
  for (const file of GENERATED) requireRegular(file);
  const ids = committedInputs();
  const job = redJob(here);
  if (job === null) return greenText(here.sha);
  const log = readLog(jobLog(here, job), here.sha);
  if (log.ids.join(' ') !== ids.join(' ')) throw new Refusal(E10);
  requireSameCore(log.blocks.get(CORE) ?? Buffer.alloc(0));
  for (const file of WRITTEN) write(file, log.blocks.get(file) ?? Buffer.alloc(0));
  return (
    `${WRITTEN.join(' and ')} written from the log of ${JOB} on ${here.sha}. ` +
    `Read their git diff, then commit and push them: the green ${JOB} after that is the proof.`
  );
}

function main() {
  try {
    console.log(`✓ schema:from-ci: ${run(process.argv.slice(2))}`);
  } catch (error) {
    if (!(error instanceof Refusal || error instanceof WriteFailure)) throw error;
    console.error(`✗ schema:from-ci: ${error.message}${error instanceof Refusal ? ' Nothing was written.' : ''}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) main();
