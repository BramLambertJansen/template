import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as prettier from 'prettier';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { bestandsplan, namen, pasToe, plan } from '../../scripts/kit/new-resource.mjs';

// Acceptance tests security-suite PR 4 (docs/specs/security-suite.md, "Wat niet generiek kan" and "Beslissing", option
// a): pnpm new:resource does NOT write test/security/app/resources.ts, but prints the declaration lines for both
// structures (APP_ROUTES and APP_RESOURCES), next to the gate changes. The app part in the copy is this test's own text,
// so no row of the repo plays a part (spec kit-and-app-parts, AC-80). The generator does not know the fields of the resource
// (OV-5): the samples stay as a marker to fill in (INVULLEN), so that the suite stays red until the tester fills them
// in.

const RESOURCES = 'test/security/app/resources.ts';
const ORACLE = 'test/security/app/oracle.ts';
// CHANGED (english-conversion-identifiers/AC-36): the fields and values of D6, here and in the assertions below.
const RESOURCES_TEKST = `export const APP_ROUTES = {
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
const MARKERING = 'INVULLEN';

const NODIG = [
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

const tijdelijkeMappen: string[] = [];

afterAll(() => {
  for (const map of tijdelijkeMappen) rmSync(map, { recursive: true, force: true });
});

function kopie(naam: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-security-'));
  tijdelijkeMappen.push(root);
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, path.dirname(RESOURCES)), { recursive: true });
  writeFileSync(path.join(root, RESOURCES), RESOURCES_TEKST);
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(
    path.join(root, `docs/specs/${naam}.md`),
    `---\nstatus: goedgekeurd\nnamespace: ${naam}\n---\n\n# ${naam}\n`,
  );
  return root;
}

// The plan is JavaScript with JSDoc: we read the new fields via a schema, so that this file compiles before there is
// an implementation and fails only on the assertion.
const wijziging = z.object({ pad: z.string(), zoek: z.string(), vervang: z.string() });
const metDeclaratie = z.object({ declaratie: z.array(wijziging) });

interface Uitkomst {
  readonly root: string;
  readonly origineel: string;
  readonly hunks: z.infer<typeof wijziging>[];
  readonly bestanden: string[];
  readonly gates: string[];
  readonly contract: string;
  readonly na: string;
}

async function bereken(naam: string, rollen: string[] = ['user']): Promise<Uitkomst> {
  const root = kopie(naam);
  const p = await plan(root, naam, { rollen, nu: new Date('2000-01-01T00:00:00Z') });
  const hunks = metDeclaratie.safeParse(p).data?.declaratie ?? [];
  const origineel = RESOURCES_TEKST;
  let na = origineel;
  for (const hunk of hunks) na = pasToe(na, hunk);
  return {
    root,
    origineel,
    hunks,
    bestanden: p.bestanden.map(({ pad }) => pad),
    gates: p.gates.map(({ pad }) => pad),
    contract: p.bestanden.find(({ pad }) => pad === `src/shared/contracts/${naam}.ts`)?.inhoud ?? '',
    na,
  };
}

// --- look at the printed change as a syntax tree (shape, no text comparison) ----------------------------------------

function bron(tekst: string): ts.SourceFile {
  return ts.createSourceFile(RESOURCES, tekst, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function letterlijkVan(tekst: string, variabele: string): ts.ObjectLiteralExpression | undefined {
  let gevonden: ts.ObjectLiteralExpression | undefined;
  const bezoek = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === variabele && node.initializer !== undefined) {
      if (ts.isObjectLiteralExpression(node.initializer)) gevonden = node.initializer;
    }
    ts.forEachChild(node, bezoek);
  };
  bezoek(bron(tekst));
  return gevonden;
}

function sleutel(eigenschap: ts.ObjectLiteralElementLike): string {
  const naam = eigenschap.name;
  if (naam === undefined) return '';
  return ts.isStringLiteral(naam) || ts.isIdentifier(naam) ? naam.text : naam.getText();
}

function eigenschap(letterlijk: ts.ObjectLiteralExpression | undefined, naam: string): ts.Expression | undefined {
  const gevonden = letterlijk?.properties.find((e) => sleutel(e) === naam);
  return gevonden !== undefined && ts.isPropertyAssignment(gevonden) ? gevonden.initializer : undefined;
}

