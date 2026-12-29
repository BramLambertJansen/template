// pnpm new:resource <naam> (ADR 0047; OV-n below is 0016 OV-n): a resource along the golden path, in two phases (OV-2).
//  - Without docs/specs/<naam>.md: only the spec skeleton (status voorstel). With status voorstel: refuse.
//  - With an approved spec (with --rollen): workflow step 2 (framework §8, OV-1b): contract, handlers that return 501,
//    migration with the table pattern (ADR 0047), branded ID, queries, screen, route, menu item
//    and texts. No tests: the tester writes those.
// It does not write existing tests (permissions.test.ts, the menu test): it prints the exact change and the main session
// applies it with Edit and names it with a reason in the PR (OV-4). It does write permissions.ts and app.ts: they are
// no gate any more (ADR 0046 point 32); the reviewer checks a new permission or route (R-WORK-09, ADR 0089 point 8). When a target already exists, it writes nothing (OV-5).
// Neither does it write test/security/app/resources.ts (spec security-suite, PR 4): it prints the declaration (APP_ROUTES
// and APP_RESOURCES, samples as INVULLEN) and the tester takes it over and fills in the samples. The same holds for the
// lines of APP_ORACLE in test/security/app/oracle.ts (spec suite-volgt-contract): printed, not written.
// Templates in scripts/kit/templates/; check:new-resource proves that the output passes the fast checks of the starter (OV-7, ADR 0133).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { unpluginRouterGeneratorFactory } from '@tanstack/router-plugin';
import * as prettier from 'prettier';
import ts from 'typescript';
import { roles } from '../../src/shared/roles.ts';
import { UI_LANGUAGES } from '../../src/core/shared/language.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const TEMPLATES = path.join(import.meta.dirname, 'templates');
// Fixed copies of what this generator reads from the shared word table (rails/hooks/lib/bilingual.mjs): the generator
// imports no factory code (split inventory S4). test/scripts/new-resource-table.test.ts keeps both equal to the table.
/** @type {readonly (readonly [dutch: string, english: string])[]} */
export const SPEC_STATUS_PAIRS = [
  ['voorstel', 'proposed'],
  ['goedgekeurd', 'approved'],
  ['vervallen', 'withdrawn'],
];
/** @type {readonly [dutch: string, english: string]} */
export const ROLLEN_FLAG = ['--rollen', '--roles'];
// Plural, kebab-case, English, without inflection (OV-5); the table name with suffixes stays under 63 characters.
const NAAM = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_NAAM = 40;
// Paths under /api that core already uses.
const GERESERVEERD = new Set(['api', 'auth', 'dev']);
const PAGE_SIZE = 25;

export class NewResourceError extends Error {}

/**
 * @typedef {{ naam: string, Naam: string, naamCamel: string, tabel: string, NAAM: string }} Namen
 * @typedef {{ pad: string, inhoud: string, nieuw: boolean }} Bestand
 * @typedef {{ pad: string, zoek: string, vervang: string }} GateWijziging
 * @typedef {{ fase: 'skelet' | 'bouw', bestanden: Bestand[], gates: GateWijziging[], declaratie: GateWijziging[] }} Plan
 * @typedef {{ rollen?: readonly string[] | undefined, nu?: Date }} Opties
 */

/** @param {string} naam @returns {Namen} */
export function namen(naam) {
  const delen = naam.split('-');
  const Naam = delen.map((deel) => deel.charAt(0).toUpperCase() + deel.slice(1)).join('');
  const tabel = delen.join('_');
  return { naam, Naam, naamCamel: Naam.charAt(0).toLowerCase() + Naam.slice(1), tabel, NAAM: tabel.toUpperCase() };
}

/** @param {string} naam */
export function controleerNaam(naam) {
  if (!NAAM.test(naam) || naam.length > MAX_NAAM)
    throw new NewResourceError(
      `'${naam}' is not a valid name: plural, kebab-case, English, at most ${String(MAX_NAAM)} characters (e.g. invoices)`,
    );
  if (GERESERVEERD.has(naam)) throw new NewResourceError(`'${naam}' is reserved (/api/${naam} exists in core)`);
}

/**
 * Phase from the spec (OV-2). The status is only read locally; that the owner set it is proven only by check-spec-approval.
 * @param {string | null} spec
 * @param {string} naam
 * @returns {'skelet' | 'bouw'}
 */
export function fase(spec, naam) {
  if (spec === null) return 'skelet';
  const status = /^status:\s*(\S+)/m.exec(spec)?.[1];
  // An English status reads as its Dutch word (spec english-conversion-expand/AC-8); an unknown one keeps its raw word.
  const woord = SPEC_STATUS_PAIRS.find(([dutch, english]) => status === dutch || status === english)?.[0];
  if (woord === 'goedgekeurd') return 'bouw';
  if (woord === 'voorstel')
    throw new NewResourceError(
      `docs/specs/${naam}.md is proposed: build only once it is approved (the architect sets the status, the merge by the owner is the decision (R-WORK-08))`,
    );
  throw new NewResourceError(
    `docs/specs/${naam}.md has status '${woord ?? status ?? '(none)'}'; the generator builds only when approved`,
  );
}

