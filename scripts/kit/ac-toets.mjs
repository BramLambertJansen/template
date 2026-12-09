// ac-toets (spec ac-toets, lesson #793): an acceptance criterion that is new or changed against
// `git merge-base origin/main HEAD` names a test file after `Toets:`. Strict channel of `pnpm ratchet`: never in
// .kit/baseline.json. Existing, unchanged ACs need not have the field (owner decision 2026-11-19).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AC_NR,
  dekt,
  eigenaarStatus,
  SPEC_BESTAND,
  specNamen,
  TESTBESTAND,
  vervallenAcs,
} from '../../rails/hooks/lib/ac-dekking.mjs';
import { alternation, canonical, conceptOf, escape } from '../../rails/hooks/lib/bilingual.mjs';
import { eitherName } from '../../rails/hooks/lib/document-words.mjs';
import { dekkingTegenBasis } from './ac-dekking.mjs';
import { vergelijkingsbasis } from './basis.mjs';
import { leesHernoemingen } from './onderdrukkingen.mjs';
import { dutchRid, ridPrefixEntries } from './rename-map.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ id: string, regel: number, tekst: string }} AcItem */

// An AC item: `- **<ns>/AC-n**` (`AC_NR`, gebouwd-zonder-nummer/AC-30) in column 0 plus the continuation lines up to a
// line that starts with `-` or `#` or is empty, the same boundary as `NIEUWE_AC` in check-docs.mjs.
const AC_ITEM = new RegExp(
  `^- \\*\\*([a-z0-9][\\w.-]*)\\/(${AC_NR})\\*\\*[^\\n]*(?:\\n(?![-#]|[ \\t]*$)[^\\n]*)*`,
  'gm',
);
// The words come from rails/hooks/lib/bilingual.mjs in Dutch and English (spec english-conversion-expand/AC-10, AC-12).
// The markers of rule 14 do not count as a change (owner decision 2026-11-19); `(nog niet gebouwd)` is no marker of
// rule 14 and stays.
const MERKTEKENS = conceptOf('pathMarker').pairs.filter(([nl]) => nl !== '(nog niet gebouwd)');
const MERKTEKEN = new RegExp(`\\s*(?:${MERKTEKENS.map(([nl]) => escape(nl)).join('|')})`, 'g');
// The English markers are common words (decision D9): they read as a marker only directly after the closing backtick
// of a literal, with spaces or one line break between, as `TOETS_MET_MERKTEKEN` reads them. Every literal is consumed
// whole, so backticks pair from the left and `(new)` inside a literal such as `` `(new)` `` or in prose stays as it is.
const ENGELS_MERKTEKEN = new RegExp(
  `(\`[^\`\\n]*\`)(?:([ \\t]*(?:\\n[ \\t]*)?)(${MERKTEKENS.map(([, en]) => escape(en)).join('|')}))?`,
  'g',
);
// Not directly after a backtick: `` `Toets:` `` as code in the text is no field and may not swallow the real field. The
// English `Test:` is a common word, so it also needs no letter before it (decision D9).
const LABEL = `(?:${conceptOf('testField')
  .pairs.map(([nl, en]) => `(?<!\`)${escape(nl)}|(?<![\`\\p{L}\\p{N}_])${escape(en)}`)
  .join('|')})`;
const TOETS = new RegExp(`${LABEL}\\s+\`([^\`\\n]*)\``, 'gu');
const MET_EXTENSIE = /[^/]+\.[a-z0-9]+$/i;
// A `Toets:` path with the marker after it: after whitespace with at most one line break, like rule 14 (ac-toets/AC-7).
const TOETS_MET_MERKTEKEN = new RegExp(
  `${LABEL}\\s+\`([^\`\\n]*)\`(?:(?:[ \\t]*\\n)?[ \\t]*(${MERKTEKENS.flat().map(escape).join('|')}))?`,
  'gu',
);
// The English forms that stay in the normalised text, written as their Dutch form (decision D2).
const LABEL_VOOR_PAD = new RegExp(`${LABEL}(?=\\s+\`)`, 'gu');
const EEN_ENGELS_MERKTEKEN = new RegExp(`^${ENGELS_MERKTEKEN.source}$`);

