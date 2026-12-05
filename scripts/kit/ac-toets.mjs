// ac-toets (spec ac-toets, leerpunt #793): een acceptatiecriterium dat tegenover `git merge-base origin/main HEAD` nieuw
// of gewijzigd is, noemt achter `Toets:` een testbestand. Strikt kanaal van `pnpm ratchet`: nooit in .kit/baseline.json.
// Bestaande, ongewijzigde AC's hoeven het veld niet te hebben (besluit eigenaar 2026-11-19).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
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

// Een AC-item: `- **<ns>/AC-n**` in kolom 0 plus de vervolgregels tot een regel die met `-` of `#` begint of leeg is,
// dezelfde grens als `NIEUWE_AC` in check-docs.mjs.
const AC_ITEM = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;
// The words come from rails/hooks/lib/bilingual.mjs in Dutch and English (spec english-conversion-expand/AC-10, AC-12).
// De merktekens van regel 14 tellen niet als wijziging (besluit eigenaar 2026-11-19); `(nog niet gebouwd)` is geen
// merkteken van regel 14 en blijft staan.
const MERKTEKENS = conceptOf('pathMarker').pairs.filter(([nl]) => nl !== '(nog niet gebouwd)');
const MERKTEKEN = new RegExp(`\\s*(?:${MERKTEKENS.map(([nl]) => escape(nl)).join('|')})`, 'g');
// The English markers are common words (decision D9): they read as a marker only directly after the closing backtick
// of a literal, with spaces or one line break between, as `TOETS_MET_MERKTEKEN` reads them. Every literal is consumed
// whole, so backticks pair from the left and `(new)` inside a literal such as `` `(new)` `` or in prose stays as it is.
const ENGELS_MERKTEKEN = new RegExp(
  `(\`[^\`\\n]*\`)(?:([ \\t]*(?:\\n[ \\t]*)?)(${MERKTEKENS.map(([, en]) => escape(en)).join('|')}))?`,
  'g',
);
// Niet direct na een backtick: `` `Toets:` `` als code in de tekst is geen veld en mag het echte veld niet opslokken. The
// English `Test:` is a common word, so it also needs no letter before it (decision D9).
const LABEL = `(?:${conceptOf('testField')
  .pairs.map(([nl, en]) => `(?<!\`)${escape(nl)}|(?<![\`\\p{L}\\p{N}_])${escape(en)}`)
  .join('|')})`;
const TOETS = new RegExp(`${LABEL}\\s+\`([^\`\\n]*)\``, 'gu');
const MET_EXTENSIE = /[^/]+\.[a-z0-9]+$/i;
// Een `Toets:`-pad met het merkteken erachter: na witruimte met hooguit één regeleinde, zoals regel 14 (ac-toets/AC-7).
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
 * De tekst met elk Engels woord van een AC-item in zijn Nederlandse vorm (decision D2), verder byte voor byte: `Test:` voor
 * een pad, `(new)`, `(example)` en `(withdrawn)` direct na een pad, `(not yet built)` en `Withdrawn by ADR` (AC-12, AC-31),
 * en elk R-id in de Nederlandse vorm van zijn voorvoegsel (AC-42).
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
 * Witruimte wordt één spatie en de merktekens vallen weg (ac-toets/AC-2), na `nederlandseWoorden`, zodat een Engelse
 * kopie niet als gewijzigd telt (AC-12).
 * @param {string} tekst
 */
export function normaliseer(tekst) {
  return nederlandseWoorden(tekst).replace(MERKTEKEN, '').replace(/\s+/g, ' ').trim();
}

/** Minstens één `Toets:` met een testpad tussen backticks, met extensie en zonder plaatshouder (ac-toets/AC-1). @param {string} tekst */
export function geldigeToets(tekst) {
  return [...tekst.matchAll(TOETS)].some(([, pad = '']) => geldigPad(pad));
}

/** Een testpad met extensie en zonder plaatshouder (ac-toets/AC-1). @param {string} pad */
function geldigPad(pad) {
  return !pad.includes('<') && TESTBESTAND.test(pad) && MET_EXTENSIE.test(pad);
}

/**
 * De AC-items van de eigen namespace, met regelnummer en genormaliseerde tekst.
 * @param {string} tekst @param {ReadonlySet<string | undefined>} eigen @returns {AcItem[]}
 */
export function acItems(tekst, eigen) {
  return ruweItems(tekst, eigen).map((item) => ({ ...item, tekst: normaliseer(item.tekst) }));
}

/** Zoals `acItems`, maar met de tekst van het item zoals hij er staat. @param {string} tekst @param {ReadonlySet<string | undefined>} eigen @returns {AcItem[]} */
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
 * Overtredingen van één spec: nieuwe of gewijzigde items zonder geldige `Toets:`, behalve vervallen AC's (ac-toets/AC-4).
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
 * AC-7 en AC-8: een eigen AC dat in de werkmap gebouwd is (`gebouwdNu`) en tegenover de merge-base nieuw of gewijzigd is,
 * of daar niet gebouwd was (`gebouwdToen`), heeft per `Toets:`-pad (behalve `(vervallen)` of `(voorbeeld)`) geen `(nieuw)`,
 * een bestaand bestand (`lees` geeft niet null) dat het id als heel woord noemt.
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
 * AC-7 en AC-8 voor elke spec in de werkmap, ook een ongewijzigde: een AC wordt gebouwd doordat een test erbij komt.
 * Bij een onleesbare boom op de merge-base toetst dit niets; check-docs meldt dat al (`docs:ac:basis-onleesbaar`).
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
 * Strikt kanaal van `pnpm ratchet` (ac-toets/AC-1 t/m AC-5): getrackte specs in de werkmap tegenover de merge-base, met
 * hernoemingen volgens `git diff -M`; zonder basis rood, lokaal en in CI (ac-toets/AC-5, spec gate-basis).
 * @param {string} root @returns {Violation[]}
 */
export function acToetsUitGit(root) {
  const { basis, fout } = vergelijkingsbasis(root);
  if (fout !== null) return [{ key: 'docs:ac-toets:geen-basis', message: `ac-toets: ${fout} (ac-toets/AC-5)` }];
  if (basis === null) return [];
  const getrackt = (git(root, ['ls-files', '-z']) ?? '').split('\0').filter((file) => file !== '');
  const status = git(root, ['diff', '-M', '--name-status', '-z', basis]);
  const hernoemd = leesHernoemingen(status ?? '');
  // Alleen specs die tegenover de basis veranderd zijn (een ongewijzigde spec heeft geen nieuwe AC); faalt git, dan
  // toetst de check alles in plaats van stil groen te zijn.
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

// Los gedraaid zou dit bestand niets melden en met 0 eindigen; alleen de ratchet roept de check aan (leerpunt #752).
if (import.meta.main) {
  console.error('✗ ac-toets draait alleen via de ratchet: gebruik `pnpm ratchet`.');
  process.exitCode = 1;
}
