import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as prettier from 'prettier';
import ts from 'typescript';
import { afterAll, describe, expect, test } from 'vitest';
import { applyIt, plan } from '../../scripts/kit/new-resource.mjs';

// suitecontract/AC-4 (docs/template/specs/suite-volgt-contract.md, Ontwerp 2): next to the declaration for
// test/security/app/resources.ts, pnpm new:resource also prints the lines that add <naam>:read and <naam>:write with the
// roles from --rollen to APP_ORACLE (test/security/app/oracle.ts). Without those lines security/AC-4 ("the oracle
// has exactly the keys of permissions.names") is red. The script does not write oracle.ts; without oracle.ts in the
// copy it prints nothing for it. The app part in the copy is this test's own text, so no row of the repo plays a part
// (spec kit-and-app-parts, AC-80).

const ORACLE = 'test/security/app/oracle.ts';
const RESOURCES = 'test/security/app/resources.ts';
const ORACLE_TEXT = `import type { Role } from '../../../src/shared/roles.ts';

export const APP_ORACLE = {
  'memos:read': ['user', 'admin'],
  'memos:write': ['admin'],
} as const satisfies Readonly<Record<string, readonly Role[]>>;
`;
const RESOURCES_TEXT = `export const APP_ROUTES = {
  'GET /memos': { scope: 'admin' },
};

export const APP_RESOURCES = {
  memos: { tabel: 'public.memos', sample: { create: {}, createTweede: {} }, lijst: 'GET /memos' },
};
`;
type Part = 'oracle' | 'resources';
const PERMISSIONS = 'src/shared/permissions.ts';

const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  PERMISSIONS,
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/copy/ui.ts',
  'src/web/lib/nav.ts',
  'src/web/routes.test.tsx',
];

const temporaryDirs: string[] = [];

afterAll(() => {
  for (const map of temporaryDirs) rmSync(map, { recursive: true, force: true });
});

function writePart(root: string, filePath: string, text: string): void {
  mkdirSync(path.join(root, path.dirname(filePath)), { recursive: true });
  writeFileSync(path.join(root, filePath), text);
}

// A copy with the ordinary files, plus the files of the app part of the security suite that the test asks for.
function copy(name: string, parts: readonly Part[]): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-oracle-'));
  temporaryDirs.push(root);
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  if (parts.includes('oracle')) writePart(root, ORACLE, ORACLE_TEXT);
  if (parts.includes('resources')) writePart(root, RESOURCES, RESOURCES_TEXT);
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(
    path.join(root, `docs/specs/${name}.md`),
    `---\nstatus: goedgekeurd\nnamespace: ${name}\n---\n\n# ${name}\n`,
  );
  return root;
}

function source(filePath: string, text: string): ts.SourceFile {
  return ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function visit(root: ts.Node, act: (node: ts.Node) => void): void {
  act(root);
  ts.forEachChild(root, (kind) => {
    visit(kind, act);
  });
}

// `{ … } as const satisfies Record<…>` and similar wrappers removed: the literal object value underneath.
function unpacked(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (ts.isSatisfiesExpression(current) || ts.isAsExpression(current) || ts.isParenthesizedExpression(current)) {
    current = current.expression;
  }
  return current;
}

function keyOf(property: ts.ObjectLiteralElementLike): string {
  const name = property.name;
  if (name === undefined) return '';
  return ts.isStringLiteralLike(name) || ts.isIdentifier(name) ? name.text : name.getText();
}

function texts(expression: ts.Expression): string[] {
  const array = unpacked(expression);
  if (!ts.isArrayLiteralExpression(array)) return [];
  return array.elements.filter(ts.isStringLiteralLike).map((element) => element.text);
}

// APP_ORACLE as key → roles.
function oracleOf(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  visit(source(ORACLE, text), (node) => {
    if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'APP_ORACLE') return;
    if (node.initializer === undefined) return;
    const literal = unpacked(node.initializer);
    if (!ts.isObjectLiteralExpression(literal)) return;
    for (const property of literal.properties) {
      if (ts.isPropertyAssignment(property)) out.set(keyOf(property), texts(property.initializer));
    }
  });
  return out;
}

