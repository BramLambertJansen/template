// `pnpm db:generate --van-pr <nr>` (lessons #1079 and #1047): the cloud route for the generated schema files. A
// cloud session has no docker and so cannot generate db/schema.snapshot.sql, src/api/db/schema.ts and
// src/core/api/db/schema.ts itself; the red
// `gate:slow (check:snapshot)` of the PR does print them, between markers with sha256 (scripts/check-snapshot.sh). This script reads
// that job log via `gh api` (REST), cuts out the blocks, checks the sha256 and writes exactly those three files.
// `pnpm db:generate *` runs outside the sandbox (`sandbox.excludedCommands`), so `gh` reaches the token proxy, as with
// `pnpm pr:verify` (docs/ENVIRONMENT.md, "Cloud: commit, push, PR en bewijs"). The role gate refuses `gh api … > bestand`: that is why
// this script reads the log itself and writes only the three generated paths.
import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { closeSync, constants, lstatSync, mkdirSync, openSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gitText, repositoryName } from '../../rails/hooks/lib/authority-context.mjs';
import { logLines, parsePullRequest, ZONDER_BIN } from './github-evidence.mjs';
import { maakApi } from './pr-log.mjs';
import { veld } from './veld.mjs';

/** The only paths this script writes, in the order of check-snapshot.sh. */
export const GEGENEREERD = /** @type {const} */ ([
  'db/schema.snapshot.sql',
  'src/api/db/schema.ts',
  'src/core/api/db/schema.ts',
]);
/** The name of the job in .github/workflows/ci.yml (matrix part check:snapshot of gate-slow-part). */
export const JOB = 'gate:slow (check:snapshot)';
const WORKFLOW = '.github/workflows/ci.yml';
const BEGIN = /^>>> snapshot-van-ci begin (\S+) sha256=([0-9a-f]{64})$/;
const EIND = '<<< snapshot-van-ci eind ';
const B64 = 'snapshot-van-ci b64';
const LOG_ZIEN = 'read the cause in the job log (main session: pnpm pr:log <nr>)';

/** @typedef {import('./pr-log.mjs').Api} Api */
/** @typedef {Record<string, string>} Bestanden */

/** The PR number, or an error with the usage line. @param {readonly string[]} args @param {string} [gebruik] */
export function argumenten(args, gebruik = 'pnpm db:generate --van-pr <nummer>') {
  const [nummer] = args;
  if (args.length !== 1 || !/^[1-9]\d*$/.test(nummer ?? '')) throw new Error(`Usage: ${gebruik}`);
  return Number(nummer);
}

/** @param {string} tekst */
const sha256 = (tekst) => createHash('sha256').update(tekst).digest('hex');

/**
 * The possible contents of a block. With numbered base64 lines (`snapshot-van-ci b64 <pad> <n> <base64>`) only those lines
 * count, in order of number: foreign lines that the Actions log interleaves (stderr, `##[…]`) cannot corrupt it. Without them
 * (a log from before this format) the plain lines, with and without the final newline.
 * @param {readonly string[]} binnen @param {string} pad @returns {string[]}
 */
function kandidaten(binnen, pad) {
  const voorvoegsel = `${B64} ${pad} `;
  const delen = binnen
    .filter((regel) => regel.startsWith(voorvoegsel))
    .map((regel) => regel.slice(voorvoegsel.length).split(' '));
  if (delen.length > 0) {
    const gesorteerd = delen.sort((x, y) => Number(x[0]) - Number(y[0]));
    if (!gesorteerd.every(([nummer, tekst], index) => Number(nummer) === index && tekst !== undefined))
      throw new Error(
        `The base64 lines of ${pad} in the job log have a gap or a duplicate: nothing written; ${LOG_ZIEN}`,
      );
    return [Buffer.from(gesorteerd.map(([, tekst]) => tekst).join(''), 'base64').toString('utf8')];
  }
  const kaal = binnen.join('\n');
  return [`${kaal}\n`, kaal];
}

