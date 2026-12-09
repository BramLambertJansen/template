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

const ARCHIEVEN = [['docs/adr/archief/', 'docs/adr/'], ['docs/specs/archief/', 'docs/specs/']];

/** An archived ADR or archived spec: never changes or disappears, not even with a record (framework §10, ADR 0080). @param {string} file */
export function isArchief(file) {
  return documentKind(file) !== null && ARCHIEVEN.some(([archief]) => file.startsWith(archief ?? ''));
}

/** The directory an archive path moves from (`docs/adr/` or `docs/specs/`), or null for a path outside the archive. @param {string} file */
export function archiefBron(file) {
  if (!isArchief(file)) return null;
  const [archief = '', map = ''] = ARCHIEVEN.find(([prefix]) => file.startsWith(prefix ?? '')) ?? [];
  return `${map}${file.slice(archief.length)}`;
}

/** The marker of an AC that still has to be built in a built spec (ADR 0080 point 4). */
export const MARKERING = ' (nog niet gebouwd)';
// The marker is read in Dutch and English (spec english-conversion-expand/AC-33); tools write the Dutch MARKERING.
const AC_REGEL = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*\\/${AC_NR})\\*\\*( ${eitherName('pathMarker', MARKERING.trim())})?`,
  'gm',
);

/**
 * The AC ids a spec defines (`- **<ns>/AC-n**`, also `AC-nb`: gebouwd-zonder-nummer/AC-30), with or without a
 * marker (ADR 0080).
 * @param {string} text @returns {{ alle: Set<string>, gemarkeerd: Set<string> }}
 */
export function acIds(text) {
  const regels = [...text.replaceAll('\r\n', '\n').matchAll(AC_REGEL)];
  return {
    alle: new Set(regels.map((match) => match[1] ?? '')),
    gemarkeerd: new Set(regels.filter((match) => match[2] !== undefined).map((match) => match[1] ?? '')),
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
 * (ADR 0104, gebouwd-zonder-nummer/AC-17; `eigenaarStatus` in ./ac-dekking.mjs reads the same). An English status maps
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
  const tekst = lines.join('\n');
  const canonical = kind !== 'spec' ? tekst : tekst.replaceAll(AC_REGEL, (regel, _id, markering) =>
    markering === undefined ? regel : regel.slice(0, -markering.length));
  const digest = createHash('sha256').update(canonical).digest('hex');
  return { kind, status, digest, canonical };
}

/** `(JJJJ-MM-DD)` with a date that exists in the calendar. @param {string} deel */
function bestaandeDatum(deel) {
  const datum = /^\((\d{4})-(\d{2})-(\d{2})\)$/.exec(deel);
  if (datum === null) return false;
  const [jaar, maand, dag] = [datum[1], datum[2], datum[3]].map(Number);
  const tijd = new Date(Date.UTC(jaar ?? 0, (maand ?? 0) - 1, dag ?? 0));
  return tijd.getUTCFullYear() === jaar && tijd.getUTCMonth() + 1 === maand && tijd.getUTCDate() === dag;
}

const VOORSTEL = new Set(['voorstel', 'voorgesteld']);

/** The message of the role gate for A4 (ADR 0046 point 2). */
export const A4_MELDING =
  'een geaccepteerd ADR herschrijven of een ADR met een eigenaarstatus verwijderen mag alleen door architect of hoofdsessie (in de template in elke PR, in een app alleen in een besluit-PR), en een herschreven ADR krijgt een herzieningsregel (`Herzien: JJJJ-MM-DD: wat`); een vervallen of vervangen ADR wijzigt in een app niet (in de template verdwijnt het, R-CI-06) en een ADR gaat nooit terug naar voorgesteld; anders schrijf je een nieuw ADR dat het vervangt (`vervangen door NNNN`) (A4, ADR 0046 punt 2, R-CI-05)';

// The label is read in Dutch and English and compared as its Dutch word; the rest of the line is compared byte for byte
// (spec english-conversion-expand/AC-11).
const HERZIEN = new RegExp(`^(${alternation('revisionLabel')}) (\\d{4}-\\d{2}-\\d{2})(?: \\(#[1-9]\\d*\\))?: \\S.*$`);

/**
 * Valid revision lines (`Herzien: JJJJ-MM-DD: wat`, an existing date; a PR number `(#NNN)` after the date is still allowed,
 * ADR 0097). @param {string} text
 */
function herzieningen(text) {
  const regels = text.replaceAll('\r\n', '\n').split('\n');
  return new Set(
    regels.flatMap((line) => {
      const match = HERZIEN.exec(line);
      const label = match?.[1] ?? '';
      if (match === null || !bestaandeDatum(`(${match[2] ?? ''})`)) return [];
      return [`${canonical('revisionLabel', label) ?? label}${line.slice(label.length)}`];
    }),
  );
}

/**
 * An accepted ADR that stays accepted with other content: the rewrite from A4 (in the template in every PR, in an app only
 * in a decision PR; R-CI-05).
 * @param {string} file @param {string | null} voor @param {string | null} na
 */
export function isHerschrijving(file, voor, na) {
  const oud = voor === null ? null : documentInfo(file, voor);
  const nieuw = na === null ? null : documentInfo(file, na);
  const kopNummer = (/** @type {string} */ text) => /^# (\d{4}) — /.exec(text)?.[1];
  return oud?.kind === 'adr' && oud.status === 'geaccepteerd' && nieuw?.status === 'geaccepteerd' &&
    oud.digest !== nieuw.digest && kopNummer(voor ?? '') === kopNummer(na ?? '');
}

/** Every old valid revision line is still there, and at least one was added. @param {string} voor @param {string} na */
function nieuweHerzieningsregel(voor, na) {
  const oud = herzieningen(voor);
  const nieuw = herzieningen(na);
  return [...oud].every((regel) => nieuw.has(regel)) && nieuw.size > oud.size;
}

/**
 * How a document may change without a record (ADR 0046 point 1, 2 and 5). Pure; `voor`/`na` are the full texts.
 * - `vrij`: no owner decision (proposal, or nothing substantial changed);
 * - `a4`: an ADR with an owner status changes content or goes back to proposed, or an archived ADR changes;
 * - `herzien`: an accepted ADR stays accepted with other content and a new revision line (in an app only in a decision PR);
 * - `besluit`: an owner status that the owner's merge decides (`nieuw`: a new document or from a proposal);
 * - `geweigerd`: another transition (e.g. withdrawn back to approved); only with a record.
 * `documentInfo` reads an old `status: gebouwd` as `goedgekeurd`, so there is no outcome `gebouwd` any more (ADR 0104); the
 * role gate refuses a new built line before this transition (`gebouwdRegel` in ./ac-dekking.mjs). The result type still
 * names `gebouwd`, so that a caller that checks it keeps compiling; no path gives it (gebouwd-zonder-nummer/AC-20).
 * @param {string} file @param {string | null} voor @param {string} na
 * @returns {{ uitslag: 'vrij' | 'a4' | 'herzien' | 'gebouwd' | 'besluit' | 'geweigerd', nieuw: boolean }}
 */
export function beslisOvergang(file, voor, na) {
  const oud = voor === null ? null : documentInfo(file, voor);
  const nieuwInfo = documentInfo(file, na);
  const uit = (/** @type {'vrij' | 'a4' | 'herzien' | 'besluit' | 'geweigerd'} */ uitslag, nieuw = false) => ({ uitslag, nieuw });
  // The archive is entered only via a byte-equal move (the role gate refuses every other write there; after that the path
  // check of the merge script refuses, a safety net, R-ROLE-10 and ADR 0093); every other change is A4.
  if (isArchief(file)) return uit(voor === na ? 'vrij' : 'a4');
  if (voor !== null && isHerschrijving(file, voor, na)) return uit(nieuweHerzieningsregel(voor, na) ? 'herzien' : 'a4');
  if (oud?.kind === 'adr' && oud.status !== 'voorgesteld' &&
    (nieuwInfo === null || oud.digest !== nieuwInfo.digest || nieuwInfo.status === 'voorgesteld'))
    return uit('a4');
  if (nieuwInfo === null || (voor !== null && oud === null)) return uit('geweigerd');
  if (VOORSTEL.has(nieuwInfo.status) || (oud?.status === nieuwInfo.status && oud.digest === nieuwInfo.digest)) return uit('vrij');
  if (oud === null || VOORSTEL.has(oud.status)) return uit('besluit', true);
  return toegestaanZonderRecord(oud.status, nieuwInfo.status, nieuwInfo.kind) ? uit('besluit') : uit('geweigerd');
}

/**
 * ADR accepted → superseded/withdrawn; spec approved → withdrawn; content of an approved spec, and the content of a
 * withdrawn spec (status stays `vervallen`; spec rolhek-lezen/AC-19, OV-2). A withdrawn ADR does not get here: that is `a4`.
 * @param {string} van @param {string} naar @param {string} kind
 */
function toegestaanZonderRecord(van, naar, kind) {
  if (kind === 'adr') return van === 'geaccepteerd' && (naar === 'vervallen' || /^vervangen door \d{4}$/.test(naar));
  if (naar === 'vervallen') return van === 'goedgekeurd' || van === 'vervallen';
  return van === 'goedgekeurd' && naar === 'goedgekeurd';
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
