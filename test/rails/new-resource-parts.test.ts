import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { applyIt, plan } from '../../scripts/kit/new-resource.mjs';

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

const NEW_ROWS = { 'kit-probe-notes:read': ['user'], 'kit-probe-notes:write': ['user'] };
const NEW_PERMISSIONS = { 'kit-probe-notes:read': { roles: ['user'] }, 'kit-probe-notes:write': { roles: ['user'] } };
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
    return { error: null, plan: await plan(root, 'kit-probe-notes', { roles: ['user'] }) };
  } catch (error) {
    return { error: String(error), plan: null };
  }
}

const written = (result: Awaited<ReturnType<typeof planned>>, file: string) =>
  result.plan?.files.find((entry) => entry.filePath === file)?.content ?? '';

describe('the generator writes to the app part (kit-app-parts/AC-20)', () => {
  test.each(LAYOUTS)('kit-app-parts/AC-20: the rows land in ownPermissions and own with $layout', async (fixture) => {
    const root = copyRepo('kit-probe-notes', fixture.constants);

    const result = await planned(root);

    expect(result.error).toBeNull();
    const source = written(result, PERMISSIONS);
    expect(constant(source, 'ownPermissions')).toStrictEqual({ ...fixture.permissions, ...NEW_PERMISSIONS });
    expect(constant(source, 'kitGrants')).toStrictEqual(fixture.kitGrants);
    const gate = result.plan?.gates.find((change) => change.filePath === PERMISSIONS_TEST);
    expect(gate).toBeDefined();
    if (gate === undefined) return;
    const testSource = applyIt(permissionsTest(fixture.constants), gate);
    expect(constant(testSource, 'own')).toStrictEqual({ ...fixture.own, ...NEW_ROWS });
    expect(constant(testSource, 'ownRoles')).toStrictEqual(fixture.ownRoles);
    expect(constant(testSource, 'mfaRoles')).toStrictEqual(['admin']);
  });

  test('kit-app-parts/AC-20: adds to lists that start with a spread and to an empty APP_LIMITS', async () => {
    const root = copyRepo('kit-probe-notes', {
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
    expect(contracts).toContain('kitProbeNotesListContract');
    const routes = constant(written(result, APP), 'routes');
    expect(routes).toContain('...kitRoutes');
    expect(routes).toContain('kitProbeNotesListRoute');
    expect(constant(written(result, LIMITS), 'APP_LIMITS')).toStrictEqual({
      KIT_PROBE_NOTES_PAGE_SIZE: 'KIT_PROBE_NOTES_PAGE_SIZE',
    });
    const ui = written(result, UI);
    expect(ui).toContain('...overrideTexts(designSystemTexts, {})');
    expect(ui).toMatch(/^ {2}kitProbeNotes: \{$/m);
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

const SECURITY_ORACLE = 'test/security/app/oracle.ts';
const SECURITY_RESOURCES = 'test/security/app/resources.ts';
const EMPTY_WITH_COMMENT = '{\n  // none yet\n}';

interface SecurityConstants {
  readonly APP_ORACLE: string;
  readonly APP_ROUTES: string;
  readonly APP_RESOURCES: string;
}

const oracleFile = ({ APP_ORACLE }: SecurityConstants) => `import type { Role } from '../../../src/shared/roles.ts';

export const APP_ORACLE = ${APP_ORACLE} as const satisfies Readonly<Record<string, readonly Role[]>>;
// Kit permission → own roles that have it.
export const APP_ROLE_GRANTS = {
  'app.use': ['auditor'],
  'design-system:read': ['auditor'],
} as const satisfies Readonly<Record<string, readonly string[]>>;
export const APP_MFA_ROLES = ['auditor'] as const satisfies readonly string[];
`;

const resourcesFile = ({
  APP_ROUTES,
  APP_RESOURCES,
}: SecurityConstants) => `import type { RouteSample } from '../fixtures.ts';
import type { ResourceRegel, RouteKlasse } from '../resources.ts';

export const APP_ROUTES: Readonly<Record<string, RouteKlasse>> = ${APP_ROUTES};

export const APP_RESOURCES: Readonly<Record<string, ResourceRegel>> = ${APP_RESOURCES};

export const APP_SAMPLES: Readonly<Record<string, RouteSample>> = {
  'POST /files': { params: {}, invoer: { filename: 'a.pdf' } },
};
`;

const SECURITY_LAYOUTS = [
  {
    layout: 'the three constants filled',
    constants: {
      APP_ORACLE: "{\n  'files:read': ['user', 'admin'],\n}",
      APP_ROUTES: "{\n  'GET /files': { scope: 'admin' },\n}",
      APP_RESOURCES:
        "{\n  files: { tabel: 'public.files', sample: { create: {}, createTweede: {} }, lijst: 'GET /files' },\n}",
    },
  },
  {
    layout: 'the three constants empty on one line',
    constants: { APP_ORACLE: '{}', APP_ROUTES: '{}', APP_RESOURCES: '{}' },
  },
  {
    layout: 'the three constants empty with a comment over several lines',
    constants: { APP_ORACLE: EMPTY_WITH_COMMENT, APP_ROUTES: EMPTY_WITH_COMMENT, APP_RESOURCES: EMPTY_WITH_COMMENT },
  },
];

/** Every top-level statement as text, without the constants named in `except`. */
function otherStatements(text: string, except: readonly string[]): string[] {
  const source = ts.createSourceFile('file.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  return source.statements
    .filter(
      (statement) =>
        !ts.isVariableStatement(statement) ||
        !statement.declarationList.declarations.some(({ name }) => except.includes(name.getText())),
    )
    .map((statement) => statement.getText());
}

const rowsOf = (text: string, name: string) => z.record(z.string(), z.unknown()).parse(constant(text, name));

// CHANGED (english-conversion-identifiers/AC-36): the printed rows use the fields and values of D6.
const route = (action: string) => ({ scope: 'owner', resource: 'kit_probe_notes', action });
const NOTES_ROUTES = {
  'GET /kit-probe-notes': route('list'),
  'POST /kit-probe-notes': route('create'),
  'PATCH /kit-probe-notes/:id': route('update'),
  'DELETE /kit-probe-notes/:id': route('delete'),
};
const NOTES_RESOURCE = {
  // CHANGED (english-conversion-identifiers/AC-36)
  table: 'public.kit_probe_notes',
  role: 'user',
  sample: { create: {}, createSecond: {}, spoof: {}, update: {} },
  list: 'GET /kit-probe-notes',
};

async function securityPlan(constants: SecurityConstants) {
  const root = copyRepo('kit-probe-notes', { ownPermissions: '{}', kitGrants: '{}', own: '{}', ownRoles: '{}' });
  write(root, SECURITY_ORACLE, oracleFile(constants));
  write(root, SECURITY_RESOURCES, resourcesFile(constants));
  const result = await planned(root);
  expect(result.error).toBeNull();
  const changes = result.plan?.declaration ?? [];
  expect(changes.map(({ filePath }) => filePath)).toStrictEqual([
    SECURITY_RESOURCES,
    SECURITY_RESOURCES,
    SECURITY_ORACLE,
  ]);
  return changes;
}

describe('the generator adds the security rows to the app part (kit-app-parts/AC-76)', () => {
  test.each(SECURITY_LAYOUTS)('kit-app-parts/AC-76: APP_ORACLE gets its rows with $layout', async ({ constants }) => {
    const changes = await securityPlan(constants);
    const before = oracleFile(constants);

    const after = changes.filter(({ filePath }) => filePath === SECURITY_ORACLE).reduce(applyIt, before);

    expect(constant(after, 'APP_ORACLE')).toStrictEqual({ ...rowsOf(before, 'APP_ORACLE'), ...NEW_ROWS });
    expect(otherStatements(after, ['APP_ORACLE'])).toStrictEqual(otherStatements(before, ['APP_ORACLE']));
  });

  test.each(SECURITY_LAYOUTS)(
    'kit-app-parts/AC-76: APP_ROUTES and APP_RESOURCES get their rows, in either order, with $layout',
    async ({ constants }) => {
      const changes = (await securityPlan(constants)).filter(({ filePath }) => filePath === SECURITY_RESOURCES);
      const before = resourcesFile(constants);

      const after = changes.reduce(applyIt, before);
      const reversed = [...changes].reverse().reduce(applyIt, before);

      expect(reversed).toBe(after);
      expect(constant(after, 'APP_ROUTES')).toStrictEqual({ ...rowsOf(before, 'APP_ROUTES'), ...NOTES_ROUTES });
      expect(constant(after, 'APP_RESOURCES')).toStrictEqual({
        ...rowsOf(before, 'APP_RESOURCES'),
        kit_probe_notes: NOTES_RESOURCE,
      });
      const added = ['APP_ROUTES', 'APP_RESOURCES'];
      expect(otherStatements(after, added)).toStrictEqual(otherStatements(before, added));
    },
  );
});
