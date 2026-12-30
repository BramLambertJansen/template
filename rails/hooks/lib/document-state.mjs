// A status is derived. Only the content outside that one line gets a digest (ADR 0046).
import { createHash } from 'node:crypto';
import { AC_NR } from './ac-id.mjs';
import { alternation, canonical } from './bilingual.mjs';
import { bothNames, eitherName } from './document-words.mjs';

const SPEC_STATES = new Set(['voorstel', 'goedgekeurd', 'gebouwd', 'vervallen']);
const ADR_STATES = new Set(['voorgesteld', 'geaccepteerd', 'vervallen']);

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
export const MARKING = ' (nog niet gebouwd)';
// The marker is read in Dutch and English (spec english-conversion-expand/AC-33); tools write the Dutch MARKERING.
const AC_LINE = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*\\/${AC_NR})\\*\\*( ${eitherName('pathMarker', MARKING.trim())})?`,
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
    kind === 'adr' && (ADR_STATES.has(status) || /^vervangen door \d{4}$/.test(status));
}

const SPEC_STATUS = new RegExp(`^status: (${alternation('specStatus')}|gebouwd)(?:\\s+#.*)?$`);
const ADR_STATUS = new RegExp(`^Status: (${alternation('adrStatus')})(?: (\\d{4}))?(?:\\s+(?:#|—|\\().*)?$`);

/**
 * An old `status: gebouwd` (with any comment) is the owner status `goedgekeurd`; built follows from the AC coverage
 * (ADR 0104, gebouwd-zonder-nummer/AC-17; `ownerStatus` in ./ac-coverage.mjs reads the same). An English status maps
 * to its Dutch word before any comparison (spec english-conversion-expand/AC-5, decision D2); `built` is no status (D7).
 * @param {string} kind @param {string} line
 */
function statusValue(kind, line) {
  if (kind === 'spec') {
    const value = SPEC_STATUS.exec(line)?.[1];
    return value === undefined ? null : value === 'gebouwd' ? 'goedgekeurd' : (canonical('specStatus', value) ?? null);
  }
  const match = ADR_STATUS.exec(line);
  const word = canonical('adrStatus', match?.[1] ?? '');
  if (word === undefined) return null;
  const number = match?.[2];
  if (word === 'vervangen door') return number === undefined ? null : `${word} ${number}`;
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
 * The shape around the status line: a spec with valid front matter and without a key or heading in both languages (spec
 * english-conversion-expand/AC-34), an ADR with the status line right below the title.
 * @param {{ kind: 'spec' | 'adr', file: string, normalized: string, lines: string[], index: number }} doc
 */
function validShape({ kind, file, normalized, lines, index }) {
  if (kind === 'spec') return validFrontmatter(lines, index) && bothNames(file, normalized).length === 0;
  return /^# \d{4} — /.test(lines[0] ?? '') && index <= 5 && lines.slice(1, index).every((line) => line === '');
}

/** @param {string} file @param {string} text */
export function documentInfo(file, text) {
  const kind = documentKind(file);
  if (kind === null) return null;
  const normalized = text.replaceAll('\r\n', '\n');
  const label = kind === 'spec' ? 'status:' : 'Status:';
  const lines = normalized.split('\n');
  const positions = lines.flatMap((line, index) => line.startsWith(label) ? [index] : []);
  const index = positions[0];
  if (positions.length !== 1 || index === undefined) return null;
  if (!validShape({ kind, file, normalized, lines, index })) return null;
  const status = statusValue(kind, lines[index] ?? '');
  if (status === null) return null;
  lines.splice(index, 1);
  // The marker does not count: only removing it is no change of content (ADR 0080 point 4).
  const content = lines.join('\n');
  const canonical = kind !== 'spec' ? content : content.replaceAll(AC_LINE, (line, _id, marking) =>
    marking === undefined ? line : line.slice(0, -marking.length));
  const digest = createHash('sha256').update(canonical).digest('hex');
  return { kind, status, digest, canonical };
}

/** `(JJJJ-MM-DD)` with a date that exists in the calendar. @param {string} part */
function existingDate(part) {
  const date = /^\((\d{4})-(\d{2})-(\d{2})\)$/.exec(part);
  if (date === null) return false;
  const [year, month, day] = [date[1], date[2], date[3]].map(Number);
  const time = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day ?? 0));
  return time.getUTCFullYear() === year && time.getUTCMonth() + 1 === month && time.getUTCDate() === day;
}

const PROPOSAL = new Set(['voorstel', 'voorgesteld']);

/** The message of the role gate for A4 (ADR 0046 point 2). */
export const A4_MESSAGE =
  'only the architect or the main session may rewrite an accepted ADR or delete an ADR with an owner status (in the template in every PR, in an app only in a decision PR), and a rewritten ADR gets a revision line (`Herzien: JJJJ-MM-DD: wat`); a superseded or replaced ADR does not change in an app (in the template it is removed, R-CI-06) and an ADR never goes back to proposed; otherwise you write a new ADR that replaces it (`vervangen door NNNN`) (A4, ADR 0046 point 2, R-CI-05)';

