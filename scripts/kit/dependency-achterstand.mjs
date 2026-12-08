// Backlog in dependency updates (spec dependency-achterstand): a weekly check on `main` that turns red when a
// Renovate PR stays open too long, or Renovate cannot open an update as a PR, or reports an error. Reads only (`GET`) via
// the GitHub API; workflow `.github/workflows/dependency-achterstand.yml`. Only `node:` and relative imports, no install.
// An update PR with a red check run on its head counts too, whatever its age (AC-9).
// Exit codes: 0 green, 1 findings, 2 error (never green without data that was read, AC-7).
import { veld } from './leerpunt.mjs';

const DAG = 86_400_000;
const PER_PAGINA = 100;
const MAX_PAGINAS = 10;
const RENOVATE = 'renovate[bot]';
/** Dashboard headings that list an update which is not (yet) a PR or failed (AC-5), in lower case. */
const DASHBOARD_KOPPEN = ['errored', 'rate-limited', 'pending approval', 'repository problems'];
/** Conclusions of a check run that count as red CI (AC-9); passed, skipped, neutral or running do not. */
const ROOD = ['failure', 'timed_out', 'cancelled', 'action_required'];

/** @typedef {{ nummer: number, titel: string, branch: string, sha: string, repo: string, aangemaakt: string, labels: string[] }} Pr */
/** @typedef {{ naam: string, conclusie: string }} CheckRun */
/** @typedef {{ nummer: number, titel: string, auteur: string, body: string }} Issue */
/** @typedef {{ code: 0 | 1 | 2, tekst: string }} Uitslag */

export class ApiFout extends Error {}

/** @param {unknown} pr @returns {Pr} */
export function leesPr(pr) {
  const head = veld(pr, 'head');
  return {
    nummer: Number(veld(pr, 'number')),
    titel: String(veld(pr, 'title') ?? ''),
    branch: String(veld(head, 'ref') ?? ''),
    sha: String(veld(head, 'sha') ?? ''),
    repo: String(veld(veld(head, 'repo'), 'full_name') ?? ''),
    aangemaakt: String(veld(pr, 'created_at') ?? ''),
    labels: labelNamen(veld(pr, 'labels')),
  };
}

/** @param {unknown} issue @returns {Issue} */
export function leesIssue(issue) {
  return {
    nummer: Number(veld(issue, 'number')),
    titel: String(veld(issue, 'title') ?? ''),
    auteur: String(veld(veld(issue, 'user'), 'login') ?? ''),
    body: String(veld(issue, 'body') ?? ''),
  };
}

/** @param {unknown} run @returns {CheckRun} */
export function leesCheckRun(run) {
  return { naam: String(veld(run, 'name') ?? ''), conclusie: String(veld(run, 'conclusion') ?? '') };
}

/** The alphabetically first red check (AC-9), or `undefined`. @param {CheckRun[]} runs */
export function rodeCheck(runs) {
  return runs
    .filter((run) => ROOD.includes(run.conclusie))
    .map((run) => run.naam)
    .toSorted()[0];
}

/** @param {unknown} labels @returns {string[]} */
function labelNamen(labels) {
  return Array.isArray(labels) ? labels.map((label) => String(veld(label, 'name') ?? '')) : [];
}

/** Limit in days per kind; security goes before major (AC-2). @param {string[]} labels */
export function grens(labels) {
  if (labels.includes('security')) return { soort: 'beveiliging', dagen: 7 };
  if (labels.includes('major')) return { soort: 'major', dagen: 60 };
  return { soort: 'niet-major', dagen: 14 };
}

/** Whole days since `aangemaakt`, UTC. @param {string} aangemaakt @param {number} nu */
export function leeftijd(aangemaakt, nu) {
  return Math.floor((nu - Date.parse(aangemaakt)) / DAG);
}

/** Open Renovate PRs from this repo itself, no fork (AC-6). @param {Pr[]} prs @param {string} repo */
export function updatePrs(prs, repo) {
  return prs.filter((pr) => pr.branch.startsWith('renovate/') && pr.repo.toLowerCase() === repo.toLowerCase());
}

/**
 * The reported headings of the Dependency Dashboard with the number of list lines under each (`- [ ] …`, `- WARN: …`; AC-5).
 * @param {string} body @returns {{ kop: string, regels: number }[]}
 */
export function dashboardKoppen(body) {
  /** @type {{ kop: string, regels: number }[]} */
  const koppen = [];
  /** @type {{ kop: string, regels: number } | null} */
  let huidig = null;
  for (const regel of body.split(/\r?\n/)) {
    const kop = /^## +(.+?)\s*$/.exec(regel)?.[1];
    if (kop !== undefined) {
      huidig = DASHBOARD_KOPPEN.includes(kop.toLowerCase()) ? { kop, regels: 0 } : null;
      if (huidig !== null) koppen.push(huidig);
    } else if (huidig !== null && /^\s*- /.test(regel)) huidig.regels++;
  }
  return koppen;
}

/** Findings from the Renovate issues (AC-4, AC-5). @param {Issue[]} issues @returns {string[]} */
function issueBevindingen(issues) {
  return issues
    .filter((issue) => issue.auteur === RENOVATE)
    .flatMap((issue) => {
      if (issue.titel.startsWith('Action Required'))
        return [`Renovate meldt een fout: ${issue.titel} (#${String(issue.nummer)})`];
      if (issue.titel !== 'Dependency Dashboard') return [];
      return dashboardKoppen(issue.body).map(
        ({ kop, regels }) =>
          `Dependency Dashboard (#${String(issue.nummer)}): sectie ${kop} (${String(regels)} regel(s))`,
      );
    });
}

