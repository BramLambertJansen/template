// `pnpm pr:merge <nr>` (ADR 0069 point 3, ADR 0093 point 3): the only route by which the main session merges a PR itself. Everything
// is read via GitHub's REST API, not from the local `origin/main`; every missing condition gives its own
// line and exit 1 without a write. Only when everything holds: squash merge with the head SHA as condition. The conditions: the
// mode `merge` from `.claude/gates.json` on main, the PR itself, the path check, the required checks on the head, a green main,
// the `Route:` line of the description (spec minimum-route/AC-2: ultra, or no single valid line, is the owner's) against
// `## Route` of the review package of the head (AC-13: no lower line, no ultra minimum),
// the verdict on the head that the reviewer's stop hook recorded (spec reviewer-verdict; it stops mistakes, not a forged record)
// and, read last, the review threads (spec github-route, ADR 0120 point 3: each opened by a bot and answered or outdated).
// Path check (spec agent-samenvoegen): the files of the PR against the path table on the tip of main, combined with
// `.claude/gates.app.json` when it exists; when one touches a protected path, or the list or the path table cannot be read, the
// owner merges; that also holds for a PR that touches the status line of a spec (AC-12). GitHub no longer makes that distinction (no code-owner review in the ruleset): this
// script is a safety net there, no boundary, and does not check the ruleset. Exception (spec land-own-skills, ADR 0129,
// own-skills.mjs): a PR that changes only the text of skills on `ownSkills` plus one new changelog fragment lands; those
// files drop out of the protected-path and the settings reason. Besides the `Route:` line it reads
// the description only for that `Trials:` line and for the `## Signals` section (spec signal-answers, AC-9 and AC-10: every non-zero line of the review package answered, a
// circumvention only with the owner's approving review on the head). "refused then retried: not measured" (or "none" without
// measurement data) counts only on a PR that changes only documents and has no own-skills notice (AC-15 to AC-17,
// ADR 0123); only then the files of the PR are read for it, and the landing prints what was not measured. That the owner
// merges on `geen test:`, `meting:`, `baseline:` or `geen baseline:` in the Leerpunt section is a convention (ADR 0078
// points 1 and 2, revised in #696 and for `baseline:` of a skill on `ownSkills` in ADR 0129).
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { gitText } from '../../rails/hooks/lib/authority-context.mjs';
import { packageHash, readVerdicts, verdictsDir } from '../../rails/hooks/lib/review-verdict.mjs';
import { dutchGates, combined } from '../../rails/hooks/lib/padtabel.mjs';
import {
  answerCheck,
  headPackages,
  notMeasuredLabels,
  PACKAGE_DIR,
  readHeadPackage,
  signalsSection,
} from '../../rails/hooks/lib/signal-answers.mjs';
import { firstApprover } from './codeowners.mjs';
import { isDocument } from './docs-lane.mjs';
import { CORE_FILES, floorFiles, FLOOR_OWN } from './floor.mjs';
import { protectedPath, specStatusTouched } from './merge-door.mjs';
import { all, fileAt, ownSkillsOutcome } from './own-skills.mjs';
import { branchOf, packageNames } from './reviewpakket.mjs';
import { isLower, packagedRoute, routeLine } from './route.mjs';
import { parseCheckRun, WITHOUT_BIN } from './github-evidence.mjs';
import { repository } from './github-rest.mjs';
import { checkProgress } from './pr-verify.mjs';
import { fieldOf } from './veld.mjs';

const SHA = /^[0-9a-f]{40}$/;

/** @typedef {(endpoint: string) => unknown} Api */

/** @param {unknown} value @param {...string} keys */
function filePath(value, ...keys) {
  return keys.reduce((current, key) => fieldOf(current, key), value);
}

/** @param {unknown} value */
const text = (value) => (typeof value === 'string' ? value : '');

/**
 * `merge` from .claude/gates.json, also in English (`non-critical`, deel F); missing, unknown or a file with both
 * names of one key counts as `eigenaar` (ADR 0069 point 3). @param {unknown} raw
 */
export function readMode(raw) {
  try {
    return fieldOf(dutchGates(raw), 'merge') === 'niet-kritiek' ? 'niet-kritiek' : 'eigenaar';
  } catch {
    return 'eigenaar';
  }
}

/** @param {unknown} decisions @returns {string[]} */
function requiredChecks(decisions) {
  const list = fieldOf(decisions, 'requiredChecks');
  return Array.isArray(list) && list.every((name) => typeof name === 'string') ? list : [];
}

/**
 * The PR itself: open, no draft, base main, no fork, head equal to the local HEAD.
 * @param {unknown} raw @param {{ repo: string, head: string }} target
 */