// The label is read in Dutch and English and compared as its Dutch word; the rest of the line is compared byte for byte
// (spec english-conversion-expand/AC-11).
const REVISED = new RegExp(`^(${alternation('revisionLabel')}) (\\d{4}-\\d{2}-\\d{2})(?: \\(#[1-9]\\d*\\))?: \\S.*$`);

/**
 * Valid revision lines (`Herzien: JJJJ-MM-DD: wat`, an existing date; a PR number `(#NNN)` after the date is still allowed,
 * ADR 0097). @param {string} text
 */
function revisions(text) {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  return new Set(
    lines.flatMap((line) => {
      const match = REVISED.exec(line);
      const label = match?.[1] ?? '';
      if (match === null || !existingDate(`(${match[2] ?? ''})`)) return [];
      return [`${canonical('revisionLabel', label) ?? label}${line.slice(label.length)}`];
    }),
  );
}

/**
 * An accepted ADR that stays accepted with other content: the rewrite from A4 (in the template in every PR, in an app only
 * in a decision PR; R-CI-05).
 * @param {string} file @param {string | null} before @param {string | null} after
 */
export function isRewrite(file, before, after) {
  const old = before === null ? null : documentInfo(file, before);
  const fresh = after === null ? null : documentInfo(file, after);
  const headingNumber = (/** @type {string} */ text) => /^# (\d{4}) — /.exec(text)?.[1];
  return old?.kind === 'adr' && old.status === 'geaccepteerd' && fresh?.status === 'geaccepteerd' &&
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
 * - `vrij`: no owner decision (proposal, or nothing substantial changed);
 * - `a4`: an ADR with an owner status changes content or goes back to proposed, or an archived ADR changes;
 * - `herzien`: an accepted ADR stays accepted with other content and a new revision line (in an app only in a decision PR);
 * - `besluit`: an owner status that the owner's merge decides (`nieuw`: a new document or from a proposal);
 * - `geweigerd`: another transition (e.g. withdrawn back to approved); only with a record.
 * `documentInfo` reads an old `status: gebouwd` as `goedgekeurd`, so there is no outcome `gebouwd` any more (ADR 0104); the
 * role gate refuses a new built line before this transition (`builtLine` in ./ac-coverage.mjs). The result type still
 * names `gebouwd`, so that a caller that checks it keeps compiling; no path gives it (gebouwd-zonder-nummer/AC-20).
 * @param {string} file @param {string | null} before @param {string} after
 * @returns {{ result: 'vrij' | 'a4' | 'herzien' | 'gebouwd' | 'besluit' | 'geweigerd', fresh: boolean }}
 */
export function decideTransition(file, before, after) {
  const old = before === null ? null : documentInfo(file, before);
  const newInfo = documentInfo(file, after);
  const out = (/** @type {'vrij' | 'a4' | 'herzien' | 'besluit' | 'geweigerd'} */ result, fresh = false) => ({ result, fresh });
  // The archive is entered only via a byte-equal move (the role gate refuses every other write there; after that the path
  // check of the merge script refuses, a safety net, R-ROLE-10 and ADR 0093); every other change is A4.
  if (isArchive(file)) return out(before === after ? 'vrij' : 'a4');
  if (before !== null && isRewrite(file, before, after)) return out(newRevisionLine(before, after) ? 'herzien' : 'a4');
  if (old?.kind === 'adr' && old.status !== 'voorgesteld' &&
    (newInfo === null || old.digest !== newInfo.digest || newInfo.status === 'voorgesteld'))
    return out('a4');
  if (newInfo === null || (before !== null && old === null)) return out('geweigerd');
  if (PROPOSAL.has(newInfo.status) || (old?.status === newInfo.status && old.digest === newInfo.digest)) return out('vrij');
  if (old === null || PROPOSAL.has(old.status)) return out('besluit', true);
  return permittedWithoutRecord(old.status, newInfo.status, newInfo.kind) ? out('besluit') : out('geweigerd');
}

/**
 * ADR accepted → superseded/withdrawn; spec approved → withdrawn; content of an approved spec, and the content of a
 * withdrawn spec (status stays `vervallen`; spec rolhek-lezen/AC-19, OV-2). A withdrawn ADR does not get here: that is `a4`.
 * @param {string} from @param {string} to @param {string} kind
 */
function permittedWithoutRecord(from, to, kind) {
  if (kind === 'adr') return from === 'geaccepteerd' && (to === 'vervallen' || /^vervangen door \d{4}$/.test(to));
  if (to === 'vervallen') return from === 'goedgekeurd' || from === 'vervallen';
  return from === 'goedgekeurd' && to === 'goedgekeurd';
}

/**
 * Reads the PR number and the SHA from the old forms `gebouwd # #<PR>` and `gebouwd # #<PR>; gevalideerd: <sha>` (apps,
 * history; ADR 0104 reads them as `goedgekeurd`); for any other comment: null.
 * @param {string} text @returns {{ pr: number, sha?: string } | null}
 */
export function builtReference(text) {
  const match = /^status: gebouwd # #(\d+)(?:; gevalideerd: ([0-9a-f]{40}))?\r?$/m.exec(text);
  const pr = Number(match?.[1]);
  const sha = match?.[2];
  if (!Number.isSafeInteger(pr) || pr <= 0) return null;
  return sha === undefined ? { pr } : { pr, sha };
}
