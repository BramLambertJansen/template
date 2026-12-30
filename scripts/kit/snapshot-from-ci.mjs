// `pnpm db:generate --from-pr <nr>` (lessons #1079 and #1047): the cloud route for the generated schema files. A
// cloud session has no docker and so cannot generate db/schema.snapshot.sql, src/api/db/schema.ts and
// src/core/api/db/schema.ts itself; the red
// `gate:slow (check:snapshot)` of the PR does print them, between markers with sha256 (scripts/check-snapshot.sh). This script reads
// that job log via `gh api` (REST), cuts out the blocks, checks the sha256 and writes exactly those three files.
// `pnpm db:generate *` runs outside the sandbox (`sandbox.excludedCommands`), so `gh` reaches the token proxy, as with
// `pnpm pr:verify` (docs/ENVIRONMENT.md, "Cloud: commit, push, PR and evidence"). The role gate refuses `gh api … > bestand`: that is why
// this script reads the log itself and writes only the three generated paths.
import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { closeSync, constants, lstatSync, mkdirSync, openSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gitText, repositoryName } from '../../rails/hooks/lib/authority-context.mjs';
import { logLines, parsePullRequest, WITHOUT_BIN } from './github-evidence.mjs';
import { makeApi } from './pr-log.mjs';
import { fieldOf } from './field.mjs';

/** The only paths this script writes, in the order of check-snapshot.sh. */
export const GENERATED = /** @type {const} */ ([
  'db/schema.snapshot.sql',
  'src/api/db/schema.ts',
  'src/core/api/db/schema.ts',
]);
/** The name of the job in .github/workflows/ci.yml (matrix part check:snapshot of gate-slow-part). */
export const JOB = 'gate:slow (check:snapshot)';
const WORKFLOW = '.github/workflows/ci.yml';
const BEGIN = /^>>> snapshot-from-ci begin (\S+) sha256=([0-9a-f]{64})$/;
const END = '<<< snapshot-from-ci end ';
const B64 = 'snapshot-from-ci b64';
const SEE_LOG = 'read the cause in the job log (main session: pnpm pr:log <nr>)';

/** @typedef {import('./pr-log.mjs').Api} Api */
/** @typedef {Record<string, string>} Files */

/** The PR number, or an error with the usage line. @param {readonly string[]} args @param {string} [usage] */
export function parseSnapshotArgs(args, usage = 'pnpm db:generate --from-pr <number>') {
  const [number] = args;
  if (args.length !== 1 || !/^[1-9]\d*$/.test(number ?? '')) throw new Error(`Usage: ${usage}`);
  return Number(number);
}

/** @param {string} text */
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * The possible contents of a block. With numbered base64 lines (`snapshot-from-ci b64 <path> <n> <base64>`) only those lines
 * count, in order of number: foreign lines that the Actions log interleaves (stderr, `##[…]`) cannot corrupt it. Without them
 * (a log from before this format) the plain lines, with and without the final newline.
 * @param {readonly string[]} inside @param {string} filePath @returns {string[]}
 */
function candidates(inside, filePath) {
  const prefix = `${B64} ${filePath} `;
  const parts = inside.filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length).split(' '));
  if (parts.length > 0) {
    const sorted = parts.sort((x, y) => Number(x[0]) - Number(y[0]));
    if (!sorted.every(([number, text], index) => Number(number) === index && text !== undefined))
      throw new Error(
        `The base64 lines of ${filePath} in the job log have a gap or a duplicate: nothing written; ${SEE_LOG}`,
      );
    return [Buffer.from(sorted.map(([, text]) => text).join(''), 'base64').toString('utf8')];
  }
  const bare = inside.join('\n');
  return [`${bare}\n`, bare];
}

/**
 * One block from the begin line: the content checked against the sha256 (base64 lines, or in an older log the plain lines with
 * and without a final newline). @param {readonly string[]} lines @param {number} begin @param {{ filePath: string, hash: string }} heading
 * @returns {{ content: string, end: number }}
 */
function blockFrom(lines, begin, heading) {
  const end = lines.indexOf(`${END}${heading.filePath}`, begin + 1);
  if (end === -1) throw new Error(`No end marker for ${heading.filePath} in the job log; ${SEE_LOG}`);
  const content = candidates(lines.slice(begin + 1, end), heading.filePath).find(
    (candidate) => sha256(candidate) === heading.hash,
  );
  if (content === undefined)
    throw new Error(`The sha256 of ${heading.filePath} does not match the job log: nothing written; ${SEE_LOG}`);
  return { content, end };
}

/**
 * The files between the markers of check-snapshot.sh in a job log. An unknown path, a missing end marker or a
 * sha256 that does not match throws; without markers the result is empty. @param {string} log @returns {Files}
 */
export function snapshotBlocks(log) {
  const lines = logLines(log);
  /** @type {Files} */
  const files = {};
  for (let index = 0; index < lines.length; index += 1) {
    const match = BEGIN.exec(lines[index] ?? '');
    if (match === null) continue;
    const [, filePath = '', hash = ''] = match;
    if (!GENERATED.some((permitted) => permitted === filePath))
      throw new Error(`The job log names ${filePath}; only ${GENERATED.join(', ')} are written`);
    const block = blockFrom(lines, index, { filePath, hash });
    files[filePath] = block.content;
    index = block.end;
  }
  return files;
}

/**
 * The check:snapshot job in the newest ci.yml run on the SHA, or an error with the reason.
 * @param {Api} api @param {string} base @param {string} sha @returns {{ id: number, status: unknown, conclusion: unknown }}
 */
