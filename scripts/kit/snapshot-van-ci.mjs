// `pnpm db:generate --van-pr <nr>` (lessons #1079 and #1047): the cloud route for the generated schema files. A
// cloud session has no docker and so cannot generate db/schema.snapshot.sql and src/api/db/schema.ts itself; the red
// `gate:slow (check:snapshot)` of the PR does print them, between markers with sha256 (scripts/check-snapshot.sh). This script reads
// that job log via `gh api` (REST), cuts out the blocks, checks the sha256 and writes exactly those two files.
// `pnpm db:generate *` runs outside the sandbox (`sandbox.excludedCommands`), so `gh` reaches the token proxy, as with
// `pnpm pr:verify` (docs/ENVIRONMENT.md, "Cloud: commit, push, PR en bewijs"). The role gate refuses `gh api … > bestand`: that is why
// this script reads the log itself and writes only the two generated paths.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gitText, repositoryName } from '../../rails/hooks/lib/authority-context.mjs';
import { parsePullRequest } from './github-evidence.mjs';
import { maakApi } from './pr-log.mjs';
import { ZONDER_BIN } from './pr-merge.mjs';

/** The only paths this script writes, in the order of check-snapshot.sh. */
export const GEGENEREERD = /** @type {const} */ (['db/schema.snapshot.sql', 'src/api/db/schema.ts']);
/** The name of the job in .github/workflows/ci.yml (matrix part check:snapshot of gate-slow-part). */
export const JOB = 'gate:slow (check:snapshot)';
const WORKFLOW = '.github/workflows/ci.yml';
const BEGIN = /^>>> snapshot-van-ci begin (\S+) sha256=([0-9a-f]{64})$/;
const EIND = '<<< snapshot-van-ci eind ';
// GitHub puts a timestamp before every line of a job log (`2026-11-30T09:12:00.1234567Z `), also before an empty line.
const STEMPEL = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/;
const LOG_ZIEN = 'lees de oorzaak in de joblog (hoofdsessie: pnpm pr:log <nr>)';

/** @typedef {import('./pr-log.mjs').Api} Api */
/** @typedef {Record<string, string>} Bestanden */

/** @param {unknown} waarde @param {string} sleutel @returns {unknown} */
function veld(waarde, sleutel) {
  return typeof waarde === 'object' && waarde !== null
    ? Object.entries(waarde).find(([k]) => k === sleutel)?.[1]
    : undefined;
}

/** The PR number, or an error with the usage line. @param {readonly string[]} args */
export function argumenten(args) {
  const [nummer] = args;
  if (args.length !== 1 || !/^[1-9]\d*$/.test(nummer ?? ''))
    throw new Error('Gebruik: pnpm db:generate --van-pr <nummer>');
  return Number(nummer);
}

/** The lines of a job log without BOM, `\r` and timestamp. @param {string} log */
function logRegels(log) {
  return log
    .replace(/^\uFEFF/u, '')
    .split('\n')
    .map((regel) => regel.replace(/\r$/, '').replace(STEMPEL, ''));
}

/** @param {string} tekst */
const sha256 = (tekst) => createHash('sha256').update(tekst).digest('hex');

/**
 * One block from the begin line: the content checked against the sha256 (with a final newline as cat prints it, or without
 * when the file had none). @param {readonly string[]} regels @param {number} begin @param {{ pad: string, hash: string }} kop
 * @returns {{ inhoud: string, eind: number }}
 */
function blokVanaf(regels, begin, kop) {
  const eind = regels.indexOf(`${EIND}${kop.pad}`, begin + 1);
  if (eind === -1) throw new Error(`Geen eindmarker voor ${kop.pad} in de joblog; ${LOG_ZIEN}`);
  const kaal = regels.slice(begin + 1, eind).join('\n');
  const inhoud = [`${kaal}\n`, kaal].find((kandidaat) => sha256(kandidaat) === kop.hash);
  if (inhoud === undefined)
    throw new Error(`De sha256 van ${kop.pad} klopt niet met de joblog: niets geschreven; ${LOG_ZIEN}`);
  return { inhoud, eind };
}

/**
 * The files between the markers of check-snapshot.sh in a job log. An unknown path, a missing end marker or a
 * sha256 that does not match throws; without markers the result is empty. @param {string} log @returns {Bestanden}
 */