/** A literal with its English marker after it written as the Dutch marker; a bare literal unchanged. @param {string} heel */
function alsNederlandsMerkteken(heel) {
  const [, literal = '', wit = '', merk] = EEN_ENGELS_MERKTEKEN.exec(heel) ?? [];
  return merk === undefined ? heel : `${literal}${wit}${canonical('pathMarker', merk) ?? merk}`;
}
const NOG_NIET_GEBOUWD = new RegExp(eitherName('pathMarker', '(nog niet gebouwd)'), 'g');
const INTREKKING = new RegExp(alternation('acWithdrawal'), 'g');

// The `rid-prefix` entries of the rename map of the repository these scripts run from, in every state (D26, AC-42).
// A missing or malformed map maps nothing; in the template the strict channel `rename-map` reports it.
const RID_PREFIXES = ridPrefixEntries(path.resolve(import.meta.dirname, '../..'));
// A whole R-id, as `old-rids` reads it: no word character or hyphen on either side, an optional letter suffix.
const HEEL_RID = /(?<![\w-])R-[A-Z]+-\d+[a-z]?(?![\w-])/g;

/**
 * The text with each whole R-id in the Dutch form of its prefix (an English prefix becomes the old one of its entry, the
 * number stays), so a renamed id is no change (D26, AC-42); an id of an unmapped prefix stays as it is. `entries`
 * defaults to the map of this repository.
 * @param {string} tekst @param {readonly import('./rename-map.mjs').Entry[]} [entries]
 */
export function nederlandseRids(tekst, entries = RID_PREFIXES) {
  return entries.length === 0 ? tekst : tekst.replace(HEEL_RID, (id) => dutchRid(id, entries));
}

/**
 * The text with each English word of an AC item in its Dutch form (decision D2), otherwise byte for byte: `Test:` before
 * a path, `(new)`, `(example)` and `(withdrawn)` directly after a path, `(not yet built)` and `Withdrawn by ADR` (AC-12,
 * AC-31), and each R-id in the Dutch form of its prefix (AC-42).
 * @param {string} tekst
 */
export function nederlandseWoorden(tekst) {
  return nederlandseRids(tekst)
    .replace(LABEL_VOOR_PAD, (label) => canonical('testField', label) ?? label)
    .replace(ENGELS_MERKTEKEN, alsNederlandsMerkteken)
    .replace(NOG_NIET_GEBOUWD, (merk) => canonical('pathMarker', merk) ?? merk)
    .replace(INTREKKING, (woord) => canonical('acWithdrawal', woord) ?? woord);
}

/**
 * Whitespace becomes one space and the markers drop out (ac-toets/AC-2), after `nederlandseWoorden`, so an English copy
 * does not count as changed (AC-12).
 * @param {string} tekst
 */
export function normaliseer(tekst) {
  return nederlandseWoorden(tekst).replace(MERKTEKEN, '').replace(/\s+/g, ' ').trim();
}

/** At least one `Toets:` with a test path between backticks, with extension and without placeholder (ac-toets/AC-1). @param {string} tekst */
export function geldigeToets(tekst) {
  return [...tekst.matchAll(TOETS)].some(([, pad = '']) => geldigPad(pad));
}

/** A test path with extension and without placeholder (ac-toets/AC-1). @param {string} pad */
function geldigPad(pad) {
  return !pad.includes('<') && TESTBESTAND.test(pad) && MET_EXTENSIE.test(pad);
}

/**
 * The AC items of the own namespace, with line number and normalised text.
 * @param {string} tekst @param {ReadonlySet<string | undefined>} eigen @returns {AcItem[]}
 */
export function acItems(tekst, eigen) {
  return ruweItems(tekst, eigen).map((item) => ({ ...item, tekst: normaliseer(item.tekst) }));
}

