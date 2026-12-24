// `pnpm issue:leerpunt` (spec issue-leerpunt, ADR 0120): creates, comments, updates and closes a lesson issue in
// `template.repository` through REST, the same locally and in the cloud. Every write to an issue has the target check
// before it, every closing also the account check. Runs outside the sandbox under the anchor check of the role gate.
import { Buffer } from 'node:buffer';
import { readAuthority } from '../../rails/hooks/lib/authority-context.mjs';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { nederlandseGates, templateUitGates } from '../../rails/hooks/lib/padtabel.mjs';
import { call, git, GitHubError, readInput, Refusal, run } from './github-rest.mjs';
import { leesSjabloon, toetsBody } from './leerpunt.mjs';
import { veld } from './veld.mjs';

const SCRIPT = 'issue:leerpunt';
const LABEL = 'leerpunt';
const FORM = '.github/ISSUE_TEMPLATE/leerpunt.yml';
const TITLE = /^Lesson: .*\S/;
/** `update` also accepts the Dutch title of an older lesson. */
const UPDATE_TITLE = /^(?:Lesson|Leerpunt): .*\S/;
const NUMBER = /^[1-9]\d{0,19}$/;
const PULL_REFERENCE = /^#([1-9]\d{0,19})$/;
const COMMIT_REFERENCE = /^[0-9a-f]{40}$/;
const ADR_REFERENCE = /^docs\/template\/adr\/(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const USAGE =
  `${SCRIPT}: usage: pnpm ${SCRIPT} create <title-file> <body-file> | comment <nr> <body-file> | ` +
  'update <nr> <title-file> <body-file> | close-duplicate <nr> <nr> | close-resolved <nr> <reference>';

/**
 * The target, the closing accounts and the issue form, from the anchor.
 * @typedef {{ root: string, repo: string, accounts: unknown[], form: string | null }} Lessons
 */

/**
 * `template.repository`, `leerpunt.accounts` and the lesson form of the anchor; signal-search.mjs reads them here too.
 * @param {string} root @param {string} [script] the name in a refusal @returns {Lessons}
 */
export function lessons(root, script = SCRIPT) {
  const authority = readAuthority({ root, base: 'refs/remotes/origin/main' });
  const text = authority?.trusted('.claude/gates.json') ?? null;
  if (text === null) throw new Error('no readable trusted base');
  const repo = templateUitGates(text)?.repository;
  if (repo === undefined) throw new Refusal(`${script}: .claude/gates.json on main names no template.repository`);
  const accounts = veld(veld(nederlandseGates(JSON.parse(text)), 'leerpunt'), 'accounts');
  const ids = Array.isArray(accounts) ? accounts.map((account) => veld(account, 'id')) : [];
  return { root, repo, accounts: ids, form: authority?.trusted(FORM) ?? null };
}

/** The English heading of a form label (`toetsBody` answers in Dutch). @param {string} label */
function englishHeading(label) {
  return conceptOf('issueFormHeading').pairs.find(([dutch]) => dutch === label)?.[1] ?? label;
}

/** A rationale part in English; the word table holds the parts with their colon. @param {string} part */
const englishPart = (part) =>
  conceptOf('rationalePart')
    .pairs.find(([dutch]) => dutch === `${part}:`)?.[1]
    .slice(0, -1) ?? part;

/** One problem of `toetsBody` as a word and the English heading, never the value (which may be any text). @param {string} problem */
function named(problem) {
  // First: everything after the colon of an unknown value is that value, over as many lines as it has.
  const unknown = /^unknown value for ([^:]+): /s.exec(problem)?.[1];
  if (unknown !== undefined) return `unknown value: ${englishHeading(unknown)}`;
  const twice = /^issue(?: #\d+)?: heading "### ([^"]+)" and "### [^"]+" both present$/.exec(problem)?.[1];
  if (twice !== undefined) return `twice: ${englishHeading(twice)}`;
  const [, word = '', label = ''] = /^(missing|empty|order|rationale missing): (.*)$/.exec(problem) ?? [];
  return `${word}: ${word === 'rationale missing' ? englishPart(label) : englishHeading(label)}`;
}

/**
 * The lesson form (issue-leerpunt/AC-11), before any GitHub call. `create` gives the whole verdict of the workflow
 * `leerpunt`; `update` looks only at the title and missing required headings, so an older lesson can still be updated.
 * @param {Lessons} to @param {{ title: string, body: string }} text @param {'create' | 'update'} action
 */
function checkForm({ form }, { title, body }, action) {
  if (form === null) throw new Refusal(`${SCRIPT}: ${FORM} is not on main`);
  const found = toetsBody(body, leesSjabloon(form));
  const problems = action === 'create' ? found : found.filter((problem) => problem.startsWith('missing: '));
  const titled = (action === 'create' ? TITLE : UPDATE_TITLE).test(title);
  const all = [...(titled ? [] : ['title must start with "Lesson: "']), ...problems.map(named)];
  if (all.length > 0) throw new Refusal(`${SCRIPT}: not the lesson form: ${all.join('; ')}`);
}

/**
 * A read whose 404 is a refusal: the answer, or undefined when it is not there.
 * @param {{ template: string, params: Record<string, string>, jq: string, query?: Record<string, string> }} read
 */
function readOrMissing(read) {
  try {
    return call({ method: 'GET', ...read });
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return undefined;
    throw error;
  }
}

/** @param {unknown} answer @param {string} key @returns {string} */
function textOf(answer, key) {
  const value = veld(answer, key);
  if (typeof value !== 'string') throw new TypeError(`no ${key} in the answer`);
  return value;
}

/** The target check: an open issue of `template.repository` itself (gh follows a transfer), with the lesson label, no PR. @param {Lessons} to @param {string} n */
function checkLesson({ repo }, n) {
  const issue = readOrMissing({
    template: 'repos/{repo}/issues/{n}',
    params: { repo, n },
    jq: '{state, repository_url, pr: (.pull_request != null), labels: [.labels[].name]}',
  });
  const labels = veld(issue, 'labels');
  const here = String(veld(issue, 'repository_url')).toLowerCase().endsWith(`/repos/${repo.toLowerCase()}`);
  const lesson = here && veld(issue, 'state') === 'open' && veld(issue, 'pr') === false;
  if (!lesson || !Array.isArray(labels) || !labels.includes(LABEL))
    throw new Refusal(`${SCRIPT}: #${n} is not an open lesson`);
}

/** A closing by another account would not count for `leerpunt-check`. @param {Lessons} to */
function checkAccount({ accounts }) {
  const id = veld(call({ method: 'GET', template: 'user', params: {}, jq: '{id}' }), 'id');
  if (typeof id !== 'number') throw new TypeError('no id in the answer');
  if (!accounts.includes(id))
    throw new Refusal(`${SCRIPT}: account ${String(id)} is not in leerpunt.accounts; a closing would not count`);
}

/** Whether the first `Status:` line of the file says `accepted` and nothing else. @param {unknown} content base64 */
function isAccepted(content) {
  const text = Buffer.from(String(content), 'base64').toString('utf8');
  return /^Status:.*$/m.exec(text)?.[0].trimEnd() === 'Status: accepted';
}

/** Is a merged PR into main, a commit of main or an ADR on main? An ADR that is not accepted is its own refusal. @param {string} repo @param {string} reference */
function onMain(repo, reference) {
  const pull = PULL_REFERENCE.exec(reference)?.[1];
  if (pull !== undefined) {
    const jq = '{merged_at, ref: .base.ref}';
    const found = readOrMissing({ template: 'repos/{repo}/pulls/{n}', params: { repo, n: pull }, jq });
    return typeof veld(found, 'merged_at') === 'string' && veld(found, 'ref') === 'main';
  }
  if (COMMIT_REFERENCE.test(reference)) {
    const template = 'repos/{repo}/compare/main...{sha}';
    const found = readOrMissing({ template, params: { repo, sha: reference }, jq: '{status}' });
    return ['behind', 'identical'].includes(String(veld(found, 'status')));
  }
  const template = 'repos/{repo}/contents/{path}';
  const query = { ref: 'main' };
  const found = readOrMissing({ template, params: { repo, path: reference }, query, jq: '{type, content}' });
  if (veld(found, 'type') !== 'file') return false;
  if (!isAccepted(veld(found, 'content'))) throw new Refusal(`${SCRIPT}: ${reference} is not an accepted ADR`);
  return true;
}

/** @param {Lessons} to @param {string} file @param {'title' | 'body'} kind */
const input = ({ root }, file, kind) => readInput({ root, file, kind, script: SCRIPT });

/** @param {Lessons} to @param {string} n @param {string} body @returns {string} the URL of the comment */
function postComment({ repo }, n, body) {
  const template = 'repos/{repo}/issues/{n}/comments';
  const created = call({ method: 'POST', template, params: { repo, n }, body: { body }, jq: '{html_url}' });
  return textOf(created, 'html_url');
}

/**
 * Patches the issue and checks the answer: a redirect or an unapplied PATCH is an error, not a success line. A title
 * compares trimmed (GitHub trims it); the body is not compared.
 * @param {Lessons} to @param {string} n @param {Record<string, string>} body
 */
function patchIssue({ repo }, n, body) {
  const template = 'repos/{repo}/issues/{n}';
  const answer = call({ method: 'PATCH', template, params: { repo, n }, body, jq: '{title, state, state_reason}' });
  const applied = Object.entries(body).every(
    ([key, sent]) => key === 'body' || String(veld(answer, key)).trim() === sent.trim(),
  );
  if (!applied) throw new Error('the answer does not show the PATCH');
}

/** @param {Lessons} to @param {string[]} args */
function create(to, [titleFile = '', bodyFile = '']) {
  const body = { title: input(to, titleFile, 'title'), body: input(to, bodyFile, 'body'), labels: [LABEL] };
  checkForm(to, body, 'create');
  const jq = '{number, html_url}';
  const created = call({ method: 'POST', template: 'repos/{repo}/issues', params: { repo: to.repo }, body, jq });
  const number = veld(created, 'number');
  if (typeof number !== 'number') throw new TypeError('no number in the answer');
  return `lesson #${String(number)} ${textOf(created, 'html_url')}`;
}

/** @param {Lessons} to @param {string[]} args */
function comment(to, [n = '', bodyFile = '']) {
  const body = input(to, bodyFile, 'body');
  checkLesson(to, n);
  return `comment on #${n} ${postComment(to, n, body)}`;
}

/** @param {Lessons} to @param {string[]} args */
function update(to, [n = '', titleFile = '', bodyFile = '']) {
  const body = { title: input(to, titleFile, 'title'), body: input(to, bodyFile, 'body') };
  checkForm(to, body, 'update');
  checkLesson(to, n);
  patchIssue(to, n, body);
  return `lesson #${n} updated`;
}

/** The Dutch keyword stays: `leerpunt-check` parses it. @param {Lessons} to @param {string[]} args */
function closeDuplicate(to, [n = '', m = '']) {
  checkLesson(to, n);
  if (m === n) throw new Refusal(`${SCRIPT}: #${m} is not an open lesson`);
  checkLesson(to, m);
  checkAccount(to);
  postComment(to, n, `duplicaat van #${m}`);
  patchIssue(to, n, { state: 'closed', state_reason: 'duplicate' });
  return `lesson #${n} closed as duplicate of #${m}`;
}

/** The Dutch keyword stays: `leerpunt-check` parses it, an ADR as `ADR <nnnn>`. @param {Lessons} to @param {string[]} args */
function closeResolved(to, [n = '', reference = '']) {
  checkLesson(to, n);
  checkAccount(to);
  if (!onMain(to.repo, reference)) throw new Refusal(`${SCRIPT}: ${reference} is not on main`);
  const adr = ADR_REFERENCE.exec(reference)?.[1];
  postComment(to, n, `opgelost: ${adr === undefined ? reference : `ADR ${adr}`}`);
  patchIssue(to, n, { state: 'closed', state_reason: 'completed' });
  return `lesson #${n} closed as completed: ${reference}`;
}

const isNumber = (/** @type {string} */ word) => NUMBER.test(word);
const isFile = (/** @type {string} */ word) => word !== '';
const isReference = (/** @type {string} */ word) =>
  [PULL_REFERENCE, COMMIT_REFERENCE, ADR_REFERENCE].some((form) => form.test(word));

/** Per subcommand the check of every argument and the action. */
const COMMANDS = new Map([
  ['create', { form: [isFile, isFile], action: create }],
  ['comment', { form: [isNumber, isFile], action: comment }],
  ['update', { form: [isNumber, isFile, isFile], action: update }],
  ['close-duplicate', { form: [isNumber, isNumber], action: closeDuplicate }],
  ['close-resolved', { form: [isNumber, isReference], action: closeResolved }],
]);

/** @param {readonly string[]} argv @returns {string} */
export function lesson(argv) {
  const [name = '', ...args] = argv;
  const found = COMMANDS.get(name);
  if (found === undefined || args.length !== found.form.length || !found.form.every((fits, at) => fits(args[at] ?? '')))
    throw new Refusal(USAGE);
  return found.action(lessons(git(process.cwd(), ['rev-parse', '--show-toplevel']).trim()), args);
}

if (import.meta.main) run(SCRIPT, () => lesson(process.argv.slice(2)));
