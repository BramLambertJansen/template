// template:release (spec template-release, ADR 0094): joins the changelog fragments in docs/template-changelog.d/ into
// a release section directly under the [Unreleased] block of docs/template-changelog.md, sets TEMPLATE_VERSION to the new
// version and removes the processed fragments. Only in the template (`onderhoud` in .claude/gates.json). The script
// does not commit, push or tag: the main session makes the release PR, the owner tags the squash commit as `template-vx.y.z`.
// Usage: `pnpm template:release <x.y.z> [--datum JJJJ-MM-DD]`. On an error: exit 1 and no file changed. A filled
// `.kit/schaduw.json` refuses the release (spec schaduwmodus, ADR 0106 point 8).
//
// This file is also the one parser of release headings (`releasesUit`) and of fragments (`fragmentFout`, `leesFragment`)
// for check-docs, check:docs-drift and template:status. Importing does nothing; the CLI runs only when the script itself
// is called.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { alternation, canonical, conceptOf, dutchFlags, readWords } from '../../rails/hooks/lib/bilingual.mjs';
import { nederlandseGates, nederlandseSchaduwRegel, onderhoudVan } from '../../rails/hooks/lib/padtabel.mjs';

export const CHANGELOG = 'docs/template-changelog.md';
export const FRAGMENT_MAP = 'docs/template-changelog.d';
export const VERSIE_BESTAND = 'src/core/shared/template-version.ts';
export const UPDATE_KOP = '### When updating';
// The readers accept the update heading, the front-matter key and the kind in Dutch or English from the shared word table
// (spec english-conversion-expand, deel J); the release wrote the Dutch forms until phase 6 (AC-27) and writes the
// English forms since then.
const UPDATE_KOPPEN = new Set(readWords('updateHeading').map((woord) => `### ${woord}`));
/** Whether the line is the heading `### Bij een update`, in Dutch or English. @param {string} regel */
export const isUpdateKop = (regel) => UPDATE_KOPPEN.has(regel);
/** The Dutch and the English form of a pair, Dutch first (D23). @param {string} naam @param {string} prefix */
const beideVormen = (naam, prefix) =>
  conceptOf(naam)
    .pairs.flat()
    .map((woord) => `${prefix}${woord}`);
/**
 * The D23 notice when the lines have the update heading in both languages, otherwise null.
 * @param {readonly string[]} regels
 */
function beideUpdateKoppen(regels) {
  const vormen = beideVormen('updateHeading', '### ').filter((kop) => regels.includes(kop));
  return vormen.length > 1 ? `heading "${vormen.join('" and "')}" both present` : null;
}
/**
 * The D23 notice when the front matter has both the key `soort:` and `kind:`, otherwise null.
 * @param {string} tekst
 */
