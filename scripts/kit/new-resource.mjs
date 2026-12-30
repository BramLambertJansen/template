// pnpm new:resource <name>: a resource along the golden path, in two phases.
//  - Without docs/specs/<name>.md: only the spec skeleton (status proposed). With status proposed: refuse.
//  - With an approved spec (with --roles): the skeleton of the build: contract, handlers that return 501, migration with
//    the table pattern, branded ID, queries, screen, route, menu item and texts. No tests: the tester writes those.
// It does not write existing tests (permissions.test.ts, the menu test): it prints the exact change and the main session
// applies it with Edit and names it with a reason in the PR. Tests it cannot change safely it names, to change by hand.
// The entry of the new screen in e2e/screens.ts (spec screen-check) is printed the same way.
// It does write permissions.ts and app.ts: they are no gate; the reviewer checks a new permission or route. When a target
// already exists, it writes nothing.
// Neither does it write test/security/app/resources.ts: it prints the declaration (APP_ROUTES and APP_RESOURCES, samples
// as INVULLEN) and the tester takes it over and fills in the samples. The same holds for the lines of APP_ORACLE in
// test/security/app/oracle.ts: printed, not written.
// Templates in scripts/kit/templates/; check:new-resource proves that the output passes the fast checks of the starter.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { unpluginRouterGeneratorFactory } from '@tanstack/router-plugin';
import * as prettier from 'prettier';
import ts from 'typescript';
import { roles } from '../../src/shared/roles.ts';
import { UI_LANGUAGES } from '../../src/core/shared/language.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { knownFlags } from './flags.mjs';

const TEMPLATES = path.join(import.meta.dirname, 'templates');
// Plural, kebab-case, English, without inflection; the table name with suffixes stays under 63 characters.
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_NAME = 40;
// Paths under /api that core already uses.
const RESERVED = new Set(['api', 'auth', 'dev']);
const PAGE_SIZE = 25;

export class NewResourceError extends Error {}

/**
 * @typedef {{ name: string, Name: string, nameCamel: string, table: string, NAME: string }} Names
 * @typedef {{ filePath: string, content: string, fresh: boolean }} File
 * @typedef {{ filePath: string, search: string, replace: string }} GateChange
 * @typedef {{ phase: 'skeleton' | 'build', files: File[], gates: GateChange[], declaration: GateChange[], byHand: string[] }} Plan
 * @typedef {{ roles?: readonly string[] | undefined, now?: Date }} Options
 */

/** @param {string} name @returns {Names} */
export function names(name) {
  const parts = name.split('-');
  const Name = parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
  const table = parts.join('_');
  return { name, Name, nameCamel: Name.charAt(0).toLowerCase() + Name.slice(1), table, NAME: table.toUpperCase() };
}

/** @param {string} name */
export function checkName(name) {
  if (!NAME.test(name) || name.length > MAX_NAME)
    throw new NewResourceError(
      `'${name}' is not a valid name: plural, kebab-case, English, at most ${String(MAX_NAME)} characters (e.g. invoices)`,
    );
  if (RESERVED.has(name)) throw new NewResourceError(`'${name}' is reserved (/api/${name} exists in core)`);
}

/**
 * Phase from the spec. The status is only read locally; it does not prove that the owner set it.
 * @param {string | null} spec
 * @param {string} name
 * @returns {'skeleton' | 'build'}
 */
export function phase(spec, name) {
  if (spec === null) return 'skeleton';
  const status = /^status:\s*(\S+)/m.exec(spec)?.[1];
  if (status === 'approved') return 'build';
  if (status === 'proposed')
    throw new NewResourceError(
      `docs/specs/${name}.md is proposed: build only once it is approved (the architect sets the status, the merge by the owner is the decision (R-WORK-08))`,
    );
  throw new NewResourceError(
    `docs/specs/${name}.md has status '${status ?? '(none)'}'; the generator builds only when approved`,
  );
}

/**
 * @param {string | undefined} given  e.g. `user,admin`
 * @returns {string[]}
 */
export function parseRoles(given) {
  if (given === undefined || given.trim() === '')
    throw new NewResourceError(`--roles is required (e.g. --roles ${roles.names.join(',')}); there is no default`);
  const list = given.split(',').map((role) => role.trim());
  const unknown = list.filter((role) => roles.parse(role) === null);
  if (unknown.length > 0)
    throw new NewResourceError(`unknown role: ${unknown.join(', ')} (roles: ${roles.names.join(', ')})`);
  if (new Set(list).size !== list.length) throw new NewResourceError(`--roles names a role twice`);
  // Order of the registry (src/shared/roles.ts), so that the permission table does not depend on the order on the command line.
  return roles.names.filter((role) => list.includes(role));
}