function snapshotJob(api, base, sha) {
  const runs = fieldOf(api.json(`${base}/actions/runs?head_sha=${sha}&per_page=100`), 'workflow_runs');
  const ci = (Array.isArray(runs) ? runs : [])
    .filter((run) => fieldOf(run, 'path') === WORKFLOW && typeof fieldOf(run, 'id') === 'number')
    .map((run) => Number(fieldOf(run, 'id')))
    .sort((a, b) => b - a);
  for (const id of ci) {
    const jobs = fieldOf(api.json(`${base}/actions/runs/${String(id)}/jobs?per_page=100`), 'jobs');
    const job = (Array.isArray(jobs) ? jobs : []).find((candidate) => fieldOf(candidate, 'name') === JOB);
    const jobId = fieldOf(job, 'id');
    if (typeof jobId === 'number')
      return { id: jobId, status: fieldOf(job, 'status'), conclusion: fieldOf(job, 'conclusion') };
  }
  throw new Error(`No job ${JOB} in ${WORKFLOW} on ${sha}: push the migration first and wait for CI`);
}

/** @param {{ status: unknown, conclusion: unknown }} job @param {string} sha */
function requireRed(job, sha) {
  if (job.status !== 'completed') throw new Error(`${JOB} is still running on ${sha}: wait until it is done`);
  if (job.conclusion === 'success')
    throw new Error(`${JOB} is green on ${sha}: the generated files already match, there is nothing to fetch`);
  if (job.conclusion !== 'failure') throw new Error(`${JOB} ended as ${String(job.conclusion)} on ${sha}; ${SEE_LOG}`);
}

/**
 * Reads PR → runs → the red check:snapshot job → its log, and returns the generated files. The PR head must be the local
 * HEAD: otherwise the files belong to other migrations.
 * @param {Api} api @param {{ repository: string, number: number, head: string }} target @returns {Files}
 */
export function fetchSnapshot(api, { repository, number, head }) {
  const base = `repos/${repository}`;
  const sha = parsePullRequest(api.json(`${base}/pulls/${String(number)}`)).headSha;
  if (sha !== head)
    throw new Error(
      `The head of PR #${String(number)} (${sha}) is not your HEAD (${head}): push first, or fetch the branch`,
    );
  const job = snapshotJob(api, base, sha);
  requireRed(job, sha);
  const files = snapshotBlocks(api.text(`${base}/actions/jobs/${String(job.id)}/logs`));
  if (Object.keys(files).length === 0)
    throw new Error(
      `${JOB} is red but the log holds no snapshot blocks: the cause is not an outdated snapshot; ${SEE_LOG}`,
    );
  const mist = GENERATED.filter((filePath) => !(filePath in files));
  if (mist.length > 0) throw new Error(`The job log misses ${mist.join(' and ')}: nothing written; ${SEE_LOG}`);
  return files;
}

/**
 * Every segment of `filePath` below `root` must be a real directory (the last one a regular file); a symlink or another type is
 * refused, a missing segment is fine. Runs outside the sandbox without a prompt, so a symlink must not redirect the write.
 * @param {string} root @param {string} filePath
 */
function requireNoSymlink(root, filePath) {
  const parts = filePath.split('/');
  for (let index = 1; index <= parts.length; index += 1) {
    const part = parts.slice(0, index).join('/');
    let info;
    try {
      info = lstatSync(path.join(root, part));
    } catch {
      return;
    }
    const good = index === parts.length ? info.isFile() : info.isDirectory();
    if (!good)
      throw new Error(
        `${part} is a symlink or not a regular ${index === parts.length ? 'file' : 'directory'}: nothing written`,
      );
  }
}

/** Writes the generated files, only on the three fixed paths, never through a symlink. @param {string} root @param {Files} files */
export function writeSnapshot(root, files) {
  for (const filePath of GENERATED) requireNoSymlink(root, filePath);
  const realRoot = realpathSync(root);
  for (const filePath of GENERATED) {
    const content = files[filePath];
    if (content === undefined) continue;
    mkdirSync(path.dirname(path.join(root, filePath)), { recursive: true });
    requireNoSymlink(root, filePath);
    const target = path.join(realRoot, filePath);
    if (path.relative(realRoot, realpathSync(path.dirname(target))).startsWith('..'))
      throw new Error(`${filePath} resolves outside the working tree: nothing written`);
    const fd = openSync(
      target,
      constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
      0o644,
    );
    try {
      writeFileSync(fd, content);
    } finally {
      closeSync(fd);
    }
  }
}

/** @param {string} endpoint @returns {string} */
function ghExec(endpoint) {
  return execFileSync('gh', ['api', endpoint], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: WITHOUT_BIN,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Fetches the generated files for the PR from CI and writes them in the working directory (shared by db:generate --from-pr and pr:snapshot). @param {number} number */
export function fetchAndWrite(number) {
  const root = process.cwd();
  const repository = repositoryName(gitText(root, ['config', '--get', 'remote.origin.url'])?.trim() ?? '');
  const head = gitText(root, ['rev-parse', 'HEAD'])?.trim();
  if (repository === null || head === undefined)
    throw new Error('No GitHub remote origin or no HEAD in this working tree');
  if ((gitText(root, ['status', '--porcelain', '--', 'db/migrations'])?.trim() ?? '') !== '')
    throw new Error('db/migrations has uncommitted changes: commit and push them first, then wait for CI');
  writeSnapshot(root, fetchSnapshot(makeApi(ghExec), { repository, number, head }));
  console.log(
    `✓ ${GENERATED.join(', ')} updated from CI (PR #${String(number)}); commit and push them: ` +
      'check:snapshot in the next CI round is the evidence.',
  );
}

if (import.meta.main)
  try {
    fetchAndWrite(parseSnapshotArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`✗ db:generate --from-pr: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