/**
 * @param {string | undefined} given  e.g. `user,admin`
 * @returns {string[]}
 */
export function parseRollen(given) {
  if (given === undefined || given.trim() === '')
    throw new NewResourceError(`--rollen is required (e.g. --rollen ${roles.names.join(',')}); there is no default`);
  const lijst = given.split(',').map((rol) => rol.trim());
  const onbekend = lijst.filter((rol) => roles.parse(rol) === null);
  if (onbekend.length > 0)
    throw new NewResourceError(`unknown role: ${onbekend.join(', ')} (roles: ${roles.names.join(', ')})`);
  if (new Set(lijst).size !== lijst.length) throw new NewResourceError(`--rollen names a role twice`);
  // Order of the registry (src/shared/roles.ts), so that the permission table does not depend on the order on the command line.
  return roles.names.filter((rol) => lijst.includes(rol));
}

/** @param {string} sjabloon @param {Namen} n */
function vul(sjabloon, n) {
  return readFileSync(path.join(TEMPLATES, sjabloon), 'utf8')
    .replaceAll('__naamCamel__', n.naamCamel)
    .replaceAll('__Naam__', n.Naam)
    .replaceAll('__NAAM__', n.NAAM)
    .replaceAll('__tabel__', n.tabel)
    .replaceAll('__naam__', n.naam);
}

/** @param {string} root @param {string} pad */
function lees(root, pad) {
  return readFileSync(path.join(root, pad), 'utf8');
}

/** @param {string} root @param {string} pad @returns {string | null} */
function leesAls(root, pad) {
  return existsSync(path.join(root, pad)) ? lees(root, pad) : null;
}

const KIT_PERMISSIONS = 'src/core/shared/permissions.ts';
const KIT_COPY = 'src/core/web/copy';
const APP_COPY = 'src/web/copy';
const APP_FILE = 'src/shared/app.ts';

/**
 * The names the kit has for this resource: its permissions and its text groups, in every file of src/core/web/copy
 * (tests not counted). A missing kit file or folder means none.
 * @param {string} root
 * @param {Namen} n
 * @returns {string[]}
 */
function kitNamen(root, n) {
  const sleutel = new RegExp(`^\\s*'(${n.naam}:[^']+)'\\s*:`, 'gm');
  const permissies = [...(leesAls(root, KIT_PERMISSIONS) ?? '').matchAll(sleutel)].map(
    (match) => `kit permission ${String(match[1])} (${KIT_PERMISSIONS})`,
  );
  return [...permissies, ...kitTeksten(root, n)];
}

/**
 * @param {string} root
 * @param {Namen} n
 * @returns {string[]}
 */
function kitTeksten(root, n) {
  if (!existsSync(path.join(root, KIT_COPY))) return [];
  const groep = new RegExp(`^  ${n.naamCamel}: `, 'm');
  return readdirSync(path.join(root, KIT_COPY))
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .sort()
    .filter((file) => groep.test(lees(root, `${KIT_COPY}/${file}`)))
    .map((file) => `kit text group copy.${n.naamCamel} (${KIT_COPY}/${file})`);
}

/**
 * A text group of the app with this name, in ui.ts or in a language file next to it (spec ui-language).
 * @param {string} root
 * @param {Namen} n
 * @returns {string[]}
 */
function appTeksten(root, n) {
  const groep = new RegExp(`^  ${n.naamCamel}: `, 'm');
  const bestanden = readdirSync(path.join(root, APP_COPY)).filter(
    (file) => file === 'ui.ts' || UI_LANGUAGES.some((taal) => file.endsWith(`.${taal}.ts`)),
  );
  return bestanden.some((file) => groep.test(lees(root, `${APP_COPY}/${file}`))) ? [`teksten copy.${n.naamCamel}`] : [];
}

/**
 * What already exists and clashes; empty when the name is free.
 * @param {string} root
 * @param {Namen} n
 * @returns {string[]}
 */
export function botsingen(root, n) {
  const paden = [
    `src/shared/contracts/${n.naam}.ts`,
    `src/api/routes/${n.naam}.ts`,
    `src/web/features/${n.naam}`,
    `src/web/routes/_app/${n.naam}.tsx`,
    `src/web/routes/_app/${n.naam}`,
    `src/web/routes/${n.naam}.tsx`,
  ].filter((pad) => existsSync(path.join(root, pad)));
  const permissies = lees(root, 'src/shared/permissions.ts').includes(`'${n.naam}:`) ? [`permissie ${n.naam}:*`] : [];
  const kit = kitNamen(root, n);
  const tekst = appTeksten(root, n);
  const tabel = new RegExp(`\\b(?:table|view)\\s+(?:public|app)\\.${n.tabel}\\b`, 'i');
  const migraties = readdirSync(path.join(root, 'db/migrations'))
    .filter((bestand) => tabel.test(lees(root, `db/migrations/${bestand}`)))
    .map((bestand) => `tabel ${n.tabel} in db/migrations/${bestand}`);
  return [...paden, ...kit, ...permissies, ...tekst, ...migraties];
}

