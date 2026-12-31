import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as prettier from 'prettier';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { filePlan, names, applyIt, plan } from '../../scripts/kit/new-resource.mjs';

// Acceptance tests security-suite PR 4 (docs/specs/security-suite.md, "What cannot be generic" and "Decision for the owner", option
// a): pnpm new:resource does NOT write test/security/app/resources.ts, but prints the declaration lines for both
// structures (APP_ROUTES and APP_RESOURCES), next to the gate changes. The app part in the copy is this test's own text,
// so no row of the repo plays a part (spec kit-and-app-parts, AC-80). The generator does not know the fields of the resource
// (OV-5): the samples stay as a marker to fill in (INVULLEN), so that the suite stays red until the tester fills them
// in.

const RESOURCES = 'test/security/app/resources.ts';
const ORACLE = 'test/security/app/oracle.ts';
// CHANGED (english-conversion-contract/AC-26): the fields and values of D6, here and in the assertions below.
const RESOURCES_TEXT = `export const APP_ROUTES = {
  'GET /memos': { scope: 'owner', resource: 'memos', action: 'list' },
  'GET /memo-totals': { scope: 'admin' },
};

export const APP_RESOURCES = {
  memos: { table: 'public.memos', sample: { create: {}, createSecond: {} }, list: 'GET /memos' },
};

export const APP_SAMPLES = {
  'GET /memo-totals': { params: {}, input: {} },
};
`;
const MARKING = 'INVULLEN';

const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/shared/permissions.ts',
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

function copy(name: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-security-'));
  temporaryDirs.push(root);
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  mkdirSync(path.join(root, path.dirname(RESOURCES)), { recursive: true });
  writeFileSync(path.join(root, RESOURCES), RESOURCES_TEXT);
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(
    path.join(root, `docs/specs/${name}.md`),
    `---\nstatus: approved\nnamespace: ${name}\n---\n\n# ${name}\n`,
  );
  return root;
}

// The plan is JavaScript with JSDoc: we read the new fields via a schema, so that this file compiles before there is
// an implementation and fails only on the assertion.
const change = z.object({ filePath: z.string(), search: z.string(), replace: z.string() });
const withDeclaration = z.object({ declaration: z.array(change) });

interface Outcome {
  readonly root: string;
  readonly original: string;
  readonly hunks: z.infer<typeof change>[];
  readonly files: string[];
  readonly gates: string[];
  readonly contract: string;
  readonly after: string;
}

async function compute(name: string, roles: string[] = ['user']): Promise<Outcome> {
  const root = copy(name);
  const p = await plan(root, name, { roles, now: new Date('2000-01-01T00:00:00Z') });
  const hunks = withDeclaration.safeParse(p).data?.declaration ?? [];
  const original = RESOURCES_TEXT;
  let after = original;
  for (const hunk of hunks) after = applyIt(after, hunk);
  return {
    root,
    original,
    hunks,
    files: p.files.map(({ filePath }) => filePath),
    gates: p.gates.map(({ filePath }) => filePath),
    contract: p.files.find(({ filePath }) => filePath === `src/shared/contracts/${name}.ts`)?.content ?? '',
    after,
  };
}

// --- look at the printed change as a syntax tree (shape, no text comparison) ----------------------------------------

function source(text: string): ts.SourceFile {
  return ts.createSourceFile(RESOURCES, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function literalOf(text: string, variable: string): ts.ObjectLiteralExpression | undefined {
  let found: ts.ObjectLiteralExpression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === variable && node.initializer !== undefined) {
      if (ts.isObjectLiteralExpression(node.initializer)) found = node.initializer;
    }
    ts.forEachChild(node, visit);
  };
  visit(source(text));
  return found;
}

function key(property: ts.ObjectLiteralElementLike): string {
  const name = property.name;
  if (name === undefined) return '';
  return ts.isStringLiteral(name) || ts.isIdentifier(name) ? name.text : name.getText();
}

function property(literal: ts.ObjectLiteralExpression | undefined, name: string): ts.Expression | undefined {
  const found = literal?.properties.find((e) => key(e) === name);
  return found !== undefined && ts.isPropertyAssignment(found) ? found.initializer : undefined;
}