// permissions.names: 'app.use' from core plus the keys of the own table of the app, `const ownPermissions = { … }`.
function permissionNames(text: string): string[] {
  const names = ['app.use'];
  visit(source(PERMISSIONS, text), (node) => {
    if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'ownPermissions') return;
    if (node.initializer === undefined) return;
    const table = unpacked(node.initializer);
    if (!ts.isObjectLiteralExpression(table)) return;
    names.push(...table.properties.map(keyOf));
  });
  return names;
}

const sort = (list: Iterable<string>): string[] => [...list].sort();

// The keys that are on only one side. In the repo itself that is empty (security/AC-4 guards that in test:db); in the
// copy of check:new-resource a generated resource is already in permissions.ts whose printed oracle line was not
// applied.
// So the tests below compare the difference before and after the generator, not the full lists.
function difference(oracle: Iterable<string>, table: readonly string[]): string[] {
  const links = new Set(oracle);
  const right = new Set(table);
  return sort([...[...links].filter((s) => !right.has(s)), ...[...right].filter((s) => !links.has(s))]);
}
const baseDifference = (out: Outcome): string[] =>
  difference(oracleOf(out.original).keys(), permissionNames(readFileSync(PERMISSIONS, 'utf8')));

interface Outcome {
  readonly root: string;
  readonly original: string;
  readonly hunks: { readonly filePath: string; readonly search: string; readonly replace: string }[];
  readonly files: string[];
  readonly gates: string[];
  readonly permissions: string;
  readonly after: string;
}

async function compute(name: string, roles: string[], parts: readonly Part[] = ['oracle']): Promise<Outcome> {
  const root = copy(name, parts);
  const p = await plan(root, name, { roles, now: new Date('2000-01-01T00:00:00Z') });
  const hunks = p.declaration.filter(({ filePath }) => filePath === ORACLE);
  const original = parts.includes('oracle') ? ORACLE_TEXT : '';
  let after = original;
  for (const hunk of hunks) after = applyIt(after, hunk);
  return {
    root,
    original,
    hunks,
    files: p.files.map(({ filePath }) => filePath),
    gates: p.gates.map(({ filePath }) => filePath),
    permissions: p.files.find(({ filePath }) => filePath === PERMISSIONS)?.content ?? '',
    after,
  };
}

describe('suitecontract/AC-4: the oracle line in the plan', () => {
  test('suitecontract/AC-4: the plan holds exactly one change for test/security/app/oracle.ts', async () => {
    const out = await compute('kit-probe-invoices', ['user']);

    expect(out.hunks.map(({ filePath }) => filePath)).toStrictEqual([ORACLE]);
  });

  test('suitecontract/AC-4: the search text is exactly once in the current oracle.ts (uniquely applicable Edit)', async () => {
    const out = await compute('kit-probe-invoices', ['user']);

    expect(out.hunks).toHaveLength(1);
    for (const { search } of out.hunks) {
      expect(search.trim()).not.toBe('');
      expect(out.original.split(search)).toHaveLength(2);
    }
    expect(out.after).not.toBe(out.original);
  });

  test('suitecontract/AC-4: after applying, <naam>:read and <naam>:write with the roles from --rollen are in APP_ORACLE', async () => {
    const out = await compute('kit-probe-invoices', ['user']);
    const oracle = oracleOf(out.after);

    expect(oracle.get('kit-probe-invoices:read')).toStrictEqual(['user']);
    expect(oracle.get('kit-probe-invoices:write')).toStrictEqual(['user']);
  });

  test.each([
    { roles: ['admin'], expected: ['admin'] },
    { roles: ['user', 'admin'], expected: ['admin', 'user'] },
    { roles: ['admin', 'user'], expected: ['admin', 'user'] },
  ])(
    'suitecontract/AC-4: --rollen $rollen gives the roles $verwacht in the oracle (order unimportant)',
    async ({ roles, expected }) => {
      const out = await compute('kit-probe-mixed-notes', roles);
      const oracle = oracleOf(out.after);

      expect(sort(oracle.get('kit-probe-mixed-notes:read') ?? [])).toStrictEqual(sort(expected));
      expect(sort(oracle.get('kit-probe-mixed-notes:write') ?? [])).toStrictEqual(sort(expected));
    },
  );

  test('suitecontract/AC-4: the existing oracle lines stay', async () => {
    const out = await compute('kit-probe-invoices', ['user']);
    const before = oracleOf(out.original);
    const after = oracleOf(out.after);

    expect(before.size).toBeGreaterThan(0);
    for (const [key, roles] of before) expect(after.get(key)).toStrictEqual(roles);
  });

  test('suitecontract/AC-4: the result is formatted according to Prettier (pnpm format:check stays green)', async () => {
    const out = await compute('kit-probe-invoices', ['user']);
    const filepath = path.join(out.root, ORACLE);
    const config = await prettier.resolveConfig(filepath);

    expect(out.after).not.toBe(out.original);
    expect(await prettier.check(out.after, { ...config, filepath })).toBe(true);
  });
});

