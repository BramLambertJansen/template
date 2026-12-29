// Backlog in dependency updates (spec dependency-achterstand): a weekly check on `main` that turns red when a
// Renovate PR stays open too long, or Renovate cannot open an update as a PR, or reports an error. Reads only (`GET`) via
// the GitHub API; workflow `.github/workflows/dependency-achterstand.yml`. Only `node:` and relative imports, no install.
// An update PR with a red check run on its head counts too, whatever its age (AC-9).
// Exit codes: 0 green, 1 findings, 2 error (never green without data that was read, AC-7).
import { fieldOf } from './veld.mjs';

const DAY = 86_400_000;
const PER_PAGE = 100;
const MAX_PAGES = 10;
const RENOVATE = 'renovate[bot]';
/** Dashboard headings that list an update which is not (yet) a PR or failed (AC-5), in lower case. */
const DASHBOARD_HEADINGS = ['errored', 'rate-limited', 'pending approval', 'repository problems'];
/** Conclusions of a check run that count as red CI (AC-9); passed, skipped, neutral or running do not. */
const RED = ['failure', 'timed_out', 'cancelled', 'action_required'];

/** @typedef {{ number: number, title: string, branch: string, sha: string, repo: string, created: string, labels: string[] }} Pr */
/** @typedef {{ name: string, conclusion: string }} CheckRun */
/** @typedef {{ number: number, title: string, author: string, body: string }} Issue */
/** @typedef {{ code: 0 | 1 | 2, text: string }} Result */

export class ApiError extends Error {}

/** @param {unknown} pr @returns {Pr} */
export function readPr(pr) {
  const head = fieldOf(pr, 'head');
  return {
    number: Number(fieldOf(pr, 'number')),
    title: String(fieldOf(pr, 'title') ?? ''),
    branch: String(fieldOf(head, 'ref') ?? ''),
    sha: String(fieldOf(head, 'sha') ?? ''),
    repo: String(fieldOf(fieldOf(head, 'repo'), 'full_name') ?? ''),
    created: String(fieldOf(pr, 'created_at') ?? ''),
    labels: labelNames(fieldOf(pr, 'labels')),
  };
}

/** @param {unknown} issue @returns {Issue} */
export function readIssue(issue) {
  return {
    number: Number(fieldOf(issue, 'number')),
    title: String(fieldOf(issue, 'title') ?? ''),
    author: String(fieldOf(fieldOf(issue, 'user'), 'login') ?? ''),
    body: String(fieldOf(issue, 'body') ?? ''),
  };
}

/** @param {unknown} run @returns {CheckRun} */
export function readCheckRun(run) {
  return { name: String(fieldOf(run, 'name') ?? ''), conclusion: String(fieldOf(run, 'conclusion') ?? '') };
}

/** The alphabetically first red check (AC-9), or `undefined`. @param {CheckRun[]} runs */
export function redCheck(runs) {
  return runs
    .filter((run) => RED.includes(run.conclusion))
    .map((run) => run.name)
    .toSorted()[0];
}

/** @param {unknown} labels @returns {string[]} */
function labelNames(labels) {
  return Array.isArray(labels) ? labels.map((label) => String(fieldOf(label, 'name') ?? '')) : [];
}

/** Limit in days per kind; security goes before major (AC-2). @param {string[]} labels */
export function limit(labels) {
  if (labels.includes('security')) return { kind: 'security', days: 7 };
  if (labels.includes('major')) return { kind: 'major', days: 60 };
  return { kind: 'non-major', days: 14 };
}

/** Whole days since `aangemaakt`, UTC. @param {string} created @param {number} now */
export function age(created, now) {
  return Math.floor((now - Date.parse(created)) / DAY);
}

/** Open Renovate PRs from this repo itself, no fork (AC-6). @param {Pr[]} prs @param {string} repo */
export function updatePrs(prs, repo) {
  return prs.filter((pr) => pr.branch.startsWith('renovate/') && pr.repo.toLowerCase() === repo.toLowerCase());
}

/**
 * The reported headings of the Dependency Dashboard with the number of list lines under each (`- [ ] …`, `- WARN: …`; AC-5).
 * @param {string} body @returns {{ heading: string, lines: number }[]}
 */
export function dashboardHeadings(body) {
  /** @type {{ heading: string, lines: number }[]} */
  const headings = [];
  /** @type {{ heading: string, lines: number } | null} */
  let current = null;
  for (const line of body.split(/\r?\n/)) {
    const heading = /^## +(.+?)\s*$/.exec(line)?.[1];
    if (heading !== undefined) {
      current = DASHBOARD_HEADINGS.includes(heading.toLowerCase()) ? { heading, lines: 0 } : null;
      if (current !== null) headings.push(current);
    } else if (current !== null && /^\s*- /.test(line)) current.lines++;
  }
  return headings;
}

/** Findings from the Renovate issues (AC-4, AC-5). @param {Issue[]} issues @returns {string[]} */
function issueFindings(issues) {
  return issues
    .filter((issue) => issue.author === RENOVATE)
    .flatMap((issue) => {
      if (issue.title.startsWith('Action Required'))
        return [`Renovate meldt een fout: ${issue.title} (#${String(issue.number)})`];
      if (issue.title !== 'Dependency Dashboard') return [];
      return dashboardHeadings(issue.body).map(
        ({ heading, lines }) =>
          `Dependency Dashboard (#${String(issue.number)}): section ${heading} (${String(lines)} line(s))`,
      );
    });
}

