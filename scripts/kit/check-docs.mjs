// check-docs (framework §10, ADR 0045), via de ratchet (scripts/kit/ratchet.mjs): proza mag niet wijzen naar iets dat
// niet bestaat, en de gespiegelde lijsten mogen niet uit elkaar lopen. De bestanden komen uit `git ls-files -z` (ook
// niet-ASCII); een pad in de index dat niet op schijf staat, is strikt rood (`docs:index-zonder-bestand`, spec gate-basis).
//  1. Elk pad en elk `pnpm <script>` tussen backticks in AGENTS.md, CLAUDE.md en .claude/**/*.md bestaat
//     (een kale naam of relatief pad telt als een bestand in git erop eindigt; `/route` is een URL, geen pad); in
//     docs/framework.md, docs/dod.md, docs/gouden-pad.md en docs/operations/**/*.md alleen het script (spec vereiste-checks).
//  2. Relatieve links in docs/**/*.md en README.md wijzen naar een bestaand bestand.
//  3. ADR- en spec-statussen komen uit de vaste woordenlijst; een goedgekeurde spec (ook een oude `status: gebouwd`, die als
//     `goedgekeurd` telt, ADR 0104) heeft "Hergebruik en UX".
//     Een ADR-nummer is uniek per map en staat in de kop (`:adr-kop`). Regel 2, 3, 6 en 7 gelden gelijk in docs/adr/,
//     docs/specs/, docs/template/adr/ en docs/template/specs/ (ADR 0089 punt 4 en 6, templateregime/AC-9).
//  4. De padtabel `paden` in .claude/gates.json (ADR 0079, spec padtabel Werking 6): samenhang (altijdVragen ⇒ besluit-pr,
//     schrijven ≥ gate ⇒ niet agent), geen onbekende kolom of waarde, geen `{}`, dubbele of `!`-sleutel, en de vloer (VLOER);
//     de oude vorm is rood. CODEOWNERS is gelijk aan de afleiding uit de padtabel voor de eerste handle uit `goedkeurders`
//     (ADR 0089, scripts/kit/codeowners.mjs; sleutel `docs:spiegel:codeowners`), de Edit-regels in `ask` van
//     .claude/settings.json zijn precies de afgeleide `altijdVragen` (ADR 0045 punt 9). `onderhoud` heeft de vorm { repository }.
//     `template` is verplicht met dezelfde vorm, en `onderhoud.repository` is gelijk aan `template.repository` (spec template-repo).
//     Het app-bestand `.claude/gates.app.json` (spec app-padtabel), alleen als het getrackt is: vorm (`$comment` en `paden`),
//     dezelfde rijregels, geen altijdVragen, geen besluit agent, geen glob uit gates.json en niet in de template zelf
//     (sleutel `docs:gates-app:<…>`); de spiegels en check 5 draaien op het samengevoegde object (`samengevoegd`).
//  5. `schrijfrecht` van een rol overlapt niet met de afgeleide gates (WS-02), op de uitzonderingen in SCHRIJFRECHT_VRIJ na.
//  6. Een ratchet tegenover de merge-base met origin/main (ADR 0104, gebouwd-zonder-nummer/AC-18): een AC die daar in een
//     `goedgekeurde` spec gebouwd was (een testbestand noemt `<namespace>/AC-n` of `<specnaam>/AC-n` als heel woord, de
//     afleiding in rails/hooks/lib/ac-dekking.mjs), is het in de werkmap nog (sleutel `docs:ac:<spec>:<AC-n>`), tenzij de AC
//     de vervallen-vorm heeft (`Vervallen door ADR <nummer>`, ADR geaccepteerd) of de spec verdwijnt of `vervallen` wordt.
//     Daarnaast geen nieuwe statusregel `status: gebouwd` (`docs:<spec>:status-gebouwd`, AC-19) en geen nieuw merkteken
//     `(nog niet gebouwd)` op een AC (`docs:<spec>:merkteken:<AC-n>`, AC-21). Is de boom op de merge-base onleesbaar, dan
//     alleen `docs:ac:basis-onleesbaar` (AC-29). In `docsKrimp`: strikt, nooit in de baseline.
//  7. Spec-discipline: geen lijstitem met `⚠ open` in "Open vragen" bij goedgekeurd (`:open-vraag`); elk pad in
//     "Kopieer de vorm van" bestaat bij voorstel, en bij goedgekeurd zolang de spec niet volledig gebouwd is (`:vorm`, AC-23).
//  8. `framework §N` buiten §1–§12, §11a en de `## <n>.`-koppen van het regelboek (niet in de ADR-mappen); 9. backtick-paden in
//     het regelboek; 10. R-id's in .claude/rules/* en het regelboek; 11. harde grenzen alleen op `AGENTS.md` (9 KB, 100
//     regels) en `CLAUDE.md` (50 regels), sleutels `docs:AGENTS.md:budget:<bytes>` en `docs:<bestand>:regels:<n>`, zodat
//     de ratchet groei en krimp ziet (ADR 0065, scripts/kit/leesbudget.mjs). Hoofdstuk, regelboek, spec en ADR zijn een
//     meting in `pnpm leespad`, nooit een overtreding. `docsMeldingen` geeft "let op" vanaf 85 % van een grens;
//     `docsKrimp` de krimpcheck (AC-6), die de ratchet buiten de baseline houdt.
//  12. Geen normwoord onder "Hoe (geen norm)" in .claude/rules/*.md (leerpunt #393, sleutel `docs:<bestand>:hoe-norm:<woord>`).
//  13. `docs/app.md` (spec app-agentregels, sleutel `docs:app-md:<…>`): in de template byte-gelijk aan `APP_STUB` uit
//     scripts/kit/app-init.mjs (een app herschrijft het bestand, dus de template wijzigt het niet), en overal getrackt als
//     `CLAUDE.md` de regel `@docs/app.md` heeft.
//  14. Een spec met minstens één gebouwd AC (stand `gebouwd` of `deels`, ADR 0104) noemt tussen backticks geen repopad (src/,
//     scripts/, rails/, test/, e2e/, db/, deploy/, .claude/, .github/, met extensie) dat niet bestaat, tenzij gevolgd door
//     `(vervallen)`, `(nieuw)` of `(voorbeeld)` na witruimte met hooguit één regeleinde (ADR 0095), of in het lijstitem van een
//     niet-gebouwd AC (gebouwd-zonder-nummer/AC-22, leerpunt #738, sleutel `docs:<spec>:dood-pad:<pad>`); behalve het
//     optionele app-bestand `.claude/gates.app.json` (spec app-padtabel). "Kopieer de vorm van" toetst regel 7 zolang die geldt.
//  15. Elk changelogfragment in docs/template-changelog.d/ (spec template-release AC-1, sleutel
//     `docs:changelog-fragment:<bestand>`): naam, front matter met één `soort`, minstens één lijstitem en als enige kop
//     `### Bij een update` met een lijstitem eronder (`fragmentFout` in scripts/kit/template-release.mjs). In template en
//     app; `README.md` in de map is geen fragment.
//  16. Geen document met status `vervallen` of `vervangen door NNNN` in docs/template/specs/ of docs/template/adr/
//     (R-CI-06, spec vervallen-documenten-weg AC-6, sleutel `docs:<pad>:vervallen-in-template`); niet in docs/specs/ of docs/adr/.
//  17. Geen gewijzigd changelogfragment dat al op de merge-base met origin/main staat (leerpunt #877, sleutel
//     `docs:fragment-behoud:<bestand>`); in `docsKrimp`, dus strikt en nooit in de baseline.
//  19. No released section `## [x.y.z]` of docs/template-changelog.md that vanished, got another heading line or changed
//     beyond a translation out of Dutch against the merge-base with origin/main (lesson #837, spec english-conversion-docs
//     D1, key `docs:changelog-behoud:<version>`); in `docsKrimp`, so strict and never in the baseline. Adding a new
//     section (`template:release`) is allowed.
//  20. Een nieuwe regel `GEWIJZIGD (… <ns>/AC-n …)` in een testbestand tegenover de merge-base met origin/main, terwijl het
//      AC daar al gebouwd was en zijn lijstitem in de spec gelijk is aan dat op de basis: de AC-tekst volgt de test niet (leerpunt #940,
//      R-WORK-15, sleutel `docs:ac-tekst:<spec>:<AC-n>`, scripts/kit/ac-tekst.mjs). Klopt de tekst nog, dan staat
//      `AC-tekst klopt` in het commentaar. In `docsKrimp`, dus strikt en nooit in de baseline.
//  21. Bestaat `leerpunt` in .claude/gates.json, dan is `leerpunt.accounts` een niet-lege lijst van precies
//      `{ id: <positief geheel getal>, login: <tekst> }` (spec leerlus-bewijs AC-22, sleutel `docs:gates:leerpunt-accounts`).
//  22. In een spec (niet `vervallen`) geeft een tabel met de kolommen `Code` en `HTTP` per foutcode de status van `statusFor`
//      (src/core/api/errors.ts; app-code 409), behalve een nieuwe core-code in een templatespec (leerpunt #1037, sleutel
//      `docs:<spec>:foutcode-status:<CODE>`, scripts/kit/foutcode-status.mjs).
//  23. Een spec die tegenover de merge-base met origin/main nieuw is, of een nieuw of gewijzigd eigen AC-item of een andere
//      verzameling `## `-regels heeft, heeft elke kop van haar sjabloon (`KOPPEN_VOL`, of `KOPPEN_MINI` bij `sjabloon: mini`)
//      met inhoud; niet van toepassing: "n.v.t. — reden" (besluit eigenaar B2, spec spec-koppen, sleutels
//      `docs:<spec>:kop-ontbreekt:<kop>` en `docs:<spec>:kop-leeg:<kop>`, scripts/kit/spec-koppen.mjs). In `docsKrimp`, dus
//      strikt en nooit in de baseline.
//  24. In de template noemt R-ARCH-10 per laag onder `src/` precies de mappen (en bij api en shared de `.ts`-modules) op het
//      eerste niveau (bevinding arch10-map-outdated, sleutel `docs:mapindeling:<laag>:<naam>`, scripts/kit/mapindeling.mjs).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  afgeleid,
  APP_BESTAND,
  nederlandseGates,
  OUDE_VORM_ZONDER_PADEN,
  padenVan,
  rijFouten,
  SCHRIJVEN,
  samengevoegd,
  VLOER,
} from '../../rails/hooks/lib/padtabel.mjs';
import { onderhoudVan, templateVan } from '../../rails/hooks/lib/rolhek.mjs';
import { acIds } from '../../rails/hooks/lib/document-state.mjs';
import { alternation, canonical } from '../../rails/hooks/lib/bilingual.mjs';
import { bothNames, eitherName, selectDutch } from '../../rails/hooks/lib/document-words.mjs';
import {
  acDekking,
  ADR_STATUS,
  adrStatus,
  eigenaarStatus,
  gebouwdRegel,
  SPEC_BESTAND,
  specNamen,
} from '../../rails/hooks/lib/ac-dekking.mjs';
import { boomWerkmap, dekkingTegenBasis } from './ac-dekking.mjs';
import { acTekstViolations } from './ac-tekst.mjs';
import { ADR_MAPPEN, adrKopViolations, adrNumber, duplicateAdrNumbers, invalidAdrNames } from './adr-numbers.mjs';
import { APP_STUB } from './app-init.mjs';
import { CODEOWNERS, codeownersTekst, eersteGoedkeurder, HERSTEL } from './codeowners.mjs';
import {
  basisVan,
  grensMeldingen,
  grensViolations,
  normenMeldingenUitGit,
  normenUitGit,
  zonderBasis,
} from './leesbudget.mjs';
import { CHANGELOG, FRAGMENT_MAP, fragmentFout, releaseTeksten } from './template-release.mjs';
import { CODESPAN, HEK, sluitHek } from './markdown.mjs';
import { eigenaarIds } from './leerpunt.mjs';
import { zonderPromptViolations } from './zonder-prompt.mjs';
import { receptRolhekViolations } from './recept-rolhek.mjs';
import { foutcodeStatusViolations } from './foutcode-status.mjs';
import { mapindelingViolations } from './mapindeling.mjs';
import { activeRidPrefixes, dutchRid, otherRid } from './rename-map.mjs';
import { extractUnits } from './check-language.mjs';
import { bucketCompare, structureCompare } from './invariance-checks.mjs';
import { isDutch, isEnglish, readParserKeywords } from './language-detector.mjs';
import { specKoppenViolations } from './spec-koppen.mjs';