export function prReasons(raw, { repo, head }) {
  const reasons = [];
  if (text(fieldOf(raw, 'state')) !== 'open') reasons.push('the PR is not open');
  if (fieldOf(raw, 'draft') !== false) reasons.push('the PR is a draft');
  if (text(filePath(raw, 'base', 'ref')) !== 'main') reasons.push('the base is not main');
  if (text(filePath(raw, 'head', 'repo', 'full_name')) !== repo)
    reasons.push('the head is not in this repository (fork)');
  const prHead = text(filePath(raw, 'head', 'sha'));
  if (prHead !== head)
    reasons.push(`the head of the PR (${prHead.slice(0, 7)}) is not the local HEAD (${head.slice(0, 7)})`);
  return reasons;
}

/** All required checks on the head: the same check as `pr:verify`. @param {unknown[]} raw @param {{ names: string[], sha: string }} required */
export function checkReasons(raw, required) {
  if (required.names.length === 0) return ['requiredChecks on main is empty or unreadable'];
  const progress = checkProgress(raw.map(parseCheckRun), required);
  return progress.state === 'success' ? [] : [`required checks not green: ${progress.lines.join(', ')}`];
}

/**
 * `main` is green: every required check that ran on the tip of main passed, and at least one ran. The
 * guard checks run only on PRs, so missing names do not count.
 * @param {unknown[]} raw @param {{ names: string[], sha: string }} required
 */
export function mainReasons(raw, required) {
  const checks = raw
    .map(parseCheckRun)
    .filter((check) => required.names.includes(check.name) && check.headSha === required.sha);
  const last = required.names
    .map((name) => checks.filter((check) => check.name === name).toSorted((a, b) => b.id - a.id)[0])
    .filter((check) => check !== undefined);
  if (last.length === 0) return ['no required check on the tip of main'];
  const error = last.filter((check) => check.status !== 'completed' || check.conclusion !== 'success');
  if (error.length === 0) return [];
  const list = error.map((c) => `${c.name} ${c.conclusion ?? c.status}`).join(', ');
  // Only running checks, and no required check ever ended red on this SHA: no red main (skill deliver, ADR 0069
  // point 5), but wait and try again. A restart after red stays red, also when the restarted check is already green and
  // another is still running: main was already red. `checks` is already limited to the required names on this SHA.
  const earlierRed = checks.some((check) => check.status === 'completed' && check.conclusion !== 'success');
  return !earlierRed && error.every((check) => check.status !== 'completed')
    ? [`main is not green: CI on main is still running (${list}); no red main: wait until it is done and try again`]
    : [`main is not green: ${list}`];
}

const CANNOT_READ = 'the files of the PR or the path table on main cannot be read: the owner lands it';
const MAX_NAMED = 5;

// `beschermdPad` (the owner path, framework R-REPO-03) is in merge-door.mjs, shared with `feiten.mjs pad` (AC-13).
export { protectedPath };

/** At most five paths, with `, en <n> meer`. @param {string[]} paths */
function named(paths) {
  const more = paths.length - MAX_NAMED;
  return paths.slice(0, MAX_NAMED).join(', ') + (more > 0 ? `, and ${String(more)} more` : '');
}

/**
 * `.claude/gates.app.json` on a commit of main: `null` when it does not exist (404). Every other error and invalid JSON
 * throw, so that the path check refuses instead of silently ignoring app rows.
 * @param {Api} api @param {{ repo: string, sha: string }} target @returns {unknown}
 */
function appFile(api, { repo, sha }) {
  let answer;
  try {
    answer = api(`repos/${repo}/contents/.claude/gates.app.json?ref=${sha}`);
  } catch (error) {
    if (error instanceof Error && error.message.includes('HTTP 404')) return null;
    throw error;
  }
  return JSON.parse(Buffer.from(text(fieldOf(answer, 'content')), 'base64').toString('utf8'));
}

/** The paths of one file from `pulls/<nr>/files`: `filename` and, when present, `previous_filename`. @param {unknown} item @returns {string[]} */
function pathsOfFile(item) {
  const name = fieldOf(item, 'filename');
  const previous = fieldOf(item, 'previous_filename');
  if (typeof name !== 'string' || name === '') throw new Error('file without filename');
  if (previous === undefined || previous === null) return [name];
  if (typeof previous !== 'string' || previous === '') throw new Error('previous_filename is no text');
  return [name, previous];
}

/**
 * The path check (spec agent-samenvoegen AC-3): the files of the PR, all pages, against the path table on the tip of main.
 * Every call is caught: an unreadable list, more than ten pages or an unreadable path table gives a reason, never
 * a crash and never a merge. `excused` paths (ADR 0129) drop out of the owner path only, never out of the spec status line.
 * @param {Api} api @param {{ repo: string, number: number, mainSha: string, gates: unknown, excused?: ReadonlySet<string> }} target
 * @returns {string[]}
 */