/** Like `acItems`, but with the text of the item as it stands. @param {string} tekst @param {ReadonlySet<string | undefined>} eigen @returns {AcItem[]} */
function ruweItems(tekst, eigen) {
  const schoon = tekst.replaceAll('\r\n', '\n');
  return [...schoon.matchAll(AC_ITEM)]
    .filter(([, naam]) => eigen.has(naam))
    .map((match) => ({ id: match[2] ?? '', regel: schoon.slice(0, match.index).split('\n').length, tekst: match[0] }));
}

/** @param {string} file @param {string} tekst */
function eigenNamen(file, tekst) {
  return new Set([path.basename(file, '.md'), /^namespace:\s*(\S+)\s*$/m.exec(tekst)?.[1]]);
}

/**
 * Violations of one spec: new or changed items without a valid `Toets:`, except withdrawn ACs (ac-toets/AC-4).
 * @param {{ file: string, nu: string, toen: { file: string, tekst: string } | null }} spec
 * @param {ReadonlySet<string>} vervallen
 * @returns {Violation[]}
 */
export function specViolations({ file, nu, toen }, vervallen) {
  if (eigenaarStatus(nu) === 'vervallen') return [];
  const oud = new Set(
    toen === null ? [] : acItems(toen.tekst, eigenNamen(toen.file, toen.tekst)).map((item) => item.tekst),
  );
  return acItems(nu, eigenNamen(file, nu))
    .filter((item) => !vervallen.has(item.id) && !oud.has(item.tekst) && !geldigeToets(item.tekst))
    .map((item) => ({
      key: `docs:ac-toets:${file}:${String(item.regel)}:${item.id}`,
      message: `${file}:${String(item.regel)}: ${item.id} is nieuw of gewijzigd en noemt geen testbestand; eindig het item met Toets: \`<testbestand>\` (spec ac-toets)`,
    }));
}

/**
 * AC-7 and AC-8: an own AC that is built in the worktree (`gebouwdNu`) and is new or changed against the merge-base, or
 * was not built there (`gebouwdToen`), has per `Toets:` path (except `(vervallen)` or `(voorbeeld)`) no `(nieuw)`, and an
 * existing file (`lees` does not return null) that names the id as a whole word.
 * @param {{ file: string, nu: string, toen: { file: string, tekst: string } | null }} spec
 * @param {{ gebouwdNu: ReadonlySet<string>, gebouwdToen: ReadonlySet<string>, lees: (pad: string) => string | null }} dekking
 * @returns {Violation[]}
 */
export function toetsPadViolations({ file, nu, toen }, { gebouwdNu, gebouwdToen, lees: leesPad }) {
  if (eigenaarStatus(nu) === 'vervallen') return [];
  const { naam, namespace, eigen } = specNamen(file, nu);
  const oud = new Set(
    toen === null ? [] : acItems(toen.tekst, eigenNamen(toen.file, toen.tekst)).map((item) => item.tekst),
  );
  return ruweItems(nu, eigen)
    .filter(({ id, tekst }) => gebouwdNu.has(id) && (!gebouwdToen.has(id) || !oud.has(normaliseer(tekst))))
    .flatMap(({ id, tekst }) =>
      [...tekst.matchAll(TOETS_MET_MERKTEKEN)].flatMap(([, pad = '', ruw]) => {
        const merk = ruw === undefined ? undefined : canonical('pathMarker', ruw)?.slice(1, -1);
        if (merk === 'vervallen' || merk === 'voorbeeld' || !geldigPad(pad)) return [];
        const inhoud = merk === 'nieuw' ? null : leesPad(pad);
        const fout =
          merk === 'nieuw'
            ? 'nieuw'
            : inhoud === null
              ? 'bestaat-niet'
              : dekt(inhoud, { naam, namespace }, id)
                ? null
                : 'noemt-niet';
        return fout === null ? [] : [toetsPadFout({ file, id, pad }, fout)];
      }),
    );
}

const UITLEG = {
  nieuw: 'staat nog op (nieuw); haal het merkteken weg nu de AC gebouwd is',
  'bestaat-niet': 'bestaat niet (getrackt); wijs naar het testbestand dat het id noemt',
  'noemt-niet': 'noemt het id niet; wijs naar het testbestand dat het id noemt',
};

