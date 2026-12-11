// Shadow mode with a time limit (spec schaduwmodus, ADR 0106): a new check may only log for at most 14 days. It
// is then in `.kit/schaduw.json`. Two strict channels of `pnpm ratchet`: `schaduw-register` (the schema and the
// comparison with `git merge-base origin/main HEAD`) and `schaduw-termijn` (the commit date of HEAD against `eind`, and
// the executors from the map `schaduw` of the ratchet). Plus two notice channels: `schaduw-termijn` ("loopt af") and
// `schaduw` (the hits). In an app (`.claude/gates.json` without `onderhoud`) everything does nothing and the executors
// do not run; an unreadable or invalid gates.json makes the check throw (`isTemplate`). A repo without gates.json has
// no `onderhoud` and counts as an app, as in check-docs (`files.includes('.claude/gates.json')`).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { nederlandseSchaduwRegel } from '../../rails/hooks/lib/padtabel.mjs';
import { vergelijkingsbasis } from './basis.mjs';
import { readRenameMap } from './rename-map.mjs';
import { inTemplate } from './template-release.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {Record<string, unknown>} Regel */
/** @typedef {Record<string, () => Promise<unknown>>} Uitvoerders */
/** @typedef {{ treffers: string[] } | null} Uitkomst null: did not run completely */

export const REGISTER = '.kit/schaduw.json';
const SPEC_MAP = 'docs/template/specs/';
const NAAM = /^[a-z][a-z0-9-]{0,63}$/;
const RID = /^R-[A-Z]+-\d{2}$/;
const DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAG = 24 * 60 * 60 * 1000;
const MAX_DAGEN = 14;
const WAARSCHUW_DAGEN = 3;
const SOORTEN = new Set(['hook', 'check', 'lintregel']);
const VELDEN = ['naam', 'soort', 'spec', 'rids', 'start', 'eind', 'drempel', 'aangepast'];
const DREMPELS = ['hard', 'aanpassen', 'verwijderen'];
const REGISTER_CHECK = 'schaduw-register';

/**
 * What may never be in shadow (ADR 0106 point 2): every id with one of the prefixes, plus the single ids. In doubt an
 * id belongs to it.
 */
export const ALTIJD_HARD = Object.freeze({
  voorvoegsels: Object.freeze(['R-AUTH-', 'R-ROL-']),
  ids: Object.freeze([
    'R-WORK-09',
    'R-CODE-03',
    'R-TEST-02',
    'R-TEST-03',
    'R-TEST-04',
    'R-DB-01',
    'R-DB-05',
    'R-DB-09',
    'R-CODE-08',
    'R-SEC-01',
    'R-SEC-02',
    'R-SEC-03',
    'R-SEC-04',
    'R-SEC-05',
    'R-SEC-06',
    'R-SEC-08',
    'R-LAYER-08',
    'R-CI-01',
    'R-CI-07',
    'R-REPO-02',
    'R-PRIN-04',
  ]),
});

/**
 * The id is never allowed in shadow. `aliases` holds R-id prefix pairs in either direction (`ROLE` → `ROL` or
 * `ROL` → `ROLE`), so `R-ROLE-08` is as hard as `R-ROL-08` and stays so once `lijst` is written with the new
 * prefixes (spec english-conversion-expand/AC-7, AC-38).
 * @param {string} rid @param {ReadonlyMap<string, string>} [aliases]
 * @param {{ voorvoegsels: readonly string[], ids: readonly string[] }} [lijst]
 */
export function altijdHard(rid, aliases = new Map(), lijst = ALTIJD_HARD) {
  const hard = (/** @type {string} */ id) =>
    lijst.ids.includes(id) || lijst.voorvoegsels.some((voorvoegsel) => id.startsWith(voorvoegsel));
  if (hard(rid)) return true;
  const match = /^R-([A-Z]+)-(.*)$/.exec(rid);
  if (match === null) return false;
  const [, prefix = '', rest = ''] = match;
  const others = [...aliases].flatMap(([from, to]) => (from === prefix ? [to] : to === prefix ? [from] : []));
  return others.some((other) => hard(`R-${other}-${rest}`));
}

/**
 * English → Dutch R-id prefix of every `rid-prefix` entry of the rename map, whatever its state (AC-7, AC-38);
 * `altijdHard` reads each pair in both directions. An unreadable map gives no aliases; the strict channel
 * `rename-map` is then red on its own.
 * @param {string} root @returns {Map<string, string>}
 */
