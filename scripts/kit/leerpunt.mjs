// Learning loop with evidence (ADR 0078, spec leerlus-bewijs; ADR 0081, spec leerlus-herzien): pure functions for the
// issue check (AC-5, AC-6) and the close verdict it gives from the section `## Leerpunt` in a PR description. Without
// dependencies: the workflow `leerpunt` runs this from main without install, like the guard (only `node:` and relative
// imports).
// English GitHub text (spec english-conversion-expand, deel H, AC-21/AC-22) is read through the shared word table and
// mapped to its Dutch form before any comparison (D2): returned values and messages stay Dutch.
import { alternation, canonical, conceptOf, pairAlternation } from '../../rails/hooks/lib/bilingual.mjs';
import { fieldOf } from './veld.mjs';

export { fieldOf } from './veld.mjs';

/** @typedef {{ label: string, mandatory: boolean, options: string[] }} Field */

/**
 * The two names of the lesson label (spec english-conversion-names, rule 5 point 7): every reader takes both, every
 * writer the first. An app on an older release writes only the first.
 * @type {readonly string[]}
 */
export const LESSON_LABELS = ['leerpunt', 'lesson'];

/** Whether a label name is that of a lesson. @param {unknown} name */
export const isLessonLabel = (name) => LESSON_LABELS.some((label) => label === name);

export const LADDER = ['Type', 'Check', 'Gouden pad of generator', 'Skill', 'Padregel', 'AGENTS.md'];
/** The place next to the ladder for dropping, simplifying or speeding up (ADR 0081 point 1); the choice list is `SPOTS`. */
export const DROP_SPOT = 'Schrappen of vereenvoudigen';
export const SPOTS = [DROP_SPOT, ...LADDER];
/** The three mandatory parts of `Onderbouwing` for `DROP_SPOT` (ADR 0081 point 2). */
export const RATIONALE = ['Meting', 'Overname', 'Terugval'];
const HEADING_SPOT = 'Voorstel voor de plek';
const HEADING_RATIONALE = 'Onderbouwing';
export const NO_ANSWER = '_No response_';
export const COMMENT_INCOMPLETE = 'Dit leerpunt volgt het sjabloon niet:';
export const COMMENT_WITHOUT_EVIDENCE =
  'Closed without closing evidence (ADR 0078): no merged PR with a section Leerpunt for this issue and no comment "achterhaald: <reden>".';

/** The Dutch word of a word of the concept, or the word itself (D2). @param {string} name @param {string} word */
const nl = (name, word) => canonical(name, word) ?? word;

/** @param {string} value */
function unquote(value) {
  const t = value.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t;
}

/**
 * The fields of `.github/ISSUE_TEMPLATE/leerpunt.yml` in the fixed layout that `leerpunt-sjabloon.test.ts` guards: per
 * field the label, whether it is mandatory and the options of a choice list. An English label or option is returned in its
 * Dutch form (D2; spec english-conversion-strings, part Z), so a form in either language checks bodies in both.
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
  return fields.map(({ label, mandatory, options }) => {
    const dutch = nl('issueFormHeading', label);
    const choice = CHOICE_WORDS.get(dutch);
    return {
      label: dutch,
      mandatory,
      options: choice === undefined ? options : options.map((option) => nl(choice, option)),
    };
  });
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

/** The issue-form headings whose value is a choice with English options (AC-22), and the concept of those options. */
const CHOICE_WORDS = new Map([
  ['Soort', 'lessonKind'],
  [HEADING_SPOT, 'lessonPlace'],
]);

/**
 * The `### ` headings of an issue body with English headings, kind options and place values in their Dutch form (D2);
 * `source` keeps the heading as written.
 * @param {string} body @returns {{ heading: string, value: string, source: string }[]}
 */
function canonicalHeadings(body) {
  return bodyHeadings(body).map(({ heading, value }) => {
    const dutch = nl('issueFormHeading', heading);
    const choice = CHOICE_WORDS.get(dutch);
    return { heading: dutch, value: choice === undefined ? value : nl(choice, value), source: heading };
  });
}

/**
 * One error per issue-form heading given in both its Dutch and its English form (D23). The spec message names the issue
 * (`issue #<n>: …`); the check passes the number, and a caller without one (a unit test) gets `issue: …`.
 * @param {{ source: string }[]} headings @param {number} [number] @returns {string[]}
 */
function duplicateHeadings(headings, number) {
  const sources = new Set(headings.map(({ source }) => source));
  const issue = number === undefined ? 'issue' : `issue #${String(number)}`;
  return conceptOf('issueFormHeading')
    .pairs.filter(([dutch, english]) => sources.has(dutch) && sources.has(english))
    .map(([dutch, english]) => `${issue}: heading "### ${dutch}" and "### ${english}" both present`);
}

