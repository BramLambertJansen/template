import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as prettier from 'prettier';
import ts from 'typescript';
import { afterAll, describe, expect, test } from 'vitest';
import { pasToe, plan } from '../../scripts/kit/new-resource.mjs';

// suitecontract/AC-4 (docs/template/specs/suite-volgt-contract.md, Ontwerp 2): next to the declaration for
// test/security/app/resources.ts, pnpm new:resource also prints the lines that add <naam>:read and <naam>:write with the
// roles from --rollen to APP_ORACLE (test/security/app/oracle.ts). Without those lines security/AC-4 ("the oracle
// has exactly the keys of permissions.names") is red. The script does not write oracle.ts; without oracle.ts in the
// copy it prints nothing for it. The app part in the copy is this test's own text, so no row of the repo plays a part
// (spec kit-and-app-parts, AC-80).

const ORACLE = 'test/security/app/oracle.ts';
const RESOURCES = 'test/security/app/resources.ts';
const ORACLE_TEKST = `import type { Role } from '../../../src/shared/roles.ts';

export const APP_ORACLE = {
  'memos:read': ['user', 'admin'],
  'memos:write': ['admin'],
} as const satisfies Readonly<Record<string, readonly Role[]>>;
`;
const RESOURCES_TEKST = `export const APP_ROUTES = {
  'GET /memos': { scope: 'admin' },
};

export const APP_RESOURCES = {
  memos: { tabel: 'public.memos', sample: { create: {}, createTweede: {} }, lijst: 'GET /memos' },
};
`;
type Deel = 'oracle' | 'resources';
const PERMISSIES = 'src/shared/permissions.ts';

const NODIG = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  PERMISSIES,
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

function schrijfDeel(root: string, pad: string, tekst: string): void {
  mkdirSync(path.join(root, path.dirname(pad)), { recursive: true });
  writeFileSync(path.join(root, pad), tekst);
}

// A copy with the ordinary files, plus the files of the app part of the security suite that the test asks for.
function kopie(naam: string, delen: readonly Deel[]): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-oracle-'));
  tijdelijkeMappen.push(root);
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  if (delen.includes('oracle')) schrijfDeel(root, ORACLE, ORACLE_TEKST);
  if (delen.includes('resources')) schrijfDeel(root, RESOURCES, RESOURCES_TEKST);
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(
    path.join(root, `docs/specs/${naam}.md`),
    `---\nstatus: goedgekeurd\nnamespace: ${naam}\n---\n\n# ${naam}\n`,
  );
  return root;
}

function bron(pad: string, tekst: string): ts.SourceFile {
  return ts.createSourceFile(pad, tekst, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function bezoek(wortel: ts.Node, doe: (node: ts.Node) => void): void {
  doe(wortel);
  ts.forEachChild(wortel, (kind) => {
    bezoek(kind, doe);
  });
}

// `{ … } as const satisfies Record<…>` and similar wrappers removed: the literal object value underneath.
function uitgepakt(uitdrukking: ts.Expression): ts.Expression {
  let huidig = uitdrukking;
  while (ts.isSatisfiesExpression(huidig) || ts.isAsExpression(huidig) || ts.isParenthesizedExpression(huidig)) {
    huidig = huidig.expression;
  }
  return huidig;
}

function sleutelVan(eigenschap: ts.ObjectLiteralElementLike): string {
  const naam = eigenschap.name;
  if (naam === undefined) return '';
  return ts.isStringLiteralLike(naam) || ts.isIdentifier(naam) ? naam.text : naam.getText();
}

function teksten(uitdrukking: ts.Expression): string[] {
  const array = uitgepakt(uitdrukking);
  if (!ts.isArrayLiteralExpression(array)) return [];
  return array.elements.filter(ts.isStringLiteralLike).map((element) => element.text);
}

// APP_ORACLE as key → roles.
function oracleVan(tekst: string): Map<string, string[]> {
  const uit = new Map<string, string[]>();
  bezoek(bron(ORACLE, tekst), (node) => {
    if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'APP_ORACLE') return;
    if (node.initializer === undefined) return;
    const letterlijk = uitgepakt(node.initializer);
    if (!ts.isObjectLiteralExpression(letterlijk)) return;
    for (const eigenschap of letterlijk.properties) {
      if (ts.isPropertyAssignment(eigenschap)) uit.set(sleutelVan(eigenschap), teksten(eigenschap.initializer));
    }
  });
  return uit;
}

// permissions.names: 'app.use' from core plus the keys of the own table of the app, `const ownPermissions = { … }`.
function permissieNamen(tekst: string): string[] {
  const namen = ['app.use'];
  bezoek(bron(PERMISSIES, tekst), (node) => {
    if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'ownPermissions') return;
    if (node.initializer === undefined) return;
    const tabel = uitgepakt(node.initializer);
    if (!ts.isObjectLiteralExpression(tabel)) return;
    namen.push(...tabel.properties.map(sleutelVan));
  });
  return namen;
}

