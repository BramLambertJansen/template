// Issue check for lessons (ADR 0078 point 3, spec leerlus-bewijs AC-5, AC-6, AC-13, AC-20 and AC-22). Runs in the
// workflow `leerpunt` on `issues` and `issue_comment`, from the default branch, with only `issues: write` and
// `pull-requests: read`. Sets or removes the labels `leerpunt-onvolledig` and `leerpunt-zonder-bewijs` with one comment
// per kind; closes, reopens or edits nothing. Each label and comment marker is also read under its English name (spec
// english-conversion-names, rule 5 point 7) and is never doubled.
// Only in the template repo (`onderhoud.repository` in .claude/gates.json). Only `node:` and relative imports.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pairAlternation } from '../../rails/hooks/lib/bilingual.mjs';
import { dutchGates } from '../../rails/hooks/lib/padtabel.mjs';
import {
  COMMENT_WITHOUT_EVIDENCE,
  commentIncomplete,
  ownerIds,
  graphqlData,
  readTemplate,
  list,
  closingVerdict,
  checkBody,
  fromOwner,
  fieldOf,
  isLessonLabel,
} from './leerpunt.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
export const LABEL_INCOMPLETE = 'leerpunt-onvolledig';
export const LABEL_WITHOUT_EVIDENCE = 'leerpunt-zonder-bewijs';
const BOT = 'github-actions[bot]';
const MARK = { onvolledig: '<!-- leerpunt-check:onvolledig -->', evidence: '<!-- leerpunt-check:zonder-bewijs -->' };
// The other name of each companion label and marker: read, and replaced by the name above, which is the one written.
const ENGLISH = new Map([
  [LABEL_INCOMPLETE, 'lesson-incomplete'],
  [LABEL_WITHOUT_EVIDENCE, 'lesson-without-evidence'],
  [MARK.onvolledig, '<!-- lesson-check:incomplete -->'],
  [MARK.evidence, '<!-- lesson-check:without-evidence -->'],
]);

/** Both names of a companion label or marker, the written one first. @param {string} name */
const bothNames = (name) => [name, ENGLISH.get(name) ?? name];

/** @typedef {{ name: string, action: string, number: number, open: boolean, body: string, labels: string[], reason: string }} Event */
/** @typedef {{ label: string, on: boolean, comment: string | null, mark: string }} Step */

/** @param {unknown} event @param {string} name @returns {Event} */
export function readEvent(event, name) {
  const issue = fieldOf(event, 'issue');
  return {
    name,
    action: String(fieldOf(event, 'action') ?? ''),
    number: Number(fieldOf(issue, 'number')),
    open: fieldOf(issue, 'state') === 'open',
    body: String(fieldOf(issue, 'body') ?? ''),
    labels: list(fieldOf(issue, 'labels')).map((label) => String(fieldOf(label, 'name'))),
    // The close reason (`completed`, `not_planned`, `duplicate`), also for `issue_comment` (spec leerlus-bewijs AC-13).
    reason: String(fieldOf(issue, 'state_reason') ?? ''),
  };
}

/**
 * What the check must verify for this event (AC-5, AC-6): the template on open, edit, label and reopen; the close
 * evidence on close, on labelling a closed issue and on a new comment on it; on reopen also remove the evidence label.
 * @param {Event} g @returns {{ template: boolean, close: boolean, reopened: boolean }}
 */
export function toCheck(g) {
  if (!g.labels.some(isLessonLabel)) return { template: false, close: false, reopened: false };
  const template = g.name === 'issues' && ['opened', 'edited', 'labeled', 'reopened'].includes(g.action);
  const close =
    (g.name === 'issues' && (g.action === 'closed' || (g.action === 'labeled' && !g.open))) ||
    (g.name === 'issue_comment' && !g.open);
  return { template, close, reopened: g.name === 'issues' && g.action === 'reopened' };
}

/**
 * The label steps for the checks (pure): per kind the label on or off, with the comment when the label goes on.
 * `fields` (the template) gives the comment a hint per choice field with an unknown value (lesson #759).
 * @param {{ errors: string[] | null, verdict: string | null, reopened: boolean, fields?: import('./leerpunt.mjs').Field[] }} result
 * @returns {Step[]}
 */
export function stepsFor({ errors, verdict, reopened, fields = [] }) {
  /** @type {Step[]} */
  const out = [];
  if (errors !== null) {
    const on = errors.length > 0;
    out.push({
      label: LABEL_INCOMPLETE,
      on,
      comment: on ? commentIncomplete(errors, fields) : null,
      mark: MARK.onvolledig,
    });
  }
  if (reopened) out.push({ label: LABEL_WITHOUT_EVIDENCE, on: false, comment: null, mark: MARK.evidence });
  else if (verdict !== null) {
    const on = verdict === 'zonder-bewijs';
    out.push({ label: LABEL_WITHOUT_EVIDENCE, on, comment: on ? COMMENT_WITHOUT_EVIDENCE : null, mark: MARK.evidence });
  }
  return out;
}

