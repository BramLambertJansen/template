// Spec ci-log (ADR 0102): per red CI job of a PR its cause (ci-cause.mjs), else the lines around each `##[error]`,
// with the error markers of failing tests in front (spec ci-bewijs). Only reads; writes nothing to
// GitHub or the disk. Runs outside the sandbox under the anchor check of the role gate (only exactly `pnpm pr:log <nummer>`).
// Imports only from `node:`, `scripts/` and `rails/`: those are covered by the anchor check (MERGE_FILES).
import { execFileSync } from 'node:child_process';
import { readAuthority, gitText } from '../../rails/hooks/lib/authority-context.mjs';
import { jobLines } from './ci-cause.mjs';
import { jobLog, logLines, parsePullRequest, WITHOUT_BIN } from './github-evidence.mjs';
import { fieldOf } from './field.mjs';

const BEFORE = 15;
const MAX = 120;
const TAIL = 30;
const RED = new Set(['failure', 'timed_out']);
// Spec ci-bewijs point 3: a line that names a failing test (vitest FAIL/×, Playwright ✘ or `1) [chromium] › `, TAP).
const MARKING = /^\s*(?:FAIL\s|×\s|✘\s|not ok \d|\d+\) \[[^\]]+\] › )/;
// ANSI colour codes (`/\x1b\[[0-9;]*m/g`), stripped only for matching; the escape as a character, not as a control regex.
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const MAX_MARKINGS = 20;

/** @typedef {{ id: number, name: string, conclusion: string }} Job */
/** @typedef {{ id: number, name: string }} Run */
/** @typedef {{ run: string, job: string, conclusion: string, lines: string[] }} RedJob */
/** @typedef {{ json: (endpoint: string) => unknown, text: (endpoint: string) => string }} Api */

/** The PR number, or an error with the usage line. @param {readonly string[]} args */
export function parseLogArgs(args) {
  const [number] = args;
  if (args.length !== 1 || !/^[1-9]\d*$/.test(number ?? '')) throw new Error('Usage: pnpm pr:log <nummer>');
  return Number(number);
}

/** The arguments for `gh`: only `api` and the endpoint, never a writing option. @param {string} endpoint */
export function ghArgs(endpoint) {
  return ['api', endpoint];
}

/** The red jobs (failure, timed_out) from a jobs response. @param {unknown} answer @returns {Job[]} */
export function redJobs(answer) {
  const jobs = fieldOf(answer, 'jobs');
  if (!Array.isArray(jobs)) throw new Error('GitHub jobs cannot be read');
  return jobs.flatMap((job) => {
    const [id, name, conclusion] = [fieldOf(job, 'id'), fieldOf(job, 'name'), fieldOf(job, 'conclusion')];
    return typeof id === 'number' && typeof name === 'string' && typeof conclusion === 'string' && RED.has(conclusion)
      ? [{ id, name, conclusion }]
      : [];
  });
}

/**
 * The runs to look into (red, or still running: such a run can already have a red job) and the count still running.
 * @param {unknown} answer @returns {{ runs: Run[], running: number }}
 */
export function redRuns(answer) {
  const list = fieldOf(answer, 'workflow_runs');
  if (!Array.isArray(list)) throw new Error('GitHub runs cannot be read');
  const running = list.filter((run) => fieldOf(run, 'status') !== 'completed');
  const runs = list.flatMap((run) => {
    const [id, name] = [fieldOf(run, 'id'), fieldOf(run, 'name')];
    const look = RED.has(String(fieldOf(run, 'conclusion'))) || fieldOf(run, 'status') !== 'completed';
    return look && typeof id === 'number' && typeof name === 'string' ? [{ id, name }] : [];
  });
  return { runs, running: running.length };
}

/** Windows around each error, joined when they overlap or touch. @param {number[]} errors @returns {[number, number][]} */
function windows(errors) {
  /** @type {[number, number][]} */
  const out = [];
  for (const error of errors) {
    const last = out.at(-1);
    const begin = Math.max(0, error - BEFORE);
    if (last !== undefined && begin <= last[1] + 1) last[1] = error;
    else out.push([begin, error]);
  }
  return out;
}

/**
 * The error markers (vitest, Playwright, TAP) outside the shown ranges, in log order, at most 20 (spec ci-bewijs
 * point 3). ANSI codes are ignored for matching only; the line itself keeps them.
 * @param {readonly string[]} lines @param {readonly [number, number][]} ranges
 */
