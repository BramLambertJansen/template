// A status is derived. Only the content outside that one line gets a digest (ADR 0046).
import { createHash } from 'node:crypto';
import { AC_NR } from './ac-id.mjs';
import { proseLines } from './document-words.mjs';
import { alternation, canonical, escape } from './parsed-words.mjs';

const SPEC_STATES = new Set(['proposed', 'approved', 'withdrawn']);
const ADR_STATES = new Set(['proposed', 'accepted', 'withdrawn']);

/**
 * A spec in `docs/specs/`, `docs/specs/archief/` or `docs/template/specs/`, an ADR in `docs/adr/`, `docs/adr/archief/` or
 * `docs/template/adr/` (framework §10, ADR 0080, ADR 0089 point 1). @param {string} file
 */
export function documentKind(file) {
  if (/^docs\/(?:template\/specs|specs(?:\/archief)?)\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(file)) return 'spec';
  if (/^docs\/(?:template\/adr|adr(?:\/archief)?)\/\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(file)) return 'adr';
  return null;
}

const ARCHIVES = [['docs/adr/archief/', 'docs/adr/'], ['docs/specs/archief/', 'docs/specs/']];

/** An archived ADR or archived spec: never changes or disappears, not even with a record (framework §10, ADR 0080). @param {string} file */
export function isArchive(file) {
  return documentKind(file) !== null && ARCHIVES.some(([archive]) => file.startsWith(archive ?? ''));
}

/** The directory an archive path moves from (`docs/adr/` or `docs/specs/`), or null for a path outside the archive. @param {string} file */
export function archiveSource(file) {
  if (!isArchive(file)) return null;
  const [archive = '', map = ''] = ARCHIVES.find(([prefix]) => file.startsWith(prefix ?? '')) ?? [];
  return `${map}${file.slice(archive.length)}`;
}