/**
 * A timestamp after the last migration (dbmate, UTC).
 * @param {string} root
 * @param {Date} nu
 */
export function migratieVersie(root, nu) {
  const nieuw = nu.toISOString().replace(/\D/g, '').slice(0, 14);
  const laatste = readdirSync(path.join(root, 'db/migrations'))
    .map((bestand) => /^(\d{14})_/.exec(bestand)?.[1])
    .filter((versie) => versie !== undefined)
    .sort()
    .at(-1);
  if (laatste === undefined || laatste < nieuw) return nieuw;
  const volgende = BigInt(laatste) + 1n;
  // A version that ends in 60 to 99 is the kit's (spec kit-names): take the next round hundred.
  return String(volgende % 100n >= 60n ? (volgende / 100n + 1n) * 100n : volgende);
}

/**
 * Insert `invoeging` before the last `anker` before `tot` (or in the whole file). With `vanaf` before the first `anker` after
 * that declaration: so an insertion lands in that one list, also when another list follows later in the file (spec
 * resource-generator, AC-2 and AC-3).
 * @param {{ tekst: string, pad: string }} bestand
 * @param {{ anker: string, tot?: string, vanaf?: string }} plek
 * @param {string} invoeging
 */
function voegIn(bestand, plek, invoeging) {
  if (plek.vanaf !== undefined) {
    const begin = bestand.tekst.indexOf(plek.vanaf);
    if (begin < 0)
      throw new NewResourceError(`${bestand.pad}: '${plek.vanaf}' not found; add the resource there yourself`);
    const eind = bestand.tekst.indexOf(plek.anker, begin);
    if (eind < 0)
      throw new NewResourceError(
        `${bestand.pad}: '${plek.anker.trim()}' after '${plek.vanaf}' not found; add the resource there yourself`,
      );
    return bestand.tekst.slice(0, eind) + invoeging + bestand.tekst.slice(eind);
  }
  const grens = plek.tot === undefined ? bestand.tekst.length : bestand.tekst.indexOf(plek.tot);
  const index = grens < 0 ? -1 : bestand.tekst.lastIndexOf(plek.anker, grens);
  if (index < 0)
    throw new NewResourceError(`${bestand.pad}: '${plek.anker.trim()}' not found; add the resource there yourself`);
  return bestand.tekst.slice(0, index) + invoeging + bestand.tekst.slice(index);
}

/**
 * Replace the content of a list `<begin>[ … ]<eind>` with the content plus `extra`.
 * @param {{ tekst: string, pad: string }} bestand
 * @param {RegExp} lijst  with one group: the content between the brackets
 * @param {string} extra
 */
function breidLijstUit(bestand, lijst, extra) {
  const match = new RegExp(lijst, 'd').exec(bestand.tekst);
  const plek = match?.indices?.[1];
  if (match?.[1] === undefined || plek === undefined)
    throw new NewResourceError(`${bestand.pad}: ${String(lijst)} not found; add the resource there yourself`);
  const inhoud = match[1].trim().replace(/,$/, '');
  const nieuw = inhoud === '' ? extra : `${inhoud}, ${extra}`;
  // By position: an empty list has no content to search for.
  return bestand.tekst.slice(0, plek[0]) + nieuw + bestand.tekst.slice(plek[1]);
}

/**
 * The object literal of `const <naam> = { … }`, behind a type annotation, `as const` or `satisfies`.
 * @param {{ tekst: string, pad: string }} bestand
 * @param {string} naam
 */
function objectVan(bestand, naam) {
  const bron = ts.createSourceFile(bestand.pad, bestand.tekst, ts.ScriptTarget.Latest, true);
  const declaratie = bron.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(({ name }) => ts.isIdentifier(name) && name.text === naam);
  let waarde = declaratie?.initializer;
  while (waarde !== undefined && (ts.isAsExpression(waarde) || ts.isSatisfiesExpression(waarde)))
    waarde = waarde.expression;
  if (waarde === undefined || !ts.isObjectLiteralExpression(waarde))
    throw new NewResourceError(`${bestand.pad}: 'const ${naam} = {' not found; add the resource there yourself`);
  return waarde;
}

/**
 * Add `regels` as the last rows between the braces of the constant `naam`, and nowhere else.
 * @param {{ tekst: string, pad: string }} bestand
 * @param {string} naam
 * @param {string} regels
 */
function voegInConstante(bestand, naam, regels) {
  const object = objectVan(bestand, naam);
  const laatste = object.properties.at(-1);
  const komma = laatste !== undefined && !object.properties.hasTrailingComma;
  const sluit = object.getEnd() - 1;
  const voor = bestand.tekst.slice(0, sluit).trimEnd();
  // The comma goes right behind the last row, so never inside a comment that follows it.
  const rijen = komma ? `${voor.slice(0, laatste.getEnd())},${voor.slice(laatste.getEnd())}` : voor;
  return `${rijen}${regels}\n${bestand.tekst.slice(sluit)}`;
}