function objectOf(expression: ts.Expression | undefined): ts.ObjectLiteralExpression | undefined {
  return expression !== undefined && ts.isObjectLiteralExpression(expression) ? expression : undefined;
}

function textOf(expression: ts.Expression | undefined): string | undefined {
  return expression !== undefined && ts.isStringLiteralLike(expression) ? expression.text : undefined;
}

function keys(literal: ts.ObjectLiteralExpression | undefined): string[] {
  return literal?.properties.map(key) ?? [];
}

// The routes of the new resource as the generator registers them (the generated contract module), as 'METHODE /pad'.
function contractLabels(contract: string): string[] {
  const paren = [...contract.matchAll(/method: '(\w+)',\s*path: '([^']+)'/g)];
  return paren.map(([, method, filePath]) => `${method ?? ''} ${filePath ?? ''}`);
}

const ACTION_OF_METHOD: Readonly<Record<string, string>> = {
  GET: 'list',
  POST: 'create',
  PATCH: 'update',
  DELETE: 'delete',
};

let invoices: Outcome;

beforeAll(async () => {
  invoices = await compute('kit-probe-invoices');
});

describe('the print list (security-suite PR 4, option a)', () => {
  test('the plan holds two changes for test/security/app/resources.ts: APP_ROUTES and APP_RESOURCES', () => {
    expect(invoices.hunks.map(({ filePath }) => filePath)).toStrictEqual([RESOURCES, RESOURCES]);
  });

  test('resources.ts is not a written file and no gate change of the existing tests', () => {
    expect(invoices.files).not.toContain(RESOURCES);
    expect(invoices.gates).toStrictEqual(['src/shared/permissions.test.ts', 'src/web/routes.test.tsx']);
    expect(readFileSync(path.join(invoices.root, RESOURCES), 'utf8')).toBe(RESOURCES_TEXT);
  });

  test('the file plan names resources.ts as a declaration to print, next to the gates', () => {
    const expected = filePlan(names('kit-probe-invoices'), '20000101000000');
    const parsed = z.object({ declaration: z.array(z.string()) }).safeParse(expected);

    expect(parsed.data?.declaration).toStrictEqual([RESOURCES, ORACLE]);
    expect(expected.gates).toStrictEqual([
      'src/shared/permissions.test.ts',
      'src/web/routes.test.tsx',
      'e2e/screens.ts',
    ]);
  });

  test('docs/golden-path.md names test/security/app/resources.ts', () => {
    expect(readFileSync('docs/golden-path.md', 'utf8')).toContain(RESOURCES);
  });
});

describe('exact, uniquely applicable Edit', () => {
  test('each search text is exactly once in the current file', () => {
    expect(invoices.hunks).toHaveLength(2);
    for (const { search } of invoices.hunks) {
      expect(search.trim()).not.toBe('');
      expect(invoices.original.split(search)).toHaveLength(2);
    }
  });

  test('the two changes applied one after the other give a file that still parses with both structures', () => {
    expect(invoices.after).not.toBe(invoices.original);
    expect(literalOf(invoices.after, 'APP_ROUTES')).toBeDefined();
    expect(literalOf(invoices.after, 'APP_RESOURCES')).toBeDefined();
  });

  test('the result is formatted according to Prettier (pnpm format:check stays green)', async () => {
    const filepath = path.join(invoices.root, RESOURCES);
    expect(invoices.after).not.toBe(invoices.original);
    const config = await prettier.resolveConfig(filepath);

    expect(await prettier.check(invoices.after, { ...config, filepath })).toBe(true);
  });

  test('the existing declarations stay, the samples stay untouched', () => {
    expect(invoices.after).not.toBe(invoices.original);
    const before = source(invoices.original);
    const after = source(invoices.after);
    const textOfVariable = (b: ts.SourceFile, name: string) => literalOf(b.getFullText(), name)?.getText() ?? '';

    expect(keys(literalOf(invoices.after, 'APP_ROUTES'))).toEqual(
      expect.arrayContaining(keys(literalOf(invoices.original, 'APP_ROUTES'))),
    );
    expect(keys(literalOf(invoices.after, 'APP_RESOURCES'))).toContain('memos');
    expect(textOfVariable(after, 'APP_SAMPLES')).toBe(textOfVariable(before, 'APP_SAMPLES'));
  });
});