function objectVan(uitdrukking: ts.Expression | undefined): ts.ObjectLiteralExpression | undefined {
  return uitdrukking !== undefined && ts.isObjectLiteralExpression(uitdrukking) ? uitdrukking : undefined;
}

function tekstVan(uitdrukking: ts.Expression | undefined): string | undefined {
  return uitdrukking !== undefined && ts.isStringLiteralLike(uitdrukking) ? uitdrukking.text : undefined;
}

function sleutels(letterlijk: ts.ObjectLiteralExpression | undefined): string[] {
  return letterlijk?.properties.map(sleutel) ?? [];
}

// The routes of the new resource as the generator registers them (the generated contract module), as 'METHODE /pad'.
function contractLabels(contract: string): string[] {
  const paren = [...contract.matchAll(/method: '(\w+)',\s*path: '([^']+)'/g)];
  return paren.map(([, methode, pad]) => `${methode ?? ''} ${pad ?? ''}`);
}

const ACTIE_VAN_METHODE: Readonly<Record<string, string>> = {
  GET: 'list',
  POST: 'create',
  PATCH: 'update',
  DELETE: 'delete',
};

let invoices: Uitkomst;

beforeAll(async () => {
  invoices = await bereken('kit-probe-invoices');
});

describe('the print list (security-suite PR 4, option a)', () => {
  test('the plan holds two changes for test/security/app/resources.ts: APP_ROUTES and APP_RESOURCES', () => {
    expect(invoices.hunks.map(({ pad }) => pad)).toStrictEqual([RESOURCES, RESOURCES]);
  });

  test('resources.ts is not a written file and no gate change of the existing tests', () => {
    expect(invoices.bestanden).not.toContain(RESOURCES);
    expect(invoices.gates).toStrictEqual(['src/shared/permissions.test.ts', 'src/web/routes.test.tsx']);
    expect(readFileSync(path.join(invoices.root, RESOURCES), 'utf8')).toBe(RESOURCES_TEKST);
  });

  test('the file plan names resources.ts as a declaration to print, next to the gates', () => {
    const verwacht = bestandsplan(namen('kit-probe-invoices'), '20000101000000');
    const geparsed = z.object({ declaratie: z.array(z.string()) }).safeParse(verwacht);

    expect(geparsed.data?.declaratie).toStrictEqual([RESOURCES, ORACLE]);
    expect(verwacht.gates).toStrictEqual(['src/shared/permissions.test.ts', 'src/web/routes.test.tsx']);
  });

  test('docs/gouden-pad.md names test/security/app/resources.ts', () => {
    expect(readFileSync('docs/gouden-pad.md', 'utf8')).toContain(RESOURCES);
  });
});

describe('exact, uniquely applicable Edit', () => {
  test('each search text is exactly once in the current file', () => {
    expect(invoices.hunks).toHaveLength(2);
    for (const { zoek } of invoices.hunks) {
      expect(zoek.trim()).not.toBe('');
      expect(invoices.origineel.split(zoek)).toHaveLength(2);
    }
  });

  test('the two changes applied one after the other give a file that still parses with both structures', () => {
    expect(invoices.na).not.toBe(invoices.origineel);
    expect(letterlijkVan(invoices.na, 'APP_ROUTES')).toBeDefined();
    expect(letterlijkVan(invoices.na, 'APP_RESOURCES')).toBeDefined();
  });

  test('the result is formatted according to Prettier (pnpm format:check stays green)', async () => {
    const filepath = path.join(invoices.root, RESOURCES);
    expect(invoices.na).not.toBe(invoices.origineel);
    const config = await prettier.resolveConfig(filepath);

    expect(await prettier.check(invoices.na, { ...config, filepath })).toBe(true);
  });

  test('the existing declarations stay, the samples stay untouched', () => {
    expect(invoices.na).not.toBe(invoices.origineel);
    const voor = bron(invoices.origineel);
    const na = bron(invoices.na);
    const tekstVanVariabele = (b: ts.SourceFile, naam: string) => letterlijkVan(b.getFullText(), naam)?.getText() ?? '';

    expect(sleutels(letterlijkVan(invoices.na, 'APP_ROUTES'))).toEqual(
      expect.arrayContaining(sleutels(letterlijkVan(invoices.origineel, 'APP_ROUTES'))),
    );
    expect(sleutels(letterlijkVan(invoices.na, 'APP_RESOURCES'))).toContain('memos');
    expect(tekstVanVariabele(na, 'APP_SAMPLES')).toBe(tekstVanVariabele(voor, 'APP_SAMPLES'));
  });
});