function markings(lines, ranges) {
  return lines
    .filter((line, index) => {
      if (ranges.some(([begin, end]) => index >= begin && index <= end)) return false;
      return MARKING.test(line.replace(ANSI, ''));
    })
    .slice(0, MAX_MARKINGS);
}

/**
 * The excerpt of a log: normalised by `logLines` (BOM, `\r` and timestamps gone), per `##[error]` the 15 lines before it, blocks separated by `…`;
 * without an error the last 30 lines. Error markers outside those lines (at most 20) come in front, followed by `…`
 * (spec ci-bewijs/AC-5, AC-6). The whole is at most 120 lines plus a count line.
 * @param {string} log @returns {string[]}
 */
export function errorExcerpt(log) {
  const lines = logLines(log);
  const errors = lines.flatMap((line, index) => (line.includes('##[error]') ? [index] : []));
  /** @type {[number, number][]} */
  const ranges = errors.length === 0 ? [[Math.max(0, lines.length - TAIL), lines.length - 1]] : windows(errors);
  const excerpt = ranges.flatMap(([begin, end], index) => [
    ...(index === 0 ? [] : ['…']),
    ...lines.slice(begin, end + 1),
  ]);
  const before = markings(lines, ranges);
  const complete = before.length === 0 ? excerpt : [...before, '…', ...excerpt];
  return complete.length <= MAX
    ? complete
    : [...complete.slice(0, MAX), `… (${String(complete.length - MAX)} lines left out)`];
}

/** The output. @param {{ number: number, sha: string, jobs: RedJob[], running: number }} result */
export function report({ number, sha, jobs, running }) {
  const lines = [`PR #${String(number)} · ${sha}`];
  if (jobs.length === 0) lines.push(`No red jobs on ${sha}.`);
  for (const job of jobs) lines.push('', `## ${job.run} / ${job.job} (${job.conclusion})`, ...job.lines);
  if (running > 0) lines.push(`Still running: ${String(running)} run(s)`);
  return lines.join('\n');
}

/**
 * Reads the PR, its runs, the red jobs and their log via `api`, and returns the report.
 * @param {Api} api @param {{ repository: string, number: number }} target
 */
export function readPr(api, { repository, number }) {
  const base = `repos/${repository}`;
  const sha = parsePullRequest(api.json(`${base}/pulls/${String(number)}`)).headSha;
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`GitHub cannot be read: ${base}/pulls/${String(number)}`);
  const runsEndpoint = `${base}/actions/runs?head_sha=${sha}&per_page=100`;
  const { runs, running } = withEndpoint(runsEndpoint, () => redRuns(api.json(runsEndpoint)));
  /** @type {RedJob[]} */
  const jobs = runs.flatMap((run) =>
    jobsOf(api, `${base}/actions/runs/${String(run.id)}/jobs?per_page=100`).map((job) => ({
      run: run.name,
      job: job.name,
      conclusion: job.conclusion,
      lines: jobLines(api.text(`${base}/actions/jobs/${String(job.id)}/logs`), errorExcerpt),
    })),
  );
  return report({ number, sha, jobs, running });
}

/**
 * A response with a wrong shape gives the same notice as an unreadable response, with the endpoint (spec point 9).
 * @template T @param {string} endpoint @param {() => T} read @returns {T}
 */
function withEndpoint(endpoint, read) {
  try {
    return read();
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    throw new Error(text.startsWith('GitHub cannot be read') ? text : `GitHub cannot be read: ${endpoint}`, {
      cause: error,
    });
  }
}

/** @param {Api} api @param {string} endpoint */
function jobsOf(api, endpoint) {
  return withEndpoint(endpoint, () => redJobs(api.json(endpoint)));
}

/**
 * The real `Api` on an `exec` (default `gh` via execFileSync): every error or unreadable JSON becomes
 * `GitHub is niet leesbaar: <endpoint>`.
 * @param {(endpoint: string) => string} exec @returns {Api}
 */
export function makeApi(exec) {
  const text = (/** @type {string} */ endpoint) => withEndpoint(endpoint, () => exec(endpoint));
  return {
    text,
    json: (endpoint) => {
      const raw = text(endpoint);
      return withEndpoint(endpoint, () => JSON.parse(raw));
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
    env: WITHOUT_BIN,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function main() {
  const root = process.cwd();
  const number = parseLogArgs(process.argv.slice(2));
  const base = gitText(root, ['rev-parse', 'refs/remotes/origin/main'])?.trim();
  const authority = base === undefined ? null : readAuthority({ root, base });
  if (authority === null) throw new Error('No readable trusted base');
  console.log(readPr(makeApi(ghExec), { repository: authority.repository, number }));
}

if (import.meta.main)
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