/** @param {string} template @param {Names} n */
function fill(template, n) {
  return readFileSync(path.join(TEMPLATES, template), 'utf8')
    .replaceAll('__nameCamel__', n.nameCamel)
    .replaceAll('__Name__', n.Name)
    .replaceAll('__NAME__', n.NAME)
    .replaceAll('__table__', n.table)
    .replaceAll('__name__', n.name);
}

/** @param {string} root @param {string} filePath */
function read(root, filePath) {
  return readFileSync(path.join(root, filePath), 'utf8');
}

/** @param {string} root @param {string} filePath @returns {string | null} */
function readAs(root, filePath) {
  return existsSync(path.join(root, filePath)) ? read(root, filePath) : null;
}

const KIT_PERMISSIONS = 'src/core/shared/permissions.ts';
const KIT_COPY = 'src/core/web/copy';
const APP_COPY = 'src/web/copy';
const APP_FILE = 'src/shared/app.ts';

/**
 * The names the kit has for this resource: its permissions and its text groups, in every file of src/core/web/copy
 * (tests not counted). A missing kit file or folder means none.
 * @param {string} root
 * @param {Names} n
 * @returns {string[]}
 */
function kitNames(root, n) {
  const key = new RegExp(`^\\s*'(${n.name}:[^']+)'\\s*:`, 'gm');
  const permissions = [...(readAs(root, KIT_PERMISSIONS) ?? '').matchAll(key)].map(
    (match) => `kit permission ${String(match[1])} (${KIT_PERMISSIONS})`,
  );
  return [...permissions, ...kitTexts(root, n)];
}

/**
 * @param {string} root
 * @param {Names} n
 * @returns {string[]}
 */
function kitTexts(root, n) {
  if (!existsSync(path.join(root, KIT_COPY))) return [];
  const group = new RegExp(`^  ${n.nameCamel}: `, 'm');
  return readdirSync(path.join(root, KIT_COPY))
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .sort()
    .filter((file) => group.test(read(root, `${KIT_COPY}/${file}`)))
    .map((file) => `kit text group copy.${n.nameCamel} (${KIT_COPY}/${file})`);
}

/**
 * A text group of the app with this name, in ui.ts or in a language file next to it.
 * @param {string} root
 * @param {Names} n
 * @returns {string[]}
 */
function appTexts(root, n) {
  const group = new RegExp(`^  ${n.nameCamel}: `, 'm');
  const files = readdirSync(path.join(root, APP_COPY)).filter(
    (file) => file === 'ui.ts' || UI_LANGUAGES.some((language) => file.endsWith(`.${language}.ts`)),
  );
  return files.some((file) => group.test(read(root, `${APP_COPY}/${file}`))) ? [`texts copy.${n.nameCamel}`] : [];
}

/**
 * What already exists and clashes; empty when the name is free.
 * @param {string} root
 * @param {Names} n
 * @returns {string[]}
 */
export function collisions(root, n) {
  const paths = [
    `src/shared/contracts/${n.name}.ts`,
    `src/api/routes/${n.name}.ts`,
    `src/web/features/${n.name}`,
    `src/web/routes/_app/${n.name}.tsx`,
    `src/web/routes/_app/${n.name}`,
    `src/web/routes/${n.name}.tsx`,
  ].filter((filePath) => existsSync(path.join(root, filePath)));
  const permissions = read(root, 'src/shared/permissions.ts').includes(`'${n.name}:`) ? [`permission ${n.name}:*`] : [];
  const kit = kitNames(root, n);
  const text = appTexts(root, n);
  const table = new RegExp(`\\b(?:table|view)\\s+(?:public|app)\\.${n.table}\\b`, 'i');
  const migrations = readdirSync(path.join(root, 'db/migrations'))
    .filter((file) => table.test(read(root, `db/migrations/${file}`)))
    .map((file) => `table ${n.table} in db/migrations/${file}`);
  return [...paths, ...kit, ...permissions, ...text, ...migrations];
}

/**
 * A timestamp after the last migration (dbmate, UTC).
 * @param {string} root
 * @param {Date} now
 */
export function migrationVersion(root, now) {
  const fresh = now.toISOString().replace(/\D/g, '').slice(0, 14);
  const last = readdirSync(path.join(root, 'db/migrations'))
    .map((file) => /^(\d{14})_/.exec(file)?.[1])
    .filter((version) => version !== undefined)
    .sort()
    .at(-1);
  if (last === undefined || last < fresh) return fresh;
  const next = BigInt(last) + 1n;
  // A version that ends in 60 to 99 is the kit's: take the next round hundred.
  return String(next % 100n >= 60n ? (next / 100n + 1n) * 100n : next);
}

/**
 * Insert `insertion` before the last `anchor` before `until` (or in the whole file). With `from` before the first `anchor` after
 * that declaration: so an insertion lands in that one list, also when another list follows later in the file.
 * @param {{ text: string, filePath: string }} file
 * @param {{ anchor: string, until?: string, from?: string }} spot
 * @param {string} insertion
 */
