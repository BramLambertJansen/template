// Issue check for lessons (ADR 0078 point 3, spec leerlus-bewijs AC-5, AC-6, AC-13, AC-20 and AC-22). Runs in the
// workflow `leerpunt` on `issues` and `issue_comment`, from the default branch, with only `issues: write` and
// `pull-requests: read`. Sets or removes the labels `leerpunt-onvolledig` and `leerpunt-zonder-bewijs` with one comment
// per kind; closes, reopens or edits nothing.
// Only in the template repo (`onderhoud.repository` in .claude/gates.json). Only `node:` and relative imports.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pairAlternation } from '../../rails/hooks/lib/bilingual.mjs';
import { nederlandseGates } from '../../rails/hooks/lib/padtabel.mjs';
import {
  COMMENT_ZONDER_BEWIJS,
  commentOnvolledig,
  eigenaarIds,
  graphqlData,
  leesSjabloon,
  lijst,
  sluitOordeel,
  toetsBody,
  vanEigenaar,
  veld,
} from './leerpunt.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
export const LABEL_ONVOLLEDIG = 'leerpunt-onvolledig';
export const LABEL_ZONDER_BEWIJS = 'leerpunt-zonder-bewijs';
const BOT = 'github-actions[bot]';
const MERK = { onvolledig: '<!-- leerpunt-check:onvolledig -->', bewijs: '<!-- leerpunt-check:zonder-bewijs -->' };

/** @typedef {{ naam: string, actie: string, nummer: number, open: boolean, body: string, labels: string[], reden: string }} Gebeurtenis */
/** @typedef {{ label: string, aan: boolean, comment: string | null, merk: string }} Stap */

/** @param {unknown} event @param {string} naam @returns {Gebeurtenis} */
export function leesGebeurtenis(event, naam) {
  const issue = veld(event, 'issue');
  return {
    naam,
    actie: String(veld(event, 'action') ?? ''),
    nummer: Number(veld(issue, 'number')),
    open: veld(issue, 'state') === 'open',
    body: String(veld(issue, 'body') ?? ''),
    labels: lijst(veld(issue, 'labels')).map((label) => String(veld(label, 'name'))),
    // The close reason (`completed`, `not_planned`, `duplicate`), also for `issue_comment` (spec leerlus-bewijs AC-13).
    reden: String(veld(issue, 'state_reason') ?? ''),
  };
}

/**
 * What the check must verify for this event (AC-5, AC-6): the template on open, edit, label and reopen; the close
 * evidence on close, on labelling a closed issue and on a new comment on it; on reopen also remove the evidence label.
 * @param {Gebeurtenis} g @returns {{ sjabloon: boolean, sluiten: boolean, heropend: boolean }}
 */
export function teToetsen(g) {
  if (!g.labels.includes('leerpunt')) return { sjabloon: false, sluiten: false, heropend: false };
  const sjabloon = g.naam === 'issues' && ['opened', 'edited', 'labeled', 'reopened'].includes(g.actie);
  const sluiten =
    (g.naam === 'issues' && (g.actie === 'closed' || (g.actie === 'labeled' && !g.open))) ||
    (g.naam === 'issue_comment' && !g.open);
  return { sjabloon, sluiten, heropend: g.naam === 'issues' && g.actie === 'reopened' };
}

/**
 * The label steps for the checks (pure): per kind the label on or off, with the comment when the label goes on.
 * `velden` (the template) gives the comment a hint per choice field with an unknown value (lesson #759).
 * @param {{ fouten: string[] | null, oordeel: string | null, heropend: boolean, velden?: import('./leerpunt.mjs').Veld[] }} uitslag
 * @returns {Stap[]}
 */
export function stappen({ fouten, oordeel, heropend, velden = [] }) {
  /** @type {Stap[]} */
  const uit = [];
  if (fouten !== null) {
    const aan = fouten.length > 0;
    uit.push({
      label: LABEL_ONVOLLEDIG,
      aan,
      comment: aan ? commentOnvolledig(fouten, velden) : null,
      merk: MERK.onvolledig,
    });
  }
  if (heropend) uit.push({ label: LABEL_ZONDER_BEWIJS, aan: false, comment: null, merk: MERK.bewijs });
  else if (oordeel !== null) {
    const aan = oordeel === 'zonder-bewijs';
    uit.push({ label: LABEL_ZONDER_BEWIJS, aan, comment: aan ? COMMENT_ZONDER_BEWIJS : null, merk: MERK.bewijs });
  }
  return uit;
}

// Spec leerlus-bewijs AC-13 (ADR 0101 point 2): a comment that starts with `duplicaat van #<nr>` (or `duplicate of #<nr>`).
const DUPLICAAT = new RegExp(String.raw`^\s*${pairAlternation('ownerComment', 'duplicaat van')} #(\d+)\b`, 'i');