describe('routeClassificatie: one line per route of the new resource', () => {
  // CHANGED (english-conversion-identifiers/AC-36)
  test('exactly the routes that the generator registers, with scope owner, resource and action', () => {
    const labels = contractLabels(invoices.contract);
    const voor = sleutels(letterlijkVan(invoices.origineel, 'APP_ROUTES'));
    const nieuw = sleutels(letterlijkVan(invoices.na, 'APP_ROUTES')).filter((s) => !voor.includes(s));

    expect(labels.sort()).toStrictEqual([
      'DELETE /kit-probe-invoices/:id',
      'GET /kit-probe-invoices',
      'PATCH /kit-probe-invoices/:id',
      'POST /kit-probe-invoices',
    ]);
    expect(nieuw.sort()).toStrictEqual(labels);
  });

  test.each([
    ['GET /kit-probe-invoices', 'list'],
    ['POST /kit-probe-invoices', 'create'],
    ['PATCH /kit-probe-invoices/:id', 'update'],
    ['DELETE /kit-probe-invoices/:id', 'delete'],
    // CHANGED (english-conversion-identifiers/AC-36)
  ])("%s is { scope: 'owner', resource: 'invoices', action: '%s' }", (label, actie) => {
    const klasse = objectVan(eigenschap(letterlijkVan(invoices.na, 'APP_ROUTES'), label));

    expect(tekstVan(eigenschap(klasse, 'scope'))).toBe('owner');
    expect(tekstVan(eigenschap(klasse, 'resource'))).toBe('kit_probe_invoices');
    expect(tekstVan(eigenschap(klasse, 'action'))).toBe(actie);
    expect(sleutels(klasse).sort()).toStrictEqual(['action', 'resource', 'scope']);
  });

  // CHANGED (english-conversion-identifiers/AC-36)
  test('the action follows the method of the contract, also for any other name', () => {
    for (const label of contractLabels(invoices.contract)) {
      const methode = label.split(' ')[0] ?? '';
      const klasse = objectVan(eigenschap(letterlijkVan(invoices.na, 'APP_ROUTES'), label));

      expect(tekstVan(eigenschap(klasse, 'action'))).toBe(ACTIE_VAN_METHODE[methode]);
    }
  });
});

describe('resources: one line for the table', () => {
  // CHANGED (english-conversion-identifiers/AC-36)
  test("key is the table name; table 'public.invoices'; list points to the list route in APP_ROUTES", () => {
    const regel = objectVan(eigenschap(letterlijkVan(invoices.na, 'APP_RESOURCES'), 'kit_probe_invoices'));
    const lijst = tekstVan(eigenschap(regel, 'list'));
    const klasse = objectVan(eigenschap(letterlijkVan(invoices.na, 'APP_ROUTES'), lijst ?? ''));

    expect(tekstVan(eigenschap(regel, 'table'))).toBe('public.kit_probe_invoices');
    expect(lijst).toBe('GET /kit-probe-invoices');
    expect(tekstVan(eigenschap(klasse, 'action'))).toBe('list');
    expect(tekstVan(eigenschap(klasse, 'resource'))).toBe('kit_probe_invoices');
  });

  // CHANGED (english-conversion-identifiers/AC-36)
  test('the key and table follow the derived table name (work-items becomes work_items, route /work-items)', async () => {
    const uit = await bereken('kit-probe-work-items');
    const regel = objectVan(eigenschap(letterlijkVan(uit.na, 'APP_RESOURCES'), 'kit_probe_work_items'));

    expect(tekstVan(eigenschap(regel, 'table'))).toBe('public.kit_probe_work_items');
    expect(tekstVan(eigenschap(regel, 'list'))).toBe('GET /kit-probe-work-items');
    expect(
      tekstVan(
        eigenschap(
          objectVan(eigenschap(letterlijkVan(uit.na, 'APP_ROUTES'), 'POST /kit-probe-work-items')),
          'resource',
        ),
      ),
    ).toBe('kit_probe_work_items');
  });

  test('every owner route points to a key that is in resources (otherwise the suite is red)', () => {
    const resources = sleutels(letterlijkVan(invoices.na, 'APP_RESOURCES'));
    const klassen = letterlijkVan(invoices.na, 'APP_ROUTES')?.properties ?? [];
    const gedeclareerd = klassen
      .map((e) =>
        tekstVan(eigenschap(objectVan(eigenschap(letterlijkVan(invoices.na, 'APP_ROUTES'), sleutel(e))), 'resource')),
      )
      .filter((r): r is string => r !== undefined);

    expect(gedeclareerd).toContain('kit_probe_invoices');
    for (const resource of gedeclareerd) expect(resources).toContain(resource);
  });
});