function insert(file, spot, insertion) {
  if (spot.from !== undefined) {
    const begin = file.text.indexOf(spot.from);
    if (begin < 0)
      throw new NewResourceError(`${file.filePath}: '${spot.from}' not found; add the resource there yourself`);
    const end = file.text.indexOf(spot.anchor, begin);
    if (end < 0)
      throw new NewResourceError(
        `${file.filePath}: '${spot.anchor.trim()}' after '${spot.from}' not found; add the resource there yourself`,
      );
    return file.text.slice(0, end) + insertion + file.text.slice(end);
  }
  const limit = spot.until === undefined ? file.text.length : file.text.indexOf(spot.until);
  const index = limit < 0 ? -1 : file.text.lastIndexOf(spot.anchor, limit);
  if (index < 0)
    throw new NewResourceError(`${file.filePath}: '${spot.anchor.trim()}' not found; add the resource there yourself`);
  return file.text.slice(0, index) + insertion + file.text.slice(index);
}

/**
 * Replace the content of a list `<begin>[ … ]<eind>` with the content plus `extra`.
 * @param {{ text: string, filePath: string }} file
 * @param {RegExp} list  with one group: the content between the brackets
 * @param {string} extra
 */
function extendList(file, list, extra) {
  const match = new RegExp(list, 'd').exec(file.text);
  const spot = match?.indices?.[1];
  if (match?.[1] === undefined || spot === undefined)
    throw new NewResourceError(`${file.filePath}: ${String(list)} not found; add the resource there yourself`);
  const content = match[1].trim().replace(/,$/, '');
  const fresh = content === '' ? extra : `${content}, ${extra}`;
  // By position: an empty list has no content to search for.
  return file.text.slice(0, spot[0]) + fresh + file.text.slice(spot[1]);
}

/**
 * The object literal of `const <name> = { … }`, behind a type annotation, `as const` or `satisfies`.
 * @param {{ text: string, filePath: string }} file
 * @param {string} constName
 */
function objectOf(file, constName) {
  const source = ts.createSourceFile(file.filePath, file.text, ts.ScriptTarget.Latest, true);
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(({ name }) => ts.isIdentifier(name) && name.text === constName);
  let value = declaration?.initializer;
  while (value !== undefined && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression;
  if (value === undefined || !ts.isObjectLiteralExpression(value))
    throw new NewResourceError(`${file.filePath}: 'const ${constName} = {' not found; add the resource there yourself`);
  return value;
}

/**
 * Add `lines` as the last rows between the braces of the constant `constName`, and nowhere else.
 * @param {{ text: string, filePath: string }} file
 * @param {string} constName
 * @param {string} lines
 */
function insertConstant(file, constName, lines) {
  const object = objectOf(file, constName);
  const last = object.properties.at(-1);
  const comma = last !== undefined && !object.properties.hasTrailingComma;
  const close = object.getEnd() - 1;
  const before = file.text.slice(0, close).trimEnd();
  // The comma goes right behind the last row, so never inside a comment that follows it.
  const rows = comma ? `${before.slice(0, last.getEnd())},${before.slice(last.getEnd())}` : before;
  return `${rows}${lines}\n${file.text.slice(close)}`;
}

/** @param {string} text @param {string} filePath */
function file(text, filePath) {
  return { text, filePath };
}

/** @param {string} root @param {Names} n */
function contractsIndex(root, n) {
  const filePath = 'src/shared/contracts/index.ts';
  const namesList = ['List', 'Create', 'Update', 'Delete'].map((kind) => `${n.nameCamel}${kind}Contract`);
  const withImport = insert(
    file(read(root, filePath), filePath),
    { anchor: '\n\n' },
    `\nimport { ${namesList.join(', ')} } from './${n.name}.ts';`,
  );
  return extendList(
    file(withImport, filePath),
    /export const contracts = \[([^\]]*)\] as const;/,
    namesList.join(', '),
  );
}

/** @param {string} root @param {Names} n */
function ids(root, n) {
  const filePath = 'src/shared/ids.ts';
  const lines = `export const ${n.Name}Id = brandedId('${n.Name}Id');\nexport type ${n.Name}Id = z.infer<typeof ${n.Name}Id>;\n`;
  const existing = readAs(root, filePath);
  if (existing !== null) return `${existing.trimEnd()}\n\n${lines}`;
  return [
    "import type { z } from 'zod';",
    "import { brandedId } from '#core/shared/ids.ts';",
    '',
    '// Branded IDs of the app (framework §4, src/core/shared/ids.ts); the columns are in db/ids.json.',
    lines,
  ].join('\n');
}