/** The marker of an AC that still has to be built in a built spec (ADR 0080 point 4). */
export const MARKING = ' (not yet built)';
const AC_LINE = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*\\/${AC_NR})\\*\\*(${escape(MARKING)})?`,
  'gm',
);

/**
 * The AC ids a spec defines (`- **<ns>/AC-n**`, also `AC-nb`: gebouwd-zonder-nummer/AC-30), with or without a
 * marker (ADR 0080).
 * @param {string} text @returns {{ all: Set<string>, marked: Set<string> }}
 */
export function acIds(text) {
  const lines = [...text.replaceAll('\r\n', '\n').matchAll(AC_LINE)];
  return {
    all: new Set(lines.map((match) => match[1] ?? '')),
    marked: new Set(lines.filter((match) => match[2] !== undefined).map((match) => match[1] ?? '')),
  };
}

/** @param {string} kind @param {string} status */
export function validStatus(kind, status) {
  return kind === 'spec' ? SPEC_STATES.has(status) :
    kind === 'adr' && (ADR_STATES.has(status) || /^superseded by \d{4}$/.test(status));
}

const SPEC_STATUS = new RegExp(`^status: (${alternation('specStatus')})(?:\\s+#.*)?$`);
const ADR_STATUS = new RegExp(`^Status: (${alternation('adrStatus')})(?: (\\d{4}))?(?:\\s+(?:#|—|\\().*)?$`);
/** @param {string} label @param {string} concept */
const unknownAfter = (label, concept) =>
  new RegExp(`^${label}[ \\t]*(?!${alternation(concept)}(?![\\p{L}\\p{N}_-]))(\\S+)`, 'u');
const UNKNOWN_STATUS = { spec: unknownAfter('status:', 'specStatus'), adr: unknownAfter('Status:', 'adrStatus') };

/**
 * The first word of a status line that is no status of a spec or an ADR, or null. Every status line outside fenced code
 * counts, so a second line hides nothing (spec english-conversion-contract, AC-3).
 * @param {string} file @param {string} text @returns {string | null}
 */
export function unknownStatus(file, text) {
  const kind = documentKind(file) ?? (/^docs\/(?:template\/)?specs\//.test(file) ? 'spec' : null);
  if (kind === null) return null;
  return (
    proseLines(text)
      .map((line) => UNKNOWN_STATUS[kind].exec(line)?.[1])
      .find((word) => word !== undefined) ?? null
  );
}

/**
 * The status lines outside fenced code are literally the same, so a change elsewhere does not write the status (spec
 * english-conversion-contract, AC-3). @param {string} file @param {string | null} before @param {string | null} after
 */
export function sameStatusLines(file, before, after) {
  const label = documentKind(file) === 'adr' ? 'Status:' : 'status:';
  const read = (/** @type {string} */ text) => proseLines(text).filter((line) => line.startsWith(label)).join('\n');
  return before !== null && after !== null && read(before) === read(after);
}

/** The new text; an unchanged line with a word outside the list keeps the reading it has on the base.
 * @param {string} file @param {string | null} before @param {string} after */
export const nextInfo = (file, before, after) =>
  documentInfo(file, after, { onBase: sameStatusLines(file, before, after) });

/** @param {string} kind @param {string} line */
function statusValue(kind, line) {
  if (kind === 'spec') return canonical('specStatus', SPEC_STATUS.exec(line)?.[1] ?? '') ?? null;
  const match = ADR_STATUS.exec(line);
  const word = canonical('adrStatus', match?.[1] ?? '');
  if (word === undefined) return null;
  const number = match?.[2];
  if (word === 'superseded by') return number === undefined ? null : `${word} ${number}`;
  return number === undefined ? word : null;
}

/** @param {string[]} lines @param {number} statusIndex */
function validFrontmatter(lines, statusIndex) {
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || statusIndex === 0 || statusIndex >= end) return false;
  const fields = lines.slice(1, end).filter((line) => line !== '' && !line.startsWith('#'));
  if (fields.some((line) => !/^[a-z][a-z0-9-]*: .+$/.test(line))) return false;
  const names = fields.map((line) => line.split(':')[0]);
  return new Set(names).size === names.length;
}

/**
 * The shape around the status line: a spec with valid front matter, an ADR with the status line right below the title.
 * @param {{ kind: 'spec' | 'adr', lines: string[], index: number }} doc
 */
function validShape({ kind, lines, index }) {
  if (kind === 'spec') return validFrontmatter(lines, index);
  return /^# \d{4} — /.test(lines[0] ?? '') && index <= 5 && lines.slice(1, index).every((line) => line === '');
}

/**
 * Kind, status and digest of a spec or ADR; null when it is none or its header cannot be read. `onBase`: a word outside the
 * list counts as decided there, so an old document never becomes free to rewrite (spec english-conversion-contract, AC-3).
 * @param {string} file @param {string} text @param {{ onBase?: boolean }} [options]
 */
export function documentInfo(file, text, { onBase = false } = {}) {
  const kind = documentKind(file);
  if (kind === null) return null;
  const normalized = text.replaceAll('\r\n', '\n');
  const label = kind === 'spec' ? 'status:' : 'Status:';
  const lines = normalized.split('\n');
  const positions = lines.flatMap((line, index) => line.startsWith(label) ? [index] : []);
  const index = positions[0];
  if (positions.length !== 1 || index === undefined) return null;
  if (!validShape({ kind, lines, index })) return null;
  const line = lines[index] ?? '';
  const decided = onBase && UNKNOWN_STATUS[kind].test(line) ? (kind === 'spec' ? 'approved' : 'accepted') : null;
  const status = decided ?? statusValue(kind, line);
  if (status === null) return null;
  lines.splice(index, 1);
  // The marker does not count: only removing it is no change of content (ADR 0080 point 4).
  const content = lines.join('\n');
  const canonical = kind !== 'spec' ? content : content.replaceAll(AC_LINE, (line, _id, marking) =>
    marking === undefined ? line : line.slice(0, -marking.length));
  const digest = createHash('sha256').update(canonical).digest('hex');
  return { kind, status, digest, canonical };
}

/** `(YYYY-MM-DD)` with a date that exists in the calendar. @param {string} part */
function existingDate(part) {
  const date = /^\((\d{4})-(\d{2})-(\d{2})\)$/.exec(part);
  if (date === null) return false;
  const [year, month, day] = [date[1], date[2], date[3]].map(Number);
  const time = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day ?? 0));
  return time.getUTCFullYear() === year && time.getUTCMonth() + 1 === month && time.getUTCDate() === day;
}

/** The message of the role gate for A4 (ADR 0046 point 2). */
export const A4_MESSAGE =
  'only the architect or the main session may rewrite an accepted ADR or delete an ADR with an owner status (in the template in every PR, in an app only in a decision PR), and a rewritten ADR gets a revision line (`Revised: YYYY-MM-DD: what`); a superseded or replaced ADR does not change in an app (in the template it is removed, R-CI-06) and an ADR never goes back to proposed; otherwise you write a new ADR that replaces it (`superseded by NNNN`) (A4, ADR 0046 point 2, R-CI-05)';

