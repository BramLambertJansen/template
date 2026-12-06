// Ratchet (framework §4, ADR 0045): bestaande overtredingen staan in .kit/baseline.json. Een nieuwe overtreding faalt;
// een opgeloste die nog in de baseline staat ook, tot `pnpm ratchet:update` hem weghaalt. Zo daalt schuld alleen.
// De baseline laten groeien is een gate-wijziging (.kit/ is beschermd). ESLint heeft een eigen ratchet:
// eslint-suppressions.json met `pnpm lint:prune`, waarin geen paar (bestand, lintregel) mag stijgen (strikt,
// spec onderdrukkingen-ratchet). Twee kanalen naast de baseline (ADR 0065): `meldingen` ("let op",
// stdout en de samenvatting van de CI-job, nooit een andere exitcode) en `strikt` (altijd rood, komt nooit in de baseline, ook niet met --update).
// Strikt zijn onder meer de krimpcontrole, de onderdrukkingen-ratchet, `ac-toets` (een nieuwe of gewijzigde AC noemt
// zijn testbestand achter `Toets:`) en de schaduwmodus (ADR 0106, scripts/kit/schaduw.mjs): `schaduw-register` (het schema
// van .kit/schaduw.json) en `schaduw-termijn` (einddatum tegen de commitdatum van HEAD, uitvoerders). Een controle in
// schaduw heeft een uitvoerder in de map `schaduw` hieronder; die draait één keer per run en meldt zijn treffers in
// `meldingen` als `schaduw: <naam>: <treffer>`. De groene regel noemt ook de strikte modules. Zonder vergelijkingsbasis
// (geen origin/main) is elke strikte check die met main vergelijkt rood, lokaal en in CI (scripts/kit/basis.mjs, spec gate-basis).
import { readFileSync, writeFileSync } from 'node:fs';
import { format, resolveConfig } from 'prettier';
import { ongetracktMelding } from './ac-dekking.mjs';
import { acToetsUitGit } from './ac-toets.mjs';
import { blameIgnoreViolations } from './blame-ignore-revs.mjs';
import { docsKrimp, docsMeldingen, docsViolations } from './check-docs.mjs';
import { checkLanguage } from './check-language.mjs';
import { pgTapVormViolations } from './check-policies.mjs';
import { conflictMarkerViolations } from './conflictmarkers.mjs';
import { dependencyViolations } from './depcruise.mjs';
import { docRefsViolations } from './doc-refs.mjs';
import { bilingualTableViolations } from './bilingual-table.mjs';
import { glossaryViolations } from './glossary.mjs';
import { oldRidsViolations } from './old-rids.mjs';
import { onderdrukkingMeldingenUitGit, onderdrukkingenUitGit } from './onderdrukkingen.mjs';
import { parserKeywordsViolations } from './parser-keywords.mjs';
import { renameMapViolations } from './rename-map.mjs';
import { naarSamenvatting } from './samenvatting.mjs';
import { registerViolations, termijnMeldingen, termijnViolations, trefferMeldingen } from './schaduw.mjs';

const BASELINE = '.kit/baseline.json';

/** @typedef {{ key: string, message: string }} Violation */

/**
 * Uitvoerders van controles in schaduw (spec schaduwmodus): sleutel = `naam` in .kit/schaduw.json. Leeg zolang het register
 * leeg is; een uitvoerder geeft precies `{ treffers: string[] }`, al het andere is een skip en strikt rood.
 * @type {Record<string, () => Promise<{ treffers: string[] }>>}
 */
export const schaduw = {
  // Dutch text units per directory may not rise against the merge-base (spec english-conversion-tools, deel B).
  'check-language': () => checkLanguage(process.cwd()),
};

/** @type {Record<string, () => Promise<Violation[]>>} */
export const checks = {
  'dependency-cruiser': () => dependencyViolations(process.cwd()),
  'check-docs': () => docsViolations(process.cwd()),
};

/** Overtredingen die nooit in de baseline komen (leesbudget/AC-6). @type {Record<string, () => Promise<Violation[]>>} */
export const strikt = {
  'check-docs (krimp)': () => docsKrimp(process.cwd()),
  // Geen onderdrukking in eslint-suppressions.json stijgt (spec onderdrukkingen-ratchet).
  'eslint-onderdrukkingen': () =>
    Promise.resolve(onderdrukkingenUitGit(process.cwd(), process.env['GITHUB_ACTIONS'] === 'true')),
  // Geen conflictmarker in een getrackt tekstbestand (leerpunt #495).
  conflictmarkers: () => Promise.resolve(conflictMarkerViolations(process.cwd())),
  // pgTAP-bestanden in de vorm van R-TEST-05 (spec proza-checks).
  'pgtap-vorm': () => Promise.resolve(pgTapVormViolations(process.cwd())),
  // Een nieuwe of gewijzigde AC noemt zijn testbestand (spec ac-toets).
  'ac-toets': () => Promise.resolve(acToetsUitGit(process.cwd())),
  // Het schaduwregister heeft de vorm uit de spec en wordt niet verlengd (spec schaduwmodus).
  'schaduw-register': () => Promise.resolve(registerViolations(process.cwd())),
  // Geen controle in schaduw na haar einddatum of zonder volledige uitvoerder (spec schaduwmodus).
  'schaduw-termijn': () => termijnViolations(process.cwd(), schaduw),
  // The rename map of the English conversion has a valid shape (spec english-conversion-tools, deel A).
  'rename-map': () => Promise.resolve(renameMapViolations(process.cwd())),
  // Each SHA in .git-blame-ignore-revs is full, single, commented and on main (spec english-conversion-tools, deel D).
  'blame-ignore-revs': () => Promise.resolve(blameIgnoreViolations(process.cwd())),
  // One translation per Dutch term, a row per rename-map token, no avoid term in an added line (spec
  // english-conversion-tools, deel E).
  glossary: () => Promise.resolve(glossaryViolations(process.cwd())),
  // Every Dutch parser literal of the kit and the hooks is in .kit/parser-keywords.json (spec english-conversion-tools, deel F).
  'parser-keywords': () => Promise.resolve(parserKeywordsViolations(process.cwd())),
  // Every pair of the shared word table has a glossary row and, for a tied kind, a `both` rename-map entry (spec
  // english-conversion-expand, deel A).
  'bilingual-table': () => Promise.resolve(bilingualTableViolations(process.cwd())),
  // No added line cites an old R-id once its prefix is in state both or new-only (spec english-conversion-expand, deel K).
  'old-rids': () => Promise.resolve(oldRidsViolations(process.cwd())),
  // A link fragment or quoted section name that resolved at the merge-base keeps resolving (spec
  // english-conversion-rulebook, deel A).
  'doc-refs': () => Promise.resolve(docRefsViolations(process.cwd())),
};