// Spec leerlus-bewijs AC-13 (ADR 0101 point 2): a comment that starts with `duplicaat van #<nr>` (or `duplicate of #<nr>`).
const DUPLICATE = new RegExp(String.raw`^\s*${pairAlternation('ownerComment', 'duplicaat van')} #(\d+)\b`, 'i');

/**
 * Is the REST body of `repos/<repo>/issues/<nr>` a lesson: an issue (no `pull_request`) with the label `leerpunt` or
 * `lesson`?
 * `null` (a 404, or a 410 for a deleted issue) does not exist.
 * @param {unknown} target
 */
export function isLessonTarget(target) {
  if (target === null || target === undefined) return false;
  const pr = fieldOf(target, 'pull_request');
  if (pr !== undefined && pr !== null) return false;
  return list(fieldOf(target, 'labels')).some((label) => isLessonLabel(fieldOf(label, 'name')));
}

/**
 * The target numbers of valid duplicate comments, in order and without repeats: from an owner account in `accounts`
 * (AC-22) and not the issue itself.
 * @param {number} number
 * @param {import('./leerpunt.mjs').Comment[]} comments
 * @param {unknown} accounts `leerpunt.accounts` from .claude/gates.json, not validated
 */
export function duplicateTargets(number, comments, accounts) {
  const ids = ownerIds(accounts);
  const targets = comments
    .filter((c) => fromOwner(ids, c))
    .map(({ body }) => Number(DUPLICATE.exec(body)?.[1] ?? Number.NaN))
    .filter((target) => Number.isInteger(target) && target !== number);
  return [...new Set(targets)];
}

/**
 * The close verdict with duplicate (AC-13): evidence and outdated go first (`closingVerdict`, AC-6); after that a close
 * with reason `duplicate` and a valid duplicate comment to another lesson counts. `fetchTarget` gives the REST body of the
 * target, or `null` on a 404 or 410.
 * @param {number} number
 * @param {{ prs: { merged: boolean, body: string }[], comments: import('./leerpunt.mjs').Comment[], reason: string, accounts?: unknown }} source
 * @param {(target: number) => Promise<unknown>} fetchTarget
 * @returns {Promise<'bewijs' | 'achterhaald' | 'duplicaat' | 'zonder-bewijs'>}
 */
export async function judgeClosing(number, source, fetchTarget) {
  const verdict = closingVerdict(number, source);
  if (verdict !== 'zonder-bewijs' || source.reason !== 'duplicate') return verdict;
  for (const target of duplicateTargets(number, source.comments, source.accounts))
    if (isLessonTarget(await fetchTarget(target))) return 'duplicaat';
  return 'zonder-bewijs';
}

