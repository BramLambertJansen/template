import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, describe, expect, test } from 'vitest';
import { pasToe, plan } from '../../scripts/kit/new-resource.mjs';

// kit-app-parts/AC-20 and AC-45: pnpm new:resource on a repo with a kit part and an app part. The permission files, their
// test and the screen texts are written here in the fixed new form of the spec, not copied from this repo.

const PERMISSIONS = 'src/shared/permissions.ts';
const PERMISSIONS_TEST = 'src/shared/permissions.test.ts';
const LIMITS = 'src/shared/limits.ts';
const CONTRACTS = 'src/shared/contracts/index.ts';
const APP = 'src/api/app.ts';
const UI = 'src/web/copy/ui.ts';

const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/core/shared/permissions.ts',
  'src/core/web/copy/design-system.ts',
  CONTRACTS,
  LIMITS,
  APP,
  'src/web/lib/nav.ts',
];

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

interface Constants {
  readonly ownPermissions: string;
  readonly kitGrants: string;
  readonly own: string;
  readonly ownRoles: string;
}

function permissionsFile({ ownPermissions, kitGrants }: Constants): string {
  return `import { definePermissions } from '#core/shared/can.ts';
import { roles } from '#shared/roles.ts';

const ownPermissions = ${ownPermissions} as const;
// Kit permissions for own roles, for example { auditor: ['design-system:read'] }.
const kitGrants = ${kitGrants} as const;
export const permissions = definePermissions(roles, ownPermissions, kitGrants);

export type Permission = (typeof permissions.names)[number];
export const { can, check } = permissions;
`;
}

function permissionsTest({ own, ownRoles }: Constants): string {
  return `import { expect, test } from 'vitest';
import { joinExpected, kitExpected } from '#core/shared/permissions.test-helper.ts';
import { permissions } from './permissions.ts';

const own: Record<string, readonly string[]> = ${own};
const ownRoles: Record<string, readonly string[]> = ${ownRoles};
const mfaRoles: readonly string[] = ['admin'];
const expected = joinExpected(kitExpected, own, ownRoles);

const entries = Object.entries(expected);

test.each(entries)('%s', (name) => {
  expect(permissions.names).toContain(name);
  expect(mfaRoles).toContain('admin');
});
`;
}

const UI_FILE = `import { designSystemTexts } from '#core/web/copy/design-system.ts';
import { overrideTexts } from '#core/web/copy/override.ts';

export const copy = {
  ...overrideTexts(designSystemTexts, {}),
  home: { title: 'Home' },
} as const;
`;

function write(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function replaced(text: string, search: RegExp, value: string): string {
  expect(text).toMatch(search);
  return text.replace(search, value);
}

/** A repo for the generator with an approved spec for `name`. */
function copyRepo(name: string, constants: Constants): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-parts-'));
  dirs.push(root);
  for (const file of NEEDED) cpSync(file, path.join(root, file), { recursive: true });
  write(root, PERMISSIONS, permissionsFile(constants));
  write(root, PERMISSIONS_TEST, permissionsTest(constants));
  write(root, UI, UI_FILE);
  write(root, `docs/specs/${name}.md`, `---\nstatus: approved\nnamespace: ${name}\n---\n\n# ${name}\n`);
  return root;
}

function literal(node: ts.Expression): unknown {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))
    return literal(node.expression);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal);
  if (!ts.isObjectLiteralExpression(node)) return node.getText();
  return Object.fromEntries(
    node.properties.map((property) => {
      if (ts.isShorthandPropertyAssignment(property)) return [property.name.text, property.name.text];
      if (!ts.isPropertyAssignment(property)) return [property.getText(), null];
      const key = property.name;
      return [
        ts.isStringLiteralLike(key) || ts.isIdentifier(key) ? key.text : key.getText(),
        literal(property.initializer),
      ];
    }),
  );
}

/** The value of the constant `name` in `text`, as plain data; a spread in a list shows as its source text. */
function constant(text: string, name: string): unknown {
  const source = ts.createSourceFile('file.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (declaration.name.getText() === name && declaration.initializer !== undefined)
        return literal(declaration.initializer);
    }
  }
  return `constant ${name} not found`;
}

const NEW_ROWS = { 'notes:read': ['user'], 'notes:write': ['user'] };
const NEW_PERMISSIONS = { 'notes:read': { roles: ['user'] }, 'notes:write': { roles: ['user'] } };
const ME = { 'me:read': { roles: ['user', 'admin'] } };