function prefixAliases(root) {
  const map = readRenameMap(root);
  if ('error' in map) return new Map();
  return new Map(map.entries.filter((entry) => entry.kind === 'rid-prefix').map((entry) => [entry.new, entry.old]));
}

/** @param {unknown} value @returns {value is Regel} */
function isRegel(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Days since 1970 in UTC for `JJJJ-MM-DD`, or null when it is no valid date. @param {unknown} value */
function dagnummer(value) {
  const match = typeof value === 'string' ? DATUM.exec(value) : null;
  if (match === null) return null;
  const [jaar, maand, dag] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(jaar, maand - 1, dag);
  const terug = new Date(ms);
  return terug.getUTCFullYear() === jaar && terug.getUTCMonth() === maand - 1 && terug.getUTCDate() === dag
    ? ms / DAG
    : null;
}

/** @param {unknown} value */
function geldigeDrempel(value) {
  if (!isRegel(value)) return false;
  const sleutels = Object.keys(value);
  return (
    sleutels.length === DREMPELS.length &&
    DREMPELS.every((naam) => typeof value[naam] === 'string' && value[naam] !== '')
  );
}

/** @type {Record<string, (value: unknown) => boolean>} */
const VORM = {
  naam: (value) => typeof value === 'string' && NAAM.test(value),
  soort: (value) => typeof value === 'string' && SOORTEN.has(value),
  spec: (value) => typeof value === 'string' && value !== '',
  rids: (value) =>
    Array.isArray(value) && value.length > 0 && value.every((rid) => typeof rid === 'string' && RID.test(rid)),
  start: (value) => dagnummer(value) !== null,
  eind: (value) => dagnummer(value) !== null,
  drempel: geldigeDrempel,
  aangepast: (value) => value === 0 || value === 1,
};

/** @param {string} root @param {readonly string[]} args @returns {string | null} */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** @param {string} tekst @returns {unknown[] | null} */
function lijstUit(tekst) {
  try {
    /** @type {unknown} */
    const waarde = JSON.parse(tekst);
    return Array.isArray(waarde) ? waarde : null;
  } catch {
    return null;
  }
}

/** A row in the Dutch form (spec english-conversion-expand, deel F); the notice on both names is left to the schema. @param {unknown} regel */
const nederlands = (regel) => nederlandseSchaduwRegel(regel).regel;

/** The registry in the worktree: the list, or `ontbreekt` / `geen-lijst`. English keys stay as they are here. @param {string} root */
function leesRegister(root) {
  const bestand = path.join(root, REGISTER);
  if (!existsSync(bestand)) return { fout: 'ontbreekt', regels: [] };
  const regels = lijstUit(readFileSync(bestand, 'utf8'));
  return regels === null ? { fout: 'geen-lijst', regels: [] } : { fout: null, regels };
}

/** @param {string} naam @param {string} reden @param {string} message @returns {Violation} */
function fout(naam, reden, message) {
  return { key: `${naam}:${reden}`, message: `${naam}: ${message}` };
}

/** Fields that are missing, lack the shape or are unknown. @param {Regel} regel @param {string} naam */
function veldFouten(regel, naam) {
  const vorm = VELDEN.filter((veld) => !(VORM[veld]?.(regel[veld]) ?? false)).map((veld) =>
    fout(naam, `veld ${veld}`, `field ${veld} is missing or lacks the shape from the spec schaduwmodus`),
  );
  const onbekend = Object.keys(regel)
    .filter((veld) => !VELDEN.includes(veld))
    .map((veld) => fout(naam, `onbekend veld ${veld}`, `unknown field ${veld}`));
  return [...vorm, ...onbekend];
}

/** The term of 14 days (ADR 0106 point 3). @param {Regel} regel @param {string} naam @returns {Violation[]} */
function termijnFouten(regel, naam) {
  const [start, eind] = [dagnummer(regel['start']), dagnummer(regel['eind'])];
  if (start === null || eind === null) return [];
  const tekst = `end date ${String(regel['eind'])}`;
  if (eind < start) return [fout(naam, 'eind voor start', `${tekst} lies before the start ${String(regel['start'])}`)];
  if (eind - start > MAX_DAGEN)
    return [
      fout(
        naam,
        'termijn',
        `${tekst} lies more than 14 days after the start ${String(regel['start'])} (ADR 0106 point 3)`,
      ),
    ];
  return [];
}

/**
 * An existing `.md` file under the spec directory, already normalized so that `..` does not bypass the directory check (B-8).
 * @param {string} root @param {string} spec
 */
function geldigeSpec(root, spec) {
  if (path.posix.normalize(spec) !== spec || !spec.startsWith(SPEC_MAP) || !spec.endsWith('.md')) return false;
  const bestand = path.join(root, spec);
  return existsSync(bestand) && statSync(bestand).isFile();
}

/** @param {string} root @param {Regel} regel @param {string} naam @returns {Violation[]} */
function inhoudFouten(root, regel, naam) {
  const spec = regel['spec'];
  const specFout =
    typeof spec === 'string' && spec !== '' && !geldigeSpec(root, spec)
      ? [fout(naam, 'spec', `spec ${spec} does not exist`)]
      : [];
  const rids = Array.isArray(regel['rids']) ? regel['rids'] : [];
  const aliases = prefixAliases(root);
  const hard = rids
    .filter((rid) => typeof rid === 'string' && altijdHard(rid, aliases))
    .map((rid) =>
      fout(
        naam,
        `altijd hard ${String(rid)}`,
        `${String(rid)} must always be hard at once (ADR 0106 point 2); this check cannot be in shadow`,
      ),
    );
  return [...specFout, ...termijnFouten(regel, naam), ...hard];
}

/** @param {unknown} regel @param {number} index */
function naamVan(regel, index) {
  const naam = isRegel(regel) ? regel['naam'] : undefined;
  return typeof naam === 'string' && NAAM.test(naam) ? naam : `#${String(index)}`;
}

/** Schema errors per row; `geldig` are the rows without an error. @param {string} root @param {readonly unknown[]} regels */
function schemaFouten(root, regels) {
  /** @type {Violation[]} */
  const fouten = [];
  /** @type {Map<string, Regel>} */
  const geldig = new Map();
  const gezien = new Set();
  regels.forEach((ruw, index) => {
    const { regel: omgezet, dubbel } = nederlandseSchaduwRegel(ruw);
    const naam = naamVan(omgezet, index);
    const regel = isRegel(omgezet) ? omgezet : {};
    // D8: both names of one key; the schema then reads the Dutch one.
    const tweeNamen = dubbel.map((melding) => ({
      key: `${naam}:${melding}`,
      message: `${REGISTER}: row "${naam}": ${melding}`,
    }));
    const eigen = [...tweeNamen, ...veldFouten(regel, naam), ...inhoudFouten(root, regel, naam)];
    if (gezien.has(naam)) eigen.push(fout(naam, 'dubbel', 'is in the registry twice'));
    gezien.add(naam);
    fouten.push(...eigen);
    if (eigen.length === 0) geldig.set(naam, regel);
  });
  return { fouten, geldig };
}

/** @param {unknown} a @param {unknown} b */
function zelfdeDrempel(a, b) {
  return isRegel(a) && isRegel(b) && DREMPELS.every((naam) => a[naam] === b[naam]);
}

/**
 * The four merge-base rules (ADR 0106 points 5 and 6, B-7); they exclude each other, so at most one reason.
 * @param {Regel} nu @param {Regel} toen @returns {string | null}
 */
function basisReden(nu, toen) {
  const [aangepast, eerder] = [nu['aangepast'], toen['aangepast']];
  const drempelGelijk = zelfdeDrempel(nu['drempel'], toen['drempel']);
  if (eerder === 1) {
    const anders = nu['start'] !== toen['start'] || nu['eind'] !== toen['eind'] || !drempelGelijk;
    return anders || aangepast !== 1 ? 'al aangepast' : null;
  }
  if (eerder !== 0) return null;
  if (aangepast === 1) return drempelGelijk ? 'zelfde drempel' : null;
  if (!drempelGelijk) return 'drempel zonder aanpassing';
  return String(nu['eind']) > String(toen['eind']) ? 'verlengd' : null;
}

const BASIS_MELDING = new Map([
  ['al aangepast', 'already adjusted once; the decision is now hard or removed (ADR 0106 point 6)'],
  ['zelfde drempel', 'adjusted without another threshold; an adjustment changes the threshold (ADR 0106 point 6)'],
  [
    'drempel zonder aanpassing',
    'threshold differs from the merge-base without raising aangepast; an adjustment raises aangepast (ADR 0106 point 6)',
  ],
  [
    'verlengd',
    'end date later than on the merge-base without raising aangepast; extending with the same check and threshold is not possible (ADR 0106 point 5)',
  ],
]);

/** The registry rows on the base per name (the first for a duplicate name). @param {string} root @param {string} basis */
function basisRegels(root, basis) {
  const regels = (lijstUit(git(root, ['show', `${basis}:${REGISTER}`]) ?? '') ?? []).map(nederlands);
  /** @type {Map<string, Regel>} */
  const perNaam = new Map();
  for (const regel of regels)
    if (isRegel(regel) && typeof regel['naam'] === 'string' && !perNaam.has(regel['naam']))
      perNaam.set(regel['naam'], regel);
  return perNaam;
}

/** @param {string} root @param {Map<string, Regel>} geldig @returns {Violation[]} */
function basisFouten(root, geldig) {
  const { basis, fout: geenBasis } = vergelijkingsbasis(root);
  if (geenBasis !== null) return [{ key: 'geen-basis', message: `${REGISTER_CHECK}: ${geenBasis} (spec gate-basis)` }];
  if (basis === null) return [];
  const toen = basisRegels(root, basis);
  return [...geldig].flatMap(([naam, regel]) => {
    const oud = toen.get(naam);
    const reden = oud === undefined ? null : basisReden(regel, oud);
    return reden === null ? [] : [fout(naam, reden, BASIS_MELDING.get(reden) ?? reden)];
  });
}

/**
 * Strict channel `schaduw-register`: the schema of `.kit/schaduw.json` and the comparison with the merge-base. Without a base
 * red, locally and in CI (spec gate-basis).
 * @param {string} root @returns {Violation[]}
 */
export function registerViolations(root) {
  if (!inTemplate(root)) return [];
  const { fout: leesfout, regels } = leesRegister(root);
  if (leesfout === 'ontbreekt')
    return [{ key: `${REGISTER}:ontbreekt`, message: `${REGISTER} is missing; an empty registry is []` }];
  if (leesfout !== null) return [{ key: `${REGISTER}:geen-lijst`, message: `${REGISTER} is no JSON list` }];
  const { fouten, geldig } = schemaFouten(root, regels);
  return [...fouten, ...basisFouten(root, geldig)];
}

// --- term and executors ------------------------------------------------------------------------------------------

/** Outcome per executor map and name: every executor runs once per process. @type {WeakMap<object, Map<string, Promise<Uitkomst>>>} */
const geheugen = new WeakMap();

/** Exactly `{ treffers: string[] }`; anything else (also `{ overgeslagen }`) is a skip (B-5). @param {unknown} value @returns {Uitkomst} */
function uitkomstVan(value) {
  if (!isRegel(value) || Object.keys(value).length !== 1) return null;
  const treffers = value['treffers'];
  return Array.isArray(treffers) && treffers.every((treffer) => typeof treffer === 'string') ? { treffers } : null;
}

/** @param {Uitvoerders} uitvoerders @param {string} naam @returns {Promise<Uitkomst>} */
function draai(uitvoerders, naam) {
  const perNaam = geheugen.get(uitvoerders) ?? new Map();
  geheugen.set(uitvoerders, perNaam);
  const bekend = perNaam.get(naam);
  if (bekend !== undefined) return bekend;
  const uitvoerder = uitvoerders[naam];
  const uitkomst =
    typeof uitvoerder === 'function'
      ? Promise.resolve()
          .then(() => uitvoerder())
          .then(uitkomstVan, () => null)
      : Promise.resolve(null);
  perNaam.set(naam, uitkomst);
  return uitkomst;
}

/**
 * The registry rows with a valid name, for the term, the notices and the executors; for a duplicate name only the
 * first (B-10; `schaduw-register` reports the duplicate name).
 * @param {string} root @returns {Regel[]}
 */
function regelsMetNaam(root) {
  /** @type {Map<string, Regel>} */
  const perNaam = new Map();
  for (const regel of leesRegister(root).regels.map(nederlands)) {
    const naam = isRegel(regel) ? regel['naam'] : undefined;
    if (isRegel(regel) && typeof naam === 'string' && NAAM.test(naam) && !perNaam.has(naam)) perNaam.set(naam, regel);
  }
  return [...perNaam.values()];
}

/** The committer date of HEAD as a day number, or null. @param {string} root */
function commitDag(root) {
  const datum = (git(root, ['log', '-1', '--format=%cI']) ?? '').trim().slice(0, 10);
  const dag = dagnummer(datum);
  return dag === null ? null : { datum, dag };
}

/** @param {Uitvoerders} uitvoerders @param {string} naam */
function heeftUitvoerder(uitvoerders, naam) {
  return Object.hasOwn(uitvoerders, naam);
}

/** @param {Uitvoerders} uitvoerders @param {Regel} regel @returns {Promise<Violation[]>} */
async function uitvoerderFouten(uitvoerders, regel) {
  const naam = String(regel['naam']);
  if (!heeftUitvoerder(uitvoerders, naam))
    return regel['soort'] === 'check' || regel['soort'] === 'lintregel'
      ? [fout(naam, 'geen uitvoerder', `no executor ${naam} in the directory schaduw of the ratchet`)]
      : [];
  return (await draai(uitvoerders, naam)) === null
    ? [
        fout(
          naam,
          'niet volledig',
          'did not run completely; a check in shadow always runs, never as a skip (ADR 0106 point 4)',
        ),
      ]
    : [];
}

/** @param {readonly Regel[]} regels @param {{ datum: string, dag: number }} head @returns {Violation[]} */
function verlopen(regels, head) {
  return regels
    .filter((regel) => {
      const eind = dagnummer(regel['eind']);
      return eind !== null && head.dag > eind;
    })
    .map((regel) => ({
      key: String(regel['naam']),
      message: `the shadow period expired on ${String(regel['eind'])} (commit date HEAD ${head.datum}); put the decision forward: hard, adjusted or removed (ADR 0106 point 6)`,
    }));
}

/**
 * Strict channel `schaduw-termijn`: an expired end date (commit date of HEAD, never the clock), a check or lint rule
 * without a (complete) executor and an executor without a registry row.
 * @param {string} root @param {Uitvoerders} uitvoerders @returns {Promise<Violation[]>}
 */
export async function termijnViolations(root, uitvoerders) {
  if (!inTemplate(root)) return [];
  const regels = regelsMetNaam(root);
  const head = commitDag(root);
  const datumFout =
    head === null
      ? [{ key: 'geen commitdatum van HEAD', message: 'git log -1 gave no date; the term cannot be checked' }]
      : verlopen(regels, head);
  const namen = new Set(regels.map((regel) => String(regel['naam'])));
  const spoken = Object.keys(uitvoerders)
    .filter((naam) => !namen.has(naam))
    .map((naam) => ({ key: `schaduw:${naam}`, message: `is not in ${REGISTER}` }));
  const perRegel = await Promise.all(regels.map((regel) => uitvoerderFouten(uitvoerders, regel)));
  return [...datumFout, ...perRegel.flat(), ...spoken];
}

/**
 * Notices `schaduw-termijn`: `<naam> loopt af op <eind> (nog <n> dagen)` when `eind − 3 ≤ datum ≤ eind`.
 * The executors are not needed here; the ratchet passes them anyway, as to the other two.
 * @param {string} root @returns {Promise<string[]>}
 */
export function termijnMeldingen(root) {
  if (!inTemplate(root)) return Promise.resolve([]);
  const head = commitDag(root);
  if (head === null) return Promise.resolve([]);
  const regels = regelsMetNaam(root).flatMap((regel) => {
    const eind = dagnummer(regel['eind']);
    if (eind === null || head.dag > eind || eind - head.dag > WAARSCHUW_DAGEN) return [];
    const n = String(eind - head.dag);
    return [
      `${String(regel['naam'])} expires on ${String(regel['eind'])} (${n} days left); put the decision forward before that date`,
    ];
  });
  return Promise.resolve(regels);
}

/**
 * Notices `schaduw`: per hit of an executor the line `<naam>: <treffer>`.
 * @param {string} root @param {Uitvoerders} uitvoerders @returns {Promise<string[]>}
 */
export async function trefferMeldingen(root, uitvoerders) {
  if (!inTemplate(root)) return [];
  const namen = regelsMetNaam(root)
    .map((regel) => String(regel['naam']))
    .filter((naam) => heeftUitvoerder(uitvoerders, naam));
  const uitkomsten = await Promise.all(namen.map((naam) => draai(uitvoerders, naam)));
  return namen.flatMap((naam, i) => (uitkomsten[i]?.treffers ?? []).map((treffer) => `${naam}: ${treffer}`));
}

// Run on its own this file would report nothing and end with 0; only the ratchet calls the checks (lesson #752).
if (import.meta.main) {
  console.error('✗ schaduw runs only through the ratchet (channels strict and notices): use `pnpm ratchet`.');
  process.exitCode = 1;
}