export { normViolations } from './normen.mjs';
export { KOPPEN_MINI, KOPPEN_VOL, specKoppenViolations } from './spec-koppen.mjs';
// Verhuisd naar de pure AC-dekking (ADR 0104); hier opnieuw geëxporteerd voor ac-toets en andere importeurs.
export {
  AC_ID,
  ADR_STATUS,
  dekt,
  heelWoord,
  SPEC_BESTAND,
  SPEC_STATUS,
  TESTBESTAND,
  vervallenAcs,
} from '../../rails/hooks/lib/ac-dekking.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {import('../../rails/hooks/lib/ac-dekking.mjs').Dekking} Dekking */
/** @typedef {import('./rename-map.mjs').Entry} RenameEntry */

// Pakketbeheer-commando's van pnpm zelf, geen scripts uit package.json.
// Bindende docs waarin alleen `pnpm <script>` getoetst wordt, naast elk .md-bestand in docs/operations/ (spec vereiste-checks).
const SCRIPT_DOCS = ['docs/framework.md', 'docs/dod.md', 'docs/gouden-pad.md'];
const PNPM_COMMANDS = new Set(['add', 'install', 'i', 'update', 'up', 'remove', 'rm', 'exec', 'dlx', 'run', 'why']);

/** Alle paden in de index, ook niet-ASCII (`-z`: geen quotePath). @param {string} root */
function indexPaden(root) {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
}

/** De getrackte bestanden die op schijf staan; een pad dat alleen in de index staat, meldt `indexZonderBestand`. @param {string} root */
function trackedFiles(root) {
  return indexPaden(root).filter((file) => existsSync(path.join(root, file)));
}

/**
 * Een pad in de index dat niet op schijf staat (verwijderd met `rm`, niet `git rm`): strikt en leesbaar in plaats van een
 * exceptie bij het lezen (gate-basis/AC-9).
 * @param {string} root @returns {Violation[]}
 */
function indexZonderBestand(root) {
  return indexPaden(root)
    .filter((file) => !existsSync(path.join(root, file)))
    .map((file) => ({
      key: `docs:index-zonder-bestand:${file}`,
      message: `${file} staat in de index maar niet op schijf; git rm ${file} (verwijderen) of git restore ${file} (terugzetten)`,
    }));
}

/**
 * @param {string} root
 * @returns {Promise<Violation[]>}
 */
export async function docsViolations(root = '.') {
  const files = trackedFiles(root);
  /** @param {string} file */
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  // Spec app-padtabel: alleen een getrackt app-bestand telt.
  const app = files.includes(APP_BESTAND) ? read(APP_BESTAND) : null;
  // Regel 7 en 14 lezen de stand uit de boom alleen (ADR 0104), dus ook in een ondiepe kloon gelijk (AC-26).
  const dekking = acDekking(boomWerkmap(root));
  return Promise.resolve([
    ...identifierViolations(files, read),
    ...linkViolations(root, files, read),
    ...statusViolations(files, read, dekking),
    ...vervallenInTemplateViolations(files, read),
    ...statusvormViolations(files, read),
    ...mirrorViolations(files, read, app),
    ...(files.includes('.claude/gates.json') ? padenViolations(read('.claude/gates.json')) : []),
    ...(files.includes('.claude/gates.json') ? appViolations(read('.claude/gates.json'), app) : []),
    ...(files.includes('.claude/gates.json') ? schrijfrechtViolations(read('.claude/gates.json'), app) : []),
    ...(files.includes('.claude/gates.json') ? werkmapNegeerViolations(files, read('.claude/gates.json')) : []),
    ...(files.includes('.claude/gates.json') ? mergeModusViolations(read('.claude/gates.json')) : []),
    ...(files.includes('.claude/gates.json') ? leerpuntAccountsViolations(read('.claude/gates.json')) : []),
    ...paragraafViolations(files, read),
    ...(files.includes(REGELBOEK) ? regelboekPadViolations(root, read(REGELBOEK), files) : []),
    ...rIdViolations(files, read, activeRidPrefixes(root) ?? []),
    ...hoeNormViolations(files, read),
    ...appMdViolations(files, read),
    ...fragmentViolations(files, read),
    ...grensViolations((file) => (files.includes(file) ? read(file) : null)),
    ...zonderPromptViolations(files, read),
    ...receptRolhekViolations(files, read),
    ...foutcodeStatusViolations(files, read),
    ...mapindelingViolations(files, read, inTemplate(files, read)),
  ]);
}

/**
 * Meldingen vanaf 85 % van een harde grens (leesbudget/AC-2); nooit een overtreding.
 * @param {string} root
 * @returns {Promise<string[]>}
 */
export async function docsMeldingen(root = '.') {
  const files = trackedFiles(root);
  const grens = grensMeldingen((file) => (files.includes(file) ? readFileSync(path.join(root, file), 'utf8') : null));
  return Promise.resolve([...grens, ...normenMeldingenUitGit(root)]);
}

/**
 * De krimpcontrole op normen tegenover `git merge-base origin/main HEAD` (spec krimp-op-normen) en het behoud van
 * changelogfragmenten die al op die basis staan (regel 17, leerpunt #877) en van de uitgebrachte changelogsecties
 * (regel 19, leerpunt #837), de AC-dekking (regel 6, ADR 0104) en de AC-tekst na een testwijziging (regel 20, leerpunt
 * #940); nooit in de baseline.
 * Zonder basis is ze rood, lokaal en in CI (krimp-op-normen/AC-5, spec gate-basis).
 * @param {string} root
 * @returns {Promise<Violation[]>}
 */
export async function docsKrimp(root = '.') {
  return Promise.resolve([
    ...indexZonderBestand(root),
    ...zonderBasis(root),
    ...normenUitGit(root),
    ...fragmentBehoud(root),
    ...changelogBehoud(root),
    ...dekkingKrimp(root),
  ]);
}

/**
 * Regel 6 tegenover de merge-base met origin/main (ADR 0104): AC-verlies (AC-18), een nieuwe `status: gebouwd` (AC-19) en
 * een nieuw merkteken (AC-21). Zonder basis toetst dit niets; de strikte overtreding daarvan geeft `zonderBasis` (AC-26, spec gate-basis). Een
 * onleesbare boom op de merge-base geeft alleen `docs:ac:basis-onleesbaar` (AC-29).
 * @param {string} root
 * @returns {Violation[]}
 */
function dekkingKrimp(root) {
  const stand = dekkingTegenBasis(root);
  const { sha, basis, bomen } = stand;
  if (sha === null || basis === null || bomen.basis === null) return [];
  if (bomen.basis.onleesbaar) return [basisOnleesbaar(sha)];
  const oudBoom = bomen.basis;
  const specs = [...stand.nu.keys()].map((file) => {
    const oudPad = stand.hernoemd[file] ?? file;
    return { file, text: bomen.nu.lees(file) ?? '', oud: oudBoom.lees(oudPad), oudFile: oudPad };
  });
  return [
    ...acVerlies({ basis, nu: stand.nu, hernoemd: stand.hernoemd }, bomen.nu),
    ...specs.flatMap((spec) => [
      ...statusGebouwdViolations(spec),
      ...merktekenViolations(spec),
      ...specKoppenViolations(spec),
    ]),
    ...acTekstViolations({ basis: oudBoom, nu: bomen.nu, hernoemd: stand.hernoemd }),
  ];
}

/**
 * AC-29: een merge-base waarvan de boom niet te lezen is, is rood; een lege basis zou stil groen geven.
 * @param {string} sha @returns {Violation}
 */
function basisOnleesbaar(sha) {
  return {
    key: 'docs:ac:basis-onleesbaar',
    message: `ac-dekking: de boom op de merge-base ${sha} is niet te lezen (git ls-tree of git cat-file faalt); de AC-dekking tegenover main toetst niets, haal origin/main opnieuw op (ADR 0104)`,
  };
}

/**
 * AC-19: een statusregel die met `status: gebouwd` begint en niet letterlijk zo op de merge-base stond.
 * @param {{ file: string, text: string, oud: string | null }} spec
 * @returns {Violation[]}
 */
function statusGebouwdViolations({ file, text, oud }) {
  const regel = gebouwdRegel(text);
  if (regel === null || (oud !== null && gebouwdRegel(oud) === regel)) return [];
  return [
    {
      key: `docs:${file}:status-gebouwd`,
      message: `${file}: status: gebouwd schrijft niemand meer; gebouwd volgt uit de AC-dekking, de statusregel draagt alleen voorstel, goedgekeurd of vervallen (ADR 0104)`,
    },
  ];
}

/**
 * AC-21: een AC-regel met `(nog niet gebouwd)` die zo niet op de merge-base stond.
 * @param {{ file: string, text: string, oud: string | null }} spec
 * @returns {Violation[]}
 */