describe('routeClassificatie: one line per route of the new resource', () => {
  // CHANGED (english-conversion-contract/AC-26)
  test('exactly the routes that the generator registers, with scope owner, resource and action', () => {
    const labels = contractLabels(invoices.contract);
    const before = keys(literalOf(invoices.original, 'APP_ROUTES'));
    const fresh = keys(literalOf(invoices.after, 'APP_ROUTES')).filter((s) => !before.includes(s));

    expect(labels.sort()).toStrictEqual([
      'DELETE /kit-probe-invoices/:id',
      'GET /kit-probe-invoices',
      'PATCH /kit-probe-invoices/:id',
      'POST /kit-probe-invoices',
    ]);
    expect(fresh.sort()).toStrictEqual(labels);
  });

  test.each([
    ['GET /kit-probe-invoices', 'list'],
    ['POST /kit-probe-invoices', 'create'],
    ['PATCH /kit-probe-invoices/:id', 'update'],
    ['DELETE /kit-probe-invoices/:id', 'delete'],
    // CHANGED (english-conversion-contract/AC-26)
  ])("%s is { scope: 'owner', resource: 'invoices', action: '%s' }", (label, action) => {
    const className = objectOf(property(literalOf(invoices.after, 'APP_ROUTES'), label));

    expect(textOf(property(className, 'scope'))).toBe('owner');
    expect(textOf(property(className, 'resource'))).toBe('kit_probe_invoices');
    expect(textOf(property(className, 'action'))).toBe(action);
    expect(keys(className).sort()).toStrictEqual(['action', 'resource', 'scope']);
  });

  // CHANGED (english-conversion-contract/AC-26)
  test('the action follows the method of the contract, also for any other name', () => {
    for (const label of contractLabels(invoices.contract)) {
      const method = label.split(' ')[0] ?? '';
      const className = objectOf(property(literalOf(invoices.after, 'APP_ROUTES'), label));

      expect(textOf(property(className, 'action'))).toBe(ACTION_OF_METHOD[method]);
    }
  });
});

describe('resources: one line for the table', () => {
  // CHANGED (english-conversion-contract/AC-26)
  test("key is the table name; table 'public.invoices'; list points to the list route in APP_ROUTES", () => {
    const line = objectOf(property(literalOf(invoices.after, 'APP_RESOURCES'), 'kit_probe_invoices'));
    const list = textOf(property(line, 'list'));
    const className = objectOf(property(literalOf(invoices.after, 'APP_ROUTES'), list ?? ''));

    expect(textOf(property(line, 'table'))).toBe('public.kit_probe_invoices');
    expect(list).toBe('GET /kit-probe-invoices');
    expect(textOf(property(className, 'action'))).toBe('list');
    expect(textOf(property(className, 'resource'))).toBe('kit_probe_invoices');
  });

  // CHANGED (english-conversion-contract/AC-26)
  test('the key and table follow the derived table name (work-items becomes work_items, route /work-items)', async () => {
    const out = await compute('kit-probe-work-items');
    const line = objectOf(property(literalOf(out.after, 'APP_RESOURCES'), 'kit_probe_work_items'));

    expect(textOf(property(line, 'table'))).toBe('public.kit_probe_work_items');
    expect(textOf(property(line, 'list'))).toBe('GET /kit-probe-work-items');
    expect(
      textOf(
        property(objectOf(property(literalOf(out.after, 'APP_ROUTES'), 'POST /kit-probe-work-items')), 'resource'),
      ),
    ).toBe('kit_probe_work_items');
  });

  test('every owner route points to a key that is in resources (otherwise the suite is red)', () => {
    const resources = keys(literalOf(invoices.after, 'APP_RESOURCES'));
    const classes = literalOf(invoices.after, 'APP_ROUTES')?.properties ?? [];
    const declared = classes
      .map((e) => textOf(property(objectOf(property(literalOf(invoices.after, 'APP_ROUTES'), key(e))), 'resource')))
      .filter((r): r is string => r !== undefined);

    expect(declared).toContain('kit_probe_invoices');
    for (const resource of declared) expect(resources).toContain(resource);
  });
});

