// Learning loop with evidence (ADR 0078, spec leerlus-bewijs; ADR 0081, spec leerlus-herzien): pure functions for the
// issue check (AC-5, AC-6) and the close verdict it gives from the section `## Lesson` in a PR description. Without
// dependencies: the workflow `lesson` runs this from main without install, like the guard (only `node:` and relative
// imports).
// The words of the GitHub text come from the shared word list.
import { wordPattern } from '../../rails/hooks/lib/parsed-words.mjs';
import { fieldOf } from './field.mjs';

export { fieldOf } from './field.mjs';

/** @typedef {{ label: string, mandatory: boolean, options: string[] }} Field */

export const LESSON_LABEL = 'lesson';

/** Whether a label name is that of a lesson. @param {unknown} name */
export const isLessonLabel = (name) => name === LESSON_LABEL;

export const LADDER = ['Type', 'Check', 'Golden path or generator', 'Skill', 'Path rule', 'AGENTS.md'];
/** The place next to the ladder for dropping, simplifying or speeding up (ADR 0081 point 1); the choice list is `SPOTS`. */
export const DROP_SPOT = 'Remove or simplify';
export const SPOTS = [DROP_SPOT, ...LADDER];
/** The three mandatory parts of `Rationale` for `DROP_SPOT` (ADR 0081 point 2). */
export const RATIONALE = ['Metrics', 'Takeover', 'Fallback'];
const HEADING_SPOT = 'Proposed place';
const HEADING_RATIONALE = 'Rationale';
export const NO_ANSWER = '_No response_';
export const COMMENT_INCOMPLETE = 'This lesson does not follow the template:';
export const COMMENT_WITHOUT_EVIDENCE =
  'Closed without closing evidence (ADR 0078): no merged PR with a section Lesson for this issue and no comment "outdated: <reason>".';

/** @param {string} value */
function unquote(value) {
  const t = value.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t;
}

/**
 * The fields of `.github/ISSUE_TEMPLATE/lesson.yml` in the fixed layout that `lesson-template.test.ts` guards: per
 * field the label, whether it is mandatory and the options of a choice list.
 * @param {string} text @returns {Field[]}
 */
export function readTemplate(text) {
  /** @type {Field[]} */
  const fields = [];
  let inOptions = false;
  for (const line of text.split('\n')) {
    const current = fields.at(-1);
    if (/^ {2}- type: /.test(line)) fields.push({ label: '', mandatory: false, options: [] });
    else if (current === undefined) continue;
    else if (/^ {6}options:\s*$/.test(line)) inOptions = true;
    else if (inOptions && /^ {8}- /.test(line)) current.options.push(unquote(line.replace(/^ {8}- /, '')));
    else {
      inOptions = false;
      const label = /^ {6}label: (.+)$/.exec(line);
      if (label !== null) current.label = unquote(label[1] ?? '');
      if (/^ {6}required: true\s*$/.test(line)) current.mandatory = true;
    }
  }
  return fields;
}

/**
 * The `### ` headings of an issue body with their value, in order.
 * @param {string} body @returns {{ heading: string, value: string }[]}
 */
export function bodyHeadings(body) {
  const parts = body.replaceAll('\r\n', '\n').split(/^### /m).slice(1);
  return parts.map((part) => {
    const [heading = '', ...rest] = part.split('\n');
    return { heading: heading.trim(), value: rest.join('\n').trim() };
  });
}

/** @param {string} value */
function empty(value) {
  return value === '' || value === NO_ANSWER;
}

/**
 * The errors of a lesson issue against the template (AC-5): missing heading, empty mandatory value, unknown value in a
 * choice list, wrong order. Empty = the issue holds.
 * @param {string} body @param {Field[]} fields
 * @returns {string[]}
 */
export function checkBody(body, fields) {
  const headings = bodyHeadings(body);
  const names = headings.map(({ heading }) => heading);
  /** @type {string[]} */
  const errors = [];
  let previous = -1;
  for (const field of fields) {
    const index = names.indexOf(field.label);
    const found = headings[index];
    if (found === undefined) {
      if (field.mandatory) errors.push(`missing: ${field.label}`);
      continue;
    }
    if (index < previous) errors.push(`order: ${field.label}`);
    previous = Math.max(previous, index);
    if (field.mandatory && empty(found.value)) errors.push(`empty: ${field.label}`);
    else if (field.options.length > 0 && !empty(found.value) && !field.options.includes(found.value))
      errors.push(`unknown value for ${field.label}`);
  }
  return [...errors, ...rationaleErrors(headings)];
}

/** @param {{ heading: string, value: string }[]} headings @param {string} name */
function valueFor(headings, name) {
  return headings.find(({ heading }) => heading === name)?.value ?? '';
}

/**
 * With place `Remove or simplify`, `Rationale` must have a line `<part>: <text>` per part, also after `- `
 * or with `**` or after `1. ` (spec leerlus-herzien AC-2). With another place: no requirement.
 * @param {{ heading: string, value: string }[]} headings @returns {string[]}
 */
function rationaleErrors(headings) {
  if (valueFor(headings, HEADING_SPOT) !== DROP_SPOT) return [];
  const lines = valueFor(headings, HEADING_RATIONALE)
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*(?:[-*]|\d+\.)\s+/, '')
        .replaceAll('**', '')
        .trim(),
    );
  const has = (/** @type {string} */ part) =>
    lines.some((line) => line.startsWith(`${part}:`) && line.slice(part.length + 1).trim() !== '');
  return RATIONALE.filter((part) => !has(part)).map((part) => `rationale missing: ${part}`);
}