/**
 * Is the REST body of `repos/<repo>/issues/<nr>` a lesson: an issue (no `pull_request`) with the label `leerpunt`?
 * `null` (a 404, or a 410 for a deleted issue) does not exist.
 * @param {unknown} doel
 */
export function isLeerpuntDoel(doel) {
  if (doel === null || doel === undefined) return false;
  const pr = veld(doel, 'pull_request');
  if (pr !== undefined && pr !== null) return false;
  return lijst(veld(doel, 'labels')).some((label) => veld(label, 'name') === 'leerpunt');
}

/**
 * The target numbers of valid duplicate comments, in order and without repeats: from an owner account in `accounts`
 * (AC-22) and not the issue itself.
 * @param {number} nummer
 * @param {import('./leerpunt.mjs').Comment[]} comments
 * @param {unknown} accounts `leerpunt.accounts` from .claude/gates.json, not validated
 */
export function duplicaatDoelen(nummer, comments, accounts) {
  const ids = eigenaarIds(accounts);
  const doelen = comments
    .filter((c) => vanEigenaar(ids, c))
    .map(({ body }) => Number(DUPLICAAT.exec(body)?.[1] ?? Number.NaN))
    .filter((doel) => Number.isInteger(doel) && doel !== nummer);
  return [...new Set(doelen)];
}

/**
 * The close verdict with duplicate (AC-13): evidence and outdated go first (`sluitOordeel`, AC-6); after that a close
 * with reason `duplicate` and a valid duplicate comment to another lesson counts. `haalDoel` gives the REST body of the
 * target, or `null` on a 404 or 410.
 * @param {number} nummer
 * @param {{ prs: { merged: boolean, body: string }[], comments: import('./leerpunt.mjs').Comment[], reden: string, accounts?: unknown }} bron
 * @param {(doel: number) => Promise<unknown>} haalDoel
 * @returns {Promise<'bewijs' | 'achterhaald' | 'duplicaat' | 'zonder-bewijs'>}
 */
export async function beoordeelSluiting(nummer, bron, haalDoel) {
  const oordeel = sluitOordeel(nummer, bron);
  if (oordeel !== 'zonder-bewijs' || bron.reden !== 'duplicate') return oordeel;
  for (const doel of duplicaatDoelen(nummer, bron.comments, bron.accounts))
    if (isLeerpuntDoel(await haalDoel(doel))) return 'duplicaat';
  return 'zonder-bewijs';
}

