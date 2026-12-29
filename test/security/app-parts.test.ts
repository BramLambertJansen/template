import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { baseRoles, defineRoles } from '../../src/core/shared/roles.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import type { AppRoute, Source, RouteSample } from './fixtures.ts';
import { joinOracle, joinSuite, type OracleParts, type SuitePart } from './join.ts';
import type { ResourceRow, RouteClass } from './resources.ts';

// The security suite in a kit part and an app part (spec kit-and-app-parts, PR 3). It ships to every app, so it uses
// fake parts and never the rows of the repo. Unit test without a database: fixtures.ts reads APP_ORIGIN on load, so
// stub first and then import dynamically. The source checks parse with the TypeScript AST; each has a counter-example.

let fixtures: typeof import('./fixtures.ts');
let checks: typeof import('./controles.ts');
beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  fixtures = await import('./fixtures.ts');
  checks = await import('./controles.ts');
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const register = defineRoles({ auditor: { beheer: true }, planner: { beheer: false } });

const KIT_ORACLE: OracleParts['kit'] = {
  oracle: {
    'app.use': ['user', 'admin'],
    'me:read': ['user', 'admin'],
    'accounts:read': ['admin'],
    'design-system:read': ['admin'],
  },
  mfaRoles: ['admin'],
};

const EMPTY_APP: OracleParts['app'] = { oracle: {}, roleGrants: {}, mfaRoles: [] };

const oracleWith = (app: Partial<OracleParts['app']>) => () =>
  joinOracle(register, { kit: KIT_ORACLE, app: { ...EMPTY_APP, ...app } });

const sample: RouteSample = { params: {}, input: { name: 'x' } };
const row = (table: string): ResourceRow => ({
  table,
  sample: { create: { label: 'a' }, createSecond: { label: 'b' } },
  list: 'GET /rows',
});
const ownAccount: RouteClass = { scope: 'own-account' };

const KIT_SUITE: SuitePart = {
  routes: { 'GET /me': ownAccount, 'PATCH /me': ownAccount },
  resources: { security_probes: row('public.security_probes'), accounts: row('public.accounts') },
  samples: { 'POST /only-sample': sample },
};

const suiteWith = (app: Partial<SuitePart>) => () =>
  joinSuite(KIT_SUITE, { routes: {}, resources: {}, samples: {}, ...app });