/** @param {string} root @param {Names} n */
function idsJson(root, n) {
  /** @type {{ brands: Record<string, string> }} */
  const json = JSON.parse(read(root, 'db/ids.json'));
  const column = `public.${n.table}.id`;
  if (column in json.brands) throw new NewResourceError(`db/ids.json: ${column} is already there`);
  return `${JSON.stringify({ ...json, brands: { ...json.brands, [column]: `${n.Name}Id` } }, null, 2)}\n`;
}

/** @param {string} root @param {Names} n */
function limits(root, n) {
  const filePath = 'src/shared/limits.ts';
  const constant = `${n.NAME}_PAGE_SIZE`;
  const withConstant = insert(
    file(read(root, filePath), filePath),
    { anchor: 'export const APP_LIMITS' },
    `// ${n.name} (pnpm new:resource): fixed page size of the list (review table pattern, B4).\nexport const ${constant} = ${String(PAGE_SIZE)};\n`,
  );
  return extendList(file(withConstant, filePath), /export const APP_LIMITS = \{([^}]*)\} as const;/, constant);
}

/**
 * The language of the texts: APP_LANGUAGE in src/shared/app.ts. Dutch without that constant, as in an app from before
 * it.
 * @param {string} root
 * @returns {import('../../src/core/shared/language.ts').UiLanguage}
 */
function appLanguage(root) {
  const content = readAs(root, APP_FILE) ?? '';
  const source = ts.createSourceFile(APP_FILE, content, ts.ScriptTarget.Latest, true);
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(({ name }) => ts.isIdentifier(name) && name.text === 'APP_LANGUAGE');
  if (declaration === undefined && !/\bAPP_LANGUAGE\b/.test(content)) return 'nl';
  let value = declaration?.initializer;
  while (value !== undefined && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression;
  const text = value !== undefined && ts.isStringLiteral(value) ? value.text : undefined;
  const language = UI_LANGUAGES.find((known) => known === text);
  if (language !== undefined) return language;
  throw new NewResourceError(
    `${APP_FILE}: APP_LANGUAGE is not written here as 'en' or 'nl'; the generator has no texts for it, add the resource yourself`,
  );
}

/** @param {string} root @param {Names} n */
function copyUi(root, n) {
  const filePath = `${APP_COPY}/ui.ts`;
  return insert(
    file(read(root, filePath), filePath),
    { from: 'export const copy = {', anchor: '\n} as const;' },
    `\n${fill(`copy.${appLanguage(root)}.ts.tmpl`, n).trimEnd()}`,
  );
}

/**
 * The privacy register: a line for the new table, equal to its row in app.retention from
 * migration.sql.tmpl, before the placeholder `<app-table>`. Without a register (a test copy with only the source files) nothing.
 * @param {string} root @param {Names} n
 * @returns {Record<string, { content: string, fresh: boolean }>}
 */
function privacyRegister(root, n) {
  const filePath = 'docs/operations/privacyregister.md';
  const text = readAs(root, filePath);
  if (text === null) return {};
  const content = insert(
    file(text, filePath),
    { anchor: '| `<app-table>` |' },
    `| \`public.${n.table}\` | — | with the account | app | ${n.name} (pnpm new:resource; fill in the reason from the spec) |\n`,
  );
  return { [filePath]: { content, fresh: false } };
}

/** @param {string} root @param {Names} n */
function nav(root, n) {
  const filePath = 'src/web/lib/nav.ts';
  const text = read(root, filePath);
  const icon = /import \{([^}]*)\} from 'lucide-react';/;
  const withIcon = /\bList\b/.test(icon.exec(text)?.[1] ?? '') ? text : extendList(file(text, filePath), icon, 'List');
  return insert(
    file(withIcon, filePath),
    { from: 'export const navItems', anchor: '\n];' },
    `\n  { label: copy.${n.nameCamel}.title, href: '/${n.name}', permission: '${n.name}:read', icon: List },`,
  );
}

/**
 * permissions.ts and app.ts, which the script writes itself.
 * @param {string} root
 * @param {Names} n
 * @param {readonly string[]} roles
 * @returns {Record<string, string>} path → new content
 */
function permissionAndApp(root, n, roles) {
  const lines = `\n  // ${n.name} (spec docs/specs/${n.name}.md, pnpm new:resource).\n  '${n.name}:read': { roles: [${roles.map((role) => `'${role}'`).join(', ')}] },\n  '${n.name}:write': { roles: [${roles.map((role) => `'${role}'`).join(', ')}] },`;
  const permissions = 'src/shared/permissions.ts';
  return {
    [permissions]: insertConstant(file(read(root, permissions), permissions), 'ownPermissions', lines),
    'src/api/app.ts': app(root, n),
  };
}

/**
 * The changes to print for existing tests, and the notices for what has to be changed by hand.
 * @param {string} root
 * @param {Names} n
 * @param {readonly string[]} roles
 * @returns {{ content: Record<string, string>, byHand: string[] }} content: path → new content
 */