export function snapshotBlokken(log) {
  const regels = logRegels(log);
  /** @type {Bestanden} */
  const bestanden = {};
  for (let index = 0; index < regels.length; index += 1) {
    const match = BEGIN.exec(regels[index] ?? '');
    if (match === null) continue;
    const [, pad = '', hash = ''] = match;
    if (!GEGENEREERD.some((toegestaan) => toegestaan === pad))
      throw new Error(`De joblog noemt ${pad}; alleen ${GEGENEREERD.join(' en ')} worden geschreven`);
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
  throw new Error(`Geen job ${JOB} in ${WORKFLOW} op ${sha}: push eerst de migratie en wacht op CI`);
}

/** @param {{ status: unknown, conclusion: unknown }} job @param {string} sha */
function eisRood(job, sha) {
  if (job.status !== 'completed') throw new Error(`${JOB} is nog bezig op ${sha}: wacht tot hij klaar is`);
  if (job.conclusion === 'success')
    throw new Error(`${JOB} is groen op ${sha}: de gegenereerde bestanden kloppen al, er is niets te halen`);
  if (job.conclusion !== 'failure')
    throw new Error(`${JOB} eindigde als ${String(job.conclusion)} op ${sha}; ${LOG_ZIEN}`);
}

/**
 * Reads PR → runs → the red check:snapshot job → its log, and returns both generated files. The PR head must be the local
 * HEAD: otherwise the files belong to other migrations.
 * @param {Api} api @param {{ repository: string, nummer: number, head: string }} doel @returns {Bestanden}
 */
export function haalSnapshot(api, { repository, nummer, head }) {
  const basis = `repos/${repository}`;
  const sha = parsePullRequest(api.json(`${basis}/pulls/${String(nummer)}`)).headSha;
  if (sha !== head)
    throw new Error(
      `De head van PR #${String(nummer)} (${sha}) is niet je HEAD (${head}): push eerst, of haal de branch op`,
    );
  const job = snapshotJob(api, basis, sha);
  eisRood(job, sha);
  const bestanden = snapshotBlokken(api.tekst(`${basis}/actions/jobs/${String(job.id)}/logs`));
  if (Object.keys(bestanden).length === 0)
    throw new Error(
      `${JOB} is rood maar de log bevat geen snapshotblokken: de oorzaak is geen verouderd snapshot; ${LOG_ZIEN}`,
    );
  const mist = GEGENEREERD.filter((pad) => !(pad in bestanden));
  if (mist.length > 0) throw new Error(`De joblog mist ${mist.join(' en ')}: niets geschreven; ${LOG_ZIEN}`);
  return bestanden;
}

/** Writes the generated files, only on the two fixed paths. @param {string} root @param {Bestanden} bestanden */
export function schrijfSnapshot(root, bestanden) {
  for (const pad of GEGENEREERD) {
    const inhoud = bestanden[pad];
    if (inhoud === undefined) continue;
    mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
    writeFileSync(path.join(root, pad), inhoud);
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

function main() {
  const root = process.cwd();
  const nummer = argumenten(process.argv.slice(2));
  const repository = repositoryName(gitText(root, ['config', '--get', 'remote.origin.url'])?.trim() ?? '');
  const head = gitText(root, ['rev-parse', 'HEAD'])?.trim();
  if (repository === null || head === undefined)
    throw new Error('Geen GitHub-remote origin of geen HEAD in deze werkmap');
  if ((gitText(root, ['status', '--porcelain', '--', 'db/migrations'])?.trim() ?? '') !== '')
    throw new Error('db/migrations heeft niet-gecommitte wijzigingen: commit en push ze eerst, dan wacht je op CI');
  schrijfSnapshot(root, haalSnapshot(maakApi(ghExec), { repository, nummer, head }));
  console.log(
    `✓ db/schema.snapshot.sql en src/api/db/schema.ts bijgewerkt uit CI (PR #${String(nummer)}); commit en push ze: ` +
      'check:snapshot in de volgende CI-ronde is het bewijs.',
  );
}

if (import.meta.main)
  try {
    main();
  } catch (error) {
    console.error(`✗ db:generate --van-pr: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