const REVISED = new RegExp(`^${alternation('revisionLabel')} (\\d{4}-\\d{2}-\\d{2})(?: \\(#[1-9]\\d*\\))?: \\S.*$`);

/**
 * Valid revision lines (`Revised: YYYY-MM-DD: what`, an existing date; a PR number `(#NNN)` after the date is still allowed,
 * ADR 0097). @param {string} text
 */
function revisions(text) {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  return new Set(
    lines.flatMap((line) => {
      const match = REVISED.exec(line);
      return match === null || !existingDate(`(${match[1] ?? ''})`) ? [] : [line];
    }),
  );
}

/**
 * An accepted ADR that stays accepted with other content: the rewrite from A4 (in the template in every PR, in an app only
 * in a decision PR; R-CI-05).
 * @param {string} file @param {string | null} before @param {string | null} after
 */
export function isRewrite(file, before, after) {
  const old = before === null ? null : documentInfo(file, before, { onBase: true });
  const fresh = after === null ? null : nextInfo(file, before, after);
  const headingNumber = (/** @type {string} */ text) => /^# (\d{4}) — /.exec(text)?.[1];
  return old?.kind === 'adr' && old.status === 'accepted' && fresh?.status === 'accepted' &&
    old.digest !== fresh.digest && headingNumber(before ?? '') === headingNumber(after ?? '');
}

/** Every old valid revision line is still there, and at least one was added. @param {string} before @param {string} after */
function newRevisionLine(before, after) {
  const old = revisions(before);
  const fresh = revisions(after);
  return [...old].every((line) => fresh.has(line)) && fresh.size > old.size;
}

/**
 * How a document may change without a record (ADR 0046 point 1, 2 and 5). Pure; `before`/`after` are the full texts.
 * - `free`: no owner decision (proposal, or nothing substantial changed);
 * - `a4`: an ADR with an owner status changes content or goes back to proposed, or an archived ADR changes;
 * - `revised`: an accepted ADR stays accepted with other content and a new revision line (in an app only in a decision PR);
 * - `decision`: an owner status that the owner's merge decides (`new`: a new document or from a proposal);
 * - `refused`: another transition (e.g. withdrawn back to approved); only with a record.
 * @param {string} file @param {string | null} before @param {string} after
 * @returns {{ result: 'free' | 'a4' | 'revised' | 'built' | 'decision' | 'refused', fresh: boolean }}
 */
export function decideTransition(file, before, after) {
  const old = before === null ? null : documentInfo(file, before, { onBase: true });
  const newInfo = nextInfo(file, before, after);
  const out = (/** @type {'free' | 'a4' | 'revised' | 'decision' | 'refused'} */ result, fresh = false) => ({ result, fresh });
  // The archive is entered only via a byte-equal move (the role gate refuses every other write there; after that the path
  // check of the merge script refuses, a safety net, R-ROLE-10 and ADR 0093); every other change is A4.
  if (isArchive(file)) return out(before === after ? 'free' : 'a4');
  if (before !== null && isRewrite(file, before, after)) return out(newRevisionLine(before, after) ? 'revised' : 'a4');
  if (old?.kind === 'adr' && old.status !== 'proposed' &&
    (newInfo === null || old.digest !== newInfo.digest || newInfo.status === 'proposed'))
    return out('a4');
  if (newInfo === null || (before !== null && old === null)) return out('refused');
  if (newInfo.status === 'proposed' || (old?.status === newInfo.status && old.digest === newInfo.digest)) return out('free');
  if (old === null || old.status === 'proposed') return out('decision', true);
  return permittedWithoutRecord(old.status, newInfo.status, newInfo.kind) ? out('decision') : out('refused');
}

/**
 * ADR accepted → superseded/withdrawn; spec approved → withdrawn; content of an approved spec, and the content of a
 * withdrawn spec (status stays `withdrawn`; spec rolhek-lezen/AC-19, OV-2). A withdrawn ADR does not get here: that is `a4`.
 * @param {string} from @param {string} to @param {string} kind
 */
function permittedWithoutRecord(from, to, kind) {
  if (kind === 'adr') return from === 'accepted' && (to === 'withdrawn' || /^superseded by \d{4}$/.test(to));
  if (to === 'withdrawn') return from === 'approved' || from === 'withdrawn';
  return from === 'approved' && to === 'approved';
}