const sorteer = (lijst: Iterable<string>): string[] => [...lijst].sort();

// The keys that are on only one side. In the repo itself that is empty (security/AC-4 guards that in test:db); in the
// copy of check:new-resource a generated resource is already in permissions.ts whose printed oracle line was not
// applied.
// So the tests below compare the difference before and after the generator, not the full lists.
function verschil(oracle: Iterable<string>, tabel: readonly string[]): string[] {
  const links = new Set(oracle);
  const rechts = new Set(tabel);
  return sorteer([...[...links].filter((s) => !rechts.has(s)), ...[...rechts].filter((s) => !links.has(s))]);
}
const basisVerschil = (uit: Uitkomst): string[] =>
  verschil(oracleVan(uit.origineel).keys(), permissieNamen(readFileSync(PERMISSIES, 'utf8')));

interface Uitkomst {
  readonly root: string;
  readonly origineel: string;
  readonly hunks: { readonly pad: string; readonly zoek: string; readonly vervang: string }[];
  readonly bestanden: string[];
  readonly gates: string[];
  readonly permissies: string;
  readonly na: string;
}

async function bereken(naam: string, rollen: string[], delen: readonly Deel[] = ['oracle']): Promise<Uitkomst> {
  const root = kopie(naam, delen);
  const p = await plan(root, naam, { rollen, nu: new Date('2000-01-01T00:00:00Z') });
  const hunks = p.declaratie.filter(({ pad }) => pad === ORACLE);
  const origineel = delen.includes('oracle') ? ORACLE_TEKST : '';
  let na = origineel;
  for (const hunk of hunks) na = pasToe(na, hunk);
  return {
    root,
    origineel,
    hunks,
    bestanden: p.bestanden.map(({ pad }) => pad),
    gates: p.gates.map(({ pad }) => pad),
    permissies: p.bestanden.find(({ pad }) => pad === PERMISSIES)?.inhoud ?? '',
    na,
  };
}

describe('suitecontract/AC-4: the oracle line in the plan', () => {
  test('suitecontract/AC-4: the plan holds exactly one change for test/security/app/oracle.ts', async () => {
    const uit = await bereken('kit-probe-invoices', ['user']);

    expect(uit.hunks.map(({ pad }) => pad)).toStrictEqual([ORACLE]);
  });

  test('suitecontract/AC-4: the search text is exactly once in the current oracle.ts (uniquely applicable Edit)', async () => {
    const uit = await bereken('kit-probe-invoices', ['user']);

    expect(uit.hunks).toHaveLength(1);
    for (const { zoek } of uit.hunks) {
      expect(zoek.trim()).not.toBe('');
      expect(uit.origineel.split(zoek)).toHaveLength(2);
    }
    expect(uit.na).not.toBe(uit.origineel);
  });

  test('suitecontract/AC-4: after applying, <naam>:read and <naam>:write with the roles from --rollen are in APP_ORACLE', async () => {
    const uit = await bereken('kit-probe-invoices', ['user']);
    const oracle = oracleVan(uit.na);

    expect(oracle.get('kit-probe-invoices:read')).toStrictEqual(['user']);
    expect(oracle.get('kit-probe-invoices:write')).toStrictEqual(['user']);
  });

  test.each([
    { rollen: ['admin'], verwacht: ['admin'] },
    { rollen: ['user', 'admin'], verwacht: ['admin', 'user'] },
    { rollen: ['admin', 'user'], verwacht: ['admin', 'user'] },
  ])(
    'suitecontract/AC-4: --rollen $rollen gives the roles $verwacht in the oracle (order unimportant)',
    async ({ rollen, verwacht }) => {
      const uit = await bereken('kit-probe-mixed-notes', rollen);
      const oracle = oracleVan(uit.na);

      expect(sorteer(oracle.get('kit-probe-mixed-notes:read') ?? [])).toStrictEqual(sorteer(verwacht));
      expect(sorteer(oracle.get('kit-probe-mixed-notes:write') ?? [])).toStrictEqual(sorteer(verwacht));
    },
  );

  test('suitecontract/AC-4: the existing oracle lines stay', async () => {
    const uit = await bereken('kit-probe-invoices', ['user']);
    const voor = oracleVan(uit.origineel);
    const na = oracleVan(uit.na);

    expect(voor.size).toBeGreaterThan(0);
    for (const [sleutel, rollen] of voor) expect(na.get(sleutel)).toStrictEqual(rollen);
  });

  test('suitecontract/AC-4: the result is formatted according to Prettier (pnpm format:check stays green)', async () => {
    const uit = await bereken('kit-probe-invoices', ['user']);
    const filepath = path.join(uit.root, ORACLE);
    const config = await prettier.resolveConfig(filepath);

    expect(uit.na).not.toBe(uit.origineel);
    expect(await prettier.check(uit.na, { ...config, filepath })).toBe(true);
  });
});