/** @param {{ file: string, id: string, pad: string }} plek @param {keyof typeof UITLEG} fout @returns {Violation} */
function toetsPadFout({ file, id, pad }, fout) {
  return {
    key: `docs:ac-toets:${file}:${id}:${fout}:${pad}`,
    message: `${file}: ${id} is gebouwd, maar het Toets:-pad \`${pad}\` ${UITLEG[fout]} (ac-toets/AC-7)`,
  };
}

/**
 * AC-7 and AC-8 for every spec in the worktree, also an unchanged one: an AC becomes built when a test is added.
 * With an unreadable tree at the merge-base this checks nothing; check-docs already reports it (`docs:ac:basis-onleesbaar`).
 * @param {string} root @returns {Violation[]}
 */
function toetsPadUitGit(root) {
  const { basis, nu, hernoemd, bomen } = dekkingTegenBasis(root);
  if (basis === null || bomen.basis === null || bomen.basis.onleesbaar) return [];
  const [oudBoom, nuBoom] = [bomen.basis, bomen.nu];
  const bestaand = new Set(nuBoom.bestanden);
  const leesPad = (/** @type {string} */ pad) => (bestaand.has(pad) ? nuBoom.lees(pad) : null);
  return [...nu.entries()].flatMap(([file, dekking]) => {
    const oudPad = hernoemd[file] ?? file;
    const oudeTekst = oudBoom.lees(oudPad);
    return toetsPadViolations(
      {
        file,
        nu: nuBoom.lees(file) ?? '',
        toen: oudeTekst === null ? null : { file: oudPad, tekst: oudeTekst },
      },
      {
        gebouwdNu: new Set(dekking.gebouwd),
        gebouwdToen: new Set(basis.get(oudPad)?.gebouwd ?? []),
        lees: leesPad,
      },
    );
  });
}

/** @param {string} root @param {readonly string[]} args @returns {string | null} */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** @param {string} root @param {string} file */
function lees(root, file) {
  return existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : null;
}

/**
 * Strict channel of `pnpm ratchet` (ac-toets/AC-1 to AC-5): tracked specs in the worktree against the merge-base, with
 * renames per `git diff -M`; without a base red, locally and in CI (ac-toets/AC-5, spec gate-basis).
 * @param {string} root @returns {Violation[]}
 */
export function acToetsUitGit(root) {
  const { basis, fout } = vergelijkingsbasis(root);
  if (fout !== null) return [{ key: 'docs:ac-toets:geen-basis', message: `ac-toets: ${fout} (ac-toets/AC-5)` }];
  if (basis === null) return [];
  const getrackt = (git(root, ['ls-files', '-z']) ?? '').split('\0').filter((file) => file !== '');
  const status = git(root, ['diff', '-M', '--name-status', '-z', basis]);
  const hernoemd = leesHernoemingen(status ?? '');
  // Only specs that changed against the base (an unchanged spec has no new AC); when git fails, the check tests
  // everything instead of being silently green.
  const gewijzigd = status === null ? null : new Set(status.split('\0'));
  const read = (/** @type {string} */ file) => lees(root, file) ?? '';
  const nieuwOfGewijzigd = getrackt
    .filter(
      (file) => SPEC_BESTAND.test(file) && (gewijzigd === null || gewijzigd.has(file)) && lees(root, file) !== null,
    )
    .flatMap((file) => {
      const nu = read(file);
      const oudPad = hernoemd.get(file) ?? file;
      const oudeTekst = git(root, ['show', `${basis}:${oudPad}`]);
      const toen = oudeTekst === null ? null : { file: oudPad, tekst: oudeTekst };
      const vervallen = vervallenAcs({ file, text: nu, eigen: eigenNamen(file, nu) }, getrackt, read);
      return specViolations({ file, nu, toen }, vervallen);
    });
  return [...nieuwOfGewijzigd, ...toetsPadUitGit(root)];
}

// Run on its own this file would report nothing and exit with 0; only the ratchet calls the check (lesson #752).
if (import.meta.main) {
  console.error('✗ ac-toets draait alleen via de ratchet: gebruik `pnpm ratchet`.');
  process.exitCode = 1;
}
