// Padtabel (ADR 0079, spec padtabel): hoe zwaar een pad beschermd is, staat op één plek, `paden` in .claude/gates.json, per
// glob `schrijven` (gate, voorReview, altijdVragen; ontbrekend = vrij) en `besluit` (agent, eigenaar, besluit-pr; ontbrekend =
// eigenaar). Per kolom wint de strengste waarde over alle passende globs. Rolhek
// en check-docs lezen de afgeleide lijsten uit `afgeleid()`. Puur: de aanroeper levert de geparste gates.json, eventueel
// aangevuld met het app-bestand via `samengevoegd()` (spec app-padtabel).
// De oude vorm (lijsten zonder `paden`) wordt doorgegeven zoals hij staat, met `OUDE_KRITIEK`; beide vormen tegelijk gooit.

/**
 * @typedef {'vrij' | 'gate' | 'voorReview' | 'altijdVragen'} Schrijven
 * @typedef {'agent' | 'eigenaar' | 'besluit-pr'} Besluit
 * @typedef {{ schrijven: Schrijven, besluit: Besluit }} Niveau
 * @typedef {{ schrijven: Schrijven, besluit: Besluit, bronnen: { schrijven: string[], besluit: string[] } }} PadNiveau
 * @typedef {{ gates: string[], voorReview: string[] | undefined, altijdVragen: string[] | undefined, kritiek: string[] }} Afgeleid
 */

// De `KRITIEK` van scripts/kit/lane.mjs op 30cc352 (ADR 0062 punt 2), bevroren voor de oude vorm (spec padtabel, Werking 4).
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
// De vloer (spec padtabel, Werking 6; spec app-padtabel voor het app-bestand): elk van deze paden heeft in elke repo een eigen
// rij met altijdVragen en besluit-pr.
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
 * Glob-taal van de padtabel en het rolhek: `**\/` nul of meer mappen, `**` alles, `*` binnen één map, `?` één teken.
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

// Engelse namen (spec english-conversion-expand, deel F; ADR 0116). De paren staan hier ingevoegd omdat dit bestand geen
// imports heeft (app:init en check-core laden het in een kopie); ze zijn gelijk aan de concepten gatesKey, pathRowKey,
// writeValue, decisionValue, mergeValue, actorValue, shadowKey, shadowThresholdKey en shadowKind van rails/hooks/lib/bilingual.mjs,
// wat test/rails/expand-config.test.ts toetst. Een lezer zet een Engels woord om naar het Nederlandse vóór hij iets
// vergelijkt (D2); beide namen van één sleutel is een fout die beide noemt (D8). `vrij`/`free` is geen rijwaarde en wordt
// niet omgezet, zodat `free` net als `vrij` een onbekende waarde blijft.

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

/** De melding van D8 (zonder plaats). @param {string} nederlands @param {string} engels */
export const beideNamen = (nederlands, engels) => `key "${nederlands}" and "${engels}" both present`;

/** Het Nederlandse woord van een Engelse waarde uit `paren`; elke andere waarde blijft. @param {Paren} paren @param {unknown} waarde */
const waardeVan = (paren, waarde) => paren.find(([, engels]) => engels === waarde)?.[0] ?? waarde;

/**
 * `object` met elke Engelse sleutel uit `paren` onder zijn Nederlandse naam, op dezelfde plek. Staan beide namen er, dan krijgt
 * `dubbel` de melding en blijft de Nederlandse waarde. Geen object: ongewijzigd.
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
 * Een rij van de padtabel in de Nederlandse vorm: kolommen `schrijven`/`besluit` en hun waarden. Beide namen van een kolom
 * gaat naar `dubbel`.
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
 * `paden` met elke rij in de Nederlandse vorm; beide namen in een rij gooit met bestand en glob.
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
 * De geparste `.claude/gates.json` (of met `bestand` het app-bestand) in de Nederlandse vorm (D2): de sleutels, de rijen van
 * `paden`, de waarde van `merge` en de rol `main-session` in `schrijfrecht`. Gooit bij beide namen van één sleutel, ook in een rij (D8). Idempotent; geen object:
 * ongewijzigd.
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
 * Een rij van `.kit/schaduw.json` in de Nederlandse vorm: de sleutels, die van `drempel` en de waarde van `soort`. `dubbel`
 * is de lijst meldingen bij beide namen van één sleutel (zonder plaats; de lezer noemt de rij).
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
 * Waarom een rij niet leesbaar is (de tekst na `paden.<glob>: `); `rij zonder kolom` bij `{}`, dat wel leesbaar is. Leest de
 * Engelse kolommen en waarden; beide namen van één kolom is een fout die beide noemt (D8).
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

/** `rijFouten` op een rij in de Nederlandse vorm. @param {unknown} rij @returns {string[]} */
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
 * Het niveau van één rij met per kolom of het uit de rij komt (niet uit de standaard); onleesbaar telt als het strengste.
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
 * `paden` uit de geparste gates.json, of null in de oude vorm. Gooit als `paden` geen object is of naast een oude lijst staat.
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
 * Het niveau van een pad volgens `paden`: per kolom de strengste waarde van alle passende rijen, met de globs die haar leveren
 * (`standaard` als de waarde uit de standaard komt). Gooit in de oude vorm.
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
 * `paden` uit het geparste app-bestand (spec app-padtabel); gooit als het bestand geen object is of `paden` mist of geen object
 * is, zodat een lezer dichtvalt in plaats van app-rijen stil te negeren.
 * @param {unknown} app @returns {Record<string, unknown>}
 */