// Spec leerlus-bewijs AC-20 (ADR 0109): `opgelost: <lijst>` with PR (`#834`), commit (7 to 40 lower-case hex) or `ADR 0100`.
// The English `resolved:` reads the same list (spec english-conversion-expand AC-22).
const OPGELOST = new RegExp(String.raw`^\s*${pairAlternation('ownerComment', 'opgelost:')}(.*)$`, 'is');
// The closing line a cloud session gets added to every comment: exactly this, after an empty line, at the very end.
const CLOUD_FOOTER = /\r?\n\r?\n---\r?\n_Generated by \[Claude Code\]\(https:\/\/claude\.ai\/code\)_\s*$/;
const VERWIJZINGEN = /** @type {const} */ ([
  ['pr', /^#(\d+)$/],
  ['commit', /^([0-9a-f]{7,40})$/],
  ['adr', /^ADR (\d{4})$/],
]);

/** @typedef {{ soort: 'pr' | 'commit' | 'adr', waarde: string }} Verwijzing */

/** @param {string} element @returns {Verwijzing | null} */
function leesVerwijzing(element) {
  for (const [soort, vorm] of VERWIJZINGEN) {
    const waarde = vorm.exec(element)?.[1];
    if (waarde !== undefined) return { soort, waarde };
  }
  return null;
}

/**
 * The references of an `opgelost:` comment in order (pure), or `null` when the comment does not have exactly that form.
 * @param {string} body @returns {Verwijzing[] | null}
 */
export function leesOpgelost(body) {
  const rest = OPGELOST.exec(body.replace(CLOUD_FOOTER, ''))?.[1];
  if (rest === undefined || rest.trim() === '') return null;
  /** @type {Verwijzing[]} */
  const uit = [];
  for (const element of rest.split(',')) {
    const verwijzing = leesVerwijzing(element.trim());
    if (verwijzing === null) return null;
    uit.push(verwijzing);
  }
  return uit;
}

/**
 * Evidence via a close as resolved (AC-20): reason `completed` and at least one `opgelost:` comment from an owner
 * account in `accounts` (AC-22) whose every PR is merged into the default branch. `haalPr` gives the REST body of the PR,
 * or `null` on 404 or 410.
 * The issue number is in the signature for the same shape as `beoordeelSluiting`; the resolved branch does not use it.
 * @param {number} _nummer
 * @param {{ reden: string, comments: import('./leerpunt.mjs').Comment[], standaardBranch: string, accounts?: unknown }} bron
 * @param {(pr: number) => Promise<unknown>} haalPr
 * @returns {Promise<'opgelost' | 'zonder-bewijs'>}
 */
export async function beoordeelOpgelost(_nummer, bron, haalPr) {
  if (bron.reden !== 'completed') return 'zonder-bewijs';
  const ids = eigenaarIds(bron.accounts);
  for (const comment of bron.comments) {
    const verwijzingen = vanEigenaar(ids, comment) ? leesOpgelost(comment.body) : null;
    if (verwijzingen !== null && (await allePrsGemerged(verwijzingen, bron.standaardBranch, haalPr))) return 'opgelost';
  }
  return 'zonder-bewijs';
}

/**
 * @param {Verwijzing[]} verwijzingen @param {string} branch @param {(pr: number) => Promise<unknown>} haalPr
 */
async function allePrsGemerged(verwijzingen, branch, haalPr) {
  for (const { soort, waarde } of verwijzingen) {
    if (soort !== 'pr') continue;
    const pr = await haalPr(Number(waarde));
    if (veld(pr, 'merged') !== true || veld(veld(pr, 'base'), 'ref') !== branch) return false;
  }
  return true;
}

/** @param {string} tekst @returns {string | null} */
export function onderhoudRepo(tekst) {
  const repo = veld(veld(nederlandseGates(JSON.parse(tekst)), 'onderhoud'), 'repository');
  return typeof repo === 'string' ? repo : null;
}

/** `leerpunt.accounts` from the text of .claude/gates.json, not validated (AC-22; the pure functions check it). @param {string} tekst */
function leerpuntAccounts(tekst) {
  return veld(veld(nederlandseGates(JSON.parse(tekst)), 'leerpunt'), 'accounts');
}

/** @param {string} naam */
function env(naam) {
  const waarde = process.env[naam];
  if (waarde === undefined || waarde === '') throw new Error(`${naam} ontbreekt`);
  return waarde;
}

/**
 * Does this response count as "does not exist" instead of as an error? For DELETE a 404 (label already gone); with
 * `magOntbreken` a 404 or a 410, which GitHub gives for a deleted issue (a target that does not exist, AC-13). Every other
 * error throws.
 * @param {number} status @param {{ method?: string, magOntbreken?: boolean }} opties
 */
export function teltAlsOntbrekend(status, opties) {
  if (opties.method === 'DELETE') return status === 404;
  return opties.magOntbreken === true && (status === 404 || status === 410);
}

/**
 * REST or GraphQL to GitHub; `null` on 204 and on a missing target (`teltAlsOntbrekend`).
 * @param {string} pad @param {{ method?: string, body?: unknown, magOntbreken?: boolean }} [opties] @returns {Promise<unknown>}
 */
async function api(pad, opties = {}) {
  const antwoord = await globalThis.fetch(`https://api.github.com/${pad}`, {
    method: opties.method ?? 'GET',
    headers: { authorization: `Bearer ${env('GITHUB_TOKEN')}`, accept: 'application/vnd.github+json' },
    ...(opties.body === undefined ? {} : { body: JSON.stringify(opties.body) }),
  });
  const ontbreekt = !antwoord.ok && teltAlsOntbrekend(antwoord.status, opties);
  if (!antwoord.ok && !ontbreekt) throw new Error(`${pad}: HTTP ${String(antwoord.status)}`);
  return antwoord.status === 204 || ontbreekt ? null : antwoord.json();
}

/** All comments of an issue, page by page (at most 3000). @param {string} issue @returns {Promise<unknown[]>} */
async function alleComments(issue) {
  /** @type {unknown[]} */
  const alle = [];
  for (let pagina = 1; pagina <= 30; pagina++) {
    const deel = lijst(await api(`${issue}/comments?per_page=100&page=${String(pagina)}`));
    alle.push(...deel);
    if (deel.length < 100) return alle;
  }
  throw new Error(`${issue}: more than 3000 comments`);
}

const SLUIT_QUERY = `query($owner: String!, $name: String!, $nummer: Int!) {
  repository(owner: $owner, name: $name) { issue(number: $nummer) {
    closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { nodes { merged body } }
  } }
}`;

/** @param {string} repo @param {number} nummer */
async function sluitBron(repo, nummer) {
  const [owner = '', name = ''] = repo.split('/');
  const data = await api('graphql', {
    method: 'POST',
    body: { query: SLUIT_QUERY, variables: { owner, name, nummer } },
  });
  const issue = veld(veld(graphqlData(data, ['repository', 'issue']), 'repository'), 'issue');
  const prs = lijst(veld(veld(issue, 'closedByPullRequestsReferences'), 'nodes')).map((pr) => ({
    merged: veld(pr, 'merged') === true,
    body: String(veld(pr, 'body') ?? ''),
  }));
  const comments = (await alleComments(`repos/${repo}/issues/${String(nummer)}`)).map((c) => ({
    body: String(veld(c, 'body') ?? ''),
    association: String(veld(c, 'author_association') ?? ''),
    // AC-22: the fixed GitHub id decides, not the login or the association.
    id: veld(veld(c, 'user'), 'id'),
  }));
  return { prs, comments };
}

/** The target lookup for `beoordeelSluiting`: REST `repos/<repo>/issues/<nr>`, `null` on 404 or 410. @param {string} repo */
function haalIssue(repo) {
  return (/** @type {number} */ doel) => api(`repos/${repo}/issues/${String(doel)}`, { magOntbreken: true });
}

/** The PR lookup for `beoordeelOpgelost`: REST `repos/<repo>/pulls/<nr>`, `null` on 404 or 410. @param {string} repo */
function haalPr(repo) {
  return (/** @type {number} */ pr) => api(`repos/${repo}/pulls/${String(pr)}`, { magOntbreken: true });
}

/**
 * The verdict on a close: first `beoordeelSluiting` (evidence, outdated, duplicate), then the resolved branch (AC-20).
 * @param {string} repo @param {Gebeurtenis} g @param {unknown} accounts `leerpunt.accounts` from .claude/gates.json (AC-22)
 */
async function sluitOordeelVoor(repo, g, accounts) {
  const bron = { ...(await sluitBron(repo, g.nummer)), reden: g.reden, accounts };
  const oordeel = await beoordeelSluiting(g.nummer, bron, haalIssue(repo));
  if (oordeel !== 'zonder-bewijs' || g.reden !== 'completed') return oordeel;
  const standaardBranch = String(veld(await api(`repos/${repo}`), 'default_branch') ?? '');
  return beoordeelOpgelost(g.nummer, { ...bron, standaardBranch }, haalPr(repo));
}

/** @param {string} repo @param {Gebeurtenis} g @param {Stap} stap */
async function voerUit(repo, g, stap) {
  const issue = `repos/${repo}/issues/${String(g.nummer)}`;
  if (stap.aan && !g.labels.includes(stap.label))
    await api(`${issue}/labels`, { method: 'POST', body: { labels: [stap.label] } });
  // Also when the payload does not show the label: an earlier run may just have set it (DELETE on 404 is fine).
  if (!stap.aan) await api(`${issue}/labels/${encodeURIComponent(stap.label)}`, { method: 'DELETE' });
  if (stap.comment === null) return;
  const tekst = `${stap.merk}\n${stap.comment}`;
  // Only an own comment: someone else can type the marker too (then the bot would overwrite that comment).
  const bestaand = (await alleComments(issue)).find(
    (c) => veld(veld(c, 'user'), 'login') === BOT && String(veld(c, 'body') ?? '').startsWith(stap.merk),
  );
  if (bestaand === undefined) await api(`${issue}/comments`, { method: 'POST', body: { body: tekst } });
  else
    await api(`repos/${repo}/issues/comments/${String(veld(bestaand, 'id'))}`, {
      method: 'PATCH',
      body: { body: tekst },
    });
}

async function main() {
  const repo = env('GITHUB_REPOSITORY');
  const gates = readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8');
  const onderhoud = onderhoudRepo(gates);
  if (onderhoud === null || onderhoud.toLowerCase() !== repo.toLowerCase()) return;
  const g = leesGebeurtenis(JSON.parse(readFileSync(env('GITHUB_EVENT_PATH'), 'utf8')), env('GITHUB_EVENT_NAME'));
  const toets = teToetsen(g);
  const velden = leesSjabloon(readFileSync(path.join(ROOT, '.github/ISSUE_TEMPLATE/leerpunt.yml'), 'utf8'));
  const fouten = toets.sjabloon ? toetsBody(g.body, velden, g.nummer) : null;
  const oordeel = toets.sluiten ? await sluitOordeelVoor(repo, g, leerpuntAccounts(gates)) : null;
  for (const stap of stappen({ fouten, oordeel, heropend: toets.heropend, velden })) await voerUit(repo, g, stap);
}

if (import.meta.main) await main();