function testChanges(root, n, roles) {
  const testLines = `\n  '${n.name}:read': [${roles.map((role) => `'${role}'`).join(', ')}],\n  '${n.name}:write': [${roles.map((role) => `'${role}'`).join(', ')}],`;
  const test = 'src/shared/permissions.test.ts';
  const menu = menuTest(root, n, roles);
  return {
    content: { [test]: insertConstant(file(read(root, test), test), 'own', testLines), ...menu.content },
    byHand: [...menu.byHand, ...startScreens(root, n, roles)],
  };
}

/** @param {string} root @param {Names} n */
function app(root, n) {
  const filePath = 'src/api/app.ts';
  const routes = ['List', 'Create', 'Update', 'Delete'].map((kind) => `${n.nameCamel}${kind}Route`);
  const withImport = insert(
    file(read(root, filePath), filePath),
    { anchor: '\nimport type { AppServices }' },
    `\nimport { ${routes.join(', ')} } from './routes/${n.name}.ts';`,
  );
  return extendList(file(withImport, filePath), /export const routes = \[([^\]]*)\] as const;/, routes.join(', '));
}

const MENU_TEST = 'src/web/routes.test.tsx';
const START_SCREENS = 'e2e/start-screens.spec.ts';
// A menu list of the menu test: `.toStrictEqual([…])` that starts with Home, on one line or several.
const MENU_LIST = /(?<=\.toStrictEqual\(\[\s*)(?:'Home'|copy\.nav\.home)[^\]]*(?=\]\))/g;

/**
 * The entries of a list with `entry` behind them: the comma goes right behind the last entry, so a comment after it
 * cannot swallow the new one, and a trailing comma leaves no empty place.
 * @param {string} list  the content between the brackets
 * @param {string} entry
 */
function appendEntry(list, entry) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, list);
  let end = 0;
  let comma = -1;
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token === ts.SyntaxKind.CommaToken) comma = scanner.getTokenStart();
    else end = scanner.getTokenEnd();
  }
  const tail = comma < end ? list.slice(end) : list.slice(end, comma) + list.slice(comma + 1);
  return `${list.slice(0, end)},${tail.trimEnd()}\n${entry}`;
}

/**
 * The menu test names the links per role, literally or from `copy.nav`; the new menu item is added for every role from
 * --roles, by its text when the list reads `copy.nav`. The role of an expectation is that of the last `show(…, <role>)`
 * before it.
 * @param {string} root
 * @param {Names} n
 * @param {readonly string[]} roles
 * @returns {{ content: Record<string, string>, byHand: string[] }}
 */