// Spec leerlus-bewijs AC-20 (ADR 0109): `opgelost: <lijst>` with PR (`#834`), commit (7 to 40 lower-case hex) or `ADR 0100`.
// The English `resolved:` reads the same list (spec english-conversion-expand AC-22).
const RESOLVED = new RegExp(String.raw`^\s*${pairAlternation('ownerComment', 'opgelost:')}(.*)$`, 'is');
// The closing line a cloud session gets added to every comment: exactly this, after an empty line, at the very end.
const CLOUD_FOOTER = /\r?\n\r?\n---\r?\n_Generated by \[Claude Code\]\(https:\/\/claude\.ai\/code\)_\s*$/;
const REFERENCES = /** @type {const} */ ([
  ['pr', /^#(\d+)$/],
  ['commit', /^([0-9a-f]{7,40})$/],
  ['adr', /^ADR (\d{4})$/],
]);

/** @typedef {{ kind: 'pr' | 'commit' | 'adr', value: string }} Reference */

/** @param {string} element @returns {Reference | null} */
function readReference(element) {
  for (const [kind, form] of REFERENCES) {
    const value = form.exec(element)?.[1];
    if (value !== undefined) return { kind, value };
  }
  return null;
}

/**
 * The references of an `opgelost:` comment in order (pure), or `null` when the comment does not have exactly that form.
 * @param {string} body @returns {Reference[] | null}
 */
export function readResolved(body) {
  const rest = RESOLVED.exec(body.replace(CLOUD_FOOTER, ''))?.[1];
  if (rest === undefined || rest.trim() === '') return null;
  /** @type {Reference[]} */
  const out = [];
  for (const element of rest.split(',')) {
    const reference = readReference(element.trim());
    if (reference === null) return null;
    out.push(reference);
  }
  return out;
}

/**
 * Evidence via a close as resolved (AC-20): reason `completed` and at least one `opgelost:` comment from an owner
 * account in `accounts` (AC-22) whose every PR is merged into the default branch. `fetchPr` gives the REST body of the PR,
 * or `null` on 404 or 410.
 * The issue number is in the signature for the same shape as `judgeClosing`; the resolved branch does not use it.
 * @param {number} _number
 * @param {{ reason: string, comments: import('./leerpunt.mjs').Comment[], defaultBranch: string, accounts?: unknown }} source
 * @param {(pr: number) => Promise<unknown>} fetchPr
 * @returns {Promise<'opgelost' | 'zonder-bewijs'>}
 */
export async function judgeResolved(_number, source, fetchPr) {
  if (source.reason !== 'completed') return 'zonder-bewijs';
  const ids = ownerIds(source.accounts);
  for (const comment of source.comments) {
    const references = fromOwner(ids, comment) ? readResolved(comment.body) : null;
    if (references !== null && (await allPrsMerged(references, source.defaultBranch, fetchPr))) return 'opgelost';
  }
  return 'zonder-bewijs';
}

/**
 * @param {Reference[]} references @param {string} branch @param {(pr: number) => Promise<unknown>} fetchPr
 */
async function allPrsMerged(references, branch, fetchPr) {
  for (const { kind, value } of references) {
    if (kind !== 'pr') continue;
    const pr = await fetchPr(Number(value));
    if (fieldOf(pr, 'merged') !== true || fieldOf(fieldOf(pr, 'base'), 'ref') !== branch) return false;
  }
  return true;
}

/** @param {string} text @returns {string | null} */
export function maintenanceRepo(text) {
  const repo = fieldOf(fieldOf(dutchGates(JSON.parse(text)), 'onderhoud'), 'repository');
  return typeof repo === 'string' ? repo : null;
}

/** `leerpunt.accounts` from the text of .claude/gates.json, not validated (AC-22; the pure functions check it). @param {string} text */
function lessonAccounts(text) {
  return fieldOf(fieldOf(dutchGates(JSON.parse(text)), 'leerpunt'), 'accounts');
}

/** @param {string} name */
function env(name) {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} ontbreekt`);
  return value;
}

/**
 * Does this response count as "does not exist" instead of as an error? For DELETE a 404 (label already gone); with
 * `mayBeMissing` a 404 or a 410, which GitHub gives for a deleted issue (a target that does not exist, AC-13). Every other
 * error throws.
 * @param {number} status @param {{ method?: string, mayBeMissing?: boolean }} options
 */
export function countsAsMissing(status, options) {
  if (options.method === 'DELETE') return status === 404;
  return options.mayBeMissing === true && (status === 404 || status === 410);
}

/**
 * REST or GraphQL to GitHub; `null` on 204 and on a missing target (`countsAsMissing`).
 * @param {string} path @param {{ method?: string, body?: unknown, mayBeMissing?: boolean }} [options] @returns {Promise<unknown>}
 */
async function api(path, options = {}) {
  const answer = await globalThis.fetch(`https://api.github.com/${path}`, {
    method: options.method ?? 'GET',
    headers: { authorization: `Bearer ${env('GITHUB_TOKEN')}`, accept: 'application/vnd.github+json' },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const missing = !answer.ok && countsAsMissing(answer.status, options);
  if (!answer.ok && !missing) throw new Error(`${path}: HTTP ${String(answer.status)}`);
  return answer.status === 204 || missing ? null : answer.json();
}

/** All comments of an issue, page by page (at most 3000). @param {string} issue @returns {Promise<unknown[]>} */
async function allComments(issue) {
  /** @type {unknown[]} */
  const all = [];
  for (let page = 1; page <= 30; page++) {
    const part = list(await api(`${issue}/comments?per_page=100&page=${String(page)}`));
    all.push(...part);
    if (part.length < 100) return all;
  }
  throw new Error(`${issue}: more than 3000 comments`);
}

const CLOSING_QUERY = `query($owner: String!, $name: String!, $nummer: Int!) {
  repository(owner: $owner, name: $name) { issue(number: $nummer) {
    closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { nodes { merged body } }
  } }
}`;