export function pathReasons(api, { repo, number, mainSha, gates, excused = new Set() }) {
  try {
    const table = combined(gates, appFile(api, { repo, sha: mainSha }));
    const files = all(api, `repos/${repo}/pulls/${String(number)}/files`);
    const paths = files.flatMap(pathsOfFile);
    const touched = [...new Set(paths)].filter((file) => protectedPath(file, table, repo) && !excused.has(file));
    // AC-12 (decision B1): the status line of a spec is always an owner decision, also in an app.
    const specs = [...new Set(files.filter(specStatusTouched).map((item) => pathsOfFile(item)[0] ?? ''))];
    return [
      ...(touched.length === 0 ? [] : [`touches a protected path (${named(touched)}): the owner lands it`]),
      ...(specs.length === 0 ? [] : [`changes the status line of a spec (${named(specs)}): the owner lands it`]),
    ];
  } catch {
    return [CANNOT_READ];
  }
}

const UNREADABLE_FLOOR = 'the files of the PR or the floor list on main cannot be read: the owner lands it';
const CORE_DIRS = ['.claude/', '.github/', 'rails/hooks/'];

/**
 * A test file (AC-14 b): `.test.` or `.spec.` in the last segment, or SQL (`.sql`, `.psql`) under db/tests/. A file of
 * `VLOER_EIGEN` is no test file: the floor reason names it. @param {string} file
 */
function isTestFile(file) {
  if (FLOOR_OWN.includes(file)) return false;
  const last = file.split('/').at(-1) ?? '';
  return /\.(test|spec)\./.test(last) || (file.startsWith('db/tests/') && /\.p?sql$/.test(last));
}

/** pg_prove runs only the `.sql` files below db/tests (spec kit-and-app-parts AC-58). @param {string} file */
const runsInPgProve = (file) => file.startsWith('db/tests/') && file.endsWith('.sql');

/** A row file is read by a test and is none itself. @param {string} file */
const isRowFile = (file) => file.startsWith('db/tests/') && file.endsWith('.psql');

/** Settings, hooks or workflows (AC-14 c). @param {string} file */
const corePath = (file) => CORE_FILES.has(file) || CORE_DIRS.some((map) => file.startsWith(map));

/** The test path that a file deletes (AC-14 b), or null. @param {unknown} item */
function removedTest(item) {
  const [name = '', previous = ''] = pathsOfFile(item);
  const status = fieldOf(item, 'status');
  if (status === 'removed') return isTestFile(name) ? name : null;
  if (status !== 'renamed' || !isTestFile(previous)) return null;
  const switchedOff =
    !isTestFile(name) || (runsInPgProve(previous) && !runsInPgProve(name)) || (isRowFile(name) && !isRowFile(previous));
  return switchedOff ? previous : null;
}

/**
 * Hard refusals (spec agent-samenvoegen AC-14): floor files, deleted tests, settings, hooks or workflows. Pure. Any
 * invalid input gives one reason, never a crash. `excused` paths (ADR 0129) drop out of the settings, hooks and
 * workflows reason only.
 * @param {unknown[] | null} files the files of the PR @param {unknown} floor `.kit/floor.json` on main
 * @param {ReadonlySet<string>} [excused]
 * @returns {string[]}
 */
export function hardReasons(files, floor, excused = new Set()) {
  try {
    if (files === null) throw new Error('file list unreadable');
    const isProtected = floorFiles(floor);
    const paths = [...new Set(files.flatMap(pathsOfFile))];
    const floorTouched = paths.filter((file) => isProtected.has(file));
    const gone = [...new Set(files.map(removedTest).filter((file) => file !== null))];
    const core = paths.filter((file) => corePath(file) && !excused.has(file));
    return [
      ...(floorTouched.length === 0 ? [] : [`touches a floor file (${named(floorTouched)}): the owner lands it`]),
      ...(gone.length === 0 ? [] : [`deletes a test (${named(gone)}): the owner lands it`]),
      ...(core.length === 0 ? [] : [`changes settings, hooks or workflows (${named(core)}): the owner lands it`]),
    ];
  } catch {
    return [UNREADABLE_FLOOR];
  }
}

/**
 * Head check (spec agent-samenvoegen AC-15, lesson #1517): a review package of exactly this head on this branch.
 * @param {string} head @param {string} branch @param {string[]} names the file names in `.reviewpakket/`
 * @returns {string[]}
 */
export function reviewReasons(head, branch, names) {
  // An invalid head never matches, also when this function runs on its own (`headPackages` gives none then).
  if (headPackages(names, branch, head).length > 0) return [];
  return [`no review package for the head ${head.slice(0, 7)} on ${branch}: review this head first (#1517)`];
}

const SIGNALS_UNREADABLE = 'the Signals answers or the reviews of the PR cannot be read: the owner lands it';