function menuTest(root, n, roles) {
  const text = readAs(root, MENU_TEST);
  if (text === null) return { content: {}, byHand: [] };
  const title = `copy.${n.nameCamel}.title`;
  /** @type {Set<string>} */
  const found = new Set();
  let literal = false;
  const fresh = text.replace(MENU_LIST, (list, index) => {
    const role = [...text.slice(0, Number(index)).matchAll(/show\('[^']*', (\w+)\)/g)].at(-1)?.[1];
    if (role === undefined || !roles.includes(role)) return list;
    found.add(role);
    const reads = list.includes('copy.nav.');
    literal ||= !reads;
    return appendEntry(list, reads ? title : `'${n.name}'`);
  });
  const missing = roles.filter((role) => !found.has(role));
  const byHand = [
    ...(literal
      ? [
          `${MENU_TEST}: a menu list writes its names literally and gets '${n.name}'; the new name has to follow the title (${title}) by hand.`,
        ]
      : []),
    ...(missing.length > 0
      ? [
          `${MENU_TEST}: no menu list recognised for ${missing.join(', ')}; where it expects that menu, add the new item (${title}) by hand.`,
        ]
      : []),
  ];
  return { content: fresh === text ? {} : { [MENU_TEST]: fresh }, byHand };
}

/**
 * The browser test of the start screens names the menu too. An app rewrites that file, so it is named, not changed.
 * @param {string} root
 * @param {Names} n
 * @param {readonly string[]} roles
 * @returns {string[]}
 */
function startScreens(root, n, roles) {
  if (!existsSync(path.join(root, START_SCREENS))) return [];
  return [
    `${START_SCREENS}: where it expects the menu, add copy.${n.nameCamel}.title as the last link by hand, for these roles: ${roles.join(', ')}.`,
  ];
}

const SCREENS = 'e2e/screens.ts';

/**
 * The entry of the new screen in the table of screens (spec screen-check): sign in, make one row through the new API, open
 * the list and return the first row. Without a table in the app there is nothing to change.
 * @param {string} root
 * @param {Names} n
 * @param {string} role  the first role of --roles
 * @returns {{ content: Record<string, string>, byHand: string[] }}
 */
function screenEntry(root, n, role) {
  const text = readAs(root, SCREENS);
  if (text === null) return { content: {}, byHand: [] };
  const entry = `
  '/${n.name}': async ({ page }) => {
    await signInAs(page, '${role}');
    // One row for the list: give here the fields that the spec adds to the create input.
    const headers = { origin: new URL(page.url()).origin };
    const made = await page.request.post('/api/${n.name}', { data: {}, headers });
    if (!made.ok()) throw new Error(\`/api/${n.name} answered \${String(made.status())}\`);
    await page.goto('/${n.name}');
    return page.getByRole('row').nth(1);
  },`;
  const byHand = /\bsignInAs\b/.test(text)
    ? []
    : [`${SCREENS}: the new entry uses signInAs; add it to the imports, from e2e/support/own-account.ts.`];
  return { content: { [SCREENS]: insertConstant(file(text, SCREENS), 'screens', entry) }, byHand };
}

const RESOURCES = 'test/security/app/resources.ts';
// The routes from scripts/kit/templates/contract.ts.tmpl, with the action the suite expects with them.
const ACTIONS = [
  { method: 'GET', behind: '', action: 'list' },
  { method: 'POST', behind: '', action: 'create' },
  { method: 'PATCH', behind: '/:id', action: 'update' },
  { method: 'DELETE', behind: '/:id', action: 'delete' },
];

/**
 * The declaration for the security suite, for what it cannot derive by itself: one line per route in
 * APP_ROUTES and one line in APP_RESOURCES. Every structure is a separate content against the original, so that every
 * change fits the current file on its own. Empty when the file is not there.
 * @param {string} root
 * @param {Names} n
 * @param {readonly string[]} roles
 * @returns {Record<string, string>[]} per change: path → new content
 */
function declarationContent(root, n, roles) {
  const text = readAs(root, RESOURCES);
  if (text === null) return [];
  const role = roles.includes('user') ? 'user' : roles[0];
  if (role === undefined) throw new NewResourceError('No test role for the security suite');
  const routes = ACTIONS.map(
    ({ method, behind, action }) =>
      `\n  '${method} /${n.name}${behind}': { scope: 'owner', resource: '${n.table}', action: '${action}' },`,
  ).join('');
  const line = [
    `\n  // ${n.name} (pnpm new:resource): the tester fills in the samples (INVULLEN), the suite is red until then.`,
    `\n  ${n.table}: {`,
    `\n    table: 'public.${n.table}',`,
    `\n    role: '${role}',`,
    '\n    sample: {',
    '\n      create: {\n        // INVULLEN: valid fields for the create route; the searched field (q) as the first text value\n      },',
    '\n      createSecond: {\n        // INVULLEN: a second, unique valid create input for pagination\n        // With q: put the search field first, without % and _ in create and with both characters in createSecond.\n      },',
    '\n      spoof: {\n        // INVULLEN: another, unique valid create input\n      },',
    '\n      // update: only needed with an update route or an update grant on the table; otherwise it may go.',
    '\n      update: {\n        // INVULLEN: valid fields for the update route\n      },',
    '\n    },',
    `\n    list: 'GET /${n.name}',`,
    '\n  },',
  ].join('');
  const source = file(text, RESOURCES);
  return [
    { [RESOURCES]: insertConstant(source, 'APP_ROUTES', routes) },
    { [RESOURCES]: insertConstant(source, 'APP_RESOURCES', line) },
  ];
}

const ORACLE = 'test/security/app/oracle.ts';

/**
 * The lines for APP_ORACLE: without `<name>:read` and `<name>:write` in the oracle the security suite is red as soon as
 * permissions.ts has them. Separate from resources.ts; empty when oracle.ts is not there.
 * @param {string} root
 * @param {Names} n
 * @param {readonly string[]} roles
 * @returns {Record<string, string>[]} per change: path → new content
 */
function oracleContent(root, n, roles) {
  const text = readAs(root, ORACLE);
  if (text === null) return [];
  const list = roles.map((role) => `'${role}'`).join(', ');
  const lines = `\n  '${n.name}:read': [${list}],\n  '${n.name}:write': [${list}],`;
  return [{ [ORACLE]: insertConstant(file(text, ORACLE), 'APP_ORACLE', lines) }];
}

/**
 * Smallest replacement of whole lines that turns `old` into `new` and occurs exactly once in `old` (for Edit).
 * @param {string} filePath
 * @param {string} old
 * @param {string} fresh
 * @returns {GateChange}
 */
export function hunk(filePath, old, fresh) {
  const a = old.split('\n');
  const b = fresh.split('\n');
  let begin = 0;
  while (begin < a.length && begin < b.length && a[begin] === b[begin]) begin++;
  let end = 0;
  while (end < a.length - begin && end < b.length - begin && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  for (;;) {
    const search = a.slice(begin, a.length - end).join('\n');
    const unique = search.trim() !== '' && old.split(search).length === 2;
    if (unique || (begin === 0 && end === 0))
      return { filePath, search, replace: b.slice(begin, b.length - end).join('\n') };
    if (begin > 0) begin--;
    if (end > 0) end--;
  }
}

/**
 * @param {string} text
 * @param {GateChange} change
 */
export function applyIt(text, change) {
  if (text.split(change.search).length !== 2)
    throw new NewResourceError(`${change.filePath}: the text to replace does not occur exactly once`);
  return text.replace(change.search, () => change.replace);
}

/** @param {string} root @param {string} filePath @param {string} content */
async function formatted(root, filePath, content) {
  if (!/\.(?:ts|tsx|json)$/.test(filePath)) return content;
  const filepath = path.join(root, filePath);
  const config = await prettier.resolveConfig(filepath);
  return prettier.format(content, { ...config, filepath });
}

/**
 * Which files phase 2 creates, changes and prints as a gate change (docs/golden-path.md names them all).
 * @param {Names} n
 * @param {string} version  timestamp of the migration
 */
export function filePlan(n, version) {
  return {
    fresh: [
      `src/shared/contracts/${n.name}.ts`,
      `db/migrations/${version}_${n.table}.sql`,
      `src/api/routes/${n.name}.ts`,
      `src/web/features/${n.name}/queries.ts`,
      `src/web/features/${n.name}/${n.name}-page.tsx`,
      `src/web/routes/_app/${n.name}.tsx`,
    ],
    changed: [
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
    gates: ['src/shared/permissions.test.ts', 'src/web/routes.test.tsx', SCREENS],
    declaration: [RESOURCES, ORACLE],
  };
}

/**
 * @param {string} root
 * @param {Names} n
 * @param {Date} now
 * @returns {Record<string, { content: string, fresh: boolean }>}
 */
function buildFiles(root, n, now) {
  const version = migrationVersion(root, now);
  /** @param {string} content */
  const fresh = (content) => ({ content, fresh: true });
  /** @param {string} content */
  const changed = (content) => ({ content, fresh: false });
  return {
    [`src/shared/contracts/${n.name}.ts`]: fresh(fill('contract.ts.tmpl', n)),
    'src/shared/contracts/index.ts': changed(contractsIndex(root, n)),
    'src/shared/ids.ts': { content: ids(root, n), fresh: !existsSync(path.join(root, 'src/shared/ids.ts')) },
    'src/shared/limits.ts': changed(limits(root, n)),
    'db/ids.json': changed(idsJson(root, n)),
    [`db/migrations/${version}_${n.table}.sql`]: fresh(fill('migration.sql.tmpl', n)),
    [`src/api/routes/${n.name}.ts`]: fresh(fill('route.ts.tmpl', n)),
    [`src/web/features/${n.name}/queries.ts`]: fresh(fill('queries.ts.tmpl', n)),
    [`src/web/features/${n.name}/${n.name}-page.tsx`]: fresh(fill('page.tsx.tmpl', n)),
    [`src/web/routes/_app/${n.name}.tsx`]: fresh(fill('web-route.tsx.tmpl', n)),
    'src/web/copy/ui.ts': changed(copyUi(root, n)),
    'src/web/lib/nav.ts': changed(nav(root, n)),
    ...privacyRegister(root, n),
  };
}

/**
 * The plan, without writing anything (also the basis of --dry-run).
 * @param {string} root
 * @param {string} name
 * @param {Options} [options]
 * @returns {Promise<Plan>}
 */
export async function plan(root, name, options = {}) {
  checkName(name);
  const n = names(name);
  const current = phase(readAs(root, `docs/specs/${name}.md`), name);
  const occupied = collisions(root, n);
  if (occupied.length > 0)
    throw new NewResourceError(`already exists, nothing was written:\n  ${occupied.join('\n  ')}`);
  if (current === 'skeleton') {
    if (options.roles !== undefined)
      throw new NewResourceError('--roles belongs to phase 2; first the spec skeleton and an approved spec');
    return {
      phase: current,
      files: [{ filePath: `docs/specs/${name}.md`, content: fill('spec.md.tmpl', n), fresh: true }],
      gates: [],
      declaration: [],
      byHand: [],
    };
  }
  const roles = parseRoles(options.roles?.join(','));
  const extra = Object.entries(permissionAndApp(root, n, roles)).map(([filePath, content]) => [
    filePath,
    { content, fresh: false },
  ]);
  const raw = { ...buildFiles(root, n, options.now ?? new Date()), ...Object.fromEntries(extra) };
  const files = await Promise.all(
    Object.entries(raw).map(async ([filePath, { content, fresh }]) => ({
      filePath,
      content: await formatted(root, filePath, content),
      fresh,
    })),
  );
  const tests = testChanges(root, n, roles);
  const screen = screenEntry(root, n, String(options.roles?.[0]).trim());
  const byHand = [...tests.byHand, ...screen.byHand];
  const gates = await Promise.all(
    Object.entries({ ...tests.content, ...screen.content }).map(async ([filePath, content]) =>
      hunk(filePath, read(root, filePath), await formatted(root, filePath, content)),
    ),
  );
  const declaration = await Promise.all(
    [...declarationContent(root, n, roles), ...oracleContent(root, n, roles)]
      .flatMap(Object.entries)
      .map(async ([filePath, content]) =>
        hunk(filePath, read(root, filePath), await formatted(root, filePath, content)),
      ),
  );
  return { phase: current, files, gates, declaration, byHand };
}

/**
 * src/web/routeTree.gen.ts again, with the generator of the already installed router plugin, without Vite. The same
 * options as in vite.config.ts; test/rails/new-resource.test.ts proves that the output equals the committed one.
 * @param {string} root
 * @param {string} [out]
 */
export async function routeTree(root, out = path.join(root, 'src/web/routeTree.gen.ts')) {
  // The generator writes via a temporary file and renames it; that only works within one file system.
  const tmpDir = mkdtempSync(path.join(path.dirname(out), '.route-tree-'));
  try {
    const plugins = unpluginRouterGeneratorFactory(
      {
        target: 'react',
        routesDirectory: path.join(root, 'src/web/routes'),
        generatedRouteTree: out,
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
export async function write(root, p) {
  for (const { filePath, content } of p.files) {
    mkdirSync(path.dirname(path.join(root, filePath)), { recursive: true });
    writeFileSync(path.join(root, filePath), content);
  }
  const routes = p.files
    .map(({ filePath }) => /^src\/web\/routes\/(.+)\.tsx$/.exec(filePath)?.[1])
    .filter((id) => id !== undefined);
  if (routes.length === 0) return;
  await routeTree(root);
  // The generator catches its own errors (console.error); without the new route the tree is not updated.
  const tree = read(root, 'src/web/routeTree.gen.ts');
  const missing = routes.filter((id) => !tree.includes(`'/${id}'`));
  if (missing.length > 0) throw new Error(`src/web/routeTree.gen.ts misses ${missing.join(', ')}; see the error above`);
}

/** @param {Plan} p @param {boolean} trial */
function report(p, trial) {
  const heading = trial ? 'Plan (--dry-run, nothing was written):' : 'Written:';
  const lines = [heading, ...p.files.map(({ filePath, fresh }) => `  ${fresh ? 'new    ' : 'changed'} ${filePath}`)];
  if (p.phase === 'skeleton')
    return [
      ...lines,
      '',
      'Fill in the spec; build only once it is approved (the architect sets the status, the merge by the owner is the decision (R-WORK-08)). Then run again with --roles.',
    ];
  /** @param {GateChange} w */
  const block = ({ filePath, search, replace }) => ['', `--- ${filePath}`, 'replace:', search, 'with:', replace];
  const gates = p.gates.flatMap(block);
  const declaration =
    p.declaration.length === 0
      ? []
      : [
          '',
          'Security suite: the tester sets this declaration with Edit and fills in the samples (INVULLEN); the lines for APP_ORACLE (test/security/app/oracle.ts) go along unchanged:',
          ...p.declaration.flatMap(block),
        ];
  return [
    ...lines,
    ...(!trial && p.files.some(({ filePath }) => filePath.startsWith('src/web/routes/'))
      ? ['  changed src/web/routeTree.gen.ts']
      : []),
    '',
    'Existing tests and the table of screens: make these changes with Edit and name a changed test with a reason in the PR:',
    ...gates,
    ...(p.byHand.length === 0 ? [] : ['', 'Change by hand, also with a reason in the PR:', ...p.byHand]),
    ...declaration,
    '',
    'Then: pnpm db:generate (runner), pnpm typecheck and pnpm lint. The tester writes the tests; the handlers return 501 until then.',
  ];
}

/** @param {readonly string[]} argv */
async function main(argv) {
  const { values, positionals } = parseArgs({
    args: knownFlags('new-resource.mjs', argv, ['--roles', '--roles=', '--dry-run']),
    allowPositionals: true,
    options: { roles: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
  });
  const [name, ...rest] = positionals;
  if (name === undefined || rest.length > 0)
    throw new NewResourceError('usage: pnpm new:resource <name> [--roles user,admin] [--dry-run]');
  const given = values.roles;
  const p = await plan('.', name, given === undefined ? {} : { roles: given.split(',') });
  if (!values['dry-run']) await write('.', p);
  console.log(report(p, values['dry-run']).join('\n'));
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
