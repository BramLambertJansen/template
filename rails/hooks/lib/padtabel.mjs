// Path table (ADR 0079, spec padtabel): how strongly a path is protected is in one place, `paden` in .claude/gates.json,
// per glob `schrijven` (gate, voorReview, altijdVragen; missing = vrij) and `besluit` (agent, eigenaar, besluit-pr;
// missing = eigenaar). Per column the strictest value over all matching globs wins. The role gate and check-docs read the
// derived lists from `afgeleid()`. Pure: the caller supplies the parsed gates.json, possibly extended with the app file via
// `samengevoegd()` (spec app-padtabel).
// The old form (lists without `paden`) is passed on as it is, with `OUDE_KRITIEK`; both forms at once throws.

/**
 * @typedef {'vrij' | 'gate' | 'voorReview' | 'altijdVragen'} Schrijven
 * @typedef {'agent' | 'eigenaar' | 'besluit-pr'} Besluit
 * @typedef {{ schrijven: Schrijven, besluit: Besluit }} Niveau
 * @typedef {{ schrijven: Schrijven, besluit: Besluit, bronnen: { schrijven: string[], besluit: string[] } }} PadNiveau
 * @typedef {{ gates: string[], voorReview: string[] | undefined, altijdVragen: string[] | undefined, kritiek: string[] }} Afgeleid
 */

// The `KRITIEK` of scripts/kit/lane.mjs at 30cc352 (ADR 0062 point 2), frozen for the old form (spec padtabel, How it works 4).
export const OUDE_KRITIEK = [
  'src/core/api/auth/**',
  'src/core/api/db/**',
  'db/init/**',
  'rails/hooks/**',
  'scripts/kit/check-document-status.mjs',
  'scripts/kit/lane.mjs',
  'scripts/kit/functional-ui-status.mjs',
  'scripts/kit/status-git.mjs',
  'scripts/kit/github-evidence.mjs',
  'scripts/kit/diff-guard.mjs',
  'scripts/kit/pr-verify.mjs',
  'scripts/kit/check-roadmap.mjs',
  'scripts/kit/roadmap-item.mjs',
  'scripts/kit/document-status.mjs',
  'scripts/kit/gates.mjs',
  'scripts/kit/agent-merge.mjs',
  'scripts/kit/pr-merge.mjs',
];

/** @type {readonly Schrijven[]} */
export const SCHRIJVEN = ['vrij', 'gate', 'voorReview', 'altijdVragen'];
/** @type {readonly Besluit[]} */
export const BESLUIT = ['agent', 'eigenaar', 'besluit-pr'];
/** @type {Niveau} */
const STANDAARD = { schrijven: 'vrij', besluit: 'eigenaar' };
/** @type {Niveau} */
export const STRENGST = { schrijven: 'altijdVragen', besluit: 'besluit-pr' };
const OUDE_LIJSTEN = ['gates', 'voorReview', 'altijdVragen'];
// The floor (spec padtabel, How it works 6; spec app-padtabel for the app file): each of these paths has a row of its own with
// altijdVragen and besluit-pr in every repo.
export const VLOER = [
  '.github/**',
  '.claude/hooks/**',
  '.claude/settings.json',
  '.claude/gates.json',
  '.claude/decisions.json',
  'package.json',
  'pnpm-lock.yaml',
  '.claude/gates.app.json',
];
export const APP_BESTAND = '.claude/gates.app.json';
export const OUDE_VORM_ZONDER_PADEN = '.claude/gates.json: oude vorm zonder paden; zet de lijsten om naar paden (ADR 0079)';
export const PADEN_NAAST_OUD = '.claude/gates.json: paden naast de oude lijsten';

/**
 * Glob language of the path table and the role gate: `**\/` zero or more directories, `**` everything, `*` within one
 * directory, `?` one character.
 * @param {string} glob @param {string} rel
 */