/** @param {string[]} errors @param {Field[]} [fields] for a hint per choice field with an unknown value */
export function commentIncomplete(errors, fields = []) {
  return [COMMENT_INCOMPLETE, '', ...errors.map((error) => `- ${error}`), ...choiceHints(errors, fields)].join('\n');
}

/**
 * Per choice field with an unknown value one hint with the allowed options (lesson #759): agents added an explanation
 * after the value or chose a place value as Kind, and the error line alone did not say what was allowed.
 * @param {string[]} errors @param {Field[]} fields @returns {string[]}
 */
function choiceHints(errors, fields) {
  return fields
    .filter((field) => field.options.length > 0 && errors.includes(`unknown value for ${field.label}`))
    .map(
      (field) =>
        `For ${field.label} choose exactly one of: ${field.options.map((o) => `\`${o}\``).join(', ')}; put an explanation under Source or Rationale, not after the value.`,
    );
}

const LINE = new RegExp(
  `^\\s*[-*]\\s+#(\\d+):\\s*${wordPattern('lessonSection', 'step')}\\s+.+?;\\s*${wordPattern('lessonSection', 'evidence')}\\s+.+?\\s*$`,
);
/** `## Lesson`, exactly. */
const HEADING_LESSON = new RegExp(`^##\\s+${wordPattern('lessonSection', 'Lesson')}\\s*$`);

/**
 * The lines from the section `## Lesson` of a PR description: `- #<nr>: step <step>; evidence <evidence>`, for the
 * issue check.
 * @param {string} body @returns {{ number: number }[]}
 */
export function readLessonSection(body) {
  const lines = body.replaceAll('\r\n', '\n').split('\n');
  const start = lines.findIndex((line) => HEADING_LESSON.test(line));
  if (start === -1) return [];
  /** @type {{ number: number }[]} */
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    const m = LINE.exec(line);
    if (m !== null) out.push({ number: Number(m[1]) });
  }
  return out;
}

/** @typedef {{ body: string, association: string, id?: unknown }} Comment */

/**
 * The GitHub id of one element of `lesson.accounts` (spec leerlus-bewijs AC-22), or null when the element is not
 * exactly `{ id: <positive whole number>, login: <text> }`.
 * @param {unknown} element @returns {number | null}
 */
function accountId(element) {
  if (typeof element !== 'object' || element === null || Array.isArray(element)) return null;
  if (Object.keys(element).sort().join(',') !== 'id,login') return null;
  const id = fieldOf(element, 'id');
  if (typeof fieldOf(element, 'login') !== 'string' || typeof id !== 'number') return null;
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * The owner ids from `lesson.accounts` of .claude/gates.json (AC-22), or null when the list is missing, empty or has
 * one invalid element. Shared by the issue check (fail closed) and `check-docs` (shape rule).
 * @param {unknown} accounts @returns {Set<number> | null}
 */
export function ownerIds(accounts) {
  if (!Array.isArray(accounts) || accounts.length === 0) return null;
  /** @type {Set<number>} */
  const ids = new Set();
  for (const element of accounts) {
    const id = accountId(element);
    if (id === null) return null;
    ids.add(id);
  }
  return ids;
}

/**
 * Does this comment count as one from an owner account (AC-22)? Only `id` (`user.id`) decides; `association` does not.
 * @param {Set<number> | null} ids from `ownerIds` @param {Comment} comment
 */
export function fromOwner(ids, comment) {
  return ids !== null && typeof comment.id === 'number' && ids.has(comment.id);
}

/** `outdated: <reason>`, in any case. */
const OUTDATED = new RegExp(`^\\s*${wordPattern('ownerComment', 'outdated:')}\\s*\\S`, 'i');

/**
 * The close verdict (AC-6): a merged PR that closes the issue with a line for this number in `## Lesson`, or a comment
 * `outdated: <reason>` from an owner account in `accounts` (AC-22).
 * @param {number} number
 * @param {{ prs: { merged: boolean, body: string }[], comments: Comment[], accounts?: unknown }} source
 * @returns {'evidence' | 'outdated' | 'without-evidence'}
 */
export function closingVerdict(number, { prs, comments, accounts }) {
  const withEvidence = prs.some(
    ({ merged, body }) => merged && readLessonSection(body).some((line) => line.number === number),
  );
  if (withEvidence) return 'evidence';
  const ids = ownerIds(accounts);
  const outdated = comments.some((c) => OUTDATED.test(c.body) && fromOwner(ids, c));
  return outdated ? 'outdated' : 'without-evidence';
}

/**
 * The `data` part of a GraphQL response, or an error. On an error GitHub often gives HTTP 200 with `errors`; without this
 * check missing data would count as an empty list and a mandatory check would pass silently.
 * @param {unknown} answer @param {string[]} path keys under `data` that must be there @returns {unknown}
 */
export function graphqlData(answer, path) {
  const errors = list(fieldOf(answer, 'errors'));
  if (errors.length > 0)
    throw new Error(`GraphQL: ${errors.map((f) => String(fieldOf(f, 'message') ?? 'error')).join('; ')}`);
  let part = fieldOf(answer, 'data');
  for (const key of path) {
    part = fieldOf(part, key);
    if (typeof part !== 'object' || part === null) throw new Error(`GraphQL: no ${key} in the response`);
  }
  return fieldOf(answer, 'data');
}

/** @param {unknown} value @returns {unknown[]} */
export function list(value) {
  return Array.isArray(value) ? value : [];
}