/**
 * Whether the owner's deciding review on the head is `APPROVED` (spec signal-answers/AC-9): among the reviews of `approver`
 * (login compared ignoring case) on `head`, without `COMMENTED` and `PENDING`, the one submitted last, on equal times the
 * later one in the list.
 * @param {readonly unknown[]} reviews @param {{ head: string, approver: string }} who
 */
function ownerApproved(reviews, { head, approver }) {
  /** @type {unknown} */
  let deciding;
  let latest = Number.NEGATIVE_INFINITY;
  for (const review of reviews) {
    const state = text(fieldOf(review, 'state'));
    const login = text(filePath(review, 'user', 'login'));
    if (login.toLowerCase() !== approver.toLowerCase() || text(fieldOf(review, 'commit_id')) !== head) continue;
    if (state === 'COMMENTED' || state === 'PENDING') continue;
    const time = Date.parse(text(fieldOf(review, 'submitted_at')));
    const at = Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
    if (at >= latest) {
      deciding = review;
      latest = at;
    }
  }
  return text(fieldOf(deciding, 'state')) === 'APPROVED';
}

/**
 * The Signals reasons of a PR (spec signal-answers/AC-9 and AC-16). Pure. `body` is the PR description (`null` counts as
 * ''), its `## Signals` section the answering text; `reviews` the PR reviews as GitHub returns them. No reason without a
 * package (the head check refuses then). (a) unanswered non-zero lines; then "not measured" labels unless `docsOnly` is
 * `true`; (b) a circumvention answer without the owner's approving review on the head.
 * @param {string | null} packageText @param {string | null} body
 * @param {{ reviews: readonly unknown[], head: string, approver: string, docsOnly?: boolean }} who
 * @returns {string[]}
 */
export function signalReasons(packageText, body, who) {
  if (packageText === null) return [];
  const answering = signalsSection(body ?? '') ?? '';
  const { unanswered, circumventions } = answerCheck(packageText, answering);
  const unmeasured = notMeasuredLabels(packageText, answering);
  const open = unanswered.filter((label) => !unmeasured.includes(label));
  const named = circumventions.map(({ label, place }) => `${label} ${place}`).join(', ');
  return [
    ...(open.length === 0
      ? []
      : [
          `the PR description does not answer every non-zero line of ## Signals (${open.join(', ')}): copy the reviewer's answers under ## Signals`,
        ]),
    ...(unmeasured.length === 0 || who.docsOnly === true
      ? []
      : [`not measured (${unmeasured.join(', ')}) counts only on a docs-only PR: the owner lands it`]),
    ...(circumventions.length === 0 || ownerApproved(who.reviews, who)
      ? []
      : [
          `a circumvention (${named}) needs the owner's approving review on the head ${who.head.slice(0, 7)}: the owner approves or lands it`,
        ]),
  ];
}

/**
 * Whether every path of the PR, all pages and old names included, is a document (ADR 0123); an empty list is not. Throws
 * on a list that cannot be read.
 * @param {Api} api @param {{ repo: string, number: number }} target
 */
function changesOnlyDocuments(api, { repo, number }) {
  const paths = all(api, `repos/${repo}/pulls/${String(number)}/files`).flatMap(pathsOfFile);
  return paths.length > 0 && paths.every(isDocument);
}

/**
 * What the Signals conditions read of a PR (spec signal-answers/AC-10): the PR description, the reviews (all pages) and the
 * approver (first approver of `.claude/gates.json` on the tip of main), each once. `null` without an approver or a readable
 * description; throws on a failed read.
 * @param {Api} api @param {{ repo: string, number: number }} target
 */