describe('suitecontract/AC-4: the keys of the oracle equal those of the permission table', () => {
  test('suitecontract/AC-4: after the oracle line and writing permissions.ts the keys are equal', async () => {
    const out = await compute('kit-probe-invoices', ['user']);

    expect(permissionNames(out.permissions)).toContain('kit-probe-invoices:read');
    expect(permissionNames(out.permissions)).toContain('kit-probe-invoices:write');
    expect(difference(oracleOf(out.after).keys(), permissionNames(out.permissions))).toStrictEqual(baseDifference(out));
  });

  test('suitecontract/AC-4: the comparison proves something: without the oracle line the keys differ (red in security/AC-4)', async () => {
    const out = await compute('kit-probe-invoices', ['user']);

    expect(difference(oracleOf(out.original).keys(), permissionNames(out.permissions))).toStrictEqual(
      sort([...baseDifference(out), 'kit-probe-invoices:read', 'kit-probe-invoices:write']),
    );
  });

  test('suitecontract/AC-4: also for a name with a hyphen (work-items) the keys are equal', async () => {
    const out = await compute('kit-probe-work-items', ['user', 'admin']);

    expect(oracleOf(out.after).has('kit-probe-work-items:read')).toBe(true);
    expect(oracleOf(out.after).has('kit-probe-work-items:write')).toBe(true);
    expect(difference(oracleOf(out.after).keys(), permissionNames(out.permissions))).toStrictEqual(baseDifference(out));
  });
});

describe('suitecontract/AC-4: the script does not write oracle.ts', () => {
  test('suitecontract/AC-4: oracle.ts is not a written file or a gate change; the copy is unchanged', async () => {
    const out = await compute('kit-probe-invoices', ['user']);

    expect(out.files).not.toContain(ORACLE);
    expect(out.gates).not.toContain(ORACLE);
    expect(readFileSync(path.join(out.root, ORACLE), 'utf8')).toBe(out.original);
  });

  test('suitecontract/AC-4: without oracle.ts in the copy the plan holds no change for it', async () => {
    const out = await compute('kit-probe-invoices', ['user'], []);

    expect(out.hunks).toStrictEqual([]);
  });

  test('suitecontract/AC-4: with oracle.ts but without resources.ts only oracle.ts gets a change', async () => {
    const root = copy('kit-probe-invoices', ['oracle']);
    const p = await plan(root, 'kit-probe-invoices', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });

    expect(p.declaration.map(({ filePath }) => filePath)).toStrictEqual([ORACLE]);
  });

  test('suitecontract/AC-4: with both files the two changes for resources.ts stay and one for oracle.ts is added', async () => {
    const root = copy('kit-probe-invoices', ['oracle', 'resources']);
    const p = await plan(root, 'kit-probe-invoices', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });

    expect(sort(p.declaration.map(({ filePath }) => filePath))).toStrictEqual([ORACLE, RESOURCES, RESOURCES]);
  });
});

describe('suitecontract/AC-4: the output of pnpm new:resource --dry-run', () => {
  const script = path.resolve('scripts/kit/new-resource.mjs');

  test('suitecontract/AC-4: prints the change for test/security/app/oracle.ts with both permissions and the roles', () => {
    const root = copy('kit-probe-invoices', ['oracle', 'resources']);

    const output = execFileSync(
      process.execPath,
      [script, 'kit-probe-invoices', '--rollen', 'user,admin', '--dry-run'],
      {
        cwd: root,
        encoding: 'utf8',
      },
    );

    expect(output).toContain(`--- ${ORACLE}`);
    expect(output).toContain("'kit-probe-invoices:read'");
    expect(output).toContain("'kit-probe-invoices:write'");
    expect(readFileSync(path.join(root, ORACLE), 'utf8')).toBe(ORACLE_TEXT);
  });
});