/** @param {string} tekst @param {string} pad */
function bestand(tekst, pad) {
  return { tekst, pad };
}

/** @param {string} root @param {Namen} n */
function contractenIndex(root, n) {
  const pad = 'src/shared/contracts/index.ts';
  const namenLijst = ['List', 'Create', 'Update', 'Delete'].map((soort) => `${n.naamCamel}${soort}Contract`);
  const metImport = voegIn(
    bestand(lees(root, pad), pad),
    { anker: '\n\n' },
    `\nimport { ${namenLijst.join(', ')} } from './${n.naam}.ts';`,
  );
  return breidLijstUit(
    bestand(metImport, pad),
    /export const contracts = \[([^\]]*)\] as const;/,
    namenLijst.join(', '),
  );
}

/** @param {string} root @param {Namen} n */
function ids(root, n) {
  const pad = 'src/shared/ids.ts';
  const regels = `export const ${n.Naam}Id = brandedId('${n.Naam}Id');\nexport type ${n.Naam}Id = z.infer<typeof ${n.Naam}Id>;\n`;
  const bestaand = leesAls(root, pad);
  if (bestaand !== null) return `${bestaand.trimEnd()}\n\n${regels}`;
  return [
    "import type { z } from 'zod';",
    "import { brandedId } from '#core/shared/ids.ts';",
    '',
    '// Branded IDs of the app (framework §4, src/core/shared/ids.ts); the columns are in db/ids.json.',
    regels,
  ].join('\n');
}

/** @param {string} root @param {Namen} n */
function idsJson(root, n) {
  /** @type {{ brands: Record<string, string> }} */
  const json = JSON.parse(lees(root, 'db/ids.json'));
  const kolom = `public.${n.tabel}.id`;
  if (kolom in json.brands) throw new NewResourceError(`db/ids.json: ${kolom} is already there`);
  return `${JSON.stringify({ ...json, brands: { ...json.brands, [kolom]: `${n.Naam}Id` } }, null, 2)}\n`;
}

/** @param {string} root @param {Namen} n */
function limits(root, n) {
  const pad = 'src/shared/limits.ts';
  const constante = `${n.NAAM}_PAGE_SIZE`;
  const metConstante = voegIn(
    bestand(lees(root, pad), pad),
    { anker: 'export const APP_LIMITS' },
    `// ${n.naam} (pnpm new:resource): fixed page size of the list (review table pattern, B4).\nexport const ${constante} = ${String(PAGE_SIZE)};\n`,
  );
  return breidLijstUit(bestand(metConstante, pad), /export const APP_LIMITS = \{([^}]*)\} as const;/, constante);
}

/**
 * The language of the texts: APP_LANGUAGE in src/shared/app.ts (spec ui-language). Dutch without that constant, as in an
 * app from before it.
 * @param {string} root
 * @returns {import('../../src/core/shared/language.ts').UiLanguage}
 */
function appTaal(root) {
  const inhoud = leesAls(root, APP_FILE) ?? '';
  const bron = ts.createSourceFile(APP_FILE, inhoud, ts.ScriptTarget.Latest, true);
  const declaratie = bron.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(({ name }) => ts.isIdentifier(name) && name.text === 'APP_LANGUAGE');
  if (declaratie === undefined && !/\bAPP_LANGUAGE\b/.test(inhoud)) return 'nl';
  let waarde = declaratie?.initializer;
  while (waarde !== undefined && (ts.isAsExpression(waarde) || ts.isSatisfiesExpression(waarde)))
    waarde = waarde.expression;
  const tekst = waarde !== undefined && ts.isStringLiteral(waarde) ? waarde.text : undefined;
  const taal = UI_LANGUAGES.find((bekend) => bekend === tekst);
  if (taal !== undefined) return taal;
  throw new NewResourceError(
    `${APP_FILE}: APP_LANGUAGE is not written here as 'en' or 'nl'; the generator has no texts for it, add the resource yourself`,
  );
}

/** @param {string} root @param {Namen} n */
function copyUi(root, n) {
  const pad = `${APP_COPY}/ui.ts`;
  return voegIn(
    bestand(lees(root, pad), pad),
    { vanaf: 'export const copy = {', anker: '\n} as const;' },
    `\n${vul(`copy.${appTaal(root)}.ts.tmpl`, n).trimEnd()}`,
  );
}

/**
 * The privacy register (spec privacy, privacy/AC-2): a line for the new table, equal to its row in app.retention from
 * migratie.sql.tmpl, before the placeholder `<app-tabel>`. Without a register (a test copy with only the source files) nothing.
 * @param {string} root @param {Namen} n
 * @returns {Record<string, { inhoud: string, nieuw: boolean }>}
 */
function privacyregister(root, n) {
  const pad = 'docs/operations/privacyregister.md';
  const tekst = leesAls(root, pad);
  if (tekst === null) return {};
  const inhoud = voegIn(
    bestand(tekst, pad),
    { anker: '| `<app-tabel>` |' },
    `| \`public.${n.tabel}\` | — | with the account | app | ${n.naam} (pnpm new:resource; fill in the reason from the spec) |\n`,
  );
  return { [pad]: { inhoud, nieuw: false } };
}

