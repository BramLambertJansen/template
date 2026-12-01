// Bevinding arch10-map-outdated (review 2026-12-01): R-ARCH-10 in `docs/framework.md` noemt per laag onder `src/` de
// mappen en modules op het eerste niveau, en R-ARCH-08 vraagt voor een nieuwe laag een regel. Deze check legt de lijst
// tegen de getrackte bestanden, in twee richtingen: wat op schijf staat en niet in de lijst, en wat in de lijst staat en
// niet op schijf. Getoetst: elke map op het eerste niveau van de lagen hieronder, en bij `modules` ook elk `.ts`-bestand
// direct in de laag dat geen test is (naam zonder extensie). Alleen in de template (`onderhoud.repository` in
// `.claude/gates.json`): in een app is het regelboek dicht en legt een app-ADR een eigen map vast (R-ARCH-07).
// Sleutel `docs:mapindeling:<laag>:<naam>`. Aangeroepen vanuit `docsViolations` (check-docs.mjs).

/** @typedef {{ key: string, message: string }} Violation */

const REGELBOEK = 'docs/framework.md';
const DEFINITIE = '- **R-ARCH-10**';

/** De lagen die de check toetst; `modules`: ook losse `.ts`-bestanden direct in de laag. */
export const LAGEN = [
  { laag: 'src/core/api', modules: true },
  { laag: 'src/core/web', modules: false },
  { laag: 'src/core/shared', modules: true },
  { laag: 'src/web', modules: false },
  { laag: 'src/api', modules: true },
  { laag: 'src/shared', modules: true },
];

const TEST = /\.test(?:-d)?\.tsx?$/;

/**
 * De namen per laag uit de regel R-ARCH-10: na `` `<laag>/` `` een kommalijst tot de volgende `;`; een toelichting tussen
 * haakjes achter een naam valt weg. Geen definitie gevonden: null.
 * @param {string} tekst @returns {Map<string, Set<string>> | null}
 */
export function lijstUitRegelboek(tekst) {
  const regel = tekst.split('\n').find((r) => r.startsWith(DEFINITIE));
  if (regel === undefined) return null;
  /** @type {Map<string, Set<string>>} */
  const lijst = new Map();
  for (const { laag } of LAGEN) {
    const begin = regel.indexOf(`\`${laag}/\``);
    if (begin < 0) continue;
    const rest = regel.slice(begin + laag.length + 3);
    const deel = rest.split(';')[0] ?? '';
    const namen = deel
      .replace(/\([^)]*\)/g, '')
      .split(',')
      .map((naam) => naam.trim())
      .filter(Boolean);
    lijst.set(laag, new Set(namen));
  }
  return lijst;
}

/**
 * De namen op het eerste niveau van een laag in de getrackte bestanden.
 * @param {readonly string[]} files @param {{ laag: string, modules: boolean }} laag @returns {Set<string>}
 */
export function namenOpSchijf(files, { laag, modules }) {
  /** @type {Set<string>} */
  const namen = new Set();
  for (const file of files) {
    if (!file.startsWith(`${laag}/`)) continue;
    const rest = file.slice(laag.length + 1);
    const slash = rest.indexOf('/');
    if (slash > 0) namen.add(rest.slice(0, slash));
    else if (modules && rest.endsWith('.ts') && !TEST.test(rest)) namen.add(rest.slice(0, -'.ts'.length));
  }
  return namen;
}

/**
 * @param {readonly string[]} files @param {(file: string) => string} read @param {boolean} inTemplate
 * @returns {Violation[]}
 */
export function mapindelingViolations(files, read, inTemplate) {
  if (!inTemplate || !files.includes(REGELBOEK)) return [];
  const lijst = lijstUitRegelboek(read(REGELBOEK));
  if (lijst === null) {
    return [
      {
        key: 'docs:mapindeling:regel',
        message: `${REGELBOEK}: R-ARCH-10 ontbreekt; de mapindeling is niet te toetsen`,
      },
    ];
  }
  /** @type {Violation[]} */
  const fouten = [];
  for (const laag of LAGEN) {
    const genoemd = lijst.get(laag.laag);
    if (genoemd === undefined) {
      fouten.push({
        key: `docs:mapindeling:${laag.laag}`,
        message: `${REGELBOEK}: R-ARCH-10 noemt \`${laag.laag}/\` niet als eigen laag met een lijst`,
      });
      continue;
    }
    const opSchijf = namenOpSchijf(files, laag);
    for (const naam of [...opSchijf].sort()) {
      if (!genoemd.has(naam))
        fouten.push({
          key: `docs:mapindeling:${laag.laag}:${naam}`,
          message: `${laag.laag}/${naam} staat niet in R-ARCH-10 (${REGELBOEK}); noem het daar of verplaats het (R-ARCH-08)`,
        });
    }
    for (const naam of [...genoemd].sort()) {
      if (!opSchijf.has(naam))
        fouten.push({
          key: `docs:mapindeling:${laag.laag}:${naam}`,
          message: `R-ARCH-10 (${REGELBOEK}) noemt ${laag.laag}/${naam}, maar dat bestaat niet; haal het uit de lijst`,
        });
    }
  }
  return fouten;
}