describe('sample: as a marker to fill in, no invented field values', () => {
  // CHANGED (english-conversion-identifiers/AC-36)
  test.each(['create', 'createSecond', 'spoof', 'update'])(
    'sample.%s is an empty object with the marker INVULLEN',
    (soort) => {
      const regel = objectVan(eigenschap(letterlijkVan(invoices.na, 'APP_RESOURCES'), 'kit_probe_invoices'));
      const sample = objectVan(eigenschap(objectVan(eigenschap(regel, 'sample')), soort));

      expect(sample).toBeDefined();
      expect(sample?.properties).toHaveLength(0);
      expect(sample?.getText()).toContain(MARKERING);
    },
  );

  test('all mandatory samples and the allowed test role; no invented resource fields', () => {
    const regel = objectVan(eigenschap(letterlijkVan(invoices.na, 'APP_RESOURCES'), 'kit_probe_invoices'));

    expect(sleutels(objectVan(eigenschap(regel, 'sample'))).sort()).toStrictEqual([
      'create',
      // CHANGED (english-conversion-identifiers/AC-36)
      'createSecond',
      'spoof',
      'update',
    ]);
    expect(sleutels(regel).sort()).toStrictEqual(['list', 'role', 'sample', 'table']);
  });

  test.each([
    { naam: 'kit-probe-admin-notes', rollen: ['admin'], rol: 'admin', tabel: 'kit_probe_admin_notes' },
    { naam: 'kit-probe-mixed-notes', rollen: ['admin', 'user'], rol: 'user', tabel: 'kit_probe_mixed_notes' },
  ])('the declaration picks an allowed test role for $naam', async ({ naam, rollen, rol, tabel }) => {
    const result = await bereken(naam, rollen);
    const rule = objectVan(eigenschap(letterlijkVan(result.na, 'APP_RESOURCES'), tabel));
    // CHANGED (english-conversion-identifiers/AC-36)
    expect(eigenschap(rule, 'role')?.getText()).toBe(`'${rol}'`);
  });

  test('the marker is also in the printed change itself, so that a missed fill-in can be found', () => {
    expect(invoices.hunks.map(({ vervang }) => vervang).join('\n')).toContain(MARKERING);
  });
});

describe('the output of pnpm new:resource --dry-run', () => {
  const script = path.resolve('scripts/kit/new-resource.mjs');
  let uitvoer = '';
  let root = '';

  beforeAll(() => {
    root = kopie('kit-probe-invoices');
    uitvoer = execFileSync(process.execPath, [script, 'kit-probe-invoices', '--rollen', 'user', '--dry-run'], {
      cwd: root,
      encoding: 'utf8',
    });
  });

  test('names test/security/app/resources.ts and prints both changes (search and replace)', () => {
    expect(uitvoer).toContain(`--- ${RESOURCES}`);
    expect(uitvoer).toContain("'GET /kit-probe-invoices'");
    expect(uitvoer).toContain("'DELETE /kit-probe-invoices/:id'");
    // CHANGED (english-conversion-identifiers/AC-36)
    expect(uitvoer).toContain("table: 'public.kit_probe_invoices'");
    expect(uitvoer).toContain(MARKERING);
  });

  test('the existing gate changes are still in it', () => {
    expect(uitvoer).toContain('--- src/shared/permissions.test.ts');
    expect(uitvoer).toContain('--- src/web/routes.test.tsx');
  });

  test('the tester is named as the one who fills in the samples; resources.ts is not under Written', () => {
    const geschreven = uitvoer.split('Existing tests')[0] ?? '';

    expect(geschreven).not.toContain(RESOURCES);
    expect(uitvoer).toMatch(/tester[^\n]*sample|sample[^\n]*tester/i);
  });

  test('writes nothing: resources.ts in the directory is unchanged', () => {
    expect(readFileSync(path.join(root, RESOURCES), 'utf8')).toBe(RESOURCES_TEKST);
    expect(existsSync(path.join(root, 'src/shared/contracts/kit-probe-invoices.ts'))).toBe(false);
  });
});