/** Meldingen zonder overtreding (leesbudget/AC-2). @type {Record<string, () => Promise<string[]>>} */
export const meldingen = {
  'check-docs': () => docsMeldingen(process.cwd()),
  'eslint-onderdrukkingen': () => Promise.resolve(onderdrukkingMeldingenUitGit(process.cwd())),
  ongetrackt: () => Promise.resolve([ongetracktMelding(process.cwd())].filter((m) => m !== null)),
  'schaduw-termijn': () => termijnMeldingen(process.cwd()),
  schaduw: () => trefferMeldingen(process.cwd(), schaduw),
};

/**
 * @param {readonly string[]} baseline
 * @param {readonly Violation[]} current
 */
export function compare(baseline, current) {
  const known = new Set(baseline);
  const found = new Set(current.map((violation) => violation.key));
  return {
    nieuw: current.filter((violation) => !known.has(violation.key)),
    opgelost: baseline.filter((key) => !found.has(key)),
  };
}

/** @returns {Record<string, string[]>} */
function readBaseline() {
  /** @type {unknown} */
  const parsed = JSON.parse(readFileSync(BASELINE, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null) throw new Error(`${BASELINE} is geen object`);
  return Object.fromEntries(
    Object.keys(checks).map((name) => {
      const keys = Object.entries(parsed).find(([key]) => key === name)?.[1] ?? [];
      if (!Array.isArray(keys) || !keys.every((key) => typeof key === 'string'))
        throw new Error(`${BASELINE}: ${name} is geen lijst`);
      return [name, keys];
    }),
  );
}

async function update() {
  /** @type {Record<string, string[]>} */
  const baseline = {};
  for (const [name, run] of Object.entries(checks))
    baseline[name] = (await run()).map((violation) => violation.key).sort();
  // Via Prettier: anders keurt format:check de baseline af zodra hij een lange lijst bevat.
  const options = (await resolveConfig(BASELINE)) ?? {};
  writeFileSync(BASELINE, await format(JSON.stringify(baseline), { ...options, filepath: BASELINE }));
  console.info(`${BASELINE} bijgewerkt. Groeit hij, dan is dit een gate-wijziging (akkoord eigenaar).`);
}

/** Drukt de meldingen af op stdout en in de samenvatting van de CI-job (meting-stuurt/AC-3); de exitcode blijft. */
async function meld() {
  /** @type {string[]} */
  const regels = [];
  for (const [name, run] of Object.entries(meldingen))
    for (const melding of await run()) regels.push(`${name}: ${melding}`);
  for (const regel of regels) console.info(regel);
  naarSamenvatting('ratchet: meldingen', regels);
}

/** Strikte overtredingen; true als er één is. */
async function striktRood() {
  let rood = false;
  for (const [name, run] of Object.entries(strikt))
    for (const violation of await run()) {
      console.error(`✗ ${name}: ${violation.key}\n  ${violation.message}\n  Komt nooit in ${BASELINE}.`);
      rood = true;
    }
  return rood;
}

async function check() {
  const baseline = readBaseline();
  await meld();
  let failed = await striktRood();
  for (const [name, run] of Object.entries(checks)) {
    const { nieuw, opgelost } = compare(baseline[name] ?? [], await run());
    for (const violation of nieuw) console.error(`✗ ${name}: ${violation.key}\n  ${violation.message}`);
    for (const key of opgelost) console.error(`✗ ${name}: opgelost maar nog in ${BASELINE}: ${key}`);
    if (opgelost.length > 0) console.error('  Haal opgeloste overtredingen weg met `pnpm ratchet:update`.');
    failed ||= nieuw.length > 0 || opgelost.length > 0;
  }
  if (failed) process.exitCode = 1;
  else
    console.info(
      `✓ ratchet: geen nieuwe of opgeloste overtredingen (${Object.keys(checks).join(', ')}); strikt: ${Object.keys(strikt).join(', ')}`,
    );
}

if (import.meta.main) await (process.argv.includes('--update') ? update() : check());
