// ac-toets (spec ac-toets, lesson #793): an acceptance criterion that is new or changed against
// `git merge-base origin/main HEAD` names a test file after `Toets:`. Strict channel of `pnpm ratchet`: never in
// .kit/baseline.json. Existing, unchanged ACs need not have the field (owner decision 2026-11-19).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AC_ITEM,
  dekt,
  eigenaarStatus,
  geldigPad,
  LABEL,
  MERKTEKENS,
  SPEC_BESTAND,
  specNamen,
  TOETS_MET_MERKTEKEN,
  vervallenAcs,
} from '../../rails/hooks/lib/ac-dekking.mjs';
import { alternation, canonical, escape } from '../../rails/hooks/lib/bilingual.mjs';
import { eitherName } from '../../rails/hooks/lib/document-words.mjs';
import { dekkingTegenBasis } from './ac-dekking.mjs';
import { vergelijkingsbasis } from './basis.mjs';
import { leesHernoemingen } from './onderdrukkingen.mjs';
import { dutchRid, ridPrefixEntries } from './rename-map.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ id: string, regel: number, tekst: string }} AcItem */

// The parser of an AC item (`AC_NR`, gebouwd-zonder-nummer/AC-30) and its `Toets:` fields, in Dutch and English (spec
// english-conversion-expand/AC-10, AC-12), comes from rails/hooks/lib/ac-dekking.mjs, because the coverage reads the same
// fields (gebouwd-zonder-nummer/AC-31, AC-32).
const MERKTEKEN = new RegExp(`\\s*(?:${MERKTEKENS.map(([nl]) => escape(nl)).join('|')})`, 'g');
// The English markers are common words (decision D9): they read as a marker only directly after the closing backtick
// of a literal, with spaces or one line break between, as `TOETS_MET_MERKTEKEN` reads them. Every literal is consumed
// whole, so backticks pair from the left and `(new)` inside a literal such as `` `(new)` `` or in prose stays as it is.
const ENGELS_MERKTEKEN = new RegExp(
  `(\`[^\`\\n]*\`)(?:([ \\t]*(?:\\n[ \\t]*)?)(${MERKTEKENS.map(([, en]) => escape(en)).join('|')}))?`,
  'g',
);
const TOETS = new RegExp(`${LABEL}\\s+\`([^\`\\n]*)\``, 'gu');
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
      message: `${file}:${String(item.regel)}: ${item.id} is new or changed and names no test file; end the item with Test: \`<testbestand>\` (spec ac-toets)`,
    }));
}

/**
 * AC-7 and AC-8: an own AC that any test file names in the worktree (`gebouwdNu`) and that is new or changed against the
 * merge-base, was not named there or is newly built (both: not in `gebouwdToen`), has per `Toets:` path (except
 * `(vervallen)` or `(voorbeeld)`) no `(nieuw)`, and an existing file (`lees` does not return null) that names the id as a
 * whole word. Both sets come from `genoemd` of the AC coverage, not `gebouwd`: the AC need not count as built
 * (gebouwd-zonder-nummer/AC-31); `gebouwdToen` leaves out the ACs that this PR newly brings into `gebouwd`.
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
  nieuw: 'is still marked (new); remove the marker now that a test names the AC',
  'bestaat-niet': 'does not exist (tracked); point to the test file that names the id',
  'noemt-niet': 'does not name the id; point to the test file that names the id',
};

/** @param {{ file: string, id: string, pad: string }} plek @param {keyof typeof UITLEG} fout @returns {Violation} */
function toetsPadFout({ file, id, pad }, fout) {
  return {
    key: `docs:ac-toets:${file}:${id}:${fout}:${pad}`,
    message: `${file}: ${id} is named by a test, but the Test: path \`${pad}\` ${UITLEG[fout]} (ac-toets/AC-7)`,
  };
}

/**
 * AC-7 and AC-8 for every spec in the worktree, also an unchanged one: a test can newly name or build an AC.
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
    const oud = basis.get(oudPad);
    const nieuwGebouwd = new Set(dekking.gebouwd.filter((ac) => !oud?.gebouwd.includes(ac)));
    return toetsPadViolations(
      {
        file,
        nu: nuBoom.lees(file) ?? '',
        toen: oudeTekst === null ? null : { file: oudPad, tekst: oudeTekst },
      },
      {
        gebouwdNu: new Set(dekking.genoemd),
        gebouwdToen: new Set(oud?.genoemd.filter((ac) => !nieuwGebouwd.has(ac))),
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
  console.error('✗ ac-toets runs only through the ratchet: use `pnpm ratchet`.');
  process.exitCode = 1;
}
