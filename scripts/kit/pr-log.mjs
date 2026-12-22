// Spec ci-log (ADR 0102): per red CI job of a PR its cause (ci-cause.mjs), else the lines around each `##[error]`,
// with the error markers of failing tests in front (spec ci-bewijs). Only reads; writes nothing to
// GitHub or the disk. Runs outside the sandbox under the anchor check of the role gate (only exactly `pnpm pr:log <nummer>`).
// Imports only from `node:`, `scripts/` and `rails/`: those are covered by the anchor check (MERGE_FILES).
import { execFileSync } from 'node:child_process';
import { readAuthority, gitText } from '../../rails/hooks/lib/authority-context.mjs';
import { jobLines } from './ci-cause.mjs';
import { jobLog, logLines, parsePullRequest, ZONDER_BIN } from './github-evidence.mjs';
import { veld } from './veld.mjs';

const VOOR = 15;
const MAX = 120;
const STAART = 30;
const ROOD = new Set(['failure', 'timed_out']);
// Spec ci-bewijs point 3: a line that names a failing test (vitest FAIL/×, Playwright ✘ or `1) [chromium] › `, TAP).
const MARKERING = /^\s*(?:FAIL\s|×\s|✘\s|not ok \d|\d+\) \[[^\]]+\] › )/;
// ANSI colour codes (`/\x1b\[[0-9;]*m/g`), stripped only for matching; the escape as a character, not as a control regex.
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const MAX_MARKERINGEN = 20;

/** @typedef {{ id: number, name: string, conclusion: string }} Job */
/** @typedef {{ id: number, name: string }} Run */
/** @typedef {{ run: string, job: string, conclusion: string, regels: string[] }} RodeJob */
/** @typedef {{ json: (endpoint: string) => unknown, tekst: (endpoint: string) => string }} Api */

/** The PR number, or an error with the usage line. @param {readonly string[]} args */
export function argumenten(args) {
  const [nummer] = args;
  if (args.length !== 1 || !/^[1-9]\d*$/.test(nummer ?? '')) throw new Error('Usage: pnpm pr:log <nummer>');
  return Number(nummer);
}

/** The arguments for `gh`: only `api` and the endpoint, never a writing option. @param {string} endpoint */
export function ghArgs(endpoint) {
  return ['api', endpoint];
}

/** The red jobs (failure, timed_out) from a jobs response. @param {unknown} antwoord @returns {Job[]} */
export function rodeJobs(antwoord) {
  const jobs = veld(antwoord, 'jobs');
  if (!Array.isArray(jobs)) throw new Error('GitHub jobs cannot be read');
  return jobs.flatMap((job) => {
    const [id, name, conclusion] = [veld(job, 'id'), veld(job, 'name'), veld(job, 'conclusion')];
    return typeof id === 'number' && typeof name === 'string' && typeof conclusion === 'string' && ROOD.has(conclusion)
      ? [{ id, name, conclusion }]
      : [];
  });
}

/**
 * The runs to look into (red, or still running: such a run can already have a red job) and the count still running.
 * @param {unknown} antwoord @returns {{ runs: Run[], bezig: number }}
 */
export function rodeRuns(antwoord) {
  const lijst = veld(antwoord, 'workflow_runs');
  if (!Array.isArray(lijst)) throw new Error('GitHub runs cannot be read');
  const bezig = lijst.filter((run) => veld(run, 'status') !== 'completed');
  const runs = lijst.flatMap((run) => {
    const [id, name] = [veld(run, 'id'), veld(run, 'name')];
    const kijken = ROOD.has(String(veld(run, 'conclusion'))) || veld(run, 'status') !== 'completed';
    return kijken && typeof id === 'number' && typeof name === 'string' ? [{ id, name }] : [];
  });
  return { runs, bezig: bezig.length };
}

/** Windows around each error, joined when they overlap or touch. @param {number[]} fouten @returns {[number, number][]} */
function vensters(fouten) {
  /** @type {[number, number][]} */
  const uit = [];
  for (const fout of fouten) {
    const laatste = uit.at(-1);
    const begin = Math.max(0, fout - VOOR);
    if (laatste !== undefined && begin <= laatste[1] + 1) laatste[1] = fout;
    else uit.push([begin, fout]);
  }
  return uit;
}

/**
 * The error markers (vitest, Playwright, TAP) outside the shown ranges, in log order, at most 20 (spec ci-bewijs
 * point 3). ANSI codes are ignored for matching only; the line itself keeps them.
 * @param {readonly string[]} regels @param {readonly [number, number][]} bereiken
 */
function markeringen(regels, bereiken) {
  return regels
    .filter((regel, index) => {
      if (bereiken.some(([begin, eind]) => index >= begin && index <= eind)) return false;
      return MARKERING.test(regel.replace(ANSI, ''));
    })
    .slice(0, MAX_MARKERINGEN);
}