const LAYOUTS = [
  {
    layout: 'kitGrants and ownRoles filled over several lines',
    constants: {
      ownPermissions: "{\n  'me:read': { roles: ['user', 'admin'] },\n}",
      kitGrants: "{\n  auditor: ['design-system:read'],\n  planner: ['app.use'],\n}",
      own: "{\n  'me:read': ['user', 'admin'],\n}",
      ownRoles: "{\n  'design-system:read': ['auditor'],\n  'app.use': ['auditor', 'planner'],\n}",
    },
    kitGrants: { auditor: ['design-system:read'], planner: ['app.use'] },
    ownRoles: { 'design-system:read': ['auditor'], 'app.use': ['auditor', 'planner'] },
    permissions: ME,
    own: { 'me:read': ['user', 'admin'] },
  },
  {
    layout: 'kitGrants and ownRoles filled on one line',
    constants: {
      ownPermissions: "{\n  'me:read': { roles: ['user', 'admin'] },\n}",
      kitGrants: "{ auditor: ['design-system:read'] }",
      own: "{\n  'me:read': ['user', 'admin'],\n}",
      ownRoles: "{ 'design-system:read': ['auditor'] }",
    },
    kitGrants: { auditor: ['design-system:read'] },
    ownRoles: { 'design-system:read': ['auditor'] },
    permissions: ME,
    own: { 'me:read': ['user', 'admin'] },
  },
  {
    layout: 'ownPermissions and own filled on one line, without a trailing comma',
    constants: {
      ownPermissions: "{ 'me:read': { roles: ['user', 'admin'] } }",
      kitGrants: '{}',
      own: "{ 'me:read': ['user', 'admin'] }",
      ownRoles: '{}',
    },
    kitGrants: {},
    ownRoles: {},
    permissions: ME,
    own: { 'me:read': ['user', 'admin'] },
  },
  {
    layout: 'a comment behind a last row without a comma',
    constants: {
      ownPermissions: "{\n  'me:read': { roles: ['user', 'admin'] } // the own account\n}",
      kitGrants: '{}',
      own: "{\n  'me:read': ['user', 'admin'] // the own account\n}",
      ownRoles: '{}',
    },
    kitGrants: {},
    ownRoles: {},
    permissions: ME,
    own: { 'me:read': ['user', 'admin'] },
  },
  {
    layout: 'an empty ownPermissions and own on one line',
    constants: { ownPermissions: '{}', kitGrants: '{}', own: '{}', ownRoles: '{}' },
    kitGrants: {},
    ownRoles: {},
    permissions: {},
    own: {},
  },
];

/** The plan, with a refusal as a value, so that it fails on the assertion on `error`. */
async function planned(root: string) {
  try {
    return { error: null, plan: await plan(root, 'notes', { rollen: ['user'] }) };
  } catch (error) {
    return { error: String(error), plan: null };
  }
}

const written = (result: Awaited<ReturnType<typeof planned>>, file: string) =>
  result.plan?.bestanden.find((entry) => entry.pad === file)?.inhoud ?? '';

describe('the generator writes to the app part (kit-app-parts/AC-20)', () => {
  test.each(LAYOUTS)('kit-app-parts/AC-20: the rows land in ownPermissions and own with $layout', async (fixture) => {
    const root = copyRepo('notes', fixture.constants);

    const result = await planned(root);

    expect(result.error).toBeNull();
    const source = written(result, PERMISSIONS);
    expect(constant(source, 'ownPermissions')).toStrictEqual({ ...fixture.permissions, ...NEW_PERMISSIONS });
    expect(constant(source, 'kitGrants')).toStrictEqual(fixture.kitGrants);
    const gate = result.plan?.gates.find((change) => change.pad === PERMISSIONS_TEST);
    expect(gate).toBeDefined();
    if (gate === undefined) return;
    const testSource = pasToe(permissionsTest(fixture.constants), gate);
    expect(constant(testSource, 'own')).toStrictEqual({ ...fixture.own, ...NEW_ROWS });
    expect(constant(testSource, 'ownRoles')).toStrictEqual(fixture.ownRoles);
    expect(constant(testSource, 'mfaRoles')).toStrictEqual(['admin']);
  });

  test('kit-app-parts/AC-20: adds to lists that start with a spread and to an empty APP_LIMITS', async () => {
    const root = copyRepo('notes', {
      ownPermissions: '{}',
      kitGrants: '{}',
      own: '{}',
      ownRoles: '{}',
    });
    const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
    write(root, CONTRACTS, replaced(read(CONTRACTS), /export const contracts = \[/, '$&...kitContracts, '));
    write(root, APP, replaced(read(APP), /export const routes = \[/, '$&...kitRoutes, '));
    write(
      root,
      LIMITS,
      replaced(read(LIMITS), /export const APP_LIMITS = \{[^}]*\} as const;/, 'export const APP_LIMITS = {} as const;'),
    );

    const result = await planned(root);

    expect(result.error).toBeNull();
    const contracts = constant(written(result, CONTRACTS), 'contracts');
    expect(contracts).toContain('...kitContracts');
    expect(contracts).toContain('notesListContract');
    const routes = constant(written(result, APP), 'routes');
    expect(routes).toContain('...kitRoutes');
    expect(routes).toContain('notesListRoute');
    expect(constant(written(result, LIMITS), 'APP_LIMITS')).toStrictEqual({ NOTES_PAGE_SIZE: 'NOTES_PAGE_SIZE' });
    const ui = written(result, UI);
    expect(ui).toContain('...overrideTexts(designSystemTexts, {})');
    expect(ui).toMatch(/^ {2}notes: \{$/m);
  });
});

function contents(root: string): Record<string, string> {
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) =>
    statSync(path.join(root, file)).isFile(),
  );
  return Object.fromEntries(files.sort().map((file) => [file, readFileSync(path.join(root, file), 'utf8')]));
}

describe('the generator refuses a name the kit has (kit-app-parts/AC-45)', () => {
  const script = path.resolve('scripts/kit/new-resource.mjs');

  test.each([
    { name: 'schillen', says: [/schillen/, /text|copy\./i] },
    { name: 'design-system', says: [/design-system:read/] },
  ])('kit-app-parts/AC-45: refuses $name, names what the kit has and writes nothing', ({ name, says }) => {
    const root = copyRepo(name, { ownPermissions: '{}', kitGrants: '{}', own: '{}', ownRoles: '{}' });
    const before = contents(root);

    const run = spawnSync(process.execPath, [script, name, '--rollen', 'user'], { cwd: root, encoding: 'utf8' });

    expect(run.status, run.stdout).toBe(1);
    for (const pattern of says) expect(run.stderr).toMatch(pattern);
    expect(contents(root)).toStrictEqual(before);
  });
});