describe('sample: as a marker to fill in, no invented field values', () => {
  // CHANGED (english-conversion-contract/AC-26)
  test.each(['create', 'createSecond', 'spoof', 'update'])(
    'sample.%s is an empty object with the marker INVULLEN',
    (kind) => {
      const line = objectOf(property(literalOf(invoices.after, 'APP_RESOURCES'), 'kit_probe_invoices'));
      const sample = objectOf(property(objectOf(property(line, 'sample')), kind));

      expect(sample).toBeDefined();
      expect(sample?.properties).toHaveLength(0);
      expect(sample?.getText()).toContain(MARKING);
    },
  );

  test('all mandatory samples and the allowed test role; no invented resource fields', () => {
    const line = objectOf(property(literalOf(invoices.after, 'APP_RESOURCES'), 'kit_probe_invoices'));

    expect(keys(objectOf(property(line, 'sample'))).sort()).toStrictEqual([
      'create',
      // CHANGED (english-conversion-contract/AC-26)
      'createSecond',
      'spoof',
      'update',
    ]);
    expect(keys(line).sort()).toStrictEqual(['list', 'role', 'sample', 'table']);
  });

  test.each([
    { name: 'kit-probe-admin-notes', roles: ['admin'], role: 'admin', table: 'kit_probe_admin_notes' },
    { name: 'kit-probe-mixed-notes', roles: ['admin', 'user'], role: 'user', table: 'kit_probe_mixed_notes' },
  ])('the declaration picks an allowed test role for $name', async ({ name, roles, role, table }) => {
    const result = await compute(name, roles);
    const rule = objectOf(property(literalOf(result.after, 'APP_RESOURCES'), table));
    // CHANGED (english-conversion-contract/AC-26)
    expect(property(rule, 'role')?.getText()).toBe(`'${role}'`);
  });

  test('the marker is also in the printed change itself, so that a missed fill-in can be found', () => {
    expect(invoices.hunks.map(({ replace }) => replace).join('\n')).toContain(MARKING);
  });
});

describe('the output of pnpm new:resource --dry-run', () => {
  const script = path.resolve('scripts/kit/new-resource.mjs');
  let output = '';
  let root = '';

  beforeAll(() => {
    root = copy('kit-probe-invoices');
    output = execFileSync(process.execPath, [script, 'kit-probe-invoices', '--roles', 'user', '--dry-run'], {
      cwd: root,
      encoding: 'utf8',
    });
  });

  test('names test/security/app/resources.ts and prints both changes (search and replace)', () => {
    expect(output).toContain(`--- ${RESOURCES}`);
    expect(output).toContain("'GET /kit-probe-invoices'");
    expect(output).toContain("'DELETE /kit-probe-invoices/:id'");
    // CHANGED (english-conversion-contract/AC-26)
    expect(output).toContain("table: 'public.kit_probe_invoices'");
    expect(output).toContain(MARKING);
  });

  test('the existing gate changes are still in it', () => {
    expect(output).toContain('--- src/shared/permissions.test.ts');
    expect(output).toContain('--- src/web/routes.test.tsx');
  });

  test('the tester is named as the one who fills in the samples; resources.ts is not under Written', () => {
    const written = output.split('Existing tests')[0] ?? '';

    expect(written).not.toContain(RESOURCES);
    expect(output).toMatch(/tester[^\n]*sample|sample[^\n]*tester/i);
  });

  test('writes nothing: resources.ts in the directory is unchanged', () => {
    expect(readFileSync(path.join(root, RESOURCES), 'utf8')).toBe(RESOURCES_TEXT);
    expect(existsSync(path.join(root, 'src/shared/contracts/kit-probe-invoices.ts'))).toBe(false);
  });
});