/** @param {string} value */
function empty(value) {
  return value === '' || value === NO_ANSWER;
}

/**
 * The errors of a lesson issue against the template (AC-5): missing heading, empty mandatory value, unknown value in a
 * choice list, wrong order. Empty = the issue holds. English headings and options count as their Dutch form; a
 * heading in both forms is an error (spec english-conversion-expand, AC-22, D23).
 * @param {string} body @param {Field[]} fields @param {number} [number] the issue number for the D23 message
 * @returns {string[]}
 */
export function checkBody(body, fields, number) {
  const headings = canonicalHeadings(body);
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
  return [...duplicateHeadings(headings, number), ...errors, ...rationaleErrors(headings)];
}

/** @param {{ heading: string, value: string }[]} headings @param {string} name */
function valueFor(headings, name) {
  return headings.find(({ heading }) => heading === name)?.value ?? '';
}

/** A rationale part at the start of a line, Dutch or English (`Metrics:`, `Takeover:`, `Fallback:`). */
const PART = new RegExp(`^${alternation('rationalePart')}`);

/**
 * With place `Schrappen of vereenvoudigen`, `Onderbouwing` must have a line `<deel>: <tekst>` per part, also after `- `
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
        .trim()
        .replace(PART, (part) => nl('rationalePart', part)),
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
 * after the value or chose a place value as Soort, and the error line alone did not say what was allowed.
 * @param {string[]} errors @param {Field[]} fields @returns {string[]}
 */
function choiceHints(errors, fields) {
  // The error line in either language: English from checkBody, Dutch from before phase 6 (spec
  // english-conversion-strings, D8 K1: no phase 6 part removes a Dutch form from a reader).
  const unknown = (/** @type {string} */ f, /** @type {string} */ label) =>
    f === `unknown value for ${label}` || f.startsWith(`onbekende waarde bij ${label}: `);
  return fields
    .filter((field) => field.options.length > 0 && errors.some((f) => unknown(f, field.label)))
    .map(
      (field) =>
        `For ${field.label} choose exactly one of: ${field.options.map((o) => `\`${o}\``).join(', ')}; put an explanation under Bron or Onderbouwing, not after the value.`,
    );
}

const LINE = new RegExp(
  `^\\s*[-*]\\s+#(\\d+):\\s*${pairAlternation('lessonSection', 'trede')}\\s+.+?;\\s*${pairAlternation('lessonSection', 'bewijs')}\\s+.+?\\s*$`,
);
/** `## Leerpunt` or `## Lesson`, exactly. */
const HEADING_LESSON = new RegExp(`^##\\s+${pairAlternation('lessonSection', 'Leerpunt')}\\s*$`);

/**
 * The lines from the section `## Leerpunt` of a PR description: `- #<nr>: trede <trede>; bewijs <evidence>`, for the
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
 * The GitHub id of one element of `leerpunt.accounts` (spec leerlus-bewijs AC-22), or null when the element is not
 * exactly `{ id: <positief geheel getal>, login: <tekst> }`.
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
 * The owner ids from `leerpunt.accounts` of .claude/gates.json (AC-22), or null when the list is missing, empty or has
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

/** `achterhaald: <reden>` or `outdated: <reden>` (spec english-conversion-expand, AC-22), in any case. */
const OUTDATED = new RegExp(`^\\s*${pairAlternation('ownerComment', 'achterhaald:')}\\s*\\S`, 'i');

/**
 * The close verdict (AC-6): a merged PR that closes the issue with a line for this number in `## Leerpunt`, or a comment
 * `achterhaald: <reden>` from an owner account in `accounts` (AC-22).
 * @param {number} number
 * @param {{ prs: { merged: boolean, body: string }[], comments: Comment[], accounts?: unknown }} source
 * @returns {'bewijs' | 'achterhaald' | 'zonder-bewijs'}
 */
export function closingVerdict(number, { prs, comments, accounts }) {
  const withEvidence = prs.some(
    ({ merged, body }) => merged && readLessonSection(body).some((line) => line.number === number),
  );
  if (withEvidence) return 'bewijs';
  const ids = ownerIds(accounts);
  const outdated = comments.some((c) => OUTDATED.test(c.body) && fromOwner(ids, c));
  return outdated ? 'achterhaald' : 'zonder-bewijs';
}

/**
 * The `data` part of a GraphQL response, or an error. On an error GitHub often gives HTTP 200 with `errors`; without this
 * check missing data would count as an empty list and a mandatory check would pass silently.
 * @param {unknown} answer @param {string[]} path keys under `data` that must be there @returns {unknown}
 */
export function graphqlData(answer, path) {
  const errors = list(fieldOf(answer, 'errors'));
  if (errors.length > 0)
    throw new Error(`GraphQL: ${errors.map((f) => String(fieldOf(f, 'message') ?? 'fout')).join('; ')}`);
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