/**
 * The excerpt of a log: normalised by `logLines` (BOM, `\r` and timestamps gone), per `##[error]` the 15 lines before it, blocks separated by `…`;
 * without an error the last 30 lines. Error markers outside those lines (at most 20) come in front, followed by `…`
 * (spec ci-bewijs/AC-5, AC-6). The whole is at most 120 lines plus a count line.
 * @param {string} log @returns {string[]}
 */
export function foutUittreksel(log) {
  const regels = logLines(log);
  const fouten = regels.flatMap((regel, index) => (regel.includes('##[error]') ? [index] : []));
  /** @type {[number, number][]} */
  const bereiken = fouten.length === 0 ? [[Math.max(0, regels.length - STAART), regels.length - 1]] : vensters(fouten);
  const uittreksel = bereiken.flatMap(([begin, eind], index) => [
    ...(index === 0 ? [] : ['…']),
    ...regels.slice(begin, eind + 1),
  ]);
  const voor = markeringen(regels, bereiken);
  const volledig = voor.length === 0 ? uittreksel : [...voor, '…', ...uittreksel];
  return volledig.length <= MAX
    ? volledig
    : [...volledig.slice(0, MAX), `… (${String(volledig.length - MAX)} lines left out)`];
}

/** The output. @param {{ nummer: number, sha: string, jobs: RodeJob[], bezig: number }} uitslag */
export function verslag({ nummer, sha, jobs, bezig }) {
  const regels = [`PR #${String(nummer)} · ${sha}`];
  if (jobs.length === 0) regels.push(`No red jobs on ${sha}.`);
  for (const job of jobs) regels.push('', `## ${job.run} / ${job.job} (${job.conclusion})`, ...job.regels);
  if (bezig > 0) regels.push(`Still running: ${String(bezig)} run(s)`);
  return regels.join('\n');
}

/**
 * Reads the PR, its runs, the red jobs and their log via `api`, and returns the report.
 * @param {Api} api @param {{ repository: string, nummer: number }} doel
 */
export function leesPr(api, { repository, nummer }) {
  const basis = `repos/${repository}`;
  const sha = parsePullRequest(api.json(`${basis}/pulls/${String(nummer)}`)).headSha;
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`GitHub cannot be read: ${basis}/pulls/${String(nummer)}`);
  const runsEndpoint = `${basis}/actions/runs?head_sha=${sha}&per_page=100`;
  const { runs, bezig } = metEndpoint(runsEndpoint, () => rodeRuns(api.json(runsEndpoint)));
  /** @type {RodeJob[]} */
  const jobs = runs.flatMap((run) =>
    jobsVan(api, `${basis}/actions/runs/${String(run.id)}/jobs?per_page=100`).map((job) => ({
      run: run.name,
      job: job.name,
      conclusion: job.conclusion,
      regels: jobLines(api.tekst(`${basis}/actions/jobs/${String(job.id)}/logs`), foutUittreksel),
    })),
  );
  return verslag({ nummer, sha, jobs, bezig });
}

/**
 * A response with a wrong shape gives the same notice as an unreadable response, with the endpoint (spec point 9).
 * @template T @param {string} endpoint @param {() => T} lees @returns {T}
 */
function metEndpoint(endpoint, lees) {
  try {
    return lees();
  } catch (fout) {
    const tekst = fout instanceof Error ? fout.message : String(fout);
    throw new Error(tekst.startsWith('GitHub cannot be read') ? tekst : `GitHub cannot be read: ${endpoint}`, {
      cause: fout,
    });
  }
}

/** @param {Api} api @param {string} endpoint */
function jobsVan(api, endpoint) {
  return metEndpoint(endpoint, () => rodeJobs(api.json(endpoint)));
}

/**
 * The real `Api` on an `exec` (default `gh` via execFileSync): every error or unreadable JSON becomes
 * `GitHub is niet leesbaar: <endpoint>`.
 * @param {(endpoint: string) => string} exec @returns {Api}
 */
export function maakApi(exec) {
  const tekst = (/** @type {string} */ endpoint) => metEndpoint(endpoint, () => exec(endpoint));
  return {
    tekst,
    json: (endpoint) => {
      const ruw = tekst(endpoint);
      return metEndpoint(endpoint, () => JSON.parse(ruw));
    },
  };
}

/** @param {string} endpoint @returns {string} */
function ghExec(endpoint) {
  if (endpoint.endsWith('/logs')) {
    const log = /^repos\/([\w-]+\/[\w.-]+)\/actions\/jobs\/([1-9]\d*)\/logs$/.exec(endpoint);
    if (!log?.[1]) throw new Error('Invalid job log endpoint');
    return jobLog(log[1], Number(log[2]));
  }
  return execFileSync('gh', ghArgs(endpoint), {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: ZONDER_BIN,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function main() {
  const root = process.cwd();
  const nummer = argumenten(process.argv.slice(2));
  const base = gitText(root, ['rev-parse', 'refs/remotes/origin/main'])?.trim();
  const authority = base === undefined ? null : readAuthority({ root, base });
  if (authority === null) throw new Error('No readable trusted base');
  console.log(leesPr(maakApi(ghExec), { repository: authority.repository, nummer }));
}

if (import.meta.main)
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