describe('suitecontract/AC-4: the keys of the oracle equal those of the permission table', () => {
  test('suitecontract/AC-4: after the oracle line and writing permissions.ts the keys are equal', async () => {
    const uit = await bereken('kit-probe-invoices', ['user']);

    expect(permissieNamen(uit.permissies)).toContain('kit-probe-invoices:read');
    expect(permissieNamen(uit.permissies)).toContain('kit-probe-invoices:write');
    expect(verschil(oracleVan(uit.na).keys(), permissieNamen(uit.permissies))).toStrictEqual(basisVerschil(uit));
  });

  test('suitecontract/AC-4: the comparison proves something: without the oracle line the keys differ (red in security/AC-4)', async () => {
    const uit = await bereken('kit-probe-invoices', ['user']);

    expect(verschil(oracleVan(uit.origineel).keys(), permissieNamen(uit.permissies))).toStrictEqual(
      sorteer([...basisVerschil(uit), 'kit-probe-invoices:read', 'kit-probe-invoices:write']),
    );
  });

  test('suitecontract/AC-4: also for a name with a hyphen (work-items) the keys are equal', async () => {
    const uit = await bereken('kit-probe-work-items', ['user', 'admin']);

    expect(oracleVan(uit.na).has('kit-probe-work-items:read')).toBe(true);
    expect(oracleVan(uit.na).has('kit-probe-work-items:write')).toBe(true);
    expect(verschil(oracleVan(uit.na).keys(), permissieNamen(uit.permissies))).toStrictEqual(basisVerschil(uit));
  });
});

describe('suitecontract/AC-4: the script does not write oracle.ts', () => {
  test('suitecontract/AC-4: oracle.ts is not a written file or a gate change; the copy is unchanged', async () => {
    const uit = await bereken('kit-probe-invoices', ['user']);

    expect(uit.bestanden).not.toContain(ORACLE);
    expect(uit.gates).not.toContain(ORACLE);
    expect(readFileSync(path.join(uit.root, ORACLE), 'utf8')).toBe(uit.origineel);
  });

  test('suitecontract/AC-4: without oracle.ts in the copy the plan holds no change for it', async () => {
    const uit = await bereken('kit-probe-invoices', ['user'], []);

    expect(uit.hunks).toStrictEqual([]);
  });

  test('suitecontract/AC-4: with oracle.ts but without resources.ts only oracle.ts gets a change', async () => {
    const root = kopie('kit-probe-invoices', ['oracle']);
    const p = await plan(root, 'kit-probe-invoices', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });

    expect(p.declaratie.map(({ pad }) => pad)).toStrictEqual([ORACLE]);
  });

  test('suitecontract/AC-4: with both files the two changes for resources.ts stay and one for oracle.ts is added', async () => {
    const root = kopie('kit-probe-invoices', ['oracle', 'resources']);
    const p = await plan(root, 'kit-probe-invoices', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });

    expect(sorteer(p.declaratie.map(({ pad }) => pad))).toStrictEqual([ORACLE, RESOURCES, RESOURCES]);
  });
});

describe('suitecontract/AC-4: the output of pnpm new:resource --dry-run', () => {
  const script = path.resolve('scripts/kit/new-resource.mjs');

  test('suitecontract/AC-4: prints the change for test/security/app/oracle.ts with both permissions and the roles', () => {
    const root = kopie('kit-probe-invoices', ['oracle', 'resources']);

    const uitvoer = execFileSync(
      process.execPath,
      [script, 'kit-probe-invoices', '--rollen', 'user,admin', '--dry-run'],
      {
        cwd: root,
        encoding: 'utf8',
      },
    );

    expect(uitvoer).toContain(`--- ${ORACLE}`);
    expect(uitvoer).toContain("'kit-probe-invoices:read'");
    expect(uitvoer).toContain("'kit-probe-invoices:write'");
    expect(readFileSync(path.join(root, ORACLE), 'utf8')).toBe(ORACLE_TEKST);
  });
});