function merktekenViolations({ file, text, oud }) {
  const eerder = oud === null ? new Set() : acIds(oud).gemarkeerd;
  return [...acIds(text).gemarkeerd]
    .filter((id) => !eerder.has(id))
    .map((id) => id.replace(/^.*\//, ''))
    .map((ac) => ({
      key: `docs:${file}:merkteken:${ac}`,
      message: `${file}: ${ac} krijgt "(nog niet gebouwd)"; dat merkteken vervalt, een AC zonder test is vanzelf niet gebouwd (ADR 0104)`,
    }));
}

/**
 * AC-18: een AC die op de merge-base in een `goedgekeurde` spec gebouwd was, is het in de werkmap nog, of heeft daar de
 * vervallen-vorm. Een spec die verdwijnt of `vervallen` wordt, laat haar tests los (OV-8). Een hernoemde spec (`hernoemd`:
 * nieuw pad naar oud pad) vergelijkt met haar oude naam; de sleutel draagt de nieuwe naam.
 * @param {{ basis: ReadonlyMap<string, Dekking>, nu: ReadonlyMap<string, Dekking>, hernoemd: Readonly<Record<string, string>> }} stand
 * @param {import('../../rails/hooks/lib/ac-dekking.mjs').Boom} nuBoom
 * @returns {Violation[]}
 */
function acVerlies({ basis, nu, hernoemd }, nuBoom) {
  const nieuwPad = new Map(Object.entries(hernoemd).map(([nieuw, oud]) => [oud, nieuw]));
  return [...basis].flatMap(([oudPad, oud]) => {
    const file = nieuwPad.get(oudPad) ?? oudPad;
    const nieuw = nu.get(file);
    if (oud.eigenaar !== 'goedgekeurd' || nieuw === undefined || nieuw.eigenaar === 'vervallen') return [];
    const { naam, namespace } = specNamen(file, nuBoom.lees(file) ?? '');
    return oud.gebouwd
      .filter((ac) => !nieuw.gebouwd.includes(ac) && !nieuw.vervallen.includes(ac))
      .map((ac) => ({
        key: `docs:ac:${naam}:${ac}`,
        message: `${file}: ${ac} was gebouwd op main, maar geen testbestand noemt ${namespace ?? naam}/${ac} meer; herstel de test of laat de AC vervallen (Vervallen door ADR <nummer>; ADR 0104)`,
      }));
  });
}

/** The word-table concepts whose headings a released section may carry in either language. */
const CHANGELOG_HEADING_CONCEPTS = ['updateHeading', 'fragmentKind'];

/**
 * A heading unit whose text is a word of a changelog heading concept, written in its Dutch form (`### When updating` is
 * `### Bij een update`, `### Added` is `### Toegevoegd`); any other unit unchanged. The detector masks these parsed
 * headings, so without this a translated heading would read as a non-Dutch unit that went.
 * @param {string} text
 */
function canonicalChangelogUnit(text) {
  const match = /^(#{1,6} )(.+?)[ \t]*$/.exec(text);
  if (match === null) return text;
  const [, marker = '', word = ''] = match;
  const lower = word.charAt(0).toLowerCase() + word.slice(1);
  for (const name of CHANGELOG_HEADING_CONCEPTS) {
    const exact = canonical(name, word);
    if (exact !== undefined) return `${marker}${exact}`;
    const capital = word === lower ? undefined : canonical(name, lower);
    if (capital !== undefined) return `${marker}${capital.charAt(0).toUpperCase()}${capital.slice(1)}`;
  }
  return text;
}

/** Items of `a` not matched one-to-one in `b`, in order. @param {readonly string[]} a @param {readonly string[]} b */
function surplusOf(a, b) {
  const left = [...b];
  return a.filter((value) => {
    const index = left.indexOf(value);
    if (index === -1) return true;
    left.splice(index, 1);
    return false;
  });
}

/** The text units of one changelog section, headings canonical, without the file-name unit. @param {string} section */
const changelogUnits = (section) =>
  extractUnits(CHANGELOG, section)
    .filter((unit) => unit.kind !== 'path')
    .map((unit) => canonicalChangelogUnit(unit.text));

/**
 * Why a changed released section is no translation out of Dutch, or null when it is one (spec
 * english-conversion-docs, D1): B1 and B2 equal to the base, every unit that went Dutch, every unit that came English
 * (`isEnglish`; "not Dutch" would let a short Dutch edit such as `- aangepast` pass).
 * @param {string} before
 * @param {string} after
 * @param {{ prefixes: readonly import('./rename-map.mjs').Entry[], keywords: readonly string[] }} context
 * @returns {string | null}
 */
function notATranslation(before, after, { prefixes, keywords }) {
  const shape = bucketCompare(before, after, prefixes)[0] ?? structureCompare(before, after)[0];
  if (shape !== undefined) return shape;
  const [old, next] = [changelogUnits(before), changelogUnits(after)];
  const offending = [
    ...surplusOf(old, next).filter((text) => !isDutch(text, keywords)),
    ...surplusOf(next, old).filter((text) => !isEnglish(text, keywords)),
  ][0];
  return offending === undefined ? null : `not a translation from Dutch: "${offending.slice(0, 60)}"`;
}

/**
 * Rule 19 (lesson #837, spec english-conversion-docs D1): a released section of docs/template-changelog.md on the
 * merge-base with origin/main stays, keeps its heading line byte for byte, and changes only by a translation out of
 * Dutch (also uncommitted in the working tree). `template:release` takes only fragments, so any other edit of a released
 * section falls outside every release. A new section is allowed; without a merge-base or without the file on the base
 * nothing is checked.
 * @param {string} root
 * @returns {Violation[]}
 */
function changelogBehoud(root) {
  const basis = basisVan(root);
  if (basis === null) return [];
  const oud = spawnSync('git', ['show', `${basis}:${CHANGELOG}`], { cwd: root, encoding: 'utf8' });
  if (oud.status !== 0) return [];
  const pad = path.join(root, CHANGELOG);
  const nu = releaseTeksten(existsSync(pad) ? readFileSync(pad, 'utf8') : '');
  const context = { prefixes: activeRidPrefixes(root) ?? [], keywords: readParserKeywords(root) };
  const fix = `restore it and put the change in a fragment in ${FRAGMENT_MAP}/`;
  return [...releaseTeksten(oud.stdout)].flatMap(([versie, sectie]) => {
    const head = nu.get(versie);
    const key = `docs:changelog-behoud:${versie}`;
    if (head === sectie) return [];
    if (head === undefined) return [{ key, message: `${CHANGELOG}: the released section [${versie}] is gone; ${fix}` }];
    if (head.split('\n')[0] !== sectie.split('\n')[0])
      return [{ key, message: `${CHANGELOG}: the heading of the released section [${versie}] changed; ${fix}` }];
    const reden = notATranslation(sectie, head, context);
    if (reden === null) return [];
    return [
      {
        key,
        message: `${CHANGELOG}: the released section [${versie}] changed beyond a translation (${reden}); ${fix}`,
      },
    ];
  });
}

/**
 * Regel 17 (leerpunt #877): een changelogfragment dat al op de merge-base met origin/main staat, is nog niet uitgebracht
 * en mag niet wijzigen (status M, ook ongecommit in de werkmap). Een PR op een hergebruikte branchnaam overschreef zo stil
 * het item van een eerdere PR. Verwijderen mag (`template:release`), toevoegen ook; zonder merge-base toetst dit niets.
 * @param {string} root
 * @returns {Violation[]}
 */
function fragmentBehoud(root) {
  const basis = basisVan(root);
  if (basis === null) return [];
  const diff = spawnSync('git', ['diff', '--name-status', '--no-renames', '-z', basis, '--', `${FRAGMENT_MAP}/`], {
    cwd: root,
    encoding: 'utf8',
  });
  const velden = diff.status === 0 ? diff.stdout.split('\0').filter(Boolean) : [];
  /** @type {Violation[]} */
  const violations = [];
  for (let i = 0; i + 1 < velden.length; i += 2) {
    const [status, pad] = [velden[i], velden[i + 1] ?? ''];
    const naam = path.posix.basename(pad);
    if (status !== 'M' || naam === 'README.md') continue;
    violations.push({
      key: `docs:fragment-behoud:${naam}`,
      message: `${pad} staat al op main en is nog niet uitgebracht; zet het terug en voeg een nieuw fragment toe (bv. met achtervoegsel -2)`,
    });
  }
  return violations;
}

/**
 * Regel 15: de vorm van elk changelogfragment; de reden komt uit `fragmentFout`, dezelfde toets als `template:release`.
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function fragmentViolations(files, read) {
  const map = `${FRAGMENT_MAP}/`;
  return files
    .filter((file) => file.startsWith(map) && file !== `${map}README.md`)
    .flatMap((file) => {
      const naam = file.slice(map.length);
      const fout = fragmentFout(naam, read(file));
      return fout === null ? [] : [{ key: `docs:changelog-fragment:${naam}`, message: `${file}: ${fout}` }];
    });
}

const REGELBOEK = 'docs/framework.md';
const ADR_MAP = 'docs/adr/';
const ARCHIEF = 'docs/adr/archief/';
const SPEC_ARCHIEF = 'docs/specs/archief/';

/** Regelnummer (1-based) van een positie in een tekst. @param {string} text @param {number} index */
function regelVan(text, index) {
  return text.slice(0, index).split('\n').length;
}

/**
 * Regel 8: `framework §N` of `framework.md §N` wijst naar een bestaande paragraaf: de ankers §1–§12 en §11a, of een
 * `## <n>.`-kop van het regelboek (§13, §8a; ADR 0065 punt 3). ADR's (ook het archief) vallen erbuiten: ze wijzigen
 * niet, hun ankers blijven.
 * @param {readonly string[]} files @param {(file: string) => string} read @returns {Violation[]}
 */
function paragraafViolations(files, read) {
  const koppen = new Set(
    files.includes(REGELBOEK) ? [...read(REGELBOEK).matchAll(/^## (\d+[a-z]?)\./gm)].map(([, n = '']) => n) : [],
  );
  const anker = (/** @type {string} */ n) => n === '11a' || (/^\d+$/.test(n) && Number(n) >= 1 && Number(n) <= 12);
  const geldig = (/** @type {string} */ n) => anker(n) || koppen.has(n);
  return files
    .filter((file) => file.endsWith('.md') && !ADR_MAPPEN.some((map) => file.startsWith(map)))
    .flatMap((file) => {
      const text = read(file);
      const fout = [...text.matchAll(/\bframework(?:\.md)?`?\s?§(\d+[a-z]?)/g)].filter(([, n = '']) => !geldig(n));
      return fout.map((match) => ({
        key: `docs:${file}:paragraaf:§${match[1] ?? ''}`,
        message: `${file}:${String(regelVan(text, match.index))}: framework §${match[1] ?? ''} bestaat niet; het regelboek kent §1–§12, §11a en zijn eigen \`## <n>.\`-koppen (framework §9)`,
      }));
    });
}

/**
 * Een pad in het regelboek heeft een extensie of eindigt op `/`. Zo tellen `origin/main`, `application/json` en een
 * lintregel als `rails/klassen` niet als pad.
 * @param {string} id
 */
function regelboekPad(id) {
  return looksLikePath(id) && /(?:\.\w+|\/)$/.test(id);
}

/**
 * Begint een pad met een getrackte topmap of een getrackt topbestand, met `./` of met een alias (`#core/…`), dan telt alleen
 * een match vanaf de hoofdmap. Een kale naam of relatief pad (`queries.ts`, `features/`) telt als een getrackt bestand erop
 * eindigt, zoals regel 1.
 * @param {string} id @param {readonly string[]} files
 */
function regelboekPadGetrackt(id, files) {
  const pad = id.replace(/^\.\//, '');
  const top = pad.split('/')[0] ?? '';
  const vanafRoot =
    id.startsWith('./') || id.startsWith('#') || files.some((file) => file === top || file.startsWith(`${top}/`));
  if (!vanafRoot) return pathExists(pad, files);
  const doel = doelPad(pad);
  return files.some((file) => file === doel || file.startsWith(`${doel}/`));
}

/**
 * Getrackt (of een map met getrackte bestanden), of een runtime-artefact dat git niet trackt: een pad dat `.gitignore`
 * negeert, ook als het niet bestaat (`.claude/hooks/.cache/`), of een pad achter een symlink (`node_modules/.bin` in een
 * kopie met `node_modules` als link). De afsluitende `/` blijft staan: zo matcht een map-regel ook zonder de map.
 * Alleen een getrackte `.gitignore` telt: `.git/info/exclude` en de globale `core.excludesFile` verschillen per machine
 * (leerpunt #390). `-v -z` geeft bron, regel, patroon en pad; een negatie (`!…`) negeert niet.
 * @param {string} root @param {string} id @param {readonly string[]} files
 */
function regelboekPadBestaat(root, id, files) {
  const pad = id.replace(/^\.\//, '');
  if (regelboekPadGetrackt(id, files)) return true;
  const { status, stdout, stderr } = spawnSync('git', ['check-ignore', '-v', '-z', '--stdin', '--no-index'], {
    cwd: root,
    input: `${pad}\0`,
    encoding: 'utf8',
    // Git vertaalt zijn meldingen; de C-locale houdt "beyond a symbolic link" taalonafhankelijk.
    env: { ...process.env, LC_ALL: 'C' },
  });
  if (status === 128) return stderr.includes('beyond a symbolic link');
  const [bron = '', , patroon = ''] = stdout.split('\0');
  return status === 0 && path.basename(bron) === '.gitignore' && files.includes(bron) && !patroon.startsWith('!');
}

// Een backtick-pad met `(nog niet gebouwd)` of `(not yet built)` direct erachter (spec english-conversion-expand/AC-33).
const REGELBOEK_PAD = new RegExp(`\`([^\`\\n]+)\`( ${eitherName('pathMarker', '(nog niet gebouwd)')})?`, 'g');

/**
 * Regel 9: elk backtick-pad in het regelboek bestaat, of staat direct gevolgd door `(nog niet gebouwd)`; die markering bij
 * een bestaand pad is ook een fout.
 * @param {string} root @param {string} text @param {readonly string[]} files @returns {Violation[]}
 */
function regelboekPadViolations(root, text, files) {
  return [...text.matchAll(REGELBOEK_PAD)].flatMap((match) => {
    const [, id = '', markering] = match;
    if (!regelboekPad(id)) return [];
    const bestaat = regelboekPadBestaat(root, id, files);
    if (bestaat === (markering === undefined)) return [];
    const plek = `${REGELBOEK}:${String(regelVan(text, match.index))}`;
    return bestaat
      ? [
          {
            key: `docs:${REGELBOEK}:markering:${id}`,
            message: `${plek}: \`${id}\` bestaat, haal "(nog niet gebouwd)" weg (framework §9)`,
          },
        ]
      : [
          {
            key: `docs:${REGELBOEK}:pad:${id}`,
            message: `${plek}: \`${id}\` bestaat niet; zet er "(nog niet gebouwd)" direct achter (framework §9)`,
          },
        ];
  });
}

const R_ID = /\bR-[A-Z]+-\d+(?![\d-])/g;

/**
 * Regel 10: een R-id in `.claude/rules/*` staat letterlijk in het regelboek, en het regelboek definieert elk R-id één keer
 * (een definitie begint de regel, eventueel na een opsommingsteken). Staat een voorvoegsel in `.kit/rename-map.json` op
 * `both` of `new-only`, dan telt een id onder de andere naam van zijn voorvoegsel ook, en is een id dat onder beide
 * namen gedefinieerd staat dubbel onder zijn Nederlandse id (spec english-conversion-expand/AC-28). De krimpcontrole
 * (`normen.mjs`, krimp-op-normen/AC-1) toetst dubbele definities in het vaste patroon ook, buiten de baseline.
 * @param {readonly string[]} files @param {(file: string) => string} read @param {readonly RenameEntry[]} prefixes
 * @returns {Violation[]}
 */
function rIdViolations(files, read, prefixes) {
  const boek = files.includes(REGELBOEK) ? read(REGELBOEK) : '';
  const bekend = new Set([...boek.matchAll(R_ID)].map(([id]) => id));
  const gevonden = (/** @type {string} */ id) => bekend.has(id) || bekend.has(otherRid(id, prefixes) ?? '');
  const padregels = files
    .filter((file) => file.startsWith('.claude/rules/'))
    .flatMap((file) =>
      [...new Set([...read(file).matchAll(R_ID)].map(([id]) => id))]
        .filter((id) => !gevonden(id))
        .map((id) => ({ key: `docs:${file}:r-id:${id}`, message: `${file}: ${id} staat niet in ${REGELBOEK}` })),
    );
  /** @type {Map<string, string[]>} */
  const definities = new Map();
  for (const [, id = ''] of boek.matchAll(/^\s*(?:[-*]\s+)?(?:\*\*)?(R-[A-Z]+-\d+[a-z]?)(?![\w-])/gm)) {
    const nl = dutchRid(id, prefixes);
    definities.set(nl, [...(definities.get(nl) ?? []), id]);
  }
  return [
    ...padregels,
    ...[...definities]
      .filter(([, vormen]) => vormen.length > 1)
      .map(([id, vormen]) => {
        const namen = [...new Set(vormen)];
        return {
          key: `docs:${REGELBOEK}:r-id-dubbel:${id}`,
          message: `${REGELBOEK}: ${id} staat er meer dan één keer${namen.length > 1 ? ` (als ${namen.join(' en ')})` : ''}`,
        };
      }),
  ];
}

// Regel 12: woorden die een norm maken, als heel woord; Nederlands en Engels, elk met zijn vervoegingen (#402: een te
// smalle regex blijft stil groen, daarom pint test/rails/check-docs-hoe-norm.test.ts elke vorm). Bewust erbuiten:
// woorden die ook beschrijven ("dient als", "vereist", "eist", "dwingt af"): Hoe-tekst mag zeggen wat een check doet.
// Een woordgroep mag over één regelafbreking lopen, niet over een witregel.
const WIT = '(?:[ \\t]+|[ \\t]*\\n[ \\t]*)';
const NORMWOORD = new RegExp(
  `\\b(?:nooit|never|alleen|uitsluitend|exclusively|only|altijd|always|moet(?:en)?|must|should|shall|verboden|forbidden|mag${WIT}niet|mogen${WIT}niet|may${WIT}not|verplicht(?:e|en)?|mandatory)\\b`,
  'gi',
);
// De kop kaal, als Markdown-kop of vet, met of zonder dubbele punt; tekst erachter hoort bij de sectie. Nederlands of
// Engels uit rails/hooks/lib/bilingual.mjs (spec english-conversion-expand/AC-13).
const HOE_KOP = new RegExp(`^(?:#{1,6}\\s+)?(?:\\*\\*)?${alternation('normHeading')}(?:\\*\\*)?:?(?:\\*\\*)?(.*)$`);

/**
 * De secties onder "Hoe (geen norm)" tot de volgende Markdown-kop. Regels in een codeblok worden leeg (een
 * `# commentaar` daarin is geen kop), zodat regelnummers kloppen. @param {string} text
 */
function hoeSecties(text) {
  /** @type {{ regels: string[], start: number }[]} */
  const secties = [];
  /** @type {{ regels: string[], start: number } | undefined} */
  let sectie;
  let hek = '';
  text.split('\n').forEach((line, index) => {
    const inCode = hek !== '' || HEK.test(line);
    if (hek !== '') hek = sluitHek(line, hek) ? '' : hek;
    else hek = HEK.exec(line)?.[1] ?? '';
    const kop = inCode ? null : HOE_KOP.exec(line);
    if (kop !== null) secties.push((sectie = { regels: [kop[1] ?? ''], start: index }));
    else if (!inCode && /^#{1,6}\s/.test(line)) sectie = undefined;
    else sectie?.regels.push(inCode ? '' : line);
  });
  return secties;
}

/**
 * Regel 12 (leerpunt #393): onder "Hoe (geen norm)" in `.claude/rules/*.md` staat geen normwoord. Zo'n sectie noemt
 * zichzelf niet-bindend, dus een norm daar valt buiten het regelboek (R-DOC-03) en buiten de R-id-controles (regel 10,
 * krimp-op-normen). Codespans tellen niet (`--only` is een optie).
 * @param {readonly string[]} files @param {(file: string) => string} read @returns {Violation[]}
 */
function hoeNormViolations(files, read) {
  return files
    .filter((file) => file.startsWith('.claude/rules/') && file.endsWith('.md'))
    .flatMap((file) =>
      hoeSecties(read(file)).flatMap(({ regels, start }) => {
        const tekst = regels.join('\n').replace(CODESPAN, (span) => span.replace(/[^\n]/g, ' '));
        return [...tekst.matchAll(NORMWOORD)].map(({ 0: woord, index }) => ({
          key: `docs:${file}:hoe-norm:${woord.toLowerCase().replace(/\s+/g, '-')}`,
          message: `${file}:${String(start + 1 + tekst.slice(0, index).split('\n').length - 1)}: "${woord.replace(/\s+/g, ' ')}" onder "Hoe (geen norm)" is een norm zonder R-id; zet hem als regel met R-id in ${REGELBOEK} en boven "Hoe" (R-DOC-03), of beschrijf zonder normwoord`,
        }));
      }),
    );
}

/**
 * De template zelf: `onderhoud.repository` staat in `.claude/gates.json` (een app heeft dat veld niet).
 * @param {readonly string[]} files @param {(file: string) => string} read
 */
function inTemplate(files, read) {
  return (
    files.includes('.claude/gates.json') &&
    veld(veld(gatesVan(read('.claude/gates.json')), 'onderhoud'), 'repository') !== undefined
  );
}

const APP_MD = 'docs/app.md';
const APP_MD_STUB =
  'wijkt af van de stub; de template wijzigt dit bestand niet (een app herschrijft het, spec app-agentregels)';
const APP_MD_ONTBREEKT = 'ontbreekt; CLAUDE.md importeert het';

/** Heeft de tekst buiten een codeblok een regel die alleen `@docs/app.md` is (een import van Claude Code)? @param {string} text */
function importeertAppMd(text) {
  let hek = '';
  return text.split('\n').some((line) => {
    const inCode = hek !== '' || HEK.test(line);
    if (hek !== '') hek = sluitHek(line, hek) ? '' : hek;
    else hek = HEK.exec(line)?.[1] ?? '';
    return !inCode && line.trim() === `@${APP_MD}`;
  });
}

/**
 * Regel 13 (spec app-agentregels): `docs/app.md` is in de template (`onderhoud.repository` in gates.json) byte-gelijk aan
 * `APP_STUB`; een app herschrijft het bestand met `app:init`, dus een templatewijziging gaf in elke app een conflict. Overal:
 * importeert `CLAUDE.md` het bestand, dan is het getrackt. Sleutel `docs:app-md:<…>`.
 * @param {readonly string[]} files @param {(file: string) => string} read @returns {Violation[]}
 */
function appMdViolations(files, read) {
  /** @param {string} melding @returns {Violation} */
  const fout = (melding) => ({ key: `docs:app-md:${melding}`, message: `${APP_MD}: ${melding}` });
  if (!files.includes(APP_MD))
    return files.includes('CLAUDE.md') && importeertAppMd(read('CLAUDE.md')) ? [fout(APP_MD_ONTBREEKT)] : [];
  return inTemplate(files, read) && read(APP_MD) !== APP_STUB ? [fout(APP_MD_STUB)] : [];
}

/**
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function identifierViolations(files, read) {
  const scripts = Object.keys(packageScripts(read('package.json')));
  const instructies = [
    'AGENTS.md',
    'CLAUDE.md',
    ...files.filter((file) => file.startsWith('.claude/') && file.endsWith('.md')),
  ];
  // Alleen de scriptnaam, niet de padregel, ook in de bindende docs (spec vereiste-checks/AC-4).
  const alleenScripts = files.filter(
    (file) => SCRIPT_DOCS.includes(file) || (file.startsWith('docs/operations/') && file.endsWith('.md')),
  );
  return [
    ...instructies.map((file) => ({ file, paden: true })),
    ...alleenScripts.map((file) => ({ file, paden: false })),
  ]
    .filter(({ file }) => files.includes(file))
    .flatMap(({ file, paden }) =>
      [...read(file).matchAll(/`([^`\n]+)`/g)].flatMap(([, id = '']) => {
        const script = /^pnpm ([\w:-]+)/.exec(id)?.[1];
        if (script !== undefined && !PNPM_COMMANDS.has(script) && !scripts.includes(script))
          return [
            {
              key: `docs:${file}:script:${script}`,
              message: `${file}: \`pnpm ${script}\` bestaat niet in package.json`,
            },
          ];
        if (!paden || !looksLikePath(id) || pathExists(id, files)) return [];
        return [{ key: `docs:${file}:pad:${id}`, message: `${file}: \`${id}\` bestaat niet in de repo` }];
      }),
    );
}

/** @param {string} text */
export function packageScripts(text) {
  /** @type {unknown} */
  const pkg = JSON.parse(text);
  if (
    typeof pkg !== 'object' ||
    pkg === null ||
    !('scripts' in pkg) ||
    typeof pkg.scripts !== 'object' ||
    pkg.scripts === null
  )
    return {};
  return { ...pkg.scripts };
}

/** @param {string} id */
export function looksLikePath(id) {
  if (id.startsWith('/') || /[*<>{}…\s]/.test(id)) return false;
  return /^[\w.#-]*\/[\w.\-/]*$/.test(id) || /^[\w.-]+\.(md|ts|tsx|mjs|js|json|yaml|yml|sql|sh|css|toml)$/.test(id);
}

/**
 * Het pad waarnaar een verwijzing wijst: aliasstap (`#core/…` naar `src/core/…`) en de afsluitende `/` weg.
 * @param {string} id
 */
export function doelPad(id) {
  return id
    .replace(/^#(core|web|shared|api)\//, 'src/$1/')
    .replace(/^#core\//, 'src/core/')
    .replace(/\/$/, '');
}

/**
 * @param {string} id
 * @param {readonly string[]} files
 */
export function pathExists(id, files) {
  const target = doelPad(id);
  return files.some(
    (file) =>
      file === target || file.endsWith(`/${target}`) || file.startsWith(`${target}/`) || file.includes(`/${target}/`),
  );
}

/**
 * @param {string} root
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function linkViolations(root, files, read) {
  return files
    .filter((file) => (file.startsWith('docs/') || file === 'README.md') && file.endsWith('.md'))
    .flatMap((file) =>
      [...read(file).matchAll(/\]\(([^)\s]+)\)/g)].flatMap(([, link = '']) => {
        if (/^(https?:|mailto:|#)/.test(link)) return [];
        const doel = decodeURIComponent(link.split('#')[0] ?? '');
        if (linkDoelen(file, doel).some((target) => existsSync(path.join(root, target)))) return [];
        return [{ key: `docs:${file}:link:${link}`, message: `${file}: link naar ${link} wijst naar niets` }];
      }),
    );
}

/**
 * Waar een relatieve link mag landen. Binnen `docs/adr/` en `archief/` (framework §10) leest een link uit het archief alsof
 * het bestand nog in `docs/adr/` stond, en een ADR-doel in `docs/adr/` lost ook op naar `archief/`. Een spec met een
 * eigenaarstatus mag niet van inhoud wijzigen, dus ook vanuit een spec lost een ADR-doel op naar `archief/`. Zo ook het
 * specarchief (ADR 0080): een link uit `docs/specs/archief/` leest alsof in `docs/specs/`, en een doel `docs/specs/<naam>.md`
 * lost vanuit `docs/adr/**` en `docs/specs/**` ook op naar `docs/specs/archief/`. Elders geldt alleen het letterlijke pad: die
 * links gaan mee naar het nieuwe pad (ADR 0053 punt 4). `docs/template/adr/` en `docs/template/specs/` hebben geen archief
 * (ADR 0089 punt 1): daar geldt het letterlijke pad.
 * @param {string} file @param {string} doel
 */
function linkDoelen(file, doel) {
  const alsSpec = file.startsWith(SPEC_ARCHIEF) ? `docs/specs/${path.posix.basename(file)}` : file;
  const doelen = [
    ...(alsSpec === file ? [] : [path.posix.join(path.posix.dirname(file), doel)]),
    ...adrLinkDoelen(alsSpec, doel),
  ];
  if (!/^docs\/(?:adr|specs)\//.test(file)) return doelen;
  return doelen.flatMap((pad) =>
    /^docs\/specs\/[^/]+\.md$/.test(pad) ? [pad, pad.replace('docs/specs/', SPEC_ARCHIEF)] : [pad],
  );
}

/** De doelen voor het ADR-archief (ADR 0053 punt 4). @param {string} file @param {string} doel */
function adrLinkDoelen(file, doel) {
  const letterlijk = path.posix.join(path.posix.dirname(file), doel);
  if (SPEC_BESTAND.test(file) && /^docs\/adr\/\d{4}-[^/]+\.md$/.test(letterlijk))
    return [letterlijk, letterlijk.replace(ADR_MAP, ARCHIEF)];
  if (path.posix.dirname(file) !== 'docs/adr' && path.posix.dirname(file) !== 'docs/adr/archief') return [letterlijk];
  const alsActief = path.posix.join(ADR_MAP, doel);
  return [
    letterlijk,
    alsActief,
    ...[letterlijk, alsActief].flatMap((pad) =>
      /^docs\/adr\/\d{4}-[^/]+\.md$/.test(pad) ? [pad.replace(ADR_MAP, ARCHIEF)] : [],
    ),
  ];
}

/**
 * ADR 0080 en 0095: een statusregel in `docs/specs/` of `docs/template/specs/` heeft geen `; gevalideerd: <sha>` meer; de vorm is
 * `status: gebouwd`, en een bestaand `# #<PR>` is commentaar.
 * @param {readonly string[]} files @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function statusvormViolations(files, read) {
  const specs = files.filter((file) => /^docs\/(?:template\/)?specs\/[^/]+\.md$/.test(file));
  return specs.flatMap((file) => {
    const sha = /^status: gebouwd # #(\d+); gevalideerd: (\S+)/m.exec(read(file));
    return sha === null
      ? []
      : [
          {
            key: `docs:${file}:gevalideerd`,
            message: `${file}: statusregel met gevalideerd: ${sha[2] ?? ''}; schrijf status: gebouwd # #${sha[1] ?? ''} (ADR 0080)`,
          },
        ];
  });
}

const TEMPLATE_ADR_MAP = 'docs/template/adr/';
const TEMPLATE_SPEC_MAP = 'docs/template/specs/';

/**
 * Regel 16 (R-CI-06, vervallen-documenten-weg/AC-6): in `docs/template/specs/` en `docs/template/adr/` staat geen document met
 * status `vervallen` of `vervangen door NNNN`; git is de historie. `docs/specs/` en `docs/adr/` (een app) vallen erbuiten.
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function vervallenInTemplateViolations(files, read) {
  const adrs = files.filter((file) => file.startsWith(TEMPLATE_ADR_MAP) && adrNumber(file) !== undefined);
  const specs = files.filter((file) => file.startsWith(TEMPLATE_SPEC_MAP) && SPEC_BESTAND.test(file));
  const vervallenAdr = adrs.filter((file) => {
    const status = adrStatus(read(file));
    return status === 'vervallen' || status?.startsWith('vervangen door ') === true;
  });
  const vervallenSpec = specs.filter((file) => eigenaarStatus(read(file)) === 'vervallen');
  return [...vervallenAdr, ...vervallenSpec].map((file) => ({
    key: `docs:${file}:vervallen-in-template`,
    message: `${file}: een vervallen of vervangen document staat niet in docs/template/ (R-CI-06); verhuis levende AC's naar een levende spec en verwijder het, git is de historie`,
  }));
}

/**
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @param {ReadonlyMap<string, Dekking>} dekking de AC-dekking van de werkmap
 * @returns {Violation[]}
 */
function statusViolations(files, read, dekking) {
  const adrs = files.filter((file) => adrNumber(file) !== undefined);
  const specs = files.filter((file) => SPEC_BESTAND.test(file));
  return [
    ...duplicateAdrNumbers(adrs),
    ...invalidAdrNames(files),
    ...adrKopViolations(adrs, read),
    ...adrs
      .filter((file) => !ADR_STATUS.test(read(file)))
      .map((file) => ({
        key: `docs:${file}:status`,
        message: `${file}: status niet uit voorgesteld | geaccepteerd | vervangen door NNNN | vervallen`,
      })),
    ...specs.flatMap((file) => specViolations({ file, text: read(file) }, files, dekking.get(file))),
  ];
}

/**
 * Regel 3, 7 en 14 voor één spec. De eigenaarstatus leest een oude `status: gebouwd` als `goedgekeurd`; de stand komt uit
 * de AC-dekking van de boom (ADR 0104).
 * @param {{ file: string, text: string }} spec @param {readonly string[]} files @param {Dekking | undefined} dekking
 * @returns {Violation[]}
 */
function specViolations({ file, text }, files, dekking) {
  // Een sleutel of kop in beide talen tegelijk is altijd een fout (spec english-conversion-expand/AC-34).
  const dubbel = bothNames(file, text.replaceAll('\r\n', '\n'));
  const status = eigenaarStatus(text);
  if (status === undefined)
    return [
      ...dubbel,
      {
        key: `docs:${file}:status`,
        message: `${file}: status niet uit voorstel | goedgekeurd | gebouwd | vervallen`,
      },
    ];
  const stand = dekking?.stand ?? 'niet';
  // Regel 7 (`:vorm`) bij voorstel en bij goedgekeurd zolang de spec niet volledig gebouwd is (AC-23).
  const vormGeldt = status === 'voorstel' || (status === 'goedgekeurd' && stand !== 'gebouwd');
  return [
    ...dubbel,
    ...specVormViolations(file, text, status),
    ...(stand === 'niet' ? [] : doodPadViolations({ file, text, vormGeldt }, files, dekking?.gebouwd ?? [])),
    ...disciplineViolations({ file, text, status, vormGeldt }, files),
  ];
}

/**
 * Hergebruik en UX bij goedgekeurd (ook een oude `status: gebouwd`); zonder die sectie wordt het sjabloon niet getoetst.
 * @param {string} file @param {string} text @param {string} status
 * @returns {Violation[]}
 */
function specVormViolations(file, text, status) {
  const reuse = new RegExp(`^## ${eitherName('specHeading', 'Hergebruik en UX')}\\n+(?!##)\\S`, 'm').test(text);
  if (status === 'goedgekeurd' && !reuse)
    return [
      {
        key: `docs:${file}:hergebruik`,
        message: `${file}: ${status}, maar de sectie "Hergebruik en UX" ontbreekt of is leeg`,
      },
    ];
  return sjabloonViolations(file, text);
}

// Fenced codeblokken worden niet apart behandeld: een `## ` in een codeblok sluit de sectie ook af.
/**
 * De tekst onder `## <kop>…` (de Nederlandse of Engelse speckop) tot de volgende `## `-kop, of undefined.
 * @param {string} text @param {string} kop
 */
function sectie(text, kop) {
  const start = new RegExp(`^## ${eitherName('specHeading', kop)}\\b[^\\n]*$`, 'm').exec(text);
  if (start === null) return undefined;
  const rest = text.slice(start.index + start[0].length);
  const einde = /^## /m.exec(rest);
  return einde === null ? rest : rest.slice(0, einde.index);
}

/**
 * Spec-discipline: `⚠ open` (een vraag zonder aanbeveling) blokkeert goedgekeurd; elk pad in "Kopieer de vorm van"
 * bestaat zolang er nog gebouwd moet worden (`vormGeldt`: voorstel, of goedgekeurd met stand niet of deels; AC-23).
 * @param {{ file: string, text: string, status: string, vormGeldt: boolean }} spec @param {readonly string[]} files
 * @returns {Violation[]}
 */
function disciplineViolations({ file, text, status, vormGeldt }, files) {
  const open = sectie(text, 'Open vragen') ?? '';
  const vorm = sectie(text, 'Kopieer de vorm van') ?? '';
  const ontbrekend = [...vorm.matchAll(/`([^`\n]+)`/g)]
    .map((match) => (match[1] ?? '').replace(/:\d+(-\d+)?$/, ''))
    .filter(
      (id) => looksLikePath(id) && !files.some((file) => file === doelPad(id) || file.startsWith(`${doelPad(id)}/`)),
    );
  return [
    // Ook `⚠️` (met U+FE0F), hoofdletters en een regel zonder opsommingsteken tellen als open vraag.
    ...(status === 'goedgekeurd' && /⚠️?\s*open\b/i.test(open)
      ? [{ key: `docs:${file}:open-vraag`, message: `${file}: ${status}, maar "Open vragen" bevat nog "⚠ open"` }]
      : []),
    ...(vormGeldt && ontbrekend.length > 0
      ? [
          {
            key: `docs:${file}:vorm`,
            message: `${file}: "Kopieer de vorm van" noemt niet-bestaande paden: ${ontbrekend.join(', ')}`,
          },
        ]
      : []),
  ];
}

// Regel 14: een volledig repopad onder een codemap, met extensie en zonder glob of placeholder; een regelnummer telt niet mee.
const REPOPAD = /^(?:src|scripts|rails|test|e2e|db|deploy|\.claude|\.github)\/[\w.\-/]*\.[a-z]+$/;

// Het lijstitem van een AC (`- **<voorvoegsel>/AC-n**`), met vervolgregels en ingesprongen sub-bullets; het item eindigt bij
// een niet-ingesprongen `-` of `#`, of een lege regel.
const AC_ITEM = /^- \*\*([a-z0-9][\w.-]*)\/(AC-\d+)\*\*[^\n]*(?:\n(?![-#]|[ \t]*$)[^\n]*)*/gm;
// Een pad tussen backticks met het merkteken erachter: spaties of tabs, of één regeleinde met inspringing (`WIT`), geen lege regel.
// De merktekens in het Nederlands of Engels, zonder `(nog niet gebouwd)` (spec english-conversion-expand/AC-10).
const PAD_MET_MERKTEKEN = new RegExp(
  `\`([^\`\\n]+)\`(${WIT}(?:${['(vervallen)', '(nieuw)', '(voorbeeld)'].map((merk) => eitherName('pathMarker', merk)).join('|')}))?`,
  'g',
);

/**
 * De tekst die regel 14 toetst: zonder het lijstitem van een eigen AC dat niet gebouwd is (AC-22), en zonder "Kopieer de
 * vorm van" zolang regel 7 die sectie toetst (geen dubbele melding).
 * @param {{ file: string, text: string, vormGeldt: boolean }} spec @param {readonly string[]} gebouwd
 */
function doodPadTekst({ file, text, vormGeldt }, gebouwd) {
  const { eigen } = specNamen(file, text);
  const zonderItems = text
    .replaceAll('\r\n', '\n')
    .replace(AC_ITEM, (item, voor, ac) => (eigen.has(voor) && !gebouwd.includes(ac) ? '' : item));
  const vorm = vormGeldt ? sectie(zonderItems, 'Kopieer de vorm van') : undefined;
  return vorm === undefined ? zonderItems : zonderItems.replace(vorm, '\n');
}

/**
 * Regel 14 (leerpunt #738, ADR 0104): een spec met minstens één gebouwd AC noemt geen repopad dat niet bestaat, tenzij er
 * `(vervallen)`, `(nieuw)` of `(voorbeeld)` achter staat, na witruimte met hooguit één regeleinde (ADR 0095), of het in het
 * lijstitem van een niet-gebouwd AC staat (gebouwd-zonder-nummer/AC-22, R-DOC-10).
 * Eén sleutel per pad, zodat de ratchet bestaande treffers in de baseline houdt.
 * @param {{ file: string, text: string, vormGeldt: boolean }} spec @param {readonly string[]} files
 * @param {readonly string[]} gebouwd de gebouwde eigen AC's (`AC-n`)
 * @returns {Violation[]}
 */
function doodPadViolations({ file, text, vormGeldt }, files, gebouwd) {
  const bestaand = new Set(files);
  const dood = [...doodPadTekst({ file, text, vormGeldt }, gebouwd).matchAll(PAD_MET_MERKTEKEN)]
    .filter((match) => match[2] === undefined)
    .map((match) => (match[1] ?? '').replace(/:\d+(-\d+)?$/, ''))
    // Het app-bestand is optioneel en bestaat alleen in een app met eigen padrijen (spec app-padtabel).
    .filter((pad) => REPOPAD.test(pad) && pad !== APP_BESTAND && !bestaand.has(pad));
  return [...new Set(dood)].map((pad) => ({
    key: `docs:${file}:dood-pad:${pad}`,
    message: `${file}: gebouwde spec noemt \`${pad}\`, dat niet bestaat; zet er "(vervallen)", "(nieuw)" of "(voorbeeld)" direct achter (leerpunt #738)`,
  }));
}

const MINI_KOPPEN = selectDutch('specHeading', [
  'Doel',
  'Rollen en wie wat ziet',
  'Routes en foutcodes',
  'Acceptatiecriteria',
  'Hergebruik en UX',
]);
const SJABLOON = new RegExp(`^${eitherName('specFrontKey', 'sjabloon')}:[ \\t]*(.*?)\\s*$`, 'm');

/**
 * ADR 0046 punt 13: `sjabloon: mini` (of `template: mini`) is de marker van de mini-spec (`docs/specs/_mini.md`); die heeft
 * vaste koppen, elk in het Nederlands of Engels (spec english-conversion-expand/AC-10).
 * @param {string} file @param {string} text
 * @returns {Violation[]}
 */
function sjabloonViolations(file, text) {
  const waarde = SJABLOON.exec(text.split(/^---\s*$/m)[1] ?? '')?.[1];
  if (waarde === undefined) return [];
  const key = `docs:${file}:sjabloon`;
  if (waarde !== 'mini') return [{ key, message: `${file}: sjabloon is "${waarde}"; alleen "mini" bestaat` }];
  const ontbreekt = MINI_KOPPEN.filter(
    (kop) => !new RegExp(`^## ${eitherName('specHeading', kop)}\\s*$`, 'm').test(text),
  );
  return ontbreekt.length === 0
    ? []
    : [{ key, message: `${file}: mini-spec mist de koppen ${ontbreekt.map((kop) => `"${kop}"`).join(', ')}` }];
}

/**
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @param {string | null} app de tekst van het getrackte app-bestand, of null
 * @returns {Violation[]}
 */
function mirrorViolations(files, read, app) {
  if (!files.includes('.claude/gates.json')) return [];
  const { ruw, appGlobs } = samen(gatesVan(read('.claude/gates.json')), app);
  const eigenaars = codeownersViolations(ruw, files.includes(CODEOWNERS) ? read(CODEOWNERS) : null, appGlobs);
  if (!files.includes(CODEOWNERS) || !files.includes('.claude/settings.json')) return eigenaars;
  const lijsten = lijstenVan(ruw);
  const naam = lijsten?.altijdVragen === undefined ? 'voorReview' : 'altijdVragen';
  const ask = new Set(askEditPaths(read('.claude/settings.json')));
  return [
    ...eigenaars,
    ...(lijsten === null ? [] : askViolations(new Set(lijsten.altijdVragen ?? lijsten.voorReview ?? []), naam, ask)),
    ...onderhoudViolations(veld(ruw, 'onderhoud')),
    ...templateViolations(veld(ruw, 'template'), veld(ruw, 'onderhoud')),
  ];
}

const PADEN = '.claude/gates.json: paden.';

/**
 * De geparste gates.json in de Nederlandse vorm (spec english-conversion-expand, deel F): Engelse sleutels en waarden tellen
 * als de Nederlandse. Staan beide namen van één sleutel erin, dan de ruwe vorm; die fout meldt `padenViolations` (D8).
 * @param {string} tekst @returns {unknown}
 */
function gatesVan(tekst) {
  /** @type {unknown} */
  const ruw = JSON.parse(tekst);
  try {
    return nederlandseGates(ruw);
  } catch {
    return ruw;
  }
}

/**
 * De geparste gates.json samengevoegd met het app-bestand (spec app-padtabel) en de globs uit het app-bestand. Is het
 * app-bestand ongeldig, dan alleen gates.json: die fout meldt `appViolations`.
 * @param {unknown} gates @param {string | null} appTekst @returns {{ ruw: unknown, appGlobs: string[] }}
 */
function samen(gates, appTekst) {
  if (appTekst === null) return { ruw: gates, appGlobs: [] };
  try {
    /** @type {unknown} */
    const app = nederlandseGates(JSON.parse(appTekst), APP_BESTAND);
    const ruw = samengevoegd(gates, app);
    return { ruw, appGlobs: Object.keys(object(veld(app, 'paden'))) };
  } catch {
    return { ruw: gates, appGlobs: [] };
  }
}

/** @param {unknown} waarde @returns {waarde is Record<string, unknown>} */
const isObject = (waarde) => typeof waarde === 'object' && waarde !== null && !Array.isArray(waarde);

/** @param {unknown} waarde @returns {Record<string, unknown>} */
const object = (waarde) => (isObject(waarde) ? waarde : {});

const APP_MELDING = `${APP_BESTAND}: `;
const APP_TEMPLATE =
  'bestaat in de template zelf (onderhoud.repository staat in .claude/gates.json); app-rijen horen in een app';

/**
 * Het app-bestand (spec app-padtabel, Ontwerp "check-docs, nieuwe regels"): alleen `$comment` en `paden`, `paden` een object,
 * dezelfde rijregels als gates.json, geen altijdVragen, geen besluit agent, geen glob die gates.json al heeft, en niet in de
 * template zelf. Sleutel `docs:gates-app:<…>`.
 * @param {string} gatesTekst @param {string | null} appTekst @returns {Violation[]}
 */
function appViolations(gatesTekst, appTekst) {
  if (appTekst === null) return [];
  /** @param {string} melding @returns {Violation} */
  const fout = (melding) => ({ key: `docs:gates-app:${melding}`, message: `${APP_MELDING}${melding}` });
  /** @type {unknown} */
  const gates = gatesVan(gatesTekst);
  const inTemplate = veld(veld(gates, 'onderhoud'), 'repository') !== undefined ? [fout(APP_TEMPLATE)] : [];
  /** @type {unknown} */
  let app;
  try {
    app = JSON.parse(appTekst);
  } catch (error) {
    return [...inTemplate, fout(`geen geldige JSON (${error instanceof Error ? error.message : String(error)})`)];
  }
  try {
    app = nederlandseGates(app, APP_BESTAND);
  } catch (error) {
    const melding = error instanceof Error ? error.message : String(error);
    return [...inTemplate, { key: `docs:gates-app:${melding}`, message: melding }];
  }
  const vorm = isObject(app) ? Object.keys(app).filter((sleutel) => sleutel !== '$comment' && sleutel !== 'paden') : [];
  const paden = veld(app, 'paden');
  const kop = [...inTemplate, ...vorm.map((sleutel) => fout(`onbekende sleutel ${sleutel}`))];
  if (!isObject(paden)) return [...kop, fout('paden is geen object')];
  const template = Object.keys(templatePaden(gates));
  const sleutels = padenSleutels(appTekst);
  const dubbel = [...new Set(sleutels.filter((sleutel, index) => sleutels.indexOf(sleutel) !== index))];
  return [
    ...kop,
    ...dubbel.map((glob) => fout(`paden.${glob}: dubbele sleutel`)),
    ...Object.entries(paden).flatMap(([glob, rij]) =>
      appRijMeldingen(glob, rij, template.includes(glob)).map((melding) => fout(`paden.${glob}: ${melding}`)),
    ),
  ];
}

/** `paden` van gates.json, of leeg als die onleesbaar is (dat meldt `padenViolations`). @param {unknown} gates */
function templatePaden(gates) {
  try {
    return padenVan(gates) ?? {};
  } catch {
    return {};
  }
}

/**
 * Meldingen voor één app-rij: de rijregels van gates.json zonder de samenhangregel, plus wat alleen de template mag.
 * @param {string} glob @param {unknown} rij @param {boolean} inTemplate @returns {string[]}
 */
function appRijMeldingen(glob, rij, inTemplate) {
  const leesbaar = rijFouten(rij).length === 0;
  return [
    ...(glob.startsWith('!') ? ['een glob begint niet met !'] : []),
    ...rijFouten(rij),
    ...(leesbaar && veld(rij, 'schrijven') === 'altijdVragen'
      ? ['altijdVragen kan alleen in de template (vloer en ask-spiegel); gebruik voorReview met besluit-pr']
      : []),
    ...(leesbaar && veld(rij, 'besluit') === 'agent' ? ['besluit agent kan alleen in de template'] : []),
    ...(inTemplate ? ['staat al in .claude/gates.json; scherp aan met een eigen glob'] : []),
  ];
}

/**
 * De padtabel (spec padtabel, Werking 6, AC-3, AC-4, AC-9 t/m AC-11): de oude vorm is rood (migratiemelding), beide vormen
 * tegelijk of `paden` geen object ook; verder per rij onbekende kolom of waarde, `{}`, `!`-sleutel, dubbele sleutel in de ruwe
 * tekst (`JSON.parse` houdt stil de laatste), de samenhangregels en de vloer (elk VLOER-pad een eigen rij altijdVragen/besluit-pr).
 * @param {string} tekst
 * @returns {Violation[]}
 */
function padenViolations(tekst) {
  /** @type {unknown} */
  const ruw = JSON.parse(tekst);
  /** @type {Record<string, unknown> | null} */
  let paden;
  try {
    paden = padenVan(ruw);
  } catch (error) {
    return [{ key: 'docs:paden:vorm', message: error instanceof Error ? error.message : String(error) }];
  }
  if (paden === null) return [{ key: 'docs:paden:oude-vorm', message: OUDE_VORM_ZONDER_PADEN }];
  const sleutels = padenSleutels(tekst);
  const dubbel = [...new Set(sleutels.filter((sleutel, index) => sleutels.indexOf(sleutel) !== index))];
  const meldingen = [
    ...dubbel.map((glob) => ({ glob, melding: 'dubbele sleutel' })),
    ...Object.entries(paden).flatMap(([glob, rij]) => rijMeldingen(glob, rij).map((melding) => ({ glob, melding }))),
    ...VLOER.filter((glob) => !opVloer(paden[glob])).map((glob) => ({
      glob,
      melding: 'vloer: verwacht altijdVragen en besluit-pr',
    })),
  ];
  return meldingen.map(({ glob, melding }) => ({
    key: `docs:paden:${glob}:${melding}`,
    message: `${PADEN}${glob}: ${melding}`,
  }));
}

/** @param {unknown} rij */
function opVloer(rij) {
  return veld(rij, 'schrijven') === 'altijdVragen' && veld(rij, 'besluit') === 'besluit-pr';
}

/**
 * Meldingen voor één rij: `!`-sleutel, onleesbaar (`rijFouten`) of in strijd met de samenhang.
 * @param {string} glob @param {unknown} rij @returns {string[]}
 */
function rijMeldingen(glob, rij) {
  const fouten = [...(glob.startsWith('!') ? ['een glob begint niet met !'] : []), ...rijFouten(rij)];
  if (rijFouten(rij).length > 0) return fouten;
  const schrijven = String(veld(rij, 'schrijven') ?? 'vrij');
  const besluit = String(veld(rij, 'besluit') ?? 'eigenaar');
  return [
    ...fouten,
    ...(schrijven === 'altijdVragen' && besluit !== 'besluit-pr' ? ['altijdVragen vraagt besluit besluit-pr'] : []),
    ...(SCHRIJVEN.findIndex((niveau) => niveau === schrijven) >= 1 && besluit === 'agent'
      ? [`schrijven ${schrijven} met besluit agent`]
      : []),
  ];
}

/**
 * De sleutels van het object `paden` (direct onder de wortel) zoals ze in de ruwe tekst staan, dubbele incluis.
 * @param {string} tekst @returns {string[]}
 */
export function padenSleutels(tekst) {
  /** @type {string[]} */
  const sleutels = [];
  /** @type {{ sleutel: string | null }[]} */
  const stapel = [];
  for (let index = 0; index < tekst.length; index += 1) {
    const teken = tekst[index];
    if (teken === '{' || teken === '[') stapel.push({ sleutel: null });
    else if (teken === '}' || teken === ']') stapel.pop();
    else if (teken === '"') {
      const { eind, sleutel } = leesString(tekst, index);
      const boven = stapel.at(-1);
      if (boven !== undefined && sleutel !== null) boven.sleutel = sleutel;
      const tabel = stapel[0]?.sleutel;
      if (sleutel !== null && stapel.length === 2 && (tabel === 'paden' || tabel === 'paths')) sleutels.push(sleutel);
      index = eind;
    }
  }
  return sleutels;
}

/**
 * De string die op `begin` opent: de index van het sluitende `"`, en de inhoud als er een `:` volgt (een sleutel), anders null.
 * @param {string} tekst @param {number} begin
 */
function leesString(tekst, begin) {
  const eind = stringEinde(tekst, begin);
  const dubbelepunt = /\s*:/y;
  dubbelepunt.lastIndex = eind + 1;
  return { eind, sleutel: dubbelepunt.test(tekst) ? String(JSON.parse(tekst.slice(begin, eind + 1))) : null };
}

/** De index van het sluitende `"` van de string die op `begin` opent. @param {string} tekst @param {number} begin */
function stringEinde(tekst, begin) {
  let index = begin + 1;
  while (index < tekst.length && tekst[index] !== '"') index += tekst[index] === '\\' ? 2 : 1;
  return index;
}

/** @param {unknown} ruw @param {string} sleutel */
function veld(ruw, sleutel) {
  return typeof ruw === 'object' && ruw !== null
    ? Object.entries(ruw).find(([naam]) => naam === sleutel)?.[1]
    : undefined;
}

/** De afgeleide lijsten (ADR 0079), of null als de lezer gooit; `padenViolations` meldt die fout. @param {unknown} ruw */
function lijstenVan(ruw) {
  try {
    return afgeleid(ruw);
  } catch {
    return null;
  }
}

/**
 * De Edit-regels in `ask` zijn precies de afgeleide `altijdVragen` (oude vorm zonder die lijst: `voorReview`; ADR 0045 punt 9).
 * @param {ReadonlySet<string>} bron @param {string} naam @param {ReadonlySet<string>} ask
 * @returns {Violation[]}
 */
function askViolations(bron, naam, ask) {
  return [
    ...[...bron]
      .filter((path) => !ask.has(path))
      .map((path) => ({
        key: `docs:spiegel:ask:${path}`,
        message: `${naam} noemt ${path}, \`ask\` in .claude/settings.json niet`,
      })),
    ...[...ask]
      .filter((path) => !bron.has(path))
      .map((path) => ({
        key: `docs:spiegel:voorreview:${path}`,
        message: `\`ask\` noemt ${path}, ${naam} in .claude/gates.json niet`,
      })),
  ];
}

/** `onderhoud` is ontbrekend of precies `{ "repository": "<owner>/<repo>" }` (ADR 0045 punt 8); dezelfde vormcheck als het rolhek. @param {unknown} value @returns {Violation[]} */
function onderhoudViolations(value) {
  try {
    onderhoudVan(value);
    return [];
  } catch (error) {
    return [{ key: 'docs:gates:onderhoud', message: error instanceof Error ? error.message : String(error) }];
  }
}

/**
 * Spec template-repo AC-2: `template` is verplicht en precies `{ "repository": "<owner>/<repo>" }` (dezelfde vormcheck als het
 * rolhek), en `onderhoud.repository` is, als hij er geldig is, gelijk aan `template.repository`.
 * @param {unknown} value @param {unknown} onderhoud @returns {Violation[]}
 */
function templateViolations(value, onderhoud) {
  if (value === undefined) return [{ key: 'docs:gates:template', message: '.claude/gates.json: template ontbreekt' }];
  let template;
  try {
    template = templateVan(value);
  } catch (error) {
    return [{ key: 'docs:gates:template', message: error instanceof Error ? error.message : String(error) }];
  }
  let onderhoudRepo;
  try {
    onderhoudRepo = onderhoudVan(onderhoud)?.repository;
  } catch {
    // De vorm van onderhoud meldt onderhoudViolations al.
    return [];
  }
  if (template === undefined || onderhoudRepo === undefined || onderhoudRepo === template.repository) return [];
  return [
    {
      key: 'docs:gates:template-onderhoud',
      message: `.claude/gates.json: onderhoud.repository (${onderhoudRepo}) verschilt van template.repository (${template.repository})`,
    },
  ];
}

/**
 * Spec leerlus-bewijs AC-22: bestaat `leerpunt` in .claude/gates.json, dan is `leerpunt.accounts` een niet-lege lijst van
 * precies `{ "id": <positief geheel getal>, "login": "<naam>" }`; dezelfde regel als de issue-check (`eigenaarIds`).
 * @param {string} tekst @returns {Violation[]}
 */
function leerpuntAccountsViolations(tekst) {
  const ruw = gatesVan(tekst);
  if (veld(ruw, 'leerpunt') === undefined) return [];
  if (eigenaarIds(veld(veld(ruw, 'leerpunt'), 'accounts')) !== null) return [];
  return [
    {
      key: 'docs:gates:leerpunt-accounts',
      message:
        '.claude/gates.json: leerpunt.accounts is geen niet-lege lijst van { "id": <positief geheel getal>, "login": "<naam>" } (spec leerlus-bewijs AC-22)',
    },
  ];
}

/** De regels van een CODEOWNERS-tekst zonder lege regels en zonder uitlijning. @param {string} tekst */
function codeownersRegels(tekst) {
  return tekst
    .split('\n')
    .map((regel) => regel.trim().replace(/\s+/g, ' '))
    .filter((regel) => regel !== '');
}

/**
 * CODEOWNERS is gelijk aan de afleiding uit de padtabel voor de eerste handle uit `goedkeurders` (ADR 0089, spec
 * templateregime AC-3): regel voor regel, in dezelfde volgorde (het laatste passende patroon wint), uitlijning telt niet.
 * In de oude vorm of met een onleesbare `paden` is er geen afleiding; die fout meldt `padenViolations`. Een ontbrekend
 * bestand en een glob die GitHub anders leest (`codeownersTekst` gooit) zijn ook een melding.
 * @param {unknown} ruw de geparste gates.json, samengevoegd met het app-bestand
 * @param {string | null} tekst de inhoud van CODEOWNERS, of null als het bestand ontbreekt
 * @param {readonly string[]} appGlobs de globs uit het app-bestand (een fout erin noemt `.claude/gates.app.json`)
 * @returns {Violation[]}
 */
function codeownersViolations(ruw, tekst, appGlobs) {
  const key = 'docs:spiegel:codeowners';
  try {
    if (padenVan(ruw) === null) return [];
  } catch {
    return [];
  }
  const eigenaar = eersteGoedkeurder(ruw);
  if (eigenaar === null)
    return [
      { key, message: `.claude/gates.json: goedkeurders is leeg; ${CODEOWNERS} is niet af te leiden uit de padtabel` },
    ];
  if (tekst === null)
    return [{ key, message: `${CODEOWNERS} ontbreekt; genereer het uit de padtabel met \`${HERSTEL}\`` }];
  /** @type {string[]} */
  let verwacht;
  try {
    verwacht = codeownersRegels(codeownersTekst(ruw, eigenaar, appGlobs));
  } catch (error) {
    return [
      { key, message: `${CODEOWNERS} is niet af te leiden: ${error instanceof Error ? error.message : String(error)}` },
    ];
  }
  const staat = codeownersRegels(tekst);
  const index = verwacht.findIndex((regel, nummer) => regel !== staat[nummer]);
  const eerste = index === -1 && staat.length > verwacht.length ? verwacht.length : index;
  if (eerste === -1) return [];
  const verschil = `verwacht "${verwacht[eerste] ?? '(geen regel)'}", er staat "${staat[eerste] ?? '(geen regel)'}"`;
  return [
    {
      key,
      message: `${CODEOWNERS} is niet gelijk aan de afleiding uit de padtabel voor @${eigenaar} (eerste verschil: ${verschil}); herstel met \`${HERSTEL}\``,
    },
  ];
}

/**
 * `merge` (ADR 0069; blijft tot ADR 0089 punt 9): de modus is `eigenaar` of `niet-kritiek`; `pnpm pr:merge`,
 * `pnpm pr:resolve` (ADR 0098) en het rolhek lezen hem; `pnpm pr:log` (ADR 0102) gebruikt de ankertoets zonder de modus.
 * @param {string} text
 * @returns {Violation[]}
 */
export function mergeModusViolations(text) {
  const ruw = gatesVan(text);
  const modus = typeof ruw === 'object' && ruw !== null && 'merge' in ruw ? ruw.merge : undefined;
  return modus === undefined || modus === 'eigenaar' || modus === 'niet-kritiek'
    ? []
    : [
        {
          key: 'docs:merge',
          message: `.claude/gates.json: merge is ${JSON.stringify(modus)}, niet "eigenaar" of "niet-kritiek"`,
        },
      ];
}

/**
 * `werkmapNegeer` (ADR 0045 punt 23): een lijst paden onder `.claude/`, zonder `..`, waarvan niets getrackt is.
 * @param {readonly string[]} files
 * @param {string} text
 * @returns {Violation[]}
 */
function werkmapNegeerViolations(files, text) {
  const config = gatesVan(text);
  const lijst =
    typeof config === 'object' && config !== null
      ? Object.entries(config).find(([n]) => n === 'werkmapNegeer')?.[1]
      : undefined;
  if (lijst === undefined) return [];
  const key = 'docs:werkmapNegeer';
  if (!Array.isArray(lijst) || !lijst.every((pad) => typeof pad === 'string'))
    return [{ key, message: '.claude/gates.json: werkmapNegeer moet een lijst met tekst zijn' }];
  return lijst.flatMap((pad) => {
    const buiten = !pad.startsWith('.claude/') || pad === '.claude/' || pad.split('/').includes('..');
    if (buiten) return [{ key: `${key}:${pad}`, message: `werkmapNegeer: ${pad} valt niet onder .claude/` }];
    const getrackt = files.some((file) => (pad.endsWith('/') ? file.startsWith(pad) : file === pad));
    return getrackt ? [{ key: `${key}:${pad}`, message: `werkmapNegeer: ${pad} is getrackt` }] : [];
  });
}

/**
 * De paden uit `Edit(…)` in `permissions.ask`.
 * @param {string} text
 * @returns {string[]}
 */
function askEditPaths(text) {
  /** @type {unknown} */
  const settings = JSON.parse(text);
  const permissions =
    typeof settings === 'object' && settings !== null && 'permissions' in settings ? settings.permissions : undefined;
  const ask = typeof permissions === 'object' && permissions !== null && 'ask' in permissions ? permissions.ask : [];
  return (Array.isArray(ask) ? ask : [])
    .map((entry) => (typeof entry === 'string' ? /^Edit\((.+)\)$/.exec(entry)?.[1] : undefined))
    .filter((entry) => entry !== undefined);
}

// Uitzonderingen op check 5 (besluit eigenaar, 2026-10-12). Architect en tester schrijven bewust in een gate: specs en ADR's
// (status `goedgekeurd` bewaakt check-spec-approval), ook die van de template onder `docs/template/` (spec templateregime
// AC-10; de rest van `docs/template/**` blijft dicht), en testpaden (bestaande tests bewaakt het rolhek). Developer en hoofdsessie
// zijn vrijgesteld: voor hen handelt het rolhek gates af met ask/deny (rails/hooks/lib/rolhek.mjs, decideByRole).
/** @type {Record<string, (config: { testpaden: string[] }) => string[]>} */
const SCHRIJFRECHT_VRIJ = {
  architect: () => ['docs/adr/**', 'docs/specs/**', 'docs/template/adr/**', 'docs/template/specs/**'],
  tester: (config) => config.testpaden,
};
const SCHRIJFRECHT_ALLES = new Set(['developer', 'hoofdsessie']);

/**
 * Check 5: een rol mag niet zonder ask/deny in een gate schrijven. Alleen de bestandsnaam-gates uit `testpaden`
 * (beginnend met `**\/`, zoals `**\/*.test.*`) tellen niet: die overlappen met elke map, ook `docs/reviews/**`, en een
 * bestaand testbestand bewaakt het rolhek (existingTest). Map-gates (`test/**`, `e2e/**`, `db/tests/**`) tellen wel: daar
 * schrijft alleen de tester (SCHRIJFRECHT_VRIJ).
 * Op het samengevoegde object (spec app-padtabel): een app-rij telt mee.
 * @param {string} text
 * @param {string | null} app de tekst van het getrackte app-bestand, of null
 * @returns {Violation[]}
 */
function schrijfrechtViolations(text, app) {
  const raw = samen(gatesVan(text), app).ruw;
  const entry = (/** @type {string} */ key) =>
    typeof raw === 'object' && raw !== null ? Object.entries(raw).find(([name]) => name === key)?.[1] : undefined;
  const strings = (/** @type {unknown} */ value) => (Array.isArray(value) ? value.map(String) : []);
  const testpaden = strings(entry('testpaden'));
  const naamGates = testpaden.filter((glob) => glob.startsWith('**/'));
  const gates = (lijstenVan(raw)?.gates ?? []).filter((gate) => !naamGates.includes(gate));
  const rollen = entry('schrijfrecht');
  if (typeof rollen !== 'object' || rollen === null) return [];
  return Object.entries(rollen)
    .filter(([rol]) => !SCHRIJFRECHT_ALLES.has(rol))
    .flatMap(([rol, globs]) => {
      const vrij = SCHRIJFRECHT_VRIJ[rol]?.({ testpaden }) ?? [];
      return strings(globs)
        .filter((glob) => !vrij.includes(glob))
        .flatMap((glob) => gates.filter((gate) => globsOverlap(glob, gate)).map((gate) => ({ rol, glob, gate })));
    })
    .map(({ rol, glob, gate }) => ({
      key: `docs:schrijfrecht:${rol}:${glob}:${gate}`,
      message: `.claude/gates.json: schrijfrecht van ${rol} (${glob}) overlapt met gate ${gate}`,
    }));
}

/**
 * Glob als NFA-stappen (zelfde taal als globMatch in rails/hooks/lib/rolhek.mjs): `*`, `**`, `**\/` en `?`.
 * Een stap leest één teken: een letterlijk teken, 'segment' (geen `/`) of 'alles'.
 * @typedef {{ from: number, to: number, read: string | null }} Step
 * @param {string} glob
 * @returns {{ steps: Step[], end: number }}
 */
function globNfa(glob) {
  /** @type {Step[]} */
  const steps = [];
  let state = 0;
  let extra = glob.length + 1;
  for (let index = 0; index < glob.length; index += 1) {
    const next = state + 1;
    if (glob.startsWith('**/', index)) {
      const middle = extra++;
      steps.push({ from: state, to: next, read: null }, { from: state, to: middle, read: 'alles' });
      steps.push({ from: middle, to: middle, read: 'alles' }, { from: middle, to: next, read: '/' });
      index += 2;
    } else if (glob.startsWith('**', index)) {
      steps.push({ from: state, to: next, read: null }, { from: state, to: state, read: 'alles' });
      index += 1;
    } else if (glob[index] === '*') {
      steps.push({ from: state, to: next, read: null }, { from: state, to: state, read: 'segment' });
    } else steps.push({ from: state, to: next, read: glob[index] === '?' ? 'segment' : (glob[index] ?? '') });
    state = next;
  }
  return { steps, end: state };
}

/**
 * Of twee leesstappen hetzelfde teken kunnen lezen.
 * @param {string} a
 * @param {string} b
 */
function readsMeet(a, b) {
  if (a === 'alles' || b === 'alles') return true;
  if (a === 'segment') return b !== '/';
  if (b === 'segment') return a !== '/';
  return a === b;
}

/**
 * Echte overlap: bestaat er een pad dat beide globs matcht (`docs/**` en `docs/framework.md`: ja)? Zoekt in het product
 * van de twee NFA's een weg van begin naar eind.
 * @param {string} left
 * @param {string} right
 */
export function globsOverlap(left, right) {
  const a = globNfa(left);
  const b = globNfa(right);
  const seen = new Set(['0,0']);
  const queue = [[0, 0]];
  for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
    const [x = 0, y = 0] = item;
    if (x === a.end && y === b.end) return true;
    const moves = [
      ...a.steps.filter((s) => s.from === x && s.read === null).map((s) => [s.to, y]),
      ...b.steps.filter((s) => s.from === y && s.read === null).map((s) => [x, s.to]),
      ...a.steps
        .filter((s) => s.from === x && s.read !== null)
        .flatMap((s) =>
          b.steps
            .filter((t) => t.from === y && t.read !== null && readsMeet(s.read ?? '', t.read))
            .map((t) => [s.to, t.to]),
        ),
    ];
    for (const move of moves) {
      if (!seen.has(move.join(','))) {
        seen.add(move.join(','));
        queue.push(move);
      }
    }
  }
  return false;
}

// Los gedraaid zou dit bestand niets melden en met 0 eindigen, terwijl alleen de ratchet met .kit/baseline.json vergelijkt
// (leerpunt #693). Daarom geen stil groen: verwijs naar de gate.
if (import.meta.main) {
  console.error(
    '✗ check-docs draait alleen via de ratchet (vergelijking met .kit/baseline.json): gebruik `pnpm ratchet`.',
  );
  process.exitCode = 1;
}