function appPaden(app) {
  if (!isObject(app)) throw new Error(`${APP_BESTAND}: geen object`);
  const paden = veld(nederlandseGates(app, APP_BESTAND), 'paden');
  if (!isObject(paden)) throw new Error(`${APP_BESTAND}: paden is geen object`);
  return paden;
}

/**
 * Een eigen sleutel, ook voor een glob als `__proto__` (een toewijzing zou dan het prototype zetten en de rij laten vallen).
 * @param {Record<string, unknown>} doel @param {string} sleutel @param {unknown} waarde
 */
const zet = (doel, sleutel, waarde) =>
  Object.defineProperty(doel, sleutel, { value: waarde, enumerable: true, writable: true, configurable: true });

/**
 * Een niveau als rij; `schrijven` vrij laat de kolom weg (vrij is geen rijwaarde), `besluit` staat er altijd.
 * @param {Niveau} niveau @returns {Record<string, string>}
 */
const alsRij = ({ schrijven, besluit }) => (schrijven === 'vrij' ? { besluit } : { schrijven, besluit });

/**
 * Een app-rij zoals hij bij het lezen telt: onleesbaar is het strengste, `agent` telt als `eigenaar` (een app maakt niets
 * losser); verder de rij zelf.
 * @param {unknown} rij
 */
function appRij(rij) {
  if (!isObject(rij) || rijFouten(rij).some((fout) => fout !== 'rij zonder kolom')) return { ...STRENGST };
  return veld(rij, 'besluit') === 'agent' ? { ...rij, besluit: 'eigenaar' } : rij;
}

/**
 * De padtabel van de template aangevuld met het app-bestand `.claude/gates.app.json` (spec app-padtabel): `app` is de geparste
 * app-inhoud of null. Templaterijen blijven op hun plek, daarna de app-globs die de template niet heeft; dezelfde glob krijgt
 * per kolom de strengste waarde (onleesbaar aan een van beide kanten: `STRENGST`). Alleen `paden` van het app-bestand telt.
 * Gooit bij een ongeldig app-bestand en bij de oude vorm met een app-bestand.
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
 * De globs uit het app-bestand, voor de herkomst `<glob> (app)` in `feiten.mjs pad`; met `ruw` zonder de globs die de
 * template al heeft (in een groen repo zijn dat er geen).
 * @param {unknown} app @param {unknown} [ruw] @returns {string[]}
 */
export function appGlobs(app, ruw = null) {
  const template = ruw === null ? null : padenVan(ruw);
  return Object.keys(appPaden(app)).filter((glob) => template === null || !Object.keys(template).includes(glob));
}

/**
 * De oude vorm: de lijsten zoals ze staan (`voorReview` en `altijdVragen` mogen ontbreken), `kritiek` = `OUDE_KRITIEK` plus
 * `altijdVragen ?? voorReview ?? gates`. Gooit als `gates` geen lijst is (zoals de lezers nu).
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
 * De afgeleide lijsten (spec padtabel, Werking 2–4). Nieuwe vorm: `gates` = schrijven ≥ gate behalve een sleutel die een
 * bestand in `jsonGates` is, `voorReview` = schrijven ≥ voorReview, `altijdVragen` = schrijven altijdVragen, `kritiek` =
 * besluit-pr ∪ schrijven altijdVragen; een lege lijst is leeg (geen terugval). Oude vorm: zie `oudeVorm`.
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

// De twee repository-sleutels van gates.json (ADR 0045 punt 8, spec template-repo). Hier, zonder imports, zodat app:init en
// check-core ze in een kopie laden; rolhek.mjs exporteert ze ook.

/** `{ "repository": "<owner>/<repo>" }` of ontbrekend; elke andere vorm gooit. @param {unknown} found */
export function onderhoudVan(found) {
  return repositorySleutel(found, 'onderhoud');
}

/**
 * Spec template-repo: de identiteit van de template, ook in een app (`onderhoud` is alleen het kenmerk "dit is de template").
 * Zelfde vorm als `onderhoudVan`. @param {unknown} found
 */
export function templateVan(found) {
  return repositorySleutel(found, 'template');
}

/**
 * `templateVan` op de tekst van een `.claude/gates.json`: de ene parser voor check-core en app:init. Gooit
 * bij ongeldige JSON of een verkeerde vorm; ontbrekend geeft `undefined`. @param {string} tekst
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