function messageOf(call: () => unknown): string {
  try {
    call();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'no error';
}

function sourceOf(oracle: Pick<Source, 'oracle' | 'mfaRoles'>): Source {
  return { register, ...oracle };
}

const outcomes = (source: Source): unknown[] =>
  fixtures
    .actorKinds(source)
    .flatMap(({ kind: soort }) =>
      Object.keys(source.oracle).map((name) => [soort, name, fixtures.expectedOutcome(soort, name, source)]),
    );

describe('refusals of the joins', () => {
  test.each([
    {
      name: 'own permissions with a kit key',
      call: oracleWith({ oracle: { 'me:read': ['user'], 'notes:read': ['user'], 'accounts:read': ['admin'] } }),
      message: 'joinOracle: APP_ORACLE names a kit permission: me:read, accounts:read',
    },
    {
      name: 'base roles as own MFA roles',
      call: oracleWith({ mfaRoles: ['admin', 'auditor', 'user'] }),
      message: 'joinOracle: APP_MFA_ROLES names a base role: admin, user',
    },
    {
      name: 'own classes for kit routes',
      call: suiteWith({ routes: { 'PATCH /me': ownAccount, 'GET /notes': ownAccount, 'GET /me': ownAccount } }),
      message: 'joinSuite: APP_ROUTES names a kit route: PATCH /me, GET /me',
    },
    {
      name: 'own rows with the key of a kit resource',
      call: suiteWith({ resources: { accounts: row('public.a'), security_probes: row('public.b') } }),
      message: 'joinSuite: APP_RESOURCES names a kit resource: accounts, security_probes',
    },
    {
      name: 'own samples for kit routes',
      call: suiteWith({ samples: { 'POST /only-sample': sample, 'GET /me': sample } }),
      message: 'joinSuite: APP_SAMPLES names a kit route: POST /only-sample, GET /me',
    },
  ])('kit-app-parts/AC-32: $name throw with every key', ({ call, message }) => {
    expect(messageOf(call)).toBe(message);
  });

  test('kit-app-parts/AC-63: a grant for a permission outside the kit oracle throws, also an own one', () => {
    const call = oracleWith({
      oracle: { 'files:read': ['user'] },
      roleGrants: { 'files:read': ['auditor'], 'app.use': ['auditor'], 'nope:read': ['auditor'] },
    });

    expect(messageOf(call)).toBe(
      'joinOracle: APP_ROLE_GRANTS names a permission outside the kit: files:read, nope:read',
    );
  });

  test('kit-app-parts/AC-63: a grant that names a role twice gives the outcomes of naming it once', () => {
    const granted = (roles: readonly string[]) =>
      sourceOf(oracleWith({ roleGrants: { 'design-system:read': roles }, mfaRoles: ['auditor'] })());
    const once = granted(['auditor']);
    const twice = granted(['auditor', 'auditor']);

    expect(outcomes(twice)).toStrictEqual(outcomes(once));
    expect(fixtures.adminRolesWith('design-system:read', twice)).toStrictEqual(['admin', 'auditor']);
  });

  test('kit-app-parts/AC-64: a grant for user or admin throws with permission and role', () => {
    const call = oracleWith({
      roleGrants: { 'accounts:read': ['auditor', 'user'], 'design-system:read': ['admin'] },
    });

    expect(messageOf(call)).toBe(
      'joinOracle: APP_ROLE_GRANTS names a base role: accounts:read (user), design-system:read (admin)',
    );
  });

  test.each([
    {
      constant: 'APP_ORACLE',
      call: oracleWith({ oracle: { 'files:read': ['user', 'ghost'], 'files:write': ['phantom'] } }),
      offenders: 'files:read (ghost), files:write (phantom)',
    },
    {
      constant: 'APP_ROLE_GRANTS',
      call: oracleWith({ roleGrants: { 'app.use': ['ghost'], 'me:read': ['auditor', 'phantom'] } }),
      offenders: 'app.use (ghost), me:read (phantom)',
    },
    {
      constant: 'APP_MFA_ROLES',
      call: oracleWith({ mfaRoles: ['ghost', 'auditor', 'phantom'] }),
      offenders: 'ghost, phantom',
    },
  ])('kit-app-parts/AC-65: a role outside the registry in $constant throws', ({ constant, call, offenders }) => {
    expect(messageOf(call)).toBe(`joinOracle: ${constant} names a role outside the registry: ${offenders}`);
  });

  test('kit-app-parts/AC-66: an own resource for the table of a kit resource throws with key and table', () => {
    const call = suiteWith({
      resources: {
        probes: row('public.security_probes'),
        notes: row('public.notes'),
        people: row('public.accounts'),
      },
    });

    expect(messageOf(call)).toBe(
      'joinSuite: APP_RESOURCES names the table of a kit resource: probes (public.security_probes), people (public.accounts)',
    );
  });

  test('kit-app-parts/AC-66: an own resource for another table passes', () => {
    const joined = suiteWith({ resources: { notes: row('public.notes') } })();

    expect(joined.resources.notes).toStrictEqual(row('public.notes'));
  });

  test('kit-app-parts/AC-67: an own sample for a kit route without a kit sample throws with the route', () => {
    expect(messageOf(suiteWith({ samples: { 'PATCH /me': sample } }))).toBe(
      'joinSuite: APP_SAMPLES names a kit route: PATCH /me',
    );
  });

  test('kit-app-parts/AC-67: an own sample for an own route passes', () => {
    const joined = suiteWith({ routes: { 'POST /notes': ownAccount }, samples: { 'POST /notes': sample } })();

    expect(joined.samples['POST /notes']).toStrictEqual(sample);
  });
});

describe('the joined parts', () => {
  test('kit-app-parts/AC-33: a granted own beheer role needs MFA for design-system:read', () => {
    const source = sourceOf(
      oracleWith({
        roleGrants: { 'app.use': ['auditor', 'planner'], 'design-system:read': ['auditor'] },
        mfaRoles: ['auditor'],
      })(),
    );

    expect(fixtures.expectedOutcome('auditorZonderMfa', 'design-system:read', source)).toStrictEqual({
      permitted: false,
      status: 403,
      code: 'MFA_REQUIRED',
    });
    expect(fixtures.expectedOutcome('auditorMfa', 'design-system:read', source)).toStrictEqual({ permitted: true });
    expect(fixtures.appUseDifference(source)).toStrictEqual([]);
    expect(fixtures.adminDifference(source)).toStrictEqual([]);
  });

  test('kit-app-parts/AC-33: an own role that is missing in the app part is reported by name', () => {
    const source = sourceOf(oracleWith({ roleGrants: { 'app.use': ['planner'] } })());

    expect(fixtures.appUseDifference(source)).toStrictEqual(['auditor']);
    expect(fixtures.adminDifference(source)).toStrictEqual(['auditor']);
  });

  test('kit-app-parts/AC-68: rows named constructor are ordinary rows', () => {
    const oracle = oracleWith({ oracle: { constructor: ['user'] } })();
    const suite = suiteWith({
      routes: { constructor: ownAccount },
      resources: { constructor: row('public.constructor') },
      samples: { constructor: sample },
    })();

    expect(Object.entries(oracle.oracle).at(-1)).toStrictEqual(['constructor', ['user']]);
    expect(Object.keys(suite.routes).at(-1)).toBe('constructor');
    expect(Object.keys(suite.resources).at(-1)).toBe('constructor');
    expect(Object.keys(suite.samples).at(-1)).toBe('constructor');
  });

  test('kit-app-parts/AC-68: a grant for constructor is a permission outside the kit', () => {
    expect(messageOf(oracleWith({ roleGrants: { constructor: ['auditor'] } }))).toBe(
      'joinOracle: APP_ROLE_GRANTS names a permission outside the kit: constructor',
    );
  });

  test('kit-app-parts/AC-69: with an empty app part the joins give exactly the kit part', () => {
    expect(oracleWith({})()).toStrictEqual({ oracle: KIT_ORACLE.oracle, mfaRoles: KIT_ORACLE.mfaRoles });
    expect(suiteWith({})()).toStrictEqual(KIT_SUITE);
  });

  test('kit-app-parts/AC-69: with a filled app part the rows follow the kit rows and no argument changes', () => {
    const parts: OracleParts = {
      kit: KIT_ORACLE,
      app: { oracle: { 'notes:read': ['user'] }, roleGrants: { 'me:read': ['planner'] }, mfaRoles: ['auditor'] },
    };
    const own: SuitePart = {
      routes: { 'GET /notes': ownAccount },
      resources: { notes: row('public.notes') },
      samples: { 'GET /notes': sample },
    };
    const before = structuredClone({ parts, kit: KIT_SUITE, own });

    const oracle = joinOracle(register, parts);
    const suite = joinSuite(KIT_SUITE, own);

    expect({ parts, kit: KIT_SUITE, own }).toStrictEqual(before);
    expect(Object.entries(oracle.oracle)).toStrictEqual([
      ...Object.entries({ ...KIT_ORACLE.oracle, 'me:read': ['user', 'admin', 'planner'] }),
      ['notes:read', ['user']],
    ]);
    expect(oracle.mfaRoles).toStrictEqual(['admin', 'auditor']);
    expect(Object.keys(suite.routes)).toStrictEqual(['GET /me', 'PATCH /me', 'GET /notes']);
    expect(Object.keys(suite.resources)).toStrictEqual(['security_probes', 'accounts', 'notes']);
    expect(Object.keys(suite.samples)).toStrictEqual(['POST /only-sample', 'GET /notes']);
  });
});

describe('the messages of the suite', () => {
  const inventory = (parts: Partial<Parameters<typeof checks.classificationProblems>[0]>) =>
    checks.classificationProblems({
      routes: [],
      classification: {},
      resources: {},
      ownerTables: [],
      ...parts,
    });

  test('kit-app-parts/AC-70: without the files routes the resource row for public.files is enough', () => {
    const resources = { files: row('public.files') };

    expect(inventory({ resources, ownerTables: ['public.files'] })).toStrictEqual([]);
    expect(inventory({ ownerTables: ['public.files'] })).toStrictEqual([
      expect.stringContaining("owner table 'public.files' has no entry in "),
    ]);
  });

  test('kit-app-parts/AC-71: a permission outside the oracle names APP_ORACLE', () => {
    const source: Source = { register: baseRoles, oracle: {}, mfaRoles: ['admin'] };

    expect(messageOf(() => fixtures.expectedOutcome('user', 'missing:perm', source))).toBe(
      "permission 'missing:perm' is not in APP_ORACLE (test/security/app/oracle.ts)",
    );
  });

  test('kit-app-parts/AC-72: classificationProblems names the app part and its constant', () => {
    expect(inventory({ routes: ['GET /new'] })).toStrictEqual([
      "route 'GET /new' is not in APP_ROUTES (test/security/app/resources.ts)",
    ]);
    const owner: RouteClass = { scope: 'owner', resource: 'notes', action: 'list' };
    expect(inventory({ routes: ['GET /notes'], classification: { 'GET /notes': owner } })).toStrictEqual([
      "route 'GET /notes' points to resource 'notes', which is not in APP_RESOURCES (test/security/app/resources.ts)",
    ]);
    expect(inventory({ ownerTables: ['public.notes'] })).toStrictEqual([
      "owner table 'public.notes' has no entry in APP_RESOURCES (test/security/app/resources.ts)",
    ]);
  });

  test('kit-app-parts/AC-72: sampleFor names the app part for a field it cannot derive', () => {
    const contract = defineContract({
      method: 'GET',
      path: '/samples',
      input: z.object({ source: z.url() }).strict(),
      output: z.null(),
      permission: 'app.use',
    });
    const route = unsafeCast<AppRoute>({ contract }, 'sampleFor reads only route.contract');

    expect(messageOf(() => fixtures.sampleFor(route))).toBe(
      "add a sample to test/security/app/resources.ts (string format 'url')",
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Source checks.
// ---------------------------------------------------------------------------------------------------------------------
const REPO = path.join(import.meta.dirname, '../..');
const readRepo = (file: string): string => readFileSync(path.join(REPO, file), 'utf8');

const parse = (text: string): ts.SourceFile =>
  ts.createSourceFile('file.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

function nodesOf(root: ts.Node): ts.Node[] {
  const found: ts.Node[] = [root];
  ts.forEachChild(root, (child) => {
    found.push(...nodesOf(child));
  });
  return found;
}

interface Imported {
  readonly from: string;
  readonly typeOnly: boolean;
}

function importOf(node: ts.Node): Imported[] {
  if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
    return [
      { from: node.moduleSpecifier.text, typeOnly: node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword },
    ];
  }
  if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
    return [{ from: node.moduleSpecifier.text, typeOnly: node.isTypeOnly }];
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
    return [{ from: node.argument.literal.text, typeOnly: true }];
  }
  if (!ts.isCallExpression(node)) return [];
  const [first] = node.arguments;
  const loads = node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === 'require';
  return loads && first !== undefined && ts.isStringLiteralLike(first) ? [{ from: first.text, typeOnly: false }] : [];
}

const importsIn = (text: string): Imported[] => nodesOf(parse(text)).flatMap(importOf);

function calledName({ expression }: ts.CallExpression): string {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  if (ts.isElementAccessExpression(expression) && ts.isStringLiteralLike(expression.argumentExpression))
    return expression.argumentExpression.text;
  return '';
}

const DERIVING = ['check', 'isBeheer'];

const isCallee = (node: ts.Node): boolean => ts.isCallExpression(node.parent) && node.parent.expression === node;

/** `const { check } = …` or `const { check: x } = …`: the name is read from an object. */
function readFromObject(node: ts.Identifier): boolean {
  const { parent } = node;
  if (!ts.isBindingElement(parent) || !ts.isObjectBindingPattern(parent.parent)) return false;
  return (parent.propertyName ?? parent.name) === node;
}

/**
 * The name a node refers to as a value; '' for the name in a property access or in a row, which refers to nothing, and
 * for a variable of the app's own that is named check.
 */
function referredName(node: ts.Node): string {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    return node.argumentExpression.text;
  if (!ts.isIdentifier(node) || (node.text === 'check' && !readFromObject(node))) return '';
  const { parent } = node;
  const named =
    ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent);
  return named && parent.name === node ? '' : node.text;
}

/** What makes an expectation derived: an import of permissions.ts or can.ts, or a use of check or isBeheer. */
function derivations(text: string): string[] {
  const imports = importsIn(text)
    .filter(({ from }) => /(^|\/)(permissions|can)(\.ts)?$/.test(from))
    .map(({ from }) => `imports ${from}`);
  const calls = nodesOf(parse(text))
    .filter(ts.isCallExpression)
    .map(calledName)
    .filter((name) => name === 'check' || name === 'isBeheer')
    .map((name) => `calls ${name}`);
  const references = nodesOf(parse(text))
    .slice(1) // the source file itself has no parent
    .filter((node) => !isCallee(node))
    .map(referredName)
    .filter((name) => DERIVING.includes(name))
    .map((name) => `refers to ${name}`);
  return [...imports, ...calls, ...references];
}

/** The imports of a file in test/security/app/ that load a file of test/security/ at run time. */
function runtimeSuiteImports(text: string): string[] {
  return importsIn(text)
    .filter(({ from, typeOnly }) => !typeOnly && from.startsWith('.'))
    .map(({ from }) => path.posix.join('test/security/app', from))
    .filter((target) => target.startsWith('test/security/'));
}

const APP_DIR = 'test/security/app';
const appFiles = (): string[] =>
  readdirSync(path.join(REPO, APP_DIR), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => `${APP_DIR}/${file}`);

/** The strings of a source as written; a `${…}` in a template shows as `<role>`. */
function stringsIn(text: string): string[] {
  return nodesOf(parse(text)).flatMap((node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
    if (!ts.isTemplateExpression(node)) return [];
    return [node.head.text + node.templateSpans.map((span) => `<role>${span.literal.text}`).join('')];
  });
}

describe('the app part is written by hand (read from the source)', () => {
  test('kit-app-parts/AC-34: no file in test/security/app/ derives its rows from the permission table', () => {
    expect(
      derivations(
        [
          "import { permissions } from '../../../src/shared/permissions.ts';",
          "import type { X } from '#core/shared/can.ts';",
          "permissions.check(a, 'x'); roles['isBeheer']('admin'); check();",
        ].join('\n'),
      ),
    ).toStrictEqual([
      'imports ../../../src/shared/permissions.ts',
      'imports #core/shared/can.ts',
      'calls check',
      'calls isBeheer',
      'calls check',
    ]);
    const passedOn = [
      'names.filter(roles.isBeheer);',
      "const f = permissions['check'];",
      'const { isBeheer } = roles;',
      'const { check: allowed } = permissions;',
      "const row = { check: 'a column' };",
      'const check = await send(); if (check.status !== 200) stop(check);',
      'const { status: check } = answer;',
    ];
    expect(derivations(passedOn.join('\n'))).toStrictEqual([
      'refers to isBeheer',
      'refers to check',
      'refers to isBeheer',
      'refers to check',
    ]);
    expect(appFiles()).toEqual(expect.arrayContaining([`${APP_DIR}/oracle.ts`, `${APP_DIR}/resources.ts`]));
    expect(appFiles().flatMap((file) => derivations(readRepo(file)).map((what) => `${file} ${what}`))).toStrictEqual(
      [],
    );
  });

  test('kit-app-parts/AC-74: the app part loads no file of the suite at run time', () => {
    const bad =
      "import { a } from '../fixtures.ts';\nimport { type B } from '../resources.ts';\nawait import('./oracle.ts');";
    expect(runtimeSuiteImports(bad)).toStrictEqual([
      'test/security/fixtures.ts',
      'test/security/resources.ts',
      'test/security/app/oracle.ts',
    ]);
    const oracle = importsIn(readRepo(`${APP_DIR}/oracle.ts`));

    expect(oracle.filter(({ typeOnly }) => !typeOnly)).toStrictEqual([]);
    expect(appFiles().flatMap((file) => runtimeSuiteImports(readRepo(file)))).toStrictEqual([]);
  });
});

describe('the messages in the source', () => {
  const KIT_FILES = ['test/security/controles.ts', 'test/security/fixtures.ts', 'test/security/routes.int.test.ts'];
  const naming = (file: string) => (part: string) => stringsIn(readRepo(file)).filter((text) => text.includes(part));

  test('kit-app-parts/AC-73: no message names the old files, except the one for A and B', () => {
    expect(
      stringsIn("const a = 'x (test/security/resources.ts)'; const b = `${c} in test/security/fixtures.ts`;"),
    ).toStrictEqual(['x (test/security/resources.ts)', '<role> in test/security/fixtures.ts']);
    for (const file of KIT_FILES) expect(stringsIn(readRepo(file)).length, file).toBeGreaterThan(0);

    expect(KIT_FILES.flatMap((file) => naming(file)('test/security/resources.ts'))).toStrictEqual([]);
    expect(KIT_FILES.flatMap((file) => naming(file)('test/security/fixtures.ts'))).toStrictEqual([
      "role '<role>' is not in the role registry (<role> in test/security/fixtures.ts)",
    ]);
  });

  const checksTexts = () => stringsIn(readRepo('test/security/controles.ts'));
  const APP_RESOURCES_FILE = '(test/security/app/resources.ts)';

  test('kit-app-parts/AC-73: the messages of controles.ts that name a constant are those of the table', () => {
    const naming = checksTexts().filter((text) => /resources \(|APP_RESOURCES|APP_ROUTES/.test(text));
    const noRow = `<role>: owner table without an entry in APP_RESOURCES ${APP_RESOURCES_FILE}`;

    expect(naming.sort()).toStrictEqual(
      [
        noRow,
        noRow,
        `route '<role>' is not in APP_ROUTES ${APP_RESOURCES_FILE}`,
        `route '<role>' points to resource '<role>', which is not in APP_RESOURCES ${APP_RESOURCES_FILE}`,
        `owner table '<role>' has no entry in APP_RESOURCES ${APP_RESOURCES_FILE}`,
        `resource '<role>' is not in APP_RESOURCES ${APP_RESOURCES_FILE}`,
      ].sort(),
    );
  });

  test('kit-app-parts/AC-73: the messages of controles.ts without a constant name the app part', () => {
    const FRAGMENTS = [
      'does not exist in <role>; use the column name',
      'B has no UPDATE privilege on',
      'sample.update is missing or empty',
      'has q, but sample.create has no text value',
      'refuses in q the search term',
      'does not find the row from sample.create',
      'use no % or _ in the first text value',
      ': sample.update is missing (',
      'without a spoof field gave',
      'sample.spoof is missing',
    ];
    const found = checksTexts().filter((text) => text.endsWith(APP_RESOURCES_FILE) && !text.includes('APP_'));

    expect(FRAGMENTS.filter((fragment) => !found.some((text) => text.includes(fragment)))).toStrictEqual([]);
    expect(found).toHaveLength(FRAGMENTS.length);
  });

  test('kit-app-parts/AC-73: the two role messages of routes.int.test.ts name the app part', () => {
    const texts = stringsIn(readRepo('test/security/routes.int.test.ts'));

    expect(texts).toContain(
      "add '<role>' to APP_ROLE_GRANTS['app.use'] and to every permission the role gets (test/security/app/oracle.ts)",
    );
    expect(texts).toContain(
      "put '<role>' in APP_MFA_ROLES if it counts as admin, otherwise not (test/security/app/oracle.ts)",
    );
  });
});

/** The initializer of the constant `name`, also when it is destructured. */
function initializerOf(source: ts.SourceFile, name: string): ts.Expression | undefined {
  return source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((declaration) => {
      if (ts.isIdentifier(declaration.name)) return declaration.name.text === name;
      return declaration.name.elements.some(
        (element) => ts.isBindingElement(element) && element.name.getText() === name,
      );
    })?.initializer;
}

/** The call that a constant comes from, through property reads, wrappers and other constants. */
function callBehind(source: ts.SourceFile, node: ts.Expression | undefined): ts.CallExpression | undefined {
  if (node === undefined) return undefined;
  if (ts.isCallExpression(node)) return node;
  if (ts.isIdentifier(node)) return callBehind(source, initializerOf(source, node.text));
  const wraps =
    ts.isPropertyAccessExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node);
  return wraps ? callBehind(source, node.expression) : undefined;
}

/** False for the name of a property, which is no use of a constant with that name. */
const isValueUse = (node: ts.Identifier): boolean =>
  !(ts.isPropertyAssignment(node.parent) && node.parent.name === node) &&
  !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node);

/** The names in a node, followed by those in every constant of the file that it uses as a value. */
function namesIn(source: ts.SourceFile, node: ts.Node, seen = new Set<string>()): string[] {
  return nodesOf(node)
    .filter(ts.isIdentifier)
    .flatMap((used) => {
      const { text } = used;
      if (!isValueUse(used) || seen.has(text)) return [text];
      seen.add(text);
      const value = initializerOf(source, text);
      return [text, ...(value === undefined ? [] : namesIn(source, value, seen))];
    });
}

/** The property `name` of an object literal, also when the literal is behind a constant. */
function propertyOf(source: ts.SourceFile, node: ts.Expression | undefined, name: string): ts.Node | undefined {
  if (node === undefined) return undefined;
  if (ts.isIdentifier(node)) return propertyOf(source, initializerOf(source, node.text), name);
  if (!ts.isObjectLiteralExpression(node)) return undefined;
  const property = node.properties.find((entry) => entry.name?.getText() === name);
  if (property === undefined) return undefined;
  return ts.isPropertyAssignment(property) ? property.initializer : property;
}

/** The kit and app part of a join: two properties of the second argument of joinOracle, two arguments of joinSuite. */
function partsOf(source: ts.SourceFile, call: ts.CallExpression): (ts.Node | undefined)[] {
  const [first, second] = call.arguments;
  if (calledName(call) !== 'joinOracle') return [first, second];
  return [propertyOf(source, second, 'kit'), propertyOf(source, second, 'app')];
}

function joinedBy(text: string, name: string) {
  const source = parse(text);
  const call = callBehind(source, initializerOf(source, name));
  const [kit, app] = call === undefined ? [] : partsOf(source, call);
  return {
    by: call === undefined ? 'no call' : calledName(call),
    kit: kit === undefined ? [] : namesIn(source, kit),
    app: app === undefined ? [] : namesIn(source, app),
  };
}

const APP_CONSTANTS = ['APP_ORACLE', 'APP_ROLE_GRANTS', 'APP_MFA_ROLES', 'APP_ROUTES', 'APP_RESOURCES', 'APP_SAMPLES'];

/** Where the app rows behind the export `name` stand wrong: not in the app part, or in the kit part. */
function misplaced(text: string, name: string, expected: readonly string[]): string[] {
  const { kit, app } = joinedBy(text, name);
  return [
    ...expected.filter((constant) => !app.includes(constant)).map((constant) => `${constant} not in the app part`),
    ...APP_CONSTANTS.filter((constant) => kit.includes(constant)).map((constant) => `${constant} in the kit part`),
  ];
}

describe('the suite takes its rows from the joins', () => {
  const FROM_JOIN = [
    ['fixtures.ts', 'PERMISSION_ORACLE', 'joinOracle'],
    ['fixtures.ts', 'MFA_ROLES', 'joinOracle'],
    ['resources.ts', 'routeClassification', 'joinSuite'],
    ['resources.ts', 'resources', 'joinSuite'],
    ['resources.ts', 'routeSamples', 'joinSuite'],
    ['resources.ts', 'generatorProbeResources', 'joinSuite'],
  ] as const;

  test('kit-app-parts/AC-75: the reader follows constants and destructuring and tells a literal apart', () => {
    const text = [
      'const all = joinSuite(KIT, APP);',
      'export const a = all.resources;',
      'export const { oracle: b } = joinOracle(roles, parts);',
      'export const c = { files: 1 };',
    ].join('\n');

    expect(['a', 'b', 'c', 'gone'].map((name) => joinedBy(text, name).by)).toStrictEqual([
      'joinSuite',
      'joinOracle',
      'no call',
      'no call',
    ]);
  });

  test.each([
    ['fixtures.ts', 'PERMISSION_ORACLE', ['APP_ORACLE', 'APP_ROLE_GRANTS']],
    ['fixtures.ts', 'MFA_ROLES', ['APP_MFA_ROLES']],
    ['resources.ts', 'routeClassification', ['APP_ROUTES']],
    ['resources.ts', 'resources', ['APP_RESOURCES']],
    ['resources.ts', 'routeSamples', ['APP_SAMPLES']],
    ['resources.ts', 'generatorProbeResources', ['APP_RESOURCES']],
  ])('kit-app-parts/AC-75: %s gives %s its app rows in the app part only', (file, name, expected) => {
    expect(misplaced(readRepo(`test/security/${file}`), name, expected)).toStrictEqual([]);
  });

  test('kit-app-parts/AC-75: an app row in a kit part is seen, in joinOracle and in joinSuite', () => {
    const text = [
      'const MIXED = { ...KIT_ORACLE, ...APP_ORACLE };',
      'const joined = joinOracle(roles, { kit: { oracle: MIXED }, app: { oracle: {} } });',
      'export const a = joined.oracle;',
      'const suite = joinSuite({ resources: { ...KIT, ...APP_RESOURCES } }, { resources: {} });',
      'export const b = suite.resources;',
      'const parts = { kit: { oracle: KIT_ORACLE }, app: { oracle: APP_ORACLE } };',
      'export const c = joinOracle(roles, parts).oracle;',
      'export const d = joinSuite({ resources: KIT }, { resources: APP_RESOURCES }).resources;',
    ].join('\n');

    expect(misplaced(text, 'a', ['APP_ORACLE'])).toStrictEqual([
      'APP_ORACLE not in the app part',
      'APP_ORACLE in the kit part',
    ]);
    expect(misplaced(text, 'b', ['APP_RESOURCES'])).toStrictEqual([
      'APP_RESOURCES not in the app part',
      'APP_RESOURCES in the kit part',
    ]);
    expect([misplaced(text, 'c', ['APP_ORACLE']), misplaced(text, 'd', ['APP_RESOURCES'])]).toStrictEqual([[], []]);
  });

  test.each(FROM_JOIN)('kit-app-parts/AC-75: %s takes %s from %s', (file, name, join) => {
    const text = readRepo(`test/security/${file}`);

    expect(joinedBy(text, name).by).toBe(join);
    expect(importsIn(text)).toContainEqual({ from: './join.ts', typeOnly: false });
  });

  test('kit-app-parts/AC-75: security_probes_gen is in the kit part of the generator probe', () => {
    const probe = joinedBy(readRepo('test/security/resources.ts'), 'generatorProbeResources');

    expect(probe.kit).toContain('security_probes_gen');
    expect(probe.app).not.toContain('security_probes_gen');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The kit tests do not lean on the names in the app part.
// ---------------------------------------------------------------------------------------------------------------------
const LIVE_VALUES = ['routes', 'labels', 'routeClassification', 'resources'];

/** `x` of `x[0]` and `x.length`. */
const readFrom = (node: ts.Expression): ts.Expression =>
  ts.isElementAccessExpression(node) || ts.isPropertyAccessExpression(node) ? readFrom(node.expression) : node;

/** True for an assertion on a classificationProblems result that says it holds a problem. */
function expectsProblem(body: ts.Node, node: ts.Node): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  let subject = node.expression.expression;
  const negated = ts.isPropertyAccessExpression(subject) && subject.name.text === 'not';
  if (ts.isPropertyAccessExpression(subject) && negated) subject = subject.expression;
  const [expected] = node.arguments;
  if (!ts.isCallExpression(subject) || calledName(subject) !== 'expect' || expected === undefined) return false;
  const [given] = subject.arguments;
  if (given === undefined || ['[]', '0'].includes(expected.getText()) !== negated) return false;
  const read = readFrom(given);
  const value = ts.isIdentifier(read)
    ? nodesOf(body)
        .filter(ts.isVariableDeclaration)
        .find((declaration) => declaration.name.getText() === read.text)?.initializer
    : read;
  return value !== undefined && ts.isCallExpression(value) && calledName(value) === 'classificationProblems';
}

/** True for `test(…)`, `test.each(…)(…)` and the other forms that start with test or it. */
function isTestCall({ expression }: ts.CallExpression): boolean {
  let callee: ts.Expression = expression;
  if (ts.isCallExpression(callee)) callee = callee.expression;
  else if (ts.isTaggedTemplateExpression(callee)) callee = callee.tag;
  while (ts.isPropertyAccessExpression(callee)) callee = callee.expression;
  return ts.isIdentifier(callee) && ['test', 'it'].includes(callee.text);
}

/** Per test that expects a named problem: its title and the live values its body uses. */
function namedProblemTests(text: string): { title: string; uses: string[] }[] {
  return nodesOf(parse(text))
    .filter(ts.isCallExpression)
    .flatMap((call) => {
      const [title, body] = call.arguments;
      if (!isTestCall(call) || title === undefined || body === undefined) return [];
      if (!ts.isStringLiteralLike(title) || !nodesOf(body).some((node) => expectsProblem(body, node))) return [];
      const uses = nodesOf(body)
        .filter(ts.isIdentifier)
        .filter((node) => LIVE_VALUES.includes(node.text) && isValueUse(node))
        .map((node) => node.text);
      return [{ title: title.text, uses: [...new Set(uses)].sort() }];
    });
}

const NAMED_TESTS = {
  'test/security/ownership.int.test.ts': [
    'security/AC-11: a route that is not in routeClassification is red with the name of the route',
    'security/AC-11: an outdated entry in routeClassification (route not in the registry) is red',
    'security/AC-11: an owner route to an undeclared resource is red with the name of route and resource',
    'security/AC-11: an owner table without an entry in resources is red with the name of the table',
  ],
  'test/security/self.int.test.ts': ['security/AC-13: a route outside routeClassification turns AC-11 red'],
};

describe('no kit test depends on a row of the app part', () => {
  test('kit-app-parts/AC-79: the reader finds a test that expects a problem from the live lists', () => {
    const text = `
      test('live', () => {
        const found = classificationProblems({ routes: [...labels, 'x'], classification: routeClassification, resources });
        expect(found).toStrictEqual(['x']);
      });
      test('literal', () => {
        expect(classificationProblems({ routes: ['x'], classification: {}, resources: {} })).toStrictEqual(['x']);
      });
      test('green', () => { expect(classificationProblems({ routes: labels, resources })).toStrictEqual([]); });
    `;

    expect(namedProblemTests(text)).toStrictEqual([
      { title: 'live', uses: ['labels', 'resources', 'routeClassification'] },
      { title: 'literal', uses: [] },
    ]);
  });

  test('kit-app-parts/AC-79: the reader also sees test.each, a negated matcher and one element', () => {
    const text = `
      test.each([1])('each', () => { expect(classificationProblems({ routes: labels })).toStrictEqual(['x']); });
      test('not empty', () => { expect(classificationProblems({ resources })).not.toStrictEqual([]); });
      test('element', () => {
        const found = classificationProblems({ classification: routeClassification });
        expect(found[0]).toBe('x');
      });
      test('none', () => { expect(classificationProblems({ resources })).toHaveLength(0); });
    `;

    expect(namedProblemTests(text)).toStrictEqual([
      { title: 'each', uses: ['labels'] },
      { title: 'not empty', uses: ['resources'] },
      { title: 'element', uses: ['routeClassification'] },
    ]);
  });

  test.each(Object.entries(NAMED_TESTS))('kit-app-parts/AC-79: %s gives only literal lists', (file, titles) => {
    const found = namedProblemTests(readRepo(file));

    expect(found.map(({ title }) => title)).toEqual(expect.arrayContaining(titles));
    expect(found.filter(({ uses }) => uses.length > 0)).toStrictEqual([]);
  });

  // LIVE_VALUES holds names as text: after a rename of an export a stale entry finds nothing and the check above passes.
  test('every live list the AC-79 reader looks for is a name used in one of the named kit tests', () => {
    const used = new Set(
      Object.keys(NAMED_TESTS)
        .flatMap((file) => nodesOf(parse(readRepo(file))))
        .filter(ts.isIdentifier)
        // `routes:` and `resources:` are also keys of the object given to classificationProblems: those prove nothing.
        .filter(isValueUse)
        .map((node) => node.text),
    );

    expect(LIVE_VALUES.filter((value) => !used.has(value))).toStrictEqual([]);
  });
});

/** The strings an expression holds, with the top-level string constants of the file filled in. */
function stringsBehind(source: ts.SourceFile, node: ts.Node): string[] {
  return nodesOf(node).flatMap((part) => {
    if (ts.isStringLiteralLike(part)) return [part.text];
    if (!ts.isIdentifier(part)) return [];
    const value = initializerOf(source, part.text);
    return value !== undefined && ts.isStringLiteralLike(value) ? [value.text] : [];
  });
}

/** The lists of files to copy: NODIG, the default of `extra` and every list given to kopie or bereken. */
function copyLists(source: ts.SourceFile): ts.Node[] {
  return nodesOf(source).flatMap((node): ts.Node[] => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === 'NODIG') return [node];
    if (ts.isParameter(node) && node.name.getText() === 'extra') return [node];
    if (!ts.isCallExpression(node) || !['kopie', 'bereken'].includes(calledName(node))) return [];
    return node.arguments.filter(ts.isArrayLiteralExpression);
  });
}

const APP_PART = 'test/security/app/';
/** A path of the suite, with or without what follows the folder. */
const IN_SUITE = /^test\/security(\/|$)/;
/** Names the suite outside the app part. */
const OUTSIDE_APP = /test\/security(?!\/app(\/|\W|$))(?![\w-])/;

/** The path an argument names in the repo; nothing when it starts at the temporary repo (`root`, `uit.root`). */
function repoPath(source: ts.SourceFile, node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node) || ts.isIdentifier(node)) return stringsBehind(source, node);
  if (!ts.isCallExpression(node) || !['join', 'resolve'].includes(calledName(node))) return [];
  if (/root$/i.test(node.arguments[0]?.getText() ?? '')) return [];
  return [path.posix.join(...node.arguments.flatMap((part) => repoPath(source, part)))];
}

/** What makes a generator test lean on a suite file of the repo. */
function repoLeans(text: string): string[] {
  const source = parse(text);
  const outside = stringsIn(text)
    .filter((value) => OUTSIDE_APP.test(value))
    .map((value) => `names ${value}`);
  const copied = copyLists(source)
    .flatMap((list) => stringsBehind(source, list))
    .filter((value) => IN_SUITE.test(value))
    .map((value) => `copies ${value}`);
  const read = nodesOf(source)
    .filter(ts.isCallExpression)
    .filter((call) => ['cpSync', 'readFileSync'].includes(calledName(call)))
    .flatMap(({ arguments: [from] }) => (from === undefined ? [] : repoPath(source, from)))
    .filter((value) => IN_SUITE.test(value))
    .map((value) => `reads ${value}`);
  return [...outside, ...copied, ...read];
}

function writesAppPart(text: string): boolean {
  const source = parse(text);
  return nodesOf(source)
    .filter(ts.isCallExpression)
    .filter((call) => /write|schrijf/i.test(calledName(call)))
    .some((call) => stringsBehind(source, call).some((value) => value.startsWith(APP_PART)));
}

describe('the generator tests write their own app part', () => {
  test('kit-app-parts/AC-80: the reader sees a copy, a read and a name of a suite file', () => {
    const bad = [
      "const R = 'test/security/resources.ts';",
      "const A = 'test/security/app/resources.ts';",
      "const NODIG = ['x', R];",
      "kopie('n', [A]);",
      'readFileSync(R);',
    ].join('\n');
    const good =
      "const A = 'test/security/app/resources.ts';\nwrite(root, A, TEXT);\nreadFileSync(path.join(root, A));";

    expect(repoLeans(bad)).toStrictEqual([
      'names test/security/resources.ts',
      'copies test/security/resources.ts',
      'copies test/security/app/resources.ts',
      'reads test/security/resources.ts',
    ]);
    expect([repoLeans(good), writesAppPart(good), writesAppPart(bad)]).toStrictEqual([[], true, false]);
  });

  test('kit-app-parts/AC-80: the reader sees the folder without a slash and a wrapped path', () => {
    const bad = [
      "const DIR = 'test/security';",
      "readFileSync(path.join(DIR, 'fixtures.ts'));",
      "cpSync(path.resolve('test', 'security', 'resources.ts'), target);",
    ].join('\n');
    const good = "const D = 'test/security/app';\nreadFileSync(path.join(uit.root, D, 'oracle.ts'));";

    expect(repoLeans(bad)).toStrictEqual([
      'names test/security',
      'reads test/security/fixtures.ts',
      'reads test/security/resources.ts',
    ]);
    expect(repoLeans(good)).toStrictEqual([]);
  });

  test.each(['test/rails/new-resource-oracle.test.ts', 'test/rails/new-resource-security.test.ts'])(
    'kit-app-parts/AC-80: %s copies no suite file of the repo and writes its own app part',
    (file) => {
      const text = readRepo(file);

      expect(repoLeans(text)).toStrictEqual([]);
      expect(writesAppPart(text)).toBe(true);
    },
  );
});