function beideSleutels(tekst) {
  if (!tekst.startsWith('---\n')) return null;
  const einde = tekst.indexOf('\n---', 3);
  const voorwerk = (einde === -1 ? '' : tekst.slice(4, einde)).split('\n');
  const vormen = beideVormen('fragmentKey', '').filter((sleutel) => voorwerk.some((r) => r.startsWith(sleutel)));
  return vormen.length > 1 ? `key "${vormen.join('" and "')}" both present` : null;
}
const GATES = '.claude/gates.json';
const SCHADUW_REGISTER = '.kit/schaduw.json';
const LEESMIJ = 'README.md';
const FRAGMENT_NAAM = /^[a-z0-9][a-z0-9-]*\.md$/;
const RELEASEKOP = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const VERSIE_REGEL = /(export const TEMPLATE_VERSION = ')([^']*)(')/;
const VOORWERK = new RegExp(`^---\\n${alternation('fragmentKey')}[ \\t]*([^\\n]*)\\n---(?:\\n|$)`);
/** The kinds of a fragment with their subheading in a release, in the fixed order. */
const SOORTEN = new Map([
  ['toegevoegd', '### Added'],
  ['gewijzigd', '### Changed'],
  ['opgelost', '### Fixed'],
  ['verwijderd', '### Removed'],
  ['documentatie', '### Documentation'],
]);
/** The kinds as a fragment writes them in English, in the fixed order (the readers accept both languages). */
const ENGLISH_KINDS = [...SOORTEN.keys()].map(
  (soort) => conceptOf('fragmentKind').pairs.find(([nl]) => nl === soort)?.[1] ?? soort,
);

/** @typedef {{ versie: string, datum: string, notities: string[] }} Release */
/** @typedef {{ soort: string, items: string[], notities: string[] }} Fragment `items` and `notities`: the lines of each list item. */
/** @typedef {{ naam: string, fragment: Fragment }} BenoemdFragment */

/**
 * The list items in a block of lines, each as text without `- `; an indented continuation line belongs to the same item.
 * @param {readonly string[]} regels
 * @returns {string[]}
 */
function lijstitems(regels) {
  /** @type {string[]} */
  const items = [];
  for (const regel of regels) {
    if (regel.startsWith('- ')) items.push(regel.slice(2).trim());
    else if (/^\s+\S/.test(regel) && items.length > 0) items[items.length - 1] += ` ${regel.trim()}`;
  }
  return items;
}

/**
 * The list items under `### Bij een update` in the lines of one release.
 * @param {readonly string[]} sectie
 */
function notitiesVan(sectie) {
  const begin = sectie.findIndex(isUpdateKop);
  if (begin === -1) return [];
  const rest = sectie.slice(begin + 1);
  const einde = rest.findIndex((regel) => regel.startsWith('#'));
  return lijstitems(einde === -1 ? rest : rest.slice(0, einde));
}

/**
 * The releases under `## [Unreleased]` in the order of the list (newest first). Throws when the headings do not have the
 * agreed shape (release-versie/AC-1).
 * @param {string} changelog the text of docs/template-changelog.md
 * @returns {Release[]}
 */
export function releasesUit(changelog) {
  const regels = changelog.split('\n');
  const koppen = regels.flatMap((regel, index) => (regel.startsWith('## ') ? [{ regel, index }] : []));
  if (koppen[0]?.regel !== '## [Unreleased]') throw new Error('the first heading is not "## [Unreleased]"');
  const releases = koppen.slice(1);
  if (releases.length === 0) throw new Error('no release heading under "## [Unreleased]"');
  return releases.map(({ regel, index }, nummer) => {
    const [, versie, datum] = RELEASEKOP.exec(regel) ?? [];
    if (versie === undefined || datum === undefined)
      throw new Error(`release heading without the form "## [x.y.z] - YYYY-MM-DD": ${regel}`);
    const sectie = regels.slice(index + 1, releases[nummer + 1]?.index);
    const beide = beideUpdateKoppen(sectie);
    if (beide !== null) throw new Error(`release ${versie}: ${beide}`);
    return { versie, datum, notities: notitiesVan(sectie) };
  });
}

/**
 * The text per released section: every `## [x.y.z]` heading with its content up to the next `## ` heading, without blank
 * lines at the end; `## [Unreleased]` does not count. Does not throw, unlike `releasesUit`: check-docs rule 19 compares the
 * worktree with the merge-base with it (lesson #837).
 * @param {string} changelog the text of docs/template-changelog.md
 * @returns {Map<string, string>} version → section
 */
export function releaseTeksten(changelog) {
  /** @type {Map<string, string>} */
  const secties = new Map();
  for (const deel of changelog.split(/^(?=## )/m)) {
    const versie = /^## \[(\d+\.\d+\.\d+)\]/.exec(deel)?.[1];
    if (versie !== undefined) secties.set(versie, deel.trimEnd());
  }
  return secties;
}

/**
 * @param {string} versie `x.y.z`
 * @returns {number[]}
 */
function delen(versie) {
  return versie.split('.').map(Number);
}

/**
 * Compares two versions `x.y.z`: negative when `a` is lower than `b`, 0 when equal, positive when `a` is higher.
 * @param {string} a
 * @param {string} b
 */
export function vergelijkVersies(a, b) {
  const links = delen(a);
  const rechts = delen(b);
  const verschil = [0, 1, 2].map((i) => (links[i] ?? 0) - (rechts[i] ?? 0)).find((v) => v !== 0);
  return verschil ?? 0;
}

/**
 * The template itself has `onderhoud.repository` (or `maintenance.repository`) in `.claude/gates.json`; an app does not. Throws when
 * the file cannot be read or is no JSON, when a key is in it under both names (D8), or when `onderhoud` has an invalid
 * shape (the notice of `onderhoudVan`).
 * @param {string} root
 * @returns {boolean}
 */
export function isTemplate(root) {
  /** @type {unknown} */
  let ruw;
  try {
    ruw = JSON.parse(readFileSync(path.join(root, GATES), 'utf8'));
  } catch (error) {
    throw new Error(`${GATES} cannot be read: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  const nederlands = nederlandseGates(ruw);
  const onderhoud =
    typeof nederlands === 'object' && nederlands !== null
      ? Object.entries(nederlands).find(([naam]) => naam === 'onderhoud')?.[1]
      : undefined;
  return onderhoudVan(onderhoud) !== undefined;
}

/**
 * The template: gates.json with `onderhoud`; without gates.json no template (an app or a bare directory), unreadable or invalid
 * throws (`isTemplate`). For channels that report something only in the template.
 * @param {string} root
 */
export function inTemplate(root) {
  return existsSync(path.join(root, GATES)) && isTemplate(root);
}

/**
 * The version in the line `export const TEMPLATE_VERSION = '…'`.
 * @param {string} tekst the text of src/core/shared/template-version.ts
 * @returns {string}
 */
export function versieUit(tekst) {
  const versie = VERSIE_REGEL.exec(tekst)?.[2];
  if (versie === undefined || !SEMVER.test(versie))
    throw new Error(`${VERSIE_BESTAND}: no line "export const TEMPLATE_VERSION = '<x.y.z>'"`);
  return versie;
}

/**
 * The file names of the fragments in docs/template-changelog.d/, in order of name; README.md is no fragment.
 * @param {string} root
 * @returns {string[]}
 */
export function fragmentNamen(root) {
  const map = path.join(root, FRAGMENT_MAP);
  if (!existsSync(map)) return [];
  return readdirSync(map)
    .filter((naam) => naam !== LEESMIJ)
    .toSorted();
}

/**
 * Splits the lines after the front matter into the part before and the part under `### Bij een update`.
 * @param {string} tekst
 * @returns {{ soort: string, voor: string[], onder: string[] | null, updateKop: string }}
 */
function splits(tekst) {
  const voorwerk = VOORWERK.exec(tekst);
  const regels = (voorwerk === null ? tekst : tekst.slice(voorwerk[0].length)).split('\n');
  const kop = regels.findIndex(isUpdateKop);
  const soort = voorwerk?.[1]?.trim() ?? '';
  return {
    soort: canonical('fragmentKind', soort) ?? soort,
    updateKop: regels[kop] ?? UPDATE_KOP,
    voor: kop === -1 ? regels : regels.slice(0, kop),
    onder: kop === -1 ? null : regels.slice(kop + 1),
  };
}

/**
 * The lines of each list item in a block, with the continuation lines as they stand.
 * @param {readonly string[]} regels
 * @returns {string[]}
 */
function itemBlokken(regels) {
  /** @type {string[]} */
  const items = [];
  for (const regel of regels) {
    if (regel.startsWith('- ')) items.push(regel.trimEnd());
    else if (regel.trim() !== '' && items.length > 0) items[items.length - 1] += `\n${regel.trimEnd()}`;
  }
  return items;
}

/**
 * The first line in a block that is no list item, continuation line or empty line.
 * @param {readonly string[]} regels
 */
function losseRegel(regels) {
  let inItem = false;
  for (const regel of regels) {
    if (regel.startsWith('- ')) inItem = true;
    else if (regel.trim() === '') continue;
    else if (!inItem || !/^\s/.test(regel)) return regel.trim();
  }
  return undefined;
}

/**
 * Why a fragment is invalid (spec template-release AC-1), or null when it is valid. One reason per fragment: the first.
 * @param {string} naam the file name inside docs/template-changelog.d/
 * @param {string} tekst
 * @returns {string | null}
 */
export function fragmentFout(naam, tekst) {
  if (!FRAGMENT_NAAM.test(naam))
    return `the name does not match ${FRAGMENT_NAAM.source}: the branch name in lower case, every other character a "-"`;
  const beide = beideSleutels(tekst) ?? beideUpdateKoppen(tekst.split('\n'));
  if (beide !== null) return beide;
  const { soort, voor, onder, updateKop } = splits(tekst);
  if (!SOORTEN.has(soort))
    return `the front matter has no valid kind (${soort === '' ? 'missing' : `"${soort}"`}); choose from ${ENGLISH_KINDS.join(', ')}`;
  const kop = [...voor, ...(onder ?? [])].find((regel) => /^#{1,6}(\s|$)/.test(regel));
  if (kop !== undefined)
    return `the heading "${kop.trim()}" is not allowed; the only allowed heading is "${UPDATE_KOP}", once`;
  const los = losseRegel(voor);
  if (los !== undefined) return `"${los}" is no list item; a fragment consists of list items ("- …")`;
  if (itemBlokken(voor).length === 0) return `no list item ("- …") after the front matter`;
  if (onder === null) return null;
  const losOnder = losseRegel(onder);
  if (losOnder !== undefined || itemBlokken(onder).length === 0)
    return `"${updateKop}" without a list item ("- …") below it`;
  return null;
}

/**
 * A valid fragment parsed; check first with `fragmentFout`.
 * @param {string} tekst
 * @returns {Fragment}
 */
export function leesFragment(tekst) {
  const { soort, voor, onder } = splits(tekst);
  return { soort, items: itemBlokken(voor), notities: itemBlokken(onder ?? []) };
}

/**
 * The release section from the fragments: subheadings in the fixed order, empty ones left out, items in order of file name.
 * @param {{ versie: string, datum: string }} release
 * @param {readonly BenoemdFragment[]} fragmenten in order of file name
 * @returns {string}
 */
export function releaseSectie({ versie, datum }, fragmenten) {
  const blokken = [...SOORTEN].map(([soort, kop]) => ({
    kop,
    items: fragmenten.filter(({ fragment }) => fragment.soort === soort).flatMap(({ fragment }) => fragment.items),
  }));
  blokken.push({ kop: UPDATE_KOP, items: fragmenten.flatMap(({ fragment }) => fragment.notities) });
  const tekst = blokken
    .filter(({ items }) => items.length > 0)
    .map(({ kop, items }) => `${kop}\n\n${items.join('\n')}\n`);
  return [`## [${versie}] - ${datum}\n`, ...tekst].join('\n');
}

/**
 * @param {readonly string[]} argv the arguments after the script name
 * @returns {{ versie: string, datum: string }}
 */
function argumenten(argv) {
  const [versie, optie, waarde, ...rest] = argv;
  if (versie === undefined || !SEMVER.test(versie))
    throw new Error(
      `the version "${versie ?? ''}" is no semver x.y.z; usage: pnpm template:release <x.y.z> [--datum YYYY-MM-DD]`,
    );
  if (optie === undefined) return { versie, datum: vandaag() };
  if (optie !== '--datum' || rest.length > 0)
    throw new Error(`unknown argument "${rest[0] ?? optie}"; the only option is --datum`);
  if (waarde === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(waarde) || Number.isNaN(Date.parse(waarde)))
    throw new Error(`the date "${waarde ?? ''}" does not have the form YYYY-MM-DD`);
  return { versie, datum: waarde };
}

/** Today's date as JJJJ-MM-DD, in the local time zone. */
function vandaag() {
  const nu = new Date();
  const twee = (/** @type {number} */ getal) => String(getal).padStart(2, '0');
  return `${String(nu.getFullYear())}-${twee(nu.getMonth() + 1)}-${twee(nu.getDate())}`;
}

/**
 * The valid fragments in the directory; throws on no fragments or on the first invalid fragment.
 * @param {string} root
 * @returns {BenoemdFragment[]}
 */
function leesFragmenten(root) {
  const namen = fragmentNamen(root);
  if (namen.length === 0) throw new Error(`no fragments in ${FRAGMENT_MAP}/; there is nothing to release`);
  return namen.map((naam) => {
    const tekst = readFileSync(path.join(root, FRAGMENT_MAP, naam), 'utf8');
    const fout = fragmentFout(naam, tekst);
    if (fout !== null) throw new Error(`${FRAGMENT_MAP}/${naam}: ${fout}`);
    return { naam, fragment: leesFragment(tekst) };
  });
}

/**
 * The version rule of OV-1: higher than the current version, and no patch for a release with a "Bij een update" note.
 * @param {string} versie
 * @param {string} huidig
 * @param {readonly BenoemdFragment[]} fragmenten
 */
function toetsVersie(versie, huidig, fragmenten) {
  if (vergelijkVersies(versie, huidig) <= 0)
    throw new Error(`the version ${versie} is not higher than TEMPLATE_VERSION ${huidig}`);
  const metNotitie = fragmenten.filter(({ fragment }) => fragment.notities.length > 0).map(({ naam }) => naam);
  const [major, minor] = delen(versie);
  const [huidigMajor, huidigMinor] = delen(huidig);
  if (metNotitie.length > 0 && major === huidigMajor && minor === huidigMinor)
    throw new Error(
      `${versie} raises only the patch number, but ${metNotitie.join(', ')} has a "When updating" note; raise the minor number (ADR 0094 point 3)`,
    );
}

/**
 * An app gets no check in shadow (spec schaduwmodus, ADR 0106 point 8): throws when `.kit/schaduw.json` holds one or more
 * rows, or when it is no JSON list (B-9). A missing registry or `[]` lets the release through; `pnpm ratchet`
 * (schaduw-register) checks the shape of the rows.
 * @param {string} root
 */
function weigerSchaduw(root) {
  const bestand = path.join(root, SCHADUW_REGISTER);
  if (!existsSync(bestand)) return;
  const geenLijst = `${SCHADUW_REGISTER} is no JSON list; fix the registry before the release (ADR 0106 point 8)`;
  const tekst = readFileSync(bestand, 'utf8');
  /** @type {unknown} */
  let regels;
  try {
    regels = JSON.parse(tekst);
  } catch {
    throw new Error(geenLijst);
  }
  if (!Array.isArray(regels)) throw new Error(geenLijst);
  if (regels.length === 0) return;
  const namen = regels.map((regel, index) => {
    const { regel: nederlands } = nederlandseSchaduwRegel(regel);
    const naam = typeof nederlands === 'object' && nederlands !== null ? Reflect.get(nederlands, 'naam') : undefined;
    return typeof naam === 'string' ? naam : `#${String(index)}`;
  });
  throw new Error(
    `${SCHADUW_REGISTER} holds ${String(regels.length)} check(s) (${namen.join(', ')}); an app gets no check in shadow, take the decision first (ADR 0106 point 8)`,
  );
}

/**
 * Assembles the release and writes only when everything holds: the changelog, TEMPLATE_VERSION and the removal of the fragments.
 * @param {string} root
 * @param {readonly string[]} argv
 * @returns {string} the line for the output
 */
export function brengUit(root, argv) {
  const { versie, datum } = argumenten(dutchFlags('template-release.mjs', argv, ['templateReleaseFlags']));
  if (!isTemplate(root)) throw new Error(`only in the template: ${GATES} has no onderhoud (this is an app)`);
  weigerSchaduw(root);
  const versieTekst = readFileSync(path.join(root, VERSIE_BESTAND), 'utf8');
  const fragmenten = leesFragmenten(root);
  toetsVersie(versie, versieUit(versieTekst), fragmenten);
  const changelog = readFileSync(path.join(root, CHANGELOG), 'utf8');
  releasesUit(changelog);
  const regels = changelog.split('\n');
  const eerste = regels.findIndex((regel) => RELEASEKOP.test(regel));
  const voor = regels.slice(0, eerste).join('\n');
  const nieuw = `${voor}\n${releaseSectie({ versie, datum }, fragmenten)}\n${regels.slice(eerste).join('\n')}`;
  writeFileSync(path.join(root, CHANGELOG), nieuw);
  writeFileSync(path.join(root, VERSIE_BESTAND), versieTekst.replace(VERSIE_REGEL, `$1${versie}$3`));
  for (const { naam } of fragmenten) rmSync(path.join(root, FRAGMENT_MAP, naam));
  return `✓ template:release: ${versie} (${datum}) from ${String(fragmenten.length)} fragment${fragmenten.length === 1 ? '' : 's'}; check the diff, make the release PR and have the owner tag template-v${versie} after the merge`;
}

if (import.meta.main) {
  try {
    console.info(brengUit('.', process.argv.slice(2)));
  } catch (error) {
    console.error(`✗ template:release: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