export function globMatch(glob, rel) {
  let pattern = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] ?? '';
    if (glob.startsWith('**/', index)) {
      pattern += '(?:.*/)?';
      index += 2;
    } else if (glob.startsWith('**', index)) {
      pattern += '.*';
      index += 1;
    } else if (char === '*') pattern += '[^/]*';
    else if (char === '?') pattern += '[^/]';
    else pattern += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${pattern}$`).test(rel);
}

/** @param {unknown} waarde @returns {waarde is Record<string, unknown>} */
const isObject = (waarde) => typeof waarde === 'object' && waarde !== null && !Array.isArray(waarde);

/** @param {unknown} ruw @param {string} sleutel */
function veld(ruw, sleutel) {
  return isObject(ruw) ? Object.entries(ruw).find(([k]) => k === sleutel)?.[1] : undefined;
}

/** @param {unknown} ruw @param {string} sleutel */
const heeft = (ruw, sleutel) => isObject(ruw) && Object.keys(ruw).includes(sleutel);

/** @param {unknown} waarde @returns {waarde is string[]} */
const tekstLijst = (waarde) => Array.isArray(waarde) && waarde.every((item) => typeof item === 'string');

/** @param {unknown} waarde @returns {waarde is Schrijven} */
const isSchrijven = (waarde) => SCHRIJVEN.some((niveau) => niveau === waarde && niveau !== 'vrij');
/** @param {unknown} waarde @returns {waarde is Besluit} */
const isBesluit = (waarde) => BESLUIT.some((niveau) => niveau === waarde);

/** @param {unknown} waarde */
const weergave = (waarde) => (typeof waarde === 'string' ? waarde : JSON.stringify(waarde));

// English names (spec english-conversion-expand, part F; ADR 0116). The pairs are inlined here because this file has no
// imports (app:init and check-core load it in a copy); they equal the concepts gatesKey, pathRowKey, writeValue,
// decisionValue, mergeValue, actorValue, shadowKey, shadowThresholdKey and shadowKind of rails/hooks/lib/bilingual.mjs,
// which test/rails/expand-config.test.ts checks. A reader turns an English word into the Dutch one before it compares
// anything (D2); both names of one key is an error that names both (D8). `vrij`/`free` is no row value and is not turned
// around, so that `free`, like `vrij`, stays an unknown value.

/** @typedef {readonly (readonly [string, string])[]} Paren */
/** @type {Paren} */
export const SLEUTEL_PAREN = [
  ['paden', 'paths'],
  ['onderhoud', 'maintenance'],
  ['goedkeurders', 'approvers'],
  ['werkmapNegeer', 'worktreeIgnore'],
  ['leerpunt', 'lesson'],
  ['testpaden', 'testPaths'],
  ['gegenereerd', 'generated'],
  ['migraties', 'migrations'],
  ['mcpLezen', 'mcpReadOnly'],
  ['schrijfrecht', 'writeAccess'],
  ['zelfladend', 'selfLoading'],
];
/** @type {Paren} */
const RIJ_SLEUTEL_PAREN = [
  ['schrijven', 'write'],
  ['besluit', 'decision'],
];
/** @type {Paren} */
const SCHRIJVEN_PAREN = [
  ['voorReview', 'beforeReview'],
  ['altijdVragen', 'alwaysAsk'],
];
/** @type {Paren} */
const BESLUIT_PAREN = [
  ['eigenaar', 'owner'],
  ['besluit-pr', 'decision-pr'],
];
/** @type {Paren} */
const MERGE_PAREN = [
  ['eigenaar', 'owner'],
  ['niet-kritiek', 'non-critical'],
];
/** @type {Paren} */
const ACTEUR_PAREN = [['hoofdsessie', 'main-session']];
/** @type {Paren} */
const SCHADUW_SLEUTEL_PAREN = [
  ['naam', 'name'],
  ['soort', 'kind'],
  ['eind', 'end'],
  ['drempel', 'threshold'],
  ['aangepast', 'adjusted'],
];
/** @type {Paren} */
const DREMPEL_PAREN = [
  ['aanpassen', 'adjust'],
  ['verwijderen', 'remove'],
];
/** @type {Paren} */
const SCHADUW_SOORT_PAREN = [['lintregel', 'lint-rule']];

/** The message of D8 (without a place). @param {string} nederlands @param {string} engels */
export const beideNamen = (nederlands, engels) => `key "${nederlands}" and "${engels}" both present`;

/** The Dutch word of an English value from `paren`; every other value stays. @param {Paren} paren @param {unknown} waarde */
const waardeVan = (paren, waarde) => paren.find(([, engels]) => engels === waarde)?.[0] ?? waarde;

/**
 * `object` with every English key from `paren` under its Dutch name, in the same place. If both names are there, `dubbel`
 * gets the message and the Dutch value stays. No object: unchanged.
 * @param {unknown} object @param {Paren} paren @param {(melding: string) => void} dubbel @returns {unknown}
 */
function hernoemd(object, paren, dubbel) {
  if (!isObject(object)) return object;
  /** @type {Record<string, unknown>} */
  const uit = {};
  for (const [sleutel, waarde] of Object.entries(object)) {
    const paar = paren.find(([, engels]) => engels === sleutel);
    if (paar === undefined) {
      if (!Object.keys(uit).includes(sleutel)) zet(uit, sleutel, waarde);
      continue;
    }
    if (heeft(object, paar[0])) dubbel(beideNamen(paar[0], paar[1]));
    else zet(uit, paar[0], waarde);
  }
  return uit;
}

/** @param {string} waar @returns {(melding: string) => never} */
const gooi = (waar) => (melding) => {
  throw new Error(`${waar}: ${melding}`);
};

/**
 * A row of the path table in the Dutch form: columns `schrijven`/`besluit` and their values. Both names of a column go to
 * `dubbel`.
 * @param {unknown} rij @param {(melding: string) => void} dubbel @returns {unknown}
 */
function nederlandseRij(rij, dubbel) {
  const uit = hernoemd(rij, RIJ_SLEUTEL_PAREN, dubbel);
  if (!isObject(uit)) return uit;
  if (heeft(uit, 'schrijven')) zet(uit, 'schrijven', waardeVan(SCHRIJVEN_PAREN, veld(uit, 'schrijven')));
  if (heeft(uit, 'besluit')) zet(uit, 'besluit', waardeVan(BESLUIT_PAREN, veld(uit, 'besluit')));
  return uit;
}

/**
 * `paden` with every row in the Dutch form; both names in a row throws with file and glob.
 * @param {unknown} paden @param {string} bestand @returns {unknown}
 */
function nederlandsePaden(paden, bestand) {
  if (!isObject(paden)) return paden;
  /** @type {Record<string, unknown>} */
  const uit = {};
  for (const [glob, rij] of Object.entries(paden)) zet(uit, glob, nederlandseRij(rij, gooi(`${bestand}: row "${glob}"`)));
  return uit;
}

/**
 * The parsed `.claude/gates.json` (or with `bestand` the app file) in the Dutch form (D2): the keys, the rows of `paden`,
 * the value of `merge` and the role `main-session` in `schrijfrecht`. Throws on both names of one key, also in a row (D8).
 * Idempotent; no object: unchanged.
 * @param {unknown} ruw @param {string} [bestand] @returns {unknown}
 */
export function nederlandseGates(ruw, bestand = '.claude/gates.json') {
  const uit = hernoemd(ruw, SLEUTEL_PAREN, gooi(bestand));
  if (!isObject(uit)) return uit;
  if (heeft(uit, 'paden')) zet(uit, 'paden', nederlandsePaden(veld(uit, 'paden'), bestand));
  if (heeft(uit, 'merge')) zet(uit, 'merge', waardeVan(MERGE_PAREN, veld(uit, 'merge')));
  if (heeft(uit, 'schrijfrecht'))
    zet(uit, 'schrijfrecht', hernoemd(veld(uit, 'schrijfrecht'), ACTEUR_PAREN, gooi(`${bestand}: schrijfrecht`)));
  return uit;
}

/**
 * A row of `.kit/schaduw.json` in the Dutch form: the keys, those of `drempel` and the value of `soort`. `dubbel` is the
 * list of messages for both names of one key (without a place; the reader names the row).
 * @param {unknown} regel @returns {{ regel: unknown, dubbel: string[] }}
 */
export function nederlandseSchaduwRegel(regel) {
  /** @type {string[]} */
  const dubbel = [];
  /** @param {string} melding */
  const meld = (melding) => {
    dubbel.push(melding);
  };
  const uit = hernoemd(regel, SCHADUW_SLEUTEL_PAREN, meld);
  if (!isObject(uit)) return { regel: uit, dubbel };
  if (heeft(uit, 'drempel')) zet(uit, 'drempel', hernoemd(veld(uit, 'drempel'), DREMPEL_PAREN, meld));
  if (heeft(uit, 'soort')) zet(uit, 'soort', waardeVan(SCHADUW_SOORT_PAREN, veld(uit, 'soort')));
  return { regel: uit, dubbel };
}

/**
 * Why a row is not readable (the text after `paden.<glob>: `); `rij zonder kolom` for `{}`, which is readable. Reads the
 * English columns and values; both names of one column is an error that names both (D8).
 * @param {unknown} rij @returns {string[]}
 */
export function rijFouten(rij) {
  if (!isObject(rij)) return [`onbekende waarde ${weergave(rij)}`];
  /** @type {string[]} */
  const dubbel = [];
  const nederlands = nederlandseRij(rij, (melding) => {
    dubbel.push(melding);
  });
  return [...dubbel, ...rijFoutenNederlands(nederlands)];
}

/** `rijFouten` on a row in the Dutch form. @param {unknown} rij @returns {string[]} */
function rijFoutenNederlands(rij) {
  if (!isObject(rij)) return [`onbekende waarde ${weergave(rij)}`];
  const fouten = Object.entries(rij).flatMap(([sleutel, waarde]) => {
    if (sleutel === 'schrijven') return isSchrijven(waarde) ? [] : [`onbekende waarde ${weergave(waarde)}`];
    if (sleutel === 'besluit') return isBesluit(waarde) ? [] : [`onbekende waarde ${weergave(waarde)}`];
    return [`onbekende sleutel ${sleutel}`];
  });
  return Object.keys(rij).length === 0 ? ['rij zonder kolom'] : fouten;
}

/**
 * The level of one row with per column whether it comes from the row (not from the default); unreadable counts as the
 * strictest.
 * @param {unknown} rij @returns {Niveau & { eigen: { schrijven: boolean, besluit: boolean } }}
 */
export function rijNiveau(rij) {
  const leesbaar = isObject(rij) && rijFouten(rij).every((fout) => fout === 'rij zonder kolom');
  if (!leesbaar) return { ...STRENGST, eigen: { schrijven: true, besluit: true } };
  const nederlands = nederlandseRij(rij, () => undefined);
  const schrijven = veld(nederlands, 'schrijven');
  const besluit = veld(nederlands, 'besluit');
  return {
    schrijven: isSchrijven(schrijven) ? schrijven : STANDAARD.schrijven,
    besluit: isBesluit(besluit) ? besluit : STANDAARD.besluit,
    eigen: { schrijven: isSchrijven(schrijven), besluit: isBesluit(besluit) },
  };
}

/**
 * `paden` from the parsed gates.json, or null in the old form. Throws if `paden` is no object or stands next to an old list.
 * @param {unknown} ruw @returns {Record<string, unknown> | null}
 */
export function padenVan(ruw) {
  const nederlands = nederlandseGates(ruw);
  if (!heeft(nederlands, 'paden')) return null;
  const paden = veld(nederlands, 'paden');
  if (!isObject(paden)) throw new Error('.claude/gates.json: paden is geen object');
  const blok = veld(nederlands, 'agentMerge');
  if (OUDE_LIJSTEN.some((sleutel) => heeft(nederlands, sleutel)) || heeft(blok, 'toegestaan') || heeft(blok, 'kritiek'))
    throw new Error(PADEN_NAAST_OUD);
  return paden;
}

/** @param {readonly string[]} lijst @param {string} waarde */
const rang = (lijst, waarde) => lijst.indexOf(waarde);

/**
 * The level of a path according to `paden`: per column the strictest value of all matching rows, with the globs that supply
 * it (`standaard` if the value comes from the default). Throws in the old form.
 * @param {string} pad @param {unknown} ruw @returns {PadNiveau}
 */
export function padNiveau(pad, ruw) {
  const paden = padenVan(ruw);
  if (paden === null) throw new Error(OUDE_VORM_ZONDER_PADEN);
  const passend = Object.entries(paden)
    .filter(([glob]) => globMatch(glob, pad))
    .map(([glob, rij]) => ({ glob, ...rijNiveau(rij) }));
  const schrijven = SCHRIJVEN[Math.max(0, ...passend.map((rij) => rang(SCHRIJVEN, rij.schrijven)))] ?? 'vrij';
  const besluit = passend.length === 0 ? 'eigenaar' : (BESLUIT[Math.max(...passend.map((rij) => rang(BESLUIT, rij.besluit)))] ?? 'eigenaar');
  /** @param {'schrijven' | 'besluit'} kolom @param {string} waarde */
  const bronnen = (kolom, waarde) => {
    const globs = passend.filter((rij) => rij[kolom] === waarde && rij.eigen[kolom]).map((rij) => rij.glob);
    return globs.length === 0 ? ['standaard'] : globs;
  };
  return { schrijven, besluit, bronnen: { schrijven: bronnen('schrijven', schrijven), besluit: bronnen('besluit', besluit) } };
}

/**
 * `paden` from the parsed app file (spec app-padtabel); throws if the file is no object or `paden` is missing or no
 * object, so that a reader fails closed instead of silently ignoring app rows.
 * @param {unknown} app @returns {Record<string, unknown>}
 */
function appPaden(app) {
  if (!isObject(app)) throw new Error(`${APP_BESTAND}: geen object`);
  const paden = veld(nederlandseGates(app, APP_BESTAND), 'paden');
  if (!isObject(paden)) throw new Error(`${APP_BESTAND}: paden is geen object`);
  return paden;
}

/**
 * An own key, also for a glob like `__proto__` (an assignment would then set the prototype and drop the row).
 * @param {Record<string, unknown>} doel @param {string} sleutel @param {unknown} waarde
 */
const zet = (doel, sleutel, waarde) =>
  Object.defineProperty(doel, sleutel, { value: waarde, enumerable: true, writable: true, configurable: true });

/**
 * A level as a row; `schrijven` vrij leaves the column out (vrij is no row value), `besluit` is always there.
 * @param {Niveau} niveau @returns {Record<string, string>}
 */
const alsRij = ({ schrijven, besluit }) => (schrijven === 'vrij' ? { besluit } : { schrijven, besluit });

/**
 * An app row as it counts on reading: unreadable is the strictest, `agent` counts as `eigenaar` (an app loosens nothing);
 * otherwise the row itself.
 * @param {unknown} rij
 */
function appRij(rij) {
  if (!isObject(rij) || rijFouten(rij).some((fout) => fout !== 'rij zonder kolom')) return { ...STRENGST };
  return veld(rij, 'besluit') === 'agent' ? { ...rij, besluit: 'eigenaar' } : rij;
}

/**
 * The path table of the template extended with the app file `.claude/gates.app.json` (spec app-padtabel): `app` is the
 * parsed app content or null. Template rows stay in their place, then the app globs the template does not have; the same
 * glob gets the strictest value per column (unreadable on either side: `STRENGST`). Only `paden` of the app file counts.
 * Throws on an invalid app file and on the old form with an app file.
 * @param {unknown} ruw @param {unknown} app @returns {unknown}
 */
export function samengevoegd(ruw, app) {
  if (app === null) return ruw;
  const extra = appPaden(app);
  const paden = padenVan(ruw);
  if (paden === null) throw new Error(`${OUDE_VORM_ZONDER_PADEN}; ${APP_BESTAND} vraagt paden`);
  /** @type {Record<string, unknown>} */
  const samen = { ...paden };
  for (const [glob, rij] of Object.entries(extra)) {
    const eigen = appRij(rij);
    if (!Object.keys(paden).includes(glob)) {
      zet(samen, glob, eigen);
      continue;
    }
    const template = rijNiveau(veld(paden, glob));
    const toegevoegd = rijNiveau(eigen);
    zet(samen, glob, alsRij({
      schrijven: SCHRIJVEN[Math.max(rang(SCHRIJVEN, template.schrijven), rang(SCHRIJVEN, toegevoegd.schrijven))] ?? 'altijdVragen',
      besluit: BESLUIT[Math.max(rang(BESLUIT, template.besluit), rang(BESLUIT, toegevoegd.besluit))] ?? 'besluit-pr',
    }));
  }
  const nederlands = nederlandseGates(ruw);
  return { ...(isObject(nederlands) ? nederlands : {}), paden: samen };
}

/**
 * The globs from the app file, for the origin `<glob> (app)` in `feiten.mjs pad`; with `ruw` without the globs the template
 * already has (in a green repo there are none).
 * @param {unknown} app @param {unknown} [ruw] @returns {string[]}
 */
export function appGlobs(app, ruw = null) {
  const template = ruw === null ? null : padenVan(ruw);
  return Object.keys(appPaden(app)).filter((glob) => template === null || !Object.keys(template).includes(glob));
}

/**
 * The old form: the lists as they are (`voorReview` and `altijdVragen` may be missing), `kritiek` = `OUDE_KRITIEK` plus
 * `altijdVragen ?? voorReview ?? gates`. Throws if `gates` is no list (as the readers do now).
 * @param {unknown} ruw @returns {Afgeleid}
 */
function oudeVorm(ruw) {
  const gates = veld(ruw, 'gates');
  if (!tekstLijst(gates)) throw new Error('.claude/gates.json: gates is geen lijst');
  /** @param {string} sleutel */
  const optioneel = (sleutel) => {
    const waarde = veld(ruw, sleutel);
    if (waarde === undefined) return undefined;
    if (!tekstLijst(waarde)) throw new Error(`.claude/gates.json: ${sleutel} is geen lijst`);
    return waarde;
  };
  const voorReview = optioneel('voorReview');
  const altijdVragen = optioneel('altijdVragen');
  const kritiek = [...OUDE_KRITIEK, ...(altijdVragen ?? voorReview ?? gates)];
  return { gates, voorReview, altijdVragen, kritiek };
}

/**
 * The derived lists (spec padtabel, How it works 2–4). New form: `gates` = schrijven ≥ gate except a key that is a file in
 * `jsonGates`, `voorReview` = schrijven ≥ voorReview, `altijdVragen` = schrijven altijdVragen, `kritiek` = besluit-pr ∪
 * schrijven altijdVragen; an empty list is empty (no fallback). Old form: see `oudeVorm`.
 * @param {unknown} ruw @returns {Afgeleid}
 */
export function afgeleid(ruw) {
  const paden = padenVan(ruw);
  if (paden === null) return oudeVorm(ruw);
  const json = veld(ruw, 'jsonGates');
  const jsonBestanden = isObject(json) ? Object.keys(json) : [];
  const rijen = Object.entries(paden).map(([glob, rij]) => ({ glob, ...rijNiveau(rij) }));
  /** @param {(rij: Niveau) => boolean} toets */
  const globs = (toets) => rijen.filter((rij) => toets(rij)).map((rij) => rij.glob);
  return {
    gates: globs((rij) => rang(SCHRIJVEN, rij.schrijven) >= 1).filter((glob) => !jsonBestanden.includes(glob)),
    voorReview: globs((rij) => rang(SCHRIJVEN, rij.schrijven) >= 2),
    altijdVragen: globs((rij) => rij.schrijven === 'altijdVragen'),
    kritiek: globs((rij) => rij.besluit === 'besluit-pr' || rij.schrijven === 'altijdVragen'),
  };
}

// The two repository keys of gates.json (ADR 0045 point 8, spec template-repo). Here, without imports, so that app:init and
// check-core load them in a copy; rolhek.mjs exports them too.

/** `{ "repository": "<owner>/<repo>" }` or missing; every other form throws. @param {unknown} found */
export function onderhoudVan(found) {
  return repositorySleutel(found, 'onderhoud');
}

/**
 * Spec template-repo: the identity of the template, also in an app (`onderhoud` is only the mark "this is the template").
 * Same form as `onderhoudVan`. @param {unknown} found
 */
export function templateVan(found) {
  return repositorySleutel(found, 'template');
}

/**
 * `templateVan` on the text of a `.claude/gates.json`: the one parser for check-core and app:init. Throws on invalid JSON
 * or a wrong form; missing gives `undefined`. @param {string} tekst
 */
export function templateUitGates(tekst) {
  /** @type {unknown} */
  const ruw = JSON.parse(tekst);
  const found = typeof ruw === 'object' && ruw !== null ? Object.entries(ruw).find(([naam]) => naam === 'template')?.[1] : undefined;
  return templateVan(found);
}

/** @param {unknown} found @param {string} naam */
function repositorySleutel(found, naam) {
  if (found === undefined) return undefined;
  const entries = typeof found === 'object' && found !== null && !Array.isArray(found) ? Object.entries(found) : [];
  const repository = entries.length === 1 && entries[0]?.[0] === 'repository' ? entries[0][1] : undefined;
  if (typeof repository !== 'string' || !/^[\w-]+\/[\w.-]+$/.test(repository))
    throw new Error(`.claude/gates.json: ${naam} is geen { "repository": "<owner>/<repo>" }`);
  return { repository };
}