function signalInputs(api, { repo, number }) {
  const mainSha = text(filePath(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
  const approver = SHA.test(mainSha)
    ? firstApprover(fileAt(api, { repo, sha: mainSha, file: '.claude/gates.json' }))
    : null;
  const pull = api(`repos/${repo}/pulls/${String(number)}`);
  const body = fieldOf(pull, 'body');
  const reviews = all(api, `repos/${repo}/pulls/${String(number)}/reviews`);
  const hasBody = typeof pull === 'object' && pull !== null && Object.keys(pull).includes('body');
  if (approver === null || !hasBody || (body !== null && typeof body !== 'string')) return null;
  return { approver, body, reviews };
}

const NOT_MEASURED = 'NOT MEASURED (ADR 0123)';

/**
 * The Signals outcome of a PR (spec signal-answers/AC-10 and AC-17): the reads of `signalInputs`; the files only when
 * `reliefAllowed` is `true` and a label is "not measured". Any read problem gives only the unreadable reason; never
 * throws. With a reason there are no notices.
 * @param {Api} api
 * @param {{ repo: string, number: number, head: string, packageText: string | null, reliefAllowed?: boolean }} target
 * @returns {{ reasons: string[], notes: string[] }}
 */
export function signalOutcomeFrom(api, { repo, number, head, packageText, reliefAllowed }) {
  const unreadable = { reasons: [SIGNALS_UNREADABLE], notes: [] };
  try {
    const inputs = signalInputs(api, { repo, number });
    if (inputs === null) return unreadable;
    const { approver, body, reviews } = inputs;
    const unmeasured = packageText === null ? [] : notMeasuredLabels(packageText, signalsSection(body ?? '') ?? '');
    const docsOnly = reliefAllowed === true && unmeasured.length > 0 && changesOnlyDocuments(api, { repo, number });
    const reasons = signalReasons(packageText, body, { reviews, head, approver, docsOnly });
    const notice = `${NOT_MEASURED}: ${unmeasured.join(', ')}; accepted because the PR changes only documents`;
    return { reasons, notes: docsOnly && reasons.length === 0 ? [notice] : [] };
  } catch {
    return unreadable;
  }
}

/**
 * The Signals reasons without the "not measured" relief (spec signal-answers/AC-10).
 * @param {Api} api @param {{ repo: string, number: number, head: string, packageText: string | null }} target
 * @returns {string[]}
 */
export function signalReasonsFrom(api, { repo, number, head, packageText }) {
  return signalOutcomeFrom(api, { repo, number, head, packageText, reliefAllowed: false }).reasons;
}

/** The AC-14 reasons of a PR, read once from the tip of main. @param {Api} api @param {{ repo: string, number: number, excused: ReadonlySet<string> }} target */
function hardReasonsOf(api, { repo, number, excused }) {
  try {
    const mainSha = text(filePath(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
    if (!SHA.test(mainSha)) return [UNREADABLE_FLOOR];
    const floor = fileAt(api, { repo, sha: mainSha, file: '.kit/floor.json' });
    return hardReasons(all(api, `repos/${repo}/pulls/${String(number)}/files`), floor, excused);
  } catch {
    return [UNREADABLE_FLOOR];
  }
}

/**
 * What `main()` runs (spec agent-samenvoegen AC-16): `beoordeelMerge`, then the hard refusals, the own-skills reason
 * (ADR 0129) and the head check. Also added when `beoordeelMerge` stops early.
 * @param {Api} api
 * @param {{ repo: string, number: number, head: string, branch: string, packages: string[] }} target
 * @returns {{ reasons: string[], notes?: string[] }}
 */
export function landReasons(api, { repo, number, head, branch, packages }) {
  const own = ownSkillsOutcome(api, { repo, number, head });
  const { excused } = own;
  /** @type {{ reasons: string[] }} */
  let base;
  try {
    base = judgeMerge(api, { repo, number, head, excused });
  } catch (error) {
    // A thrown read (e.g. of the tip of main) still lets AC-14 and AC-15 speak (AC-16).
    base = { reasons: [error instanceof Error ? error.message : String(error)] };
  }
  const reasons = [
    ...base.reasons,
    ...hardReasonsOf(api, { repo, number, excused }),
    ...own.reasons,
    ...reviewReasons(head, branch, packages),
  ];
  return own.notices.length === 0 ? { reasons } : { reasons, notes: own.notices };
}

/**
 * The whole verdict of `main()` (spec signal-answers/AC-17): the reasons of `landRedenen`, then those of the Signals
 * answers; the "not measured" relief only when `landRedenen` gave no notice. `packageText` `undefined` means the package
 * cannot be read. With a reason there are no notices.
 * @param {Api} api
 * @param {{ repo: string, number: number, head: string, branch: string, packages: string[], packageText: string | null | undefined }} target
 * @returns {{ reasons: string[], notes: string[] }}
 */
export function landVerdict(api, target) {
  const { repo, number, head, packageText } = target;
  const land = landReasons(api, target);
  // The own-skills notice (ADR 0129) ends the relief: intended, a PR that lands a skill gets no "not measured" relief.
  const reliefAllowed = land.notes === undefined;
  const signals =
    packageText === undefined
      ? { reasons: [SIGNALS_UNREADABLE], notes: [] }
      : signalOutcomeFrom(api, { repo, number, head, packageText, reliefAllowed });
  const reasons = [...land.reasons, ...signals.reasons];
  return { reasons, notes: reasons.length > 0 ? [] : [...(land.notes ?? []), ...signals.notes] };
}

const THREADS_UNREADABLE = 'the review threads cannot be read: the owner lands it';

/** The ids of `leerpunt.accounts` in `.claude/gates.json` on the tip of main; throws when they cannot be read. */
function answeringAccounts(/** @type {Api} */ api, /** @type {string} */ repo) {
  const mainSha = text(filePath(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
  if (!SHA.test(mainSha)) throw new Error('tip of main unreadable');
  const gates = dutchGates(fileAt(api, { repo, sha: mainSha, file: '.claude/gates.json' }));
  const accounts = filePath(gates, 'leerpunt', 'accounts');
  if (!Array.isArray(accounts)) throw new Error('no accounts');
  return new Set(accounts.map((account) => fieldOf(account, 'id')).filter((id) => typeof id === 'number'));
}

/** A review comment as the thread rule reads it; throws when a field it needs is missing. @param {unknown} item */
function reviewComment(item) {
  const [id, url, created] = [fieldOf(item, 'id'), fieldOf(item, 'html_url'), fieldOf(item, 'created_at')];
  const [userId, type] = [filePath(item, 'user', 'id'), filePath(item, 'user', 'type')];
  if (typeof id !== 'number' || typeof userId !== 'number' || typeof type !== 'string')
    throw new Error('comment unreadable');
  if (typeof url !== 'string' || typeof created !== 'string') throw new Error('comment unreadable');
  const outdated = fieldOf(item, 'subject_type') === 'line' && fieldOf(item, 'line') === null;
  return { id, url, created, userId, bot: type === 'Bot', outdated, root: fieldOf(item, 'in_reply_to_id') ?? null };
}

/** @typedef {ReturnType<typeof reviewComment>} ReviewComment */

/** Each root with its comments in the order they were made; throws on a reply without its root. */
function threadsOf(/** @type {ReviewComment[]} */ comments) {
  const roots = comments.filter((comment) => comment.root === null);
  const threads = new Map(roots.map((root) => [root.id, { root, comments: [root] }]));
  for (const comment of comments.filter((item) => item.root !== null)) {
    const thread = threads.get(Number(comment.root));
    if (thread === undefined) throw new Error('reply without its root');
    thread.comments.push(comment);
  }
  return [...threads.values()];
}

/** Opened by a bot, and outdated or answered by one of `accounts` after the last bot comment. */
function threadPasses(
  /** @type {{ root: ReviewComment, comments: ReviewComment[] }} */ { root, comments },
  /** @type {ReadonlySet<number>} */ accounts,
) {
  if (!root.bot) return false;
  if (root.outdated) return true;
  const inOrder = comments.toSorted((a, b) => a.created.localeCompare(b.created) || a.id - b.id);
  const afterBot = inOrder.slice(inOrder.findLastIndex((comment) => comment.bot) + 1);
  return afterBot.some((comment) => accounts.has(comment.userId));
}

/**
 * The thread rule (spec github-route/AC-11, ADR 0120 point 3): no reason when every review thread was opened by a bot and is
 * answered or outdated. Reads `leerpunt.accounts` on the tip of main first and the review comments last; never throws.
 * @param {Api} api @param {{ repo: string, number: number }} target @returns {string[]}
 */
export function threadReasons(api, { repo, number }) {
  try {
    const accounts = answeringAccounts(api, repo);
    const comments = all(api, `repos/${repo}/pulls/${String(number)}/comments`).map(reviewComment);
    const open = threadsOf(comments).filter((thread) => !threadPasses(thread, accounts));
    const first = open[0]?.root;
    if (first === undefined) return [];
    const reply = `pnpm pr:reply ${String(number)} ${String(first.id)} <body-file>`;
    const found = `review threads open: ${String(open.length)}, first ${first.url} (root ${String(first.id)})`;
    return [`${found}: answer with ${reply}`];
  } catch {
    return [THREADS_UNREADABLE];
  }
}

const ROUTE_UNREADABLE = 'the route of the PR cannot be read: the owner lands it';
const ROUTE_PROBLEMS = {
  missing: 'the PR description has no Route: line: add "Route: <lite|full|ultra>: <reason>" outside a comment',
  malformed: 'the PR description has a malformed Route: line: use "Route: <lite|full|ultra>: <reason>"',
  double: 'the PR description has more than one Route: line: keep one',
};

/**
 * The route line of the description on GitHub as a reason or a route (spec minimum-route/AC-2). Never throws.
 * @param {Api} api @param {{ repo: string, number: number }} target
 * @returns {{ reasons: string[], route: import('./route.mjs').Route | null }}
 */
function describedRoute(api, { repo, number }) {
  try {
    const body = fieldOf(api(`repos/${repo}/pulls/${String(number)}`), 'body');
    if (body !== null && typeof body !== 'string') return { reasons: [ROUTE_UNREADABLE], route: null };
    const line = routeLine(body ?? '');
    if ('problem' in line) return { reasons: [ROUTE_PROBLEMS[line.problem]], route: null };
    const reasons = line.route === 'ultra' ? ['the route of the PR is ultra: the owner lands it'] : [];
    return { reasons, route: line.route };
  } catch {
    return { reasons: [ROUTE_UNREADABLE], route: null };
  }
}

/**
 * The route line against `## Route` of the review package of the head (spec minimum-route/AC-13). No package, or an
 * unreadable one, gives nothing: the head check or the Signals reason refuses then.
 * @param {string | null | undefined} packageText @param {import('./route.mjs').Route | null} line null without a valid one
 * @returns {string[]}
 */
function reviewedReasons(packageText, line) {
  if (typeof packageText !== 'string') return [];
  const { chosen, minimum } = packagedRoute(packageText);
  if (minimum === 'ultra') return ['the minimum route is ultra: the owner lands it'];
  if (chosen === null || minimum === null)
    return ['the review package of the head names no route: package it again with --route'];
  if (line === null || !isLower(line, chosen)) return [];
  return [`the route line (${line}) is lower than the reviewed route (${chosen}): the route goes up, never down`];
}

/**
 * The route reasons of a PR.
 * @param {Api} api @param {{ repo: string, number: number, packageText: string | null | undefined }} target
 */
function routeReasons(api, target) {
  const { reasons, route } = describedRoute(api, target);
  return [...reasons, ...reviewedReasons(target.packageText, route)];
}

/** @typedef {ReturnType<typeof import('../../rails/hooks/lib/review-verdict.mjs').readVerdicts>} Verdicts */

/**
 * At most one reason from the recorded verdicts of a head (spec reviewer-verdict/AC-12); pure.
 * @param {Verdicts} verdicts @param {{ head: string, packageText: string | null | undefined }} target
 * @returns {string[]}
 */
export function verdictReasons(verdicts, { head, packageText }) {
  const short = head.slice(0, 7);
  if (verdicts === undefined) return [`the reviewer verdicts of the head ${short} cannot be read: the owner lands it`];
  const records = verdicts ?? [];
  if (records.some((record) => record.verdict === 'blocked'))
    return [
      `a reviewer blocked the head ${short}: fix it and have the new head reviewed, or send your answer to that same reviewer`,
    ];
  if (records.some((record) => record.verdict !== 'approved'))
    return [`the reviewer approved the head ${short} subject to runner checks: the owner lands it`];
  if (records.length === 0)
    return [
      `no reviewer verdict recorded for the head ${short}: have the agent reviewer review this head in a session with the project hooks, or the owner lands it`,
    ];
  // Without a package text the head check or the Signals reason refuses.
  if (typeof packageText !== 'string') return [];
  const hash = packageHash(packageText);
  if (records.some((record) => record.package === hash)) return [];
  return [
    `the review package of the head ${short} changed after the approval: have the agent reviewer review it again`,
  ];
}

/**
 * The recorded verdicts of a head in the git common directory (spec reviewer-verdict/AC-14); `undefined` when git fails.
 * @param {string} root @param {string} head
 * @returns {Verdicts}
 */
export function recordedVerdicts(root, head) {
  const common = gitText(root, ['rev-parse', '--git-common-dir']);
  return common === null ? undefined : readVerdicts(verdictsDir(path.resolve(root, common.trim())), head);
}

/**
 * The verdict part of `mergeVerdict`. Without a verdict folder, a docs-only PR that `landVerdict` passed with the "not
 * measured" notice (no hooks ran there) lands with a printed notice (spec reviewer-verdict/AC-15).
 * @param {{ reasons: string[], notes: string[] }} land @param {Parameters<typeof mergeVerdict>[1]} target
 * @returns {{ reasons: string[], notes: string[] }}
 */
function verdictOutcome(land, { verdicts, head, packageText }) {
  const relief =
    verdicts === null && land.reasons.length === 0 && land.notes.some((line) => line.startsWith(NOT_MEASURED));
  if (!relief) return { reasons: verdictReasons(verdicts, { head, packageText }), notes: [] };
  const notice = `NOT PROVEN (spec reviewer-verdict): no reviewer verdict for the head ${head.slice(0, 7)}, this clone has no verdict folder and the review package has no measurement data; accepted because the PR changes only documents`;
  return { reasons: [], notes: [notice] };
}

/**
 * What `main()` decides on: `landVerdict`, the route reason, the reviewer verdict, then `threadReasons` as the last read
 * before the merge call. With a reason there are no notices.
 * @param {Api} api @param {Parameters<typeof landVerdict>[1] & { verdicts?: Verdicts }} target
 * @returns {{ reasons: string[], notes: string[] }}
 */
export function mergeVerdict(api, target) {
  const land = landVerdict(api, target);
  const route = routeReasons(api, target);
  const verdict = verdictOutcome(land, target);
  const reasons = [...land.reasons, ...route, ...verdict.reasons, ...threadReasons(api, target)];
  return { reasons, notes: reasons.length > 0 ? [] : [...land.notes, ...verdict.notes] };
}

/**
 * The conditions of ADR 0069 point 3 and ADR 0093 point 3: mode, PR, path check, checks on the head, green main; no reasons
 * means merging. An unreadable or missing mode on main counts as `eigenaar`: never a crash, never a merge.
 * `excused`: see `padRedenen`.
 * @param {Api} api @param {{ repo: string, number: number, head: string, excused?: ReadonlySet<string> }} target
 * @returns {{ reasons: string[] }}
 */
export function judgeMerge(api, { repo, number, head, excused = new Set() }) {
  if (!SHA.test(head)) return { reasons: ['no valid local HEAD'] };
  const mainSha = text(filePath(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
  if (!SHA.test(mainSha)) return { reasons: ['the tip of main cannot be read'] };
  const gates = fileAt(api, { repo, sha: mainSha, file: '.claude/gates.json' });
  if (readMode(gates) !== 'niet-kritiek')
    return { reasons: ['the mode on main is not "niet-kritiek": the owner lands it'] };
  const required = requiredChecks(fileAt(api, { repo, sha: mainSha, file: '.claude/decisions.json' }));
  const pull = api(`repos/${repo}/pulls/${String(number)}`);
  const reasons = [
    ...prReasons(pull, { repo, head }),
    ...pathReasons(api, { repo, number, mainSha, gates, excused }),
    ...checkReasons(all(api, `repos/${repo}/commits/${head}/check-runs`, 'check_runs'), { names: required, sha: head }),
    // filter=all: also earlier attempts of a restarted check, so that a red first attempt stays visible (without a filter
    // GitHub gives only the last attempt per name; mainRedenen picks the last itself and looks at earlier red ones).
    ...mainReasons(all(api, `repos/${repo}/commits/${mainSha}/check-runs?filter=all`, 'check_runs'), {
      names: required,
      sha: mainSha,
    }),
  ];
  return { reasons };
}

/** The conditions of `beoordeelMerge`; an empty list means merging. @param {Api} api @param {{ repo: string, number: number, head: string }} target */
export function conditions(api, target) {
  return judgeMerge(api, target).reasons;
}

export const SAMPLE = 'Report this merge as a sample (ADR 0069 point 5).';

/**
 * The closing lines after a successful merge: the notice and the sample line (spec agent-samenvoegen AC-10). The script
 * does not count: the owner counts (ADR 0069 point 5).
 * @param {number} number @param {string} head
 */
export function closingLines(number, head) {
  return [
    `PR #${String(number)} merged at ${head}. Report PR and SHA in the thread and follow the CI on main (ADR 0069 point 5).`,
    SAMPLE,
  ];
}

/**
 * A 404 stays recognizable in the notice (`HTTP 404`, as `gh api` reports it on stderr): only there a missing
 * `.claude/gates.app.json` counts as empty. @param {string} endpoint @returns {unknown}
 */
export function gh(endpoint) {
  try {
    return JSON.parse(
      execFileSync('gh', ['api', endpoint], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: WITHOUT_BIN,
        timeout: 30_000,
        // A page of 100 review comments with their diff hunks can pass the default of 1 MiB.
        maxBuffer: 16 * 1024 * 1024,
      }),
    );
  } catch (error) {
    const notFound = text(fieldOf(error, 'stderr')).includes('(HTTP 404)');
    throw new Error(`GitHub cannot be read: ${endpoint}${notFound ? ' (HTTP 404)' : ''}`, { cause: error });
  }
}

/** `script`: the pnpm script in the usage line. @param {string[]} args */
export function numberFrom(args, script = 'pr:merge') {
  if (args.length !== 1 || !/^[1-9]\d*$/.test(args[0] ?? '')) throw new Error(`Usage: pnpm ${script} <nummer>`);
  return Number(args[0]);
}

function main() {
  const root = process.cwd();
  const number = numberFrom(process.argv.slice(2));
  // Refuses an origin that is not the repository the anchor names, before anything is read or written.
  const repo = repository(root, 'pr:merge');
  const head = gitText(root, ['rev-parse', 'HEAD'])?.trim() ?? '';
  const branch = branchOf(root);
  const found = readHeadPackage(path.join(root, PACKAGE_DIR), branch, head);
  const packageText = found === undefined ? undefined : (found?.text ?? null);
  const target = { repo, number, head, branch, packages: packageNames(root), packageText };
  const { reasons, notes } = mergeVerdict(gh, { ...target, verdicts: recordedVerdicts(root, head) });
  if (reasons.length > 0) throw new Error(`No merge (ADR 0069):\n${reasons.map((r) => `- ${r}`).join('\n')}`);
  for (const line of notes) console.log(line);
  execFileSync(
    'gh',
    [
      'api',
      '-X',
      'PUT',
      `repos/${repo}/pulls/${String(number)}/merge`,
      '-f',
      'merge_method=squash',
      '-f',
      `sha=${head}`,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'], env: WITHOUT_BIN },
  );
  console.log(closingLines(number, head).join('\n'));
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