/** @param {string} root @param {Namen} n */
function nav(root, n) {
  const pad = 'src/web/lib/nav.ts';
  const tekst = lees(root, pad);
  const icoon = /import \{([^}]*)\} from 'lucide-react';/;
  const metIcoon = /\bList\b/.test(icoon.exec(tekst)?.[1] ?? '')
    ? tekst
    : breidLijstUit(bestand(tekst, pad), icoon, 'List');
  return voegIn(
    bestand(metIcoon, pad),
    { vanaf: 'export const navItems', anker: '\n];' },
    `\n  { label: copy.${n.naamCamel}.title, href: '/${n.naam}', permission: '${n.naam}:read', icon: List },`,
  );
}

/**
 * permissions.ts and app.ts, which the script writes itself (ADR 0046 point 32).
 * @param {string} root
 * @param {Namen} n
 * @param {readonly string[]} rollen
 * @returns {Record<string, string>} path → new content
 */
function permissieEnApp(root, n, rollen) {
  const regels = `\n  // ${n.naam} (spec docs/specs/${n.naam}.md, pnpm new:resource).\n  '${n.naam}:read': { roles: [${rollen.map((rol) => `'${rol}'`).join(', ')}] },\n  '${n.naam}:write': { roles: [${rollen.map((rol) => `'${rol}'`).join(', ')}] },`;
  const permissies = 'src/shared/permissions.ts';
  return {
    [permissies]: voegInConstante(bestand(lees(root, permissies), permissies), 'ownPermissions', regels),
    'src/api/app.ts': app(root, n),
  };
}

/**
 * @param {string} root
 * @param {Namen} n
 * @param {readonly string[]} rollen
 * @returns {Record<string, string>} path → new content
 */
function gateInhoud(root, n, rollen) {
  const testRegels = `\n  '${n.naam}:read': [${rollen.map((rol) => `'${rol}'`).join(', ')}],\n  '${n.naam}:write': [${rollen.map((rol) => `'${rol}'`).join(', ')}],`;
  const test = 'src/shared/permissions.test.ts';
  return {
    [test]: voegInConstante(bestand(lees(root, test), test), 'own', testRegels),
    ...menuTest(root, n, rollen),
  };
}

/** @param {string} root @param {Namen} n */
function app(root, n) {
  const pad = 'src/api/app.ts';
  const routes = ['List', 'Create', 'Update', 'Delete'].map((soort) => `${n.naamCamel}${soort}Route`);
  const metImport = voegIn(
    bestand(lees(root, pad), pad),
    { anker: '\nimport type { AppServices }' },
    `\nimport { ${routes.join(', ')} } from './routes/${n.naam}.ts';`,
  );
  return breidLijstUit(bestand(metImport, pad), /export const routes = \[([^\]]*)\] as const;/, routes.join(', '));
}

/**
 * The menu test (spec accountbeheer, AC-2/AC-3) names the links per role, literally or from `copy.nav`; the new menu item is added for every
 * role from --rollen. The role of an expectation is that of the last `show(…, <rol>)` before it.
 * @param {string} root
 * @param {Namen} n
 * @param {readonly string[]} rollen
 * @returns {Record<string, string>}
 */