/**
 * One block from the begin line: the content checked against the sha256 (base64 lines, or in an older log the plain lines with
 * and without a final newline). @param {readonly string[]} regels @param {number} begin @param {{ pad: string, hash: string }} kop
 * @returns {{ inhoud: string, eind: number }}
 */
function blokVanaf(regels, begin, kop) {
  const eind = regels.indexOf(`${EIND}${kop.pad}`, begin + 1);
  if (eind === -1) throw new Error(`No end marker for ${kop.pad} in the job log; ${LOG_ZIEN}`);
  const inhoud = kandidaten(regels.slice(begin + 1, eind), kop.pad).find((kandidaat) => sha256(kandidaat) === kop.hash);
  if (inhoud === undefined)
    throw new Error(`The sha256 of ${kop.pad} does not match the job log: nothing written; ${LOG_ZIEN}`);
  return { inhoud, eind };
}

/**
 * The files between the markers of check-snapshot.sh in a job log. An unknown path, a missing end marker or a
 * sha256 that does not match throws; without markers the result is empty. @param {string} log @returns {Bestanden}
 */
export function snapshotBlokken(log) {
  const regels = logLines(log);
  /** @type {Bestanden} */
  const bestanden = {};
  for (let index = 0; index < regels.length; index += 1) {
    const match = BEGIN.exec(regels[index] ?? '');
    if (match === null) continue;
    const [, pad = '', hash = ''] = match;
    if (!GEGENEREERD.some((toegestaan) => toegestaan === pad))
      throw new Error(`The job log names ${pad}; only ${GEGENEREERD.join(', ')} are written`);
    const blok = blokVanaf(regels, index, { pad, hash });
    bestanden[pad] = blok.inhoud;
    index = blok.eind;
  }
  return bestanden;
}

/**
 * The check:snapshot job in the newest ci.yml run on the SHA, or an error with the reason.
 * @param {Api} api @param {string} basis @param {string} sha @returns {{ id: number, status: unknown, conclusion: unknown }}
 */
function snapshotJob(api, basis, sha) {
  const runs = veld(api.json(`${basis}/actions/runs?head_sha=${sha}&per_page=100`), 'workflow_runs');
  const ci = (Array.isArray(runs) ? runs : [])
    .filter((run) => veld(run, 'path') === WORKFLOW && typeof veld(run, 'id') === 'number')
    .map((run) => Number(veld(run, 'id')))
    .sort((a, b) => b - a);
  for (const id of ci) {
    const jobs = veld(api.json(`${basis}/actions/runs/${String(id)}/jobs?per_page=100`), 'jobs');
    const job = (Array.isArray(jobs) ? jobs : []).find((kandidaat) => veld(kandidaat, 'name') === JOB);
    const jobId = veld(job, 'id');
    if (typeof jobId === 'number')
      return { id: jobId, status: veld(job, 'status'), conclusion: veld(job, 'conclusion') };
  }
  throw new Error(`No job ${JOB} in ${WORKFLOW} on ${sha}: push the migration first and wait for CI`);
}

/** @param {{ status: unknown, conclusion: unknown }} job @param {string} sha */
function eisRood(job, sha) {
  if (job.status !== 'completed') throw new Error(`${JOB} is still running on ${sha}: wait until it is done`);
  if (job.conclusion === 'success')
    throw new Error(`${JOB} is green on ${sha}: the generated files already match, there is nothing to fetch`);
  if (job.conclusion !== 'failure') throw new Error(`${JOB} ended as ${String(job.conclusion)} on ${sha}; ${LOG_ZIEN}`);
}

/**
 * Reads PR → runs → the red check:snapshot job → its log, and returns the generated files. The PR head must be the local
 * HEAD: otherwise the files belong to other migrations.
 * @param {Api} api @param {{ repository: string, nummer: number, head: string }} doel @returns {Bestanden}
 */