/**
 * The findings of one update PR: an age over the limit, and besides that red CI on the head (AC-9).
 * @param {Pr} pr @param {CheckRun[]} runs @param {number} nu @returns {string[]}
 */
function prBevindingen(pr, runs, nu) {
  const { soort, dagen } = grens(pr.labels);
  const oud = leeftijd(pr.aangemaakt, nu);
  const rood = rodeCheck(runs);
  return [
    ...(oud > dagen
      ? [`#${String(pr.nummer)} ${pr.titel}: ${String(oud)} dagen open, grens ${String(dagen)} (${soort})`]
      : []),
    ...(rood === undefined ? [] : [`#${String(pr.nummer)} ${pr.titel}: CI rood (${rood})`]),
  ];
}

/**
 * The assessment (pure): findings and the number of update PRs. `checks` gives the check runs on the head per PR number.
 * @param {{ prs: Pr[], issues: Issue[], repo: string, nu: number, checks?: Record<number, CheckRun[]> }} invoer
 */
export function beoordeel({ prs, issues, repo, nu, checks = {} }) {
  const updates = updatePrs(prs, repo);
  const bevindingen = updates.flatMap((pr) => prBevindingen(pr, checks[pr.nummer] ?? [], nu));
  return { bevindingen: [...bevindingen, ...issueBevindingen(issues)], aantal: updates.length };
}

/** @param {{ bevindingen: string[], aantal: number }} oordeel @returns {Uitslag} */
export function rapport({ bevindingen, aantal }) {
  if (bevindingen.length === 0)
    return { code: 0, tekst: `Geen achterstand: ${String(aantal)} open update-PR(’s), alle binnen de grens.` };
  const slot = `Achterstand in dependency-updates: ${String(bevindingen.length)} bevinding(en). Merge, repareer of sluit de PR met een reden.`;
  return { code: 1, tekst: [...bevindingen, slot].join('\n') };
}

/**
 * All elements of a list endpoint, in pages of 100, at most 10 pages (AC-7). With `lijstVeld` the list is in that field
 * of the response (`check_runs`, AC-9).
 * @param {string} pad @param {{ token: string, fetch: typeof globalThis.fetch }} bron @param {string} [lijstVeld]
 * @returns {Promise<unknown[]>}
 */
export async function haalAlles(pad, bron, lijstVeld) {
  /** @type {unknown[]} */
  const alle = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const deel = await haalPagina(
      `${pad}${pad.includes('?') ? '&' : '?'}per_page=${String(PER_PAGINA)}&page=${String(pagina)}`,
      bron,
      lijstVeld,
    );
    alle.push(...deel);
    if (deel.length < PER_PAGINA) return alle;
  }
  throw new ApiFout(`GitHub-API: ${pad}: meer dan ${String(MAX_PAGINAS)} pagina's`);
}

/**
 * @param {string} pad @param {{ token: string, fetch: typeof globalThis.fetch }} bron @param {string} [lijstVeld]
 * @returns {Promise<unknown[]>}
 */
async function haalPagina(pad, { token, fetch }, lijstVeld) {
  /** @type {Response} */
  let antwoord;
  /** @type {unknown} */
  let data;
  try {
    antwoord = await fetch(`https://api.github.com/${pad}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
    });
    if (!antwoord.ok) throw new ApiFout(`GitHub-API: ${pad}: HTTP ${String(antwoord.status)}`);
    data = await antwoord.json();
  } catch (fout) {
    if (fout instanceof ApiFout) throw fout;
    throw new ApiFout(`GitHub-API: ${pad}: ${fout instanceof Error ? fout.message : String(fout)}`);
  }
  const lijst = lijstVeld === undefined ? data : veld(data, lijstVeld);
  if (!Array.isArray(lijst)) throw new ApiFout(`GitHub-API: ${pad}: antwoord is geen lijst`);
  return lijst;
}

/**
 * The whole check: read the env, fetch, assess. An error becomes exit code 2 (AC-7).
 * @param {{ env: Record<string, string | undefined>, fetch: typeof globalThis.fetch, nu: number }} omgeving
 * @returns {Promise<Uitslag>}
 */
export async function draai({ env, fetch, nu }) {
  for (const naam of ['GITHUB_TOKEN', 'GITHUB_REPOSITORY'])
    if ((env[naam] ?? '') === '') return { code: 2, tekst: `${naam} ontbreekt` };
  const token = env['GITHUB_TOKEN'] ?? '';
  const repo = env['GITHUB_REPOSITORY'] ?? '';
  try {
    const prs = (await haalAlles(`repos/${repo}/pulls?state=open`, { token, fetch })).map(leesPr);
    const issues = (await haalAlles(`repos/${repo}/issues?state=open`, { token, fetch }))
      .filter((issue) => veld(issue, 'pull_request') === undefined)
      .map(leesIssue);
    /** @type {Record<number, CheckRun[]>} */
    const checks = {};
    for (const pr of updatePrs(prs, repo))
      checks[pr.nummer] = (
        await haalAlles(`repos/${repo}/commits/${pr.sha}/check-runs`, { token, fetch }, 'check_runs')
      ).map(leesCheckRun);
    return rapport(beoordeel({ prs, issues, repo, nu, checks }));
  } catch (fout) {
    // Every error is exit code 2, an unexpected one too: never green and never mistaken for findings (AC-7).
    return { code: 2, tekst: fout instanceof Error ? fout.message : String(fout) };
  }
}

async function main() {
  const uitslag = await draai({ env: process.env, fetch: globalThis.fetch, nu: Date.now() });
  if (uitslag.code === 0) console.log(uitslag.tekst);
  else console.error(uitslag.tekst);
  process.exitCode = uitslag.code;
}

if (import.meta.main) await main();