function menuTest(root, n, rollen) {
  const pad = 'src/web/routes.test.tsx';
  const tekst = leesAls(root, pad);
  if (tekst === null) return {};
  const nieuw = tekst.replace(/\.toStrictEqual\(\[((?:'Home'|copy\.nav\.home)[^\]]*)\]\)/g, (geheel, lijst, index) => {
    const rol = [...tekst.slice(0, Number(index)).matchAll(/show\('[^']*', (\w+)\)/g)].at(-1)?.[1];
    return rol !== undefined && rollen.includes(rol) ? `.toStrictEqual([${String(lijst)}, '${n.naam}'])` : geheel;
  });
  return nieuw === tekst ? {} : { [pad]: nieuw };
}

const RESOURCES = 'test/security/app/resources.ts';
// The routes from scripts/kit/templates/contract.ts.tmpl, with the action the suite expects with them.
const ACTIES = [
  { methode: 'GET', achter: '', actie: 'list' },
  { methode: 'POST', achter: '', actie: 'create' },
  { methode: 'PATCH', achter: '/:id', actie: 'update' },
  { methode: 'DELETE', achter: '/:id', actie: 'delete' },
];

/**
 * The declaration for the security suite (spec security-suite, "Wat niet generiek kan"): one line per route in
 * APP_ROUTES and one line in APP_RESOURCES. Every structure is a separate content against the original, so that every
 * change fits the current file on its own. Empty when the file is not there.
 * @param {string} root
 * @param {Namen} n
 * @param {readonly string[]} rollen
 * @returns {Record<string, string>[]} per change: path → new content
 */
function declaratieInhoud(root, n, rollen) {
  const tekst = leesAls(root, RESOURCES);
  if (tekst === null) return [];
  const rol = rollen.includes('user') ? 'user' : rollen[0];
  if (rol === undefined) throw new NewResourceError('No test role for the security suite');
  const routes = ACTIES.map(
    ({ methode, achter, actie }) =>
      `\n  '${methode} /${n.naam}${achter}': { scope: 'owner', resource: '${n.tabel}', action: '${actie}' },`,
  ).join('');
  const regel = [
    `\n  // ${n.naam} (pnpm new:resource): the tester fills in the samples (INVULLEN), the suite is red until then.`,
    `\n  ${n.tabel}: {`,
    `\n    table: 'public.${n.tabel}',`,
    `\n    role: '${rol}',`,
    '\n    sample: {',
    '\n      create: {\n        // INVULLEN: valid fields for the create route; the searched field (q) as the first text value\n      },',
    '\n      createSecond: {\n        // INVULLEN: a second, unique valid create input for pagination\n        // With q: put the search field first, without % and _ in create and with both characters in createSecond.\n      },',
    '\n      spoof: {\n        // INVULLEN: another, unique valid create input\n      },',
    '\n      // update: only needed with an update route or an update grant on the table; otherwise it may go.',
    '\n      update: {\n        // INVULLEN: valid fields for the update route\n      },',
    '\n    },',
    `\n    list: 'GET /${n.naam}',`,
    '\n  },',
  ].join('');
  const bron = bestand(tekst, RESOURCES);
  return [
    { [RESOURCES]: voegInConstante(bron, 'APP_ROUTES', routes) },
    { [RESOURCES]: voegInConstante(bron, 'APP_RESOURCES', regel) },
  ];
}

const ORACLE = 'test/security/app/oracle.ts';

/**
 * The lines for APP_ORACLE (spec suite-volgt-contract, design 2): without `<naam>:read` and `<naam>:write` in the oracle
 * security/AC-4 is red as soon as permissions.ts has them. Separate from resources.ts; empty when oracle.ts is not there.
 * @param {string} root
 * @param {Namen} n
 * @param {readonly string[]} rollen
 * @returns {Record<string, string>[]} per change: path → new content
 */
function oracleInhoud(root, n, rollen) {
  const tekst = leesAls(root, ORACLE);
  if (tekst === null) return [];
  const lijst = rollen.map((rol) => `'${rol}'`).join(', ');
  const regels = `\n  '${n.naam}:read': [${lijst}],\n  '${n.naam}:write': [${lijst}],`;
  return [{ [ORACLE]: voegInConstante(bestand(tekst, ORACLE), 'APP_ORACLE', regels) }];
}

/**
 * Smallest replacement of whole lines that turns `oud` into `nieuw` and occurs exactly once in `oud` (for Edit).
 * @param {string} pad
 * @param {string} oud
 * @param {string} nieuw
 * @returns {GateWijziging}
 */
export function hunk(pad, oud, nieuw) {
  const a = oud.split('\n');
  const b = nieuw.split('\n');
  let begin = 0;
  while (begin < a.length && begin < b.length && a[begin] === b[begin]) begin++;
  let eind = 0;
  while (eind < a.length - begin && eind < b.length - begin && a[a.length - 1 - eind] === b[b.length - 1 - eind])
    eind++;
  for (;;) {
    const zoek = a.slice(begin, a.length - eind).join('\n');
    const uniek = zoek.trim() !== '' && oud.split(zoek).length === 2;
    if (uniek || (begin === 0 && eind === 0)) return { pad, zoek, vervang: b.slice(begin, b.length - eind).join('\n') };
    if (begin > 0) begin--;
    if (eind > 0) eind--;
  }
}

/**
 * @param {string} tekst
 * @param {GateWijziging} wijziging
 */
export function pasToe(tekst, wijziging) {
  if (tekst.split(wijziging.zoek).length !== 2)
    throw new NewResourceError(`${wijziging.pad}: the text to replace does not occur exactly once`);
  return tekst.replace(wijziging.zoek, () => wijziging.vervang);
}

/** @param {string} root @param {string} pad @param {string} inhoud */
async function opgemaakt(root, pad, inhoud) {
  if (!/\.(?:ts|tsx|json)$/.test(pad)) return inhoud;
  const filepath = path.join(root, pad);
  const config = await prettier.resolveConfig(filepath);
  return prettier.format(inhoud, { ...config, filepath });
}

/**
 * Which files phase 2 creates, changes and prints as a gate change (OV-3b: docs/gouden-pad.md names them all).
 * @param {Namen} n
 * @param {string} versie  timestamp of the migration
 */
export function bestandsplan(n, versie) {
  return {
    nieuw: [
      `src/shared/contracts/${n.naam}.ts`,
      `db/migrations/${versie}_${n.tabel}.sql`,
      `src/api/routes/${n.naam}.ts`,
      `src/web/features/${n.naam}/queries.ts`,
      `src/web/features/${n.naam}/${n.naam}-page.tsx`,
      `src/web/routes/_app/${n.naam}.tsx`,
    ],
    gewijzigd: [
      'src/shared/contracts/index.ts',
      'src/shared/ids.ts',
      'src/shared/limits.ts',
      'db/ids.json',
      'src/web/copy/ui.ts',
      'src/web/lib/nav.ts',
      'src/shared/permissions.ts',
      'src/api/app.ts',
      'docs/operations/privacyregister.md',
    ],
    gates: ['src/shared/permissions.test.ts', 'src/web/routes.test.tsx'],
    declaratie: [RESOURCES, ORACLE],
  };
}

/**
 * @param {string} root
 * @param {Namen} n
 * @param {Date} nu
 * @returns {Record<string, { inhoud: string, nieuw: boolean }>}
 */
function bouwBestanden(root, n, nu) {
  const versie = migratieVersie(root, nu);
  /** @param {string} inhoud */
  const nieuw = (inhoud) => ({ inhoud, nieuw: true });
  /** @param {string} inhoud */
  const gewijzigd = (inhoud) => ({ inhoud, nieuw: false });
  return {
    [`src/shared/contracts/${n.naam}.ts`]: nieuw(vul('contract.ts.tmpl', n)),
    'src/shared/contracts/index.ts': gewijzigd(contractenIndex(root, n)),
    'src/shared/ids.ts': { inhoud: ids(root, n), nieuw: !existsSync(path.join(root, 'src/shared/ids.ts')) },
    'src/shared/limits.ts': gewijzigd(limits(root, n)),
    'db/ids.json': gewijzigd(idsJson(root, n)),
    [`db/migrations/${versie}_${n.tabel}.sql`]: nieuw(vul('migratie.sql.tmpl', n)),
    [`src/api/routes/${n.naam}.ts`]: nieuw(vul('route.ts.tmpl', n)),
    [`src/web/features/${n.naam}/queries.ts`]: nieuw(vul('queries.ts.tmpl', n)),
    [`src/web/features/${n.naam}/${n.naam}-page.tsx`]: nieuw(vul('page.tsx.tmpl', n)),
    [`src/web/routes/_app/${n.naam}.tsx`]: nieuw(vul('web-route.tsx.tmpl', n)),
    'src/web/copy/ui.ts': gewijzigd(copyUi(root, n)),
    'src/web/lib/nav.ts': gewijzigd(nav(root, n)),
    ...privacyregister(root, n),
  };
}

/**
 * The plan, without writing anything (also the basis of --dry-run).
 * @param {string} root
 * @param {string} naam
 * @param {Opties} [opties]
 * @returns {Promise<Plan>}
 */
export async function plan(root, naam, opties = {}) {
  controleerNaam(naam);
  const n = namen(naam);
  const huidig = fase(leesAls(root, `docs/specs/${naam}.md`), naam);
  const bezet = botsingen(root, n);
  if (bezet.length > 0) throw new NewResourceError(`already exists, nothing was written:\n  ${bezet.join('\n  ')}`);
  if (huidig === 'skelet') {
    if (opties.rollen !== undefined)
      throw new NewResourceError('--rollen belongs to phase 2; first the spec skeleton and an approved spec');
    return {
      fase: huidig,
      bestanden: [{ pad: `docs/specs/${naam}.md`, inhoud: vul('spec.md.tmpl', n), nieuw: true }],
      gates: [],
      declaratie: [],
    };
  }
  const rollen = parseRollen(opties.rollen?.join(','));
  const extra = Object.entries(permissieEnApp(root, n, rollen)).map(([pad, inhoud]) => [pad, { inhoud, nieuw: false }]);
  const ruw = { ...bouwBestanden(root, n, opties.nu ?? new Date()), ...Object.fromEntries(extra) };
  const bestanden = await Promise.all(
    Object.entries(ruw).map(async ([pad, { inhoud, nieuw }]) => ({
      pad,
      inhoud: await opgemaakt(root, pad, inhoud),
      nieuw,
    })),
  );
  const gates = await Promise.all(
    Object.entries(gateInhoud(root, n, rollen)).map(async ([pad, inhoud]) =>
      hunk(pad, lees(root, pad), await opgemaakt(root, pad, inhoud)),
    ),
  );
  const declaratie = await Promise.all(
    [...declaratieInhoud(root, n, rollen), ...oracleInhoud(root, n, rollen)]
      .flatMap(Object.entries)
      .map(async ([pad, inhoud]) => hunk(pad, lees(root, pad), await opgemaakt(root, pad, inhoud))),
  );
  return { fase: huidig, bestanden, gates, declaratie };
}

/**
 * src/web/routeTree.gen.ts again, with the generator of the already installed router plugin, without Vite (OV-6). The same
 * options as in vite.config.ts; test/rails/new-resource.test.ts proves that the output equals the committed one.
 * @param {string} root
 * @param {string} [uit]
 */
export async function routeTree(root, uit = path.join(root, 'src/web/routeTree.gen.ts')) {
  // The generator writes via a temporary file and renames it; that only works within one file system.
  const tmpDir = mkdtempSync(path.join(path.dirname(uit), '.route-tree-'));
  try {
    const plugins = unpluginRouterGeneratorFactory(
      {
        target: 'react',
        routesDirectory: path.join(root, 'src/web/routes'),
        generatedRouteTree: uit,
        autoCodeSplitting: true,
        tmpDir,
      },
      { framework: 'vite' },
    );
    const hook = (Array.isArray(plugins) ? plugins[0] : plugins)?.vite?.configResolved;
    const configResolved = typeof hook === 'function' ? hook : hook?.handler;
    if (configResolved === undefined) throw new Error('@tanstack/router-plugin: no vite.configResolved any more');
    /** @type {Parameters<typeof configResolved>[0]} */
    const config = unsafeCast({ root }, 'the route generator reads only root from the Vite config');
    await configResolved.call(unsafeCast({}, 'the route generator does not use the plugin context'), config);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

/** @param {string} root @param {Plan} p */
export async function schrijf(root, p) {
  for (const { pad, inhoud } of p.bestanden) {
    mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
    writeFileSync(path.join(root, pad), inhoud);
  }
  const routes = p.bestanden
    .map(({ pad }) => /^src\/web\/routes\/(.+)\.tsx$/.exec(pad)?.[1])
    .filter((id) => id !== undefined);
  if (routes.length === 0) return;
  await routeTree(root);
  // The generator catches its own errors (console.error); without the new route the tree is not updated.
  const boom = lees(root, 'src/web/routeTree.gen.ts');
  const ontbreekt = routes.filter((id) => !boom.includes(`'/${id}'`));
  if (ontbreekt.length > 0)
    throw new Error(`src/web/routeTree.gen.ts misses ${ontbreekt.join(', ')}; see the error above`);
}

/** @param {Plan} p @param {boolean} proef */
function verslag(p, proef) {
  const kop = proef ? 'Plan (--dry-run, nothing was written):' : 'Written:';
  const regels = [kop, ...p.bestanden.map(({ pad, nieuw }) => `  ${nieuw ? 'new    ' : 'changed'} ${pad}`)];
  if (p.fase === 'skelet')
    return [
      ...regels,
      '',
      'Fill in the spec; build only once it is approved (the architect sets the status, the merge by the owner is the decision (R-WORK-08)). Then run again with --rollen.',
    ];
  /** @param {GateWijziging} w */
  const blok = ({ pad, zoek, vervang }) => ['', `--- ${pad}`, 'replace:', zoek, 'with:', vervang];
  const gates = p.gates.flatMap(blok);
  const declaratie =
    p.declaratie.length === 0
      ? []
      : [
          '',
          'Security suite: the tester sets this declaration with Edit and fills in the samples (INVULLEN); the lines for APP_ORACLE (test/security/app/oracle.ts) go along unchanged:',
          ...p.declaratie.flatMap(blok),
        ];
  return [
    ...regels,
    ...(!proef && p.bestanden.some(({ pad }) => pad.startsWith('src/web/routes/'))
      ? ['  changed src/web/routeTree.gen.ts']
      : []),
    '',
    'Existing tests: make these changes with Edit and name them with a reason in the PR:',
    ...gates,
    ...declaratie,
    '',
    'Then: pnpm db:generate (runner), pnpm typecheck and pnpm lint. The tester writes the tests; the handlers return 501 until then.',
  ];
}

/**
 * The arguments with `--roles` in its Dutch form `--rollen`, also as `--roles=<list>` (AC-19, AC-35); both names is a
 * usage error. Words after a bare `--` are left as they are.
 * @param {readonly string[]} argv
 * @returns {string[]}
 */
export function dutchArgs(argv) {
  const [dutch, english] = ROLLEN_FLAG;
  const end = argv.indexOf('--');
  const head = end === -1 ? argv : argv.slice(0, end);
  /** @param {string} arg */
  const flagOf = (arg) => arg.split('=')[0] ?? arg;
  const given = head.map(flagOf);
  if (given.includes(dutch) && given.includes(english))
    throw new NewResourceError(`new-resource.mjs: flag "${dutch}" and "${english}" both given`);
  const mapped = head.map((arg) => (flagOf(arg) === english ? `${dutch}${arg.slice(english.length)}` : arg));
  return [...mapped, ...(end === -1 ? [] : argv.slice(end))];
}

// The flag as it is typed: a key of `parseArgs`, not a name of this file.
const ROLES_KEY = 'rollen';

/** @param {readonly string[]} argv */
async function main(argv) {
  const { values, positionals } = parseArgs({
    args: dutchArgs(argv),
    allowPositionals: true,
    options: { [ROLES_KEY]: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
  });
  const [naam, ...rest] = positionals;
  if (naam === undefined || rest.length > 0)
    throw new NewResourceError('usage: pnpm new:resource <name> [--rollen user,admin] [--dry-run]');
  const given = values[ROLES_KEY];
  const p = await plan('.', naam, given === undefined ? {} : { rollen: given.split(',') });
  if (!values['dry-run']) await schrijf('.', p);
  console.log(verslag(p, values['dry-run']).join('\n'));
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof NewResourceError) && !(error instanceof TypeError)) throw error;
    console.error(`new:resource: ${error.message}`);
    process.exitCode = 1;
  }
}