export function haalSnapshot(api, { repository, nummer, head }) {
  const basis = `repos/${repository}`;
  const sha = parsePullRequest(api.json(`${basis}/pulls/${String(nummer)}`)).headSha;
  if (sha !== head)
    throw new Error(
      `The head of PR #${String(nummer)} (${sha}) is not your HEAD (${head}): push first, or fetch the branch`,
    );
  const job = snapshotJob(api, basis, sha);
  eisRood(job, sha);
  const bestanden = snapshotBlokken(api.tekst(`${basis}/actions/jobs/${String(job.id)}/logs`));
  if (Object.keys(bestanden).length === 0)
    throw new Error(
      `${JOB} is red but the log holds no snapshot blocks: the cause is not an outdated snapshot; ${LOG_ZIEN}`,
    );
  const mist = GEGENEREERD.filter((pad) => !(pad in bestanden));
  if (mist.length > 0) throw new Error(`The job log misses ${mist.join(' and ')}: nothing written; ${LOG_ZIEN}`);
  return bestanden;
}

/**
 * Every segment of `pad` below `root` must be a real directory (the last one a regular file); a symlink or another type is
 * refused, a missing segment is fine. Runs outside the sandbox without a prompt, so a symlink must not redirect the write.
 * @param {string} root @param {string} pad
 */
function eisGeenSymlink(root, pad) {
  const delen = pad.split('/');
  for (let index = 1; index <= delen.length; index += 1) {
    const deel = delen.slice(0, index).join('/');
    let info;
    try {
      info = lstatSync(path.join(root, deel));
    } catch {
      return;
    }
    const goed = index === delen.length ? info.isFile() : info.isDirectory();
    if (!goed)
      throw new Error(
        `${deel} is a symlink or not a regular ${index === delen.length ? 'file' : 'directory'}: nothing written`,
      );
  }
}

/** Writes the generated files, only on the three fixed paths, never through a symlink. @param {string} root @param {Bestanden} bestanden */
export function schrijfSnapshot(root, bestanden) {
  for (const pad of GEGENEREERD) eisGeenSymlink(root, pad);
  const echteRoot = realpathSync(root);
  for (const pad of GEGENEREERD) {
    const inhoud = bestanden[pad];
    if (inhoud === undefined) continue;
    mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
    eisGeenSymlink(root, pad);
    const doel = path.join(echteRoot, pad);
    if (path.relative(echteRoot, realpathSync(path.dirname(doel))).startsWith('..'))
      throw new Error(`${pad} resolves outside the working tree: nothing written`);
    const fd = openSync(doel, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o644);
    try {
      writeFileSync(fd, inhoud);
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
    env: ZONDER_BIN,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Fetches the generated files for the PR from CI and writes them in the working directory (shared by db:generate --van-pr and pr:snapshot). @param {number} nummer */
export function haalEnSchrijf(nummer) {
  const root = process.cwd();
  const repository = repositoryName(gitText(root, ['config', '--get', 'remote.origin.url'])?.trim() ?? '');
  const head = gitText(root, ['rev-parse', 'HEAD'])?.trim();
  if (repository === null || head === undefined)
    throw new Error('No GitHub remote origin or no HEAD in this working tree');
  if ((gitText(root, ['status', '--porcelain', '--', 'db/migrations'])?.trim() ?? '') !== '')
    throw new Error('db/migrations has uncommitted changes: commit and push them first, then wait for CI');
  schrijfSnapshot(root, haalSnapshot(maakApi(ghExec), { repository, nummer, head }));
  console.log(
    `✓ ${GEGENEREERD.join(', ')} updated from CI (PR #${String(nummer)}); commit and push them: ` +
      'check:snapshot in the next CI round is the evidence.',
  );
}

if (import.meta.main)
  try {
    haalEnSchrijf(argumenten(process.argv.slice(2)));
  } catch (error) {
    console.error(`✗ db:generate --van-pr: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
