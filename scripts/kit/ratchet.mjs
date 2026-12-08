// Ratchet (framework §4, ADR 0045): existing violations are in .kit/baseline.json. A new violation fails;
// so does a fixed one that is still in the baseline, until `pnpm ratchet:update` removes it. So debt only goes down.
// Letting the baseline grow is a gate change (.kit/ is protected). ESLint has its own ratchet:
// eslint-suppressions.json with `pnpm lint:prune`, in which no pair (file, lint rule) may rise (strict,
// spec onderdrukkingen-ratchet). Two channels next to the baseline (ADR 0065): `meldingen` ("let op",
// stdout and the summary of the CI job, never another exit code) and `strikt` (always red, never goes into the baseline, not even with --update).
// Strict are among others the shrink check, the suppressions ratchet, `ac-toets` (a new or changed AC names
// its test file after `Toets:`) and shadow mode (ADR 0106, scripts/kit/schaduw.mjs): `schaduw-register` (the schema
// of .kit/schaduw.json) and `schaduw-termijn` (end date against the commit date of HEAD, executors). A check in
// shadow has an executor in the map `schaduw` below; it runs once per run and reports its hits in
// `meldingen` as `schaduw: <naam>: <treffer>`. The green line also names the strict modules. Without a comparison base
// (no origin/main) every strict check that compares with main is red, locally and in CI (scripts/kit/basis.mjs, spec gate-basis).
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
 * Executors of checks in shadow (spec schaduwmodus): key = `naam` in .kit/schaduw.json. Empty as long as the registry
 * is empty; an executor returns exactly `{ treffers: string[] }`, anything else is a skip and strictly red.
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

/** Violations that never go into the baseline (leesbudget/AC-6). @type {Record<string, () => Promise<Violation[]>>} */
export const strikt = {
  'check-docs (krimp)': () => docsKrimp(process.cwd()),
  // No suppression in eslint-suppressions.json rises (spec onderdrukkingen-ratchet).
  'eslint-onderdrukkingen': () =>
    Promise.resolve(onderdrukkingenUitGit(process.cwd(), process.env['GITHUB_ACTIONS'] === 'true')),
  // No conflict marker in a tracked text file (lesson #495).
  conflictmarkers: () => Promise.resolve(conflictMarkerViolations(process.cwd())),
  // pgTAP files in the shape of R-TEST-05 (spec proza-checks).
  'pgtap-vorm': () => Promise.resolve(pgTapVormViolations(process.cwd())),
  // A new or changed AC names its test file (spec ac-toets).
  'ac-toets': () => Promise.resolve(acToetsUitGit(process.cwd())),
  // The shadow registry has the shape from the spec and is not extended (spec schaduwmodus).
  'schaduw-register': () => Promise.resolve(registerViolations(process.cwd())),
  // No check in shadow after its end date or without a complete executor (spec schaduwmodus).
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

/** Notices without a violation (leesbudget/AC-2). @type {Record<string, () => Promise<string[]>>} */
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
  // Via Prettier: otherwise format:check rejects the baseline as soon as it holds a long list.
  const options = (await resolveConfig(BASELINE)) ?? {};
  writeFileSync(BASELINE, await format(JSON.stringify(baseline), { ...options, filepath: BASELINE }));
  console.info(`${BASELINE} bijgewerkt. Groeit hij, dan is dit een gate-wijziging (akkoord eigenaar).`);
}

/** Prints the notices on stdout and in the summary of the CI job (meting-stuurt/AC-3); the exit code stays. */
async function meld() {
  /** @type {string[]} */
  const regels = [];
  for (const [name, run] of Object.entries(meldingen))
    for (const melding of await run()) regels.push(`${name}: ${melding}`);
  for (const regel of regels) console.info(regel);
  naarSamenvatting('ratchet: meldingen', regels);
}

/** Strict violations; true when there is one. */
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