/** @param {string} repo @param {number} number */
async function closingSource(repo, number) {
  const [owner = '', name = ''] = repo.split('/');
  const data = await api('graphql', {
    method: 'POST',
    body: { query: CLOSING_QUERY, variables: { owner, name, number } },
  });
  const issue = fieldOf(fieldOf(graphqlData(data, ['repository', 'issue']), 'repository'), 'issue');
  const prs = list(fieldOf(fieldOf(issue, 'closedByPullRequestsReferences'), 'nodes')).map((pr) => ({
    merged: fieldOf(pr, 'merged') === true,
    body: String(fieldOf(pr, 'body') ?? ''),
  }));
  const comments = (await allComments(`repos/${repo}/issues/${String(number)}`)).map((c) => ({
    body: String(fieldOf(c, 'body') ?? ''),
    association: String(fieldOf(c, 'author_association') ?? ''),
    // AC-22: the fixed GitHub id decides, not the login or the association.
    id: fieldOf(fieldOf(c, 'user'), 'id'),
  }));
  return { prs, comments };
}

/** The target lookup for `judgeClosing`: REST `repos/<repo>/issues/<nr>`, `null` on 404 or 410. @param {string} repo */
function fetchIssue(repo) {
  return (/** @type {number} */ target) => api(`repos/${repo}/issues/${String(target)}`, { mayBeMissing: true });
}

/** The PR lookup for `judgeResolved`: REST `repos/<repo>/pulls/<nr>`, `null` on 404 or 410. @param {string} repo */
function fetchPr(repo) {
  return (/** @type {number} */ pr) => api(`repos/${repo}/pulls/${String(pr)}`, { mayBeMissing: true });
}

/**
 * The verdict on a close: first `judgeClosing` (evidence, outdated, duplicate), then the resolved branch (AC-20).
 * @param {string} repo @param {Event} g @param {unknown} accounts `leerpunt.accounts` from .claude/gates.json (AC-22)
 */
async function closingVerdictFor(repo, g, accounts) {
  const source = { ...(await closingSource(repo, g.number)), reason: g.reason, accounts };
  const verdict = await judgeClosing(g.number, source, fetchIssue(repo));
  if (verdict !== 'zonder-bewijs' || g.reason !== 'completed') return verdict;
  const defaultBranch = String(fieldOf(await api(`repos/${repo}`), 'default_branch') ?? '');
  return judgeResolved(g.number, { ...source, defaultBranch }, fetchPr(repo));
}

/**
 * The label calls of a step: on leaves exactly one of the two names on the issue, off removes both.
 * @param {string} issue @param {Event} g @param {Step} step
 */
async function setLabel(issue, g, step) {
  const names = bothNames(step.label);
  const present = names.filter((name) => g.labels.includes(name));
  if (step.on && present.length === 0) await api(`${issue}/labels`, { method: 'POST', body: { labels: [step.label] } });
  // Off also removes a name the payload does not show: an earlier run may just have set it (DELETE on 404 is fine).
  for (const name of step.on ? present.slice(1) : names)
    await api(`${issue}/labels/${encodeURIComponent(name)}`, { method: 'DELETE' });
}

/** @param {string} repo @param {Event} g @param {Step} step */
async function execute(repo, g, step) {
  const issue = `repos/${repo}/issues/${String(g.number)}`;
  await setLabel(issue, g, step);
  if (step.comment === null) return;
  const text = `${step.mark}\n${step.comment}`;
  // Only an own comment: someone else can type the marker too (then the bot would overwrite that comment).
  const existing = (await allComments(issue)).find(
    (c) =>
      fieldOf(fieldOf(c, 'user'), 'login') === BOT &&
      bothNames(step.mark).some((mark) => String(fieldOf(c, 'body') ?? '').startsWith(mark)),
  );
  if (existing === undefined) await api(`${issue}/comments`, { method: 'POST', body: { body: text } });
  else
    await api(`repos/${repo}/issues/comments/${String(fieldOf(existing, 'id'))}`, {
      method: 'PATCH',
      body: { body: text },
    });
}

async function main() {
  const repo = env('GITHUB_REPOSITORY');
  const gates = readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8');
  const maintenance = maintenanceRepo(gates);
  if (maintenance === null || maintenance.toLowerCase() !== repo.toLowerCase()) return;
  const g = readEvent(JSON.parse(readFileSync(env('GITHUB_EVENT_PATH'), 'utf8')), env('GITHUB_EVENT_NAME'));
  const check = toCheck(g);
  const fields = readTemplate(readFileSync(path.join(ROOT, '.github/ISSUE_TEMPLATE/leerpunt.yml'), 'utf8'));
  const errors = check.template ? checkBody(g.body, fields, g.number) : null;
  const verdict = check.close ? await closingVerdictFor(repo, g, lessonAccounts(gates)) : null;
  for (const step of stepsFor({ errors, verdict, reopened: check.reopened, fields })) await execute(repo, g, step);
}

if (import.meta.main) await main();