/**
 * The findings of one update PR: an age over the limit, and besides that red CI on the head (AC-9).
 * @param {Pr} pr @param {CheckRun[]} runs @param {number} now @returns {string[]}
 */
function prFindings(pr, runs, now) {
  const { kind, days } = limit(pr.labels);
  const old = age(pr.created, now);
  const red = redCheck(runs);
  return [
    ...(old > days
      ? [`#${String(pr.number)} ${pr.title}: ${String(old)} days open, limit ${String(days)} (${kind})`]
      : []),
    ...(red === undefined ? [] : [`#${String(pr.number)} ${pr.title}: CI rood (${red})`]),
  ];
}

/**
 * The assessment (pure): findings and the number of update PRs. `checks` gives the check runs on the head per PR number.
 * @param {{ prs: Pr[], issues: Issue[], repo: string, now: number, checks?: Record<number, CheckRun[]> }} input
 */
export function judge({ prs, issues, repo, now, checks = {} }) {
  const updates = updatePrs(prs, repo);
  const findings = updates.flatMap((pr) => prFindings(pr, checks[pr.number] ?? [], now));
  return { findings: [...findings, ...issueFindings(issues)], count: updates.length };
}

/** @param {{ findings: string[], count: number }} verdict @returns {Result} */
export function report({ findings, count }) {
  if (findings.length === 0)
    return { code: 0, text: `No backlog: ${String(count)} open update PR(s), all within the limit.` };
  const slot = `Backlog in dependency updates: ${String(findings.length)} finding(s). Merge, repair or close the PR with a reason.`;
  return { code: 1, text: [...findings, slot].join('\n') };
}

/**
 * All elements of a list endpoint, in pages of 100, at most 10 pages (AC-7). With `lijstVeld` the list is in that field
 * of the response (`check_runs`, AC-9).
 * @param {string} path @param {{ token: string, fetch: typeof globalThis.fetch }} source @param {string} [listField]
 * @returns {Promise<unknown[]>}
 */
export async function fetchAll(path, source, listField) {
  /** @type {unknown[]} */
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const part = await fetchPage(
      `${path}${path.includes('?') ? '&' : '?'}per_page=${String(PER_PAGE)}&page=${String(page)}`,
      source,
      listField,
    );
    all.push(...part);
    if (part.length < PER_PAGE) return all;
  }
  throw new ApiError(`GitHub-API: ${path}: more than ${String(MAX_PAGES)} pages`);
}

/**
 * @param {string} path @param {{ token: string, fetch: typeof globalThis.fetch }} source @param {string} [listField]
 * @returns {Promise<unknown[]>}
 */
async function fetchPage(path, { token, fetch }, listField) {
  /** @type {Response} */
  let answer;
  /** @type {unknown} */
  let data;
  try {
    answer = await fetch(`https://api.github.com/${path}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
    });
    if (!answer.ok) throw new ApiError(`GitHub-API: ${path}: HTTP ${String(answer.status)}`);
    data = await answer.json();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(`GitHub-API: ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const list = listField === undefined ? data : fieldOf(data, listField);
  if (!Array.isArray(list)) throw new ApiError(`GitHub-API: ${path}: response is not a list`);
  return list;
}

/**
 * The whole check: read the env, fetch, assess. An error becomes exit code 2 (AC-7).
 * @param {{ env: Record<string, string | undefined>, fetch: typeof globalThis.fetch, now: number }} env
 * @returns {Promise<Result>}
 */
export async function runCheck({ env, fetch, now }) {
  for (const name of ['GITHUB_TOKEN', 'GITHUB_REPOSITORY'])
    if ((env[name] ?? '') === '') return { code: 2, text: `${name} is missing` };
  const token = env['GITHUB_TOKEN'] ?? '';
  const repo = env['GITHUB_REPOSITORY'] ?? '';
  try {
    const prs = (await fetchAll(`repos/${repo}/pulls?state=open`, { token, fetch })).map(readPr);
    const issues = (await fetchAll(`repos/${repo}/issues?state=open`, { token, fetch }))
      .filter((issue) => fieldOf(issue, 'pull_request') === undefined)
      .map(readIssue);
    /** @type {Record<number, CheckRun[]>} */
    const checks = {};
    for (const pr of updatePrs(prs, repo))
      checks[pr.number] = (
        await fetchAll(`repos/${repo}/commits/${pr.sha}/check-runs`, { token, fetch }, 'check_runs')
      ).map(readCheckRun);
    return report(judge({ prs, issues, repo, now, checks }));
  } catch (error) {
    // Every error is exit code 2, an unexpected one too: never green and never mistaken for findings (AC-7).
    return { code: 2, text: error instanceof Error ? error.message : String(error) };
  }
}

async function main() {
  const result = await runCheck({ env: process.env, fetch: globalThis.fetch, now: Date.now() });
  if (result.code === 0) console.log(result.text);
  else console.error(result.text);
  process.exitCode = result.code;
}

if (import.meta.main) await main();
