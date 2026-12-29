import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import ts from 'typescript';
import { z } from 'zod';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { expectAbsent } from '../support/absence.ts';

// Acceptance tests lijstpagina/AC-8 (docs/specs/lijstpagina.md, 'Generator'): the output of pnpm new:resource holds a
// list with search and sort in the search params. That this output passes the fast checks of the starter is proven by
// check:new-resource.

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

// Every temporary directory the test creates, for the cleanup afterwards.
const tijdelijkeMappen: string[] = [];

function tijdelijk(voorvoegsel: string): string {
  const map = mkdtempSync(path.join(tmpdir(), voorvoegsel));
  tijdelijkeMappen.push(map);
  return map;
}

afterAll(() => {
  for (const map of tijdelijkeMappen) rmSync(map, { recursive: true, force: true });
});

const goedgekeurd = '---\nstatus: goedgekeurd\nnamespace: kit-probe-notities\n---\n\n# kit-probe-notities\n';

let uitvoer: Record<string, string> = {};

function inhoud(pad: string): string {
  return uitvoer[pad] ?? '';
}

beforeAll(async () => {
  const root = tijdelijk('new-resource-lijst-');
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(path.join(root, 'docs/specs/kit-probe-notities.md'), goedgekeurd);
  const p = await plan(root, 'kit-probe-notities', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
  uitvoer = Object.fromEntries(p.bestanden.map(({ pad, inhoud: tekst }) => [pad, tekst]));
});

describe('contract (lijstpagina/AC-8)', () => {
  test('the list input is a strict search/sort schema from defineListSearch, no separate cursor', () => {
    const contract = inhoud('src/shared/contracts/kit-probe-notities.ts');

    expect(contract).toContain("from '#core/shared/list-search.ts'");
    expect(contract).toMatch(/defineListSearch\(\s*\{/);
    expect(contract).toMatch(/sorts:\s*\[\s*'newest',\s*'oldest'\s*\]/);
    expect(contract).toMatch(/kitProbeNotitiesSearch\.api/);
    expect(contract).not.toMatch(/input:\s*z\.object\(\{\s*cursor/);
  });
});

describe('web route (lijstpagina/AC-8)', () => {
  test('validateSearch uses the web schema; the cursor is not in the URL', () => {
    const route = inhoud('src/web/routes/_app/kit-probe-notities.tsx');

    expect(route).toMatch(/validateSearch:\s*kitProbeNotitiesSearch\.web/);
    expect(route).not.toContain('cursor');
  });
});

describe('queries (lijstpagina/AC-8)', () => {
  test('the search is in the query key and in the request; cursor only via the page param', () => {
    const queries = inhoud('src/web/features/kit-probe-notities/queries.ts');

    expect(queries).toMatch(/list:\s*\(\s*\w+/);
    expect(queries).toMatch(/queryKey:\s*kitProbeNotitiesKeys\.list\(\s*\w+/);
    expect(queries).toContain('placeholderData');
    expect(queries).toContain('getNextPageParam');
    expect(queries).toMatch(/\.\.\.\s*search/);
  });
});

describe('page (lijstpagina/AC-8)', () => {
  test('uses useListSearch and ListToolbar, no own navigation or cursor in the URL', () => {
    const pagina = inhoud('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx');

    expect(pagina).toContain('useListSearch');
    expect(pagina).toContain('ListToolbar');
    expect(pagina).not.toMatch(/cursor/);
  });

  test('deduplicates the merged pages by id, first occurrence wins', () => {
    const pagina = inhoud('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx');

    expect(pagina).toMatch(/uniqueById\(data\.pages\.flatMap/);
  });
});

describe('texts (lijstpagina/AC-8)', () => {
  test('search, sort and empty-with-filters verbatim from the spec', () => {
    // Only the block of the new resource counts: 'Zoeken' and 'Nieuwste eerst' are already in the block of accounts.
    const tekst = inhoud('src/web/copy/ui.ts').split(/^\s*kitProbeNotities:\s*\{/m)[1] ?? '';

    expect(tekst).toContain("'Zoeken'");
    expect(tekst).toContain("'Nieuwste eerst'");
    expect(tekst).toContain("'Oudste eerst'");
    expect(tekst).toContain("'Niets gevonden. Pas je zoekopdracht aan.'");
  });
});

// Really load the generated contract module: in a directory inside the repo (so that '#core/*' and zod resolve), with
// the generated ids.ts and the permissions after the gate change, and the real kit.ts.
const searchModule = z.object({
  kitProbeNotitiesSearch: z.object({ api: z.instanceof(z.ZodType), web: z.instanceof(z.ZodType) }),
  kitProbeNotitiesItem: z.instanceof(z.ZodType),
});
const werkmap = path.join(import.meta.dirname, `.tmp-lijst-${String(process.pid)}`);
let search: z.infer<typeof searchModule>['kitProbeNotitiesSearch'] | undefined;
let item: z.infer<typeof searchModule>['kitProbeNotitiesItem'] | undefined;
const copyModule = z.object({
  copy: z.object({
    kitProbeNotities: z.object({
      loading: z.string(),
      shown: z.custom<(count: number, more: boolean) => string>((v) => typeof v === 'function'),
    }),
  }),
});
let copyNotities: z.infer<typeof copyModule>['copy']['kitProbeNotities'] | undefined;

describe('generated contract, really loaded (lijstpagina/AC-8)', () => {
  beforeAll(async () => {
    const root = tijdelijk('new-resource-lijst-mod-');
    for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    writeFileSync(path.join(root, 'docs/specs/kit-probe-notities.md'), goedgekeurd);
    const p = await plan(root, 'kit-probe-notities', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
    const schrijf = (pad: string, tekst: string) => {
      mkdirSync(path.dirname(path.join(werkmap, pad)), { recursive: true });
      writeFileSync(path.join(werkmap, pad), tekst);
    };
    // limits.ts added (spec suite-volgt-contract): the generated contract imports NOTITIES_PAGE_SIZE for pageSize.
    for (const pad of ['src/shared/contracts/kit-probe-notities.ts', 'src/shared/ids.ts', 'src/shared/limits.ts'])
      schrijf(pad, p.bestanden.find((b) => b.pad === pad)?.inhoud ?? '');
    schrijf('src/shared/contracts/kit.ts', readFileSync('src/shared/contracts/kit.ts', 'utf8'));
    // ADR 0046 point 32: permissions.ts is no longer a gate change but a file the script writes itself.
    expect(p.bestanden.map((b) => b.pad)).toContain('src/shared/permissions.ts');
    schrijf('src/shared/permissions.ts', p.bestanden.find((b) => b.pad === 'src/shared/permissions.ts')?.inhoud ?? '');
    schrijf('src/web/copy/ui.ts', p.bestanden.find((b) => b.pad === 'src/web/copy/ui.ts')?.inhoud ?? '');
    const copyMod: unknown = await import(pathToFileURL(path.join(werkmap, 'src/web/copy/ui.ts')).href);
    const copyGeparsed = copyModule.safeParse(copyMod);
    copyNotities = copyGeparsed.success ? copyGeparsed.data.copy.kitProbeNotities : undefined;
    const mod: unknown = await import(
      pathToFileURL(path.join(werkmap, 'src/shared/contracts/kit-probe-notities.ts')).href
    );
    const geparsed = searchModule.safeParse(mod);
    search = geparsed.success ? geparsed.data.kitProbeNotitiesSearch : undefined;
    item = geparsed.success ? geparsed.data.kitProbeNotitiesItem : undefined;
  });

  afterAll(() => {
    rmSync(werkmap, { recursive: true, force: true });
  });

  test('notitiesSearch is exported with an api schema and a web schema', () => {
    expect(search).toBeDefined();
  });

  test('api: valid input is accepted', () => {
    expect(search?.api.safeParse({ q: ' cheese ', sort: 'oldest' }).success).toBe(true);
    expect(search?.api.safeParse({}).success).toBe(true);
    expect(search?.api.safeParse({ limit: 1 }).success).toBe(true);
  });

  test('the generated contract takes newest without a sort, accepts newest and oldest, and refuses nieuwste and oudste', () => {
    expect(search?.api.safeParse({}).data).toMatchObject({ sort: 'newest' });
    for (const sort of ['newest', 'oldest']) expect(search?.api.safeParse({ sort }).success, sort).toBe(true);
    for (const sort of ['nieuwste', 'oudste']) expect(search?.api.safeParse({ sort }).success, sort).toBe(false);
  });

  test('the generated list item has createdAt and refuses aangemaakt', () => {
    const row = { id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b', createdAt: '2026-01-01T12:00:00.000Z' };

    expect(item?.safeParse(row).success).toBe(true);
    expect(item?.safeParse({ ...row, aangemaakt: row.createdAt }).success).toBe(false);
  });

  test.each([
    ['unknown key', { onzin: 'x' }],
    ['too long q', { q: 'x'.repeat(101) }],
    ['invalid sort', { sort: 'nonsense' }],
  ])('api: %s is refused', (_, invoer) => {
    expect(search?.api.safeParse(invoer).success).toBe(false);
  });

  test('web: invalid values fall back to the default, without an error', () => {
    const resultaat = search?.web.safeParse({ sort: 'nonsense', q: 'x'.repeat(101), onzin: 1 });
    expect(resultaat?.success).toBe(true);
    expect(resultaat?.data).toStrictEqual({});
  });
});

describe('generated spec (phase 1, lijstpagina/AC-8)', () => {
  let spec = '';
  beforeAll(async () => {
    const root = tijdelijk('new-resource-lijst-spec-');
    for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    const p = await plan(root, 'kit-probe-notities');
    spec = p.bestanden.find(({ pad }) => pad === 'docs/specs/kit-probe-notities.md')?.inhoud ?? '';
  });

  // CHANGED (lijstpagina/AC-8, english-conversion-strings/AC-32): the spec skeleton is English since part Y (K2, K5);
  // "zoeken" and "sorteren|sortering" become "search" and "sort|sorting". AC text holds: the AC asks for search and
  // sorting in the generated list, which the skeleton still names.
  test('asks about search and sorting', () => {
    expect(spec).toMatch(/search/i);
    expect(spec).toMatch(/sort|sorting/i);
    expect(spec).toContain('`/api/kit-probe-notities?q=&sort=&cursor=`');
  });

  test('cursor bound to the sort: a foreign cursor gives VALIDATION', () => {
    expect(spec).toMatch(/cursor[^\n]*(sorting|sort)[^\n]*VALIDATION|VALIDATION[^\n]*cursor[^\n]*(sorting|sort)/i);
  });

  test('escaping of %, _ and \\ when searching', () => {
    expect(spec).toContain('`%`');
    expect(spec).toContain('`_`');
    expect(spec).toContain('`\\`');
    expect(spec).toMatch(/escap/i);
  });

  test('names ListToolbar and useListSearch among the components', () => {
    expect(spec).toContain('ListToolbar');
    expect(spec).toContain('useListSearch');
  });
});

describe('no Dutch sort or field name in the generated code', () => {
  test('the generated contract, route, page and spec hold no nieuwste, oudste or aangemaakt', async () => {
    const root = tijdelijk('new-resource-lijst-namen-');
    for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    const skeleton = await plan(root, 'kit-probe-notities');
    const files = [
      inhoud('src/shared/contracts/kit-probe-notities.ts'),
      inhoud('src/api/routes/kit-probe-notities.ts'),
      inhoud('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx'),
      skeleton.bestanden.find(({ pad }) => pad === 'docs/specs/kit-probe-notities.md')?.inhoud ?? '',
    ];

    for (const text of files) {
      expect(text).not.toBe('');
      expectAbsent(text, /nieuwste|oudste|aangemaakt/i, { recognizes: ['nieuwste', 'oudste', 'Aangemaakt'] });
    }
  });
});

describe('status line of the generated page (lijstpagina/AC-8)', () => {
  test('an aria-live="polite" line with loading or the number of rows shown, like the accounts page', () => {
    const pagina = inhoud('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx');

    expect(pagina).toMatch(/aria-live=["{]+polite/);
    expect(pagina).toMatch(
      /isPlaceholderData\s*\?\s*copy\.kitProbeNotities\.loading\s*:\s*copy\.kitProbeNotities\.shown\(\s*[\w.]+\.length\s*,\s*\w+\.hasNextPage\s*\)/,
    );
  });

  test("copy: 'Bezig met laden…' and '{n} … getoond.' with ' Er zijn er meer.' when there are more pages", () => {
    expect(copyNotities?.loading).toBe('Bezig met laden…');
    expect(copyNotities?.shown(3, false)).toMatch(/^3 \S+ getoond\.$/);
    expect(copyNotities?.shown(3, true)).toBe(`${copyNotities?.shown(3, false) ?? ''} Er zijn er meer.`);
  });
});

// Shape instead of text (B4): look at the generated files as a syntax tree.
function boom(pad: string): ts.SourceFile {
  return ts.createSourceFile(pad, inhoud(pad), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function vind<Node extends ts.Node>(wortel: ts.Node, is: (node: ts.Node) => node is Node): Node[] {
  const gevonden: Node[] = [];
  const bezoek = (node: ts.Node) => {
    if (is(node)) gevonden.push(node);
    ts.forEachChild(node, bezoek);
  };
  bezoek(wortel);
  return gevonden;
}

function eigenschappen(letterlijk: ts.ObjectLiteralExpression): string[] {
  return letterlijk.properties.map((eigenschap) => eigenschap.name?.getText() ?? '');
}

describe('shape of the generated page and queries (lijstpagina/AC-8)', () => {
  test('uniqueById comes from core and is called on the merged page items', () => {
    const bron = boom('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx');
    const geimporteerd = vind(bron, ts.isImportDeclaration).some(
      (i) => i.moduleSpecifier.getText().includes('#core/web/lib/list-search.ts') && i.getText().includes('uniqueById'),
    );
    const aanroepen = vind(bron, ts.isCallExpression).filter((c) => c.expression.getText() === 'uniqueById');

    expect(geimporteerd).toBe(true);
    expect(vind(bron, ts.isFunctionDeclaration).some((f) => f.name?.text === 'uniqueById')).toBe(false);
    expect(aanroepen.some((c) => c.getText().includes('flatMap'))).toBe(true);
  });

  test('useInfiniteQuery: queryKey, placeholderData, initialPageParam and getNextPageParam', () => {
    const bron = boom('src/web/features/kit-probe-notities/queries.ts');
    const aanroep = vind(bron, ts.isCallExpression).find((c) => c.expression.getText() === 'useInfiniteQuery');
    const opties = aanroep?.arguments[0];

    expect(opties !== undefined && ts.isObjectLiteralExpression(opties)).toBe(true);
    if (opties === undefined || !ts.isObjectLiteralExpression(opties)) return;
    expect(eigenschappen(opties)).toEqual(
      expect.arrayContaining(['queryKey', 'queryFn', 'placeholderData', 'initialPageParam', 'getNextPageParam']),
    );
  });

  test('the key factory list() takes a search as parameter and puts it in the key', () => {
    const bron = boom('src/web/features/kit-probe-notities/queries.ts');
    const keys = vind(bron, ts.isVariableDeclaration).find((d) => d.name.getText() === 'kitProbeNotitiesKeys');
    const letterlijk =
      keys?.initializer !== undefined ? vind(keys.initializer, ts.isObjectLiteralExpression)[0] : undefined;
    const list = letterlijk?.properties.find((e) => e.name?.getText() === 'list');

    expect(list !== undefined && ts.isPropertyAssignment(list) && ts.isArrowFunction(list.initializer)).toBe(true);
    if (list === undefined || !ts.isPropertyAssignment(list) || !ts.isArrowFunction(list.initializer)) return;
    const parameter = list.initializer.parameters[0]?.name.getText() ?? '';
    expect(parameter).not.toBe('');
    expect(vind(list.initializer.body, ts.isIdentifier).map((i) => i.text)).toContain(parameter);
  });

  test('the GET call spreads the search and sends the cursor only as page parameter', () => {
    const bron = boom('src/web/features/kit-probe-notities/queries.ts');
    const aanroep = vind(bron, ts.isCallExpression).find((c) =>
      c.getText().startsWith("api.call('GET /kit-probe-notities'"),
    );
    const argument = aanroep?.arguments[1];

    expect(vind(argument ?? bron, ts.isSpreadAssignment)).not.toHaveLength(0);
    expect(argument?.getText()).toContain('cursor');
  });
});

// List query helpers (lijstpagina/AC-23, lesson #662): the template points to the shared helpers instead of its own
// escape.
describe('route and spec point to the list query helpers (lijstpagina/AC-23)', () => {
  test('the generated route names decodeListCursor, containsPattern and list-query.ts', () => {
    const route = inhoud('src/api/routes/kit-probe-notities.ts');

    expect(route).toContain('decodeListCursor');
    expect(route).toContain('containsPattern');
    expect(route).toContain('#core/api/route/list-query.ts');
  });

  test('the generated route no longer holds the old sentence "escape `%`, `_` en `\\` in `q`"', () => {
    expect(inhoud('src/api/routes/kit-probe-notities.ts')).not.toContain('escape `%`, `_` en `\\` in `q`');
  });

  // CHANGED (lijstpagina/AC-23, english-conversion-strings/AC-32): the spec skeleton is English since part Y (K2, K5);
  // the pinned sentence is the translated form of the same span. The AC quotes the Dutch sentence, so its text follows.
  test('the generated spec keeps the sentence "In `q`, `%`, `_` and `\\` are escaped" and names containsPattern with it, and decodeListCursor with the cursor', async () => {
    const root = tijdelijk('new-resource-lijst-ac23-');
    for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    const p = await plan(root, 'kit-probe-notities');
    const spec = p.bestanden.find(({ pad }) => pad === 'docs/specs/kit-probe-notities.md')?.inhoud ?? '';
    const zin = 'In `q`, `%`, `_` and `\\` are escaped';
    const alinea = spec.split(/\n\s*\n/).find((blok) => blok.includes(zin)) ?? '';

    expect(spec).toContain(zin);
    expect(alinea).toContain('containsPattern');
    expect(alinea).toMatch(/cursor[^\n]*decodeListCursor|decodeListCursor[^\n]*cursor/i);
  });
});
