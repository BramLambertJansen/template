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
// check:new-resource. CHANGED by spec page-buttons ("Also affects", PR 1): the generated list is a table with page
// numbers, so AC-8 is now search, sorting and page in the search params, and AC-23 names tablePage, not the cursor.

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

// Every temporary directory the test creates, for the cleanup afterwards.
const temporaryDirs: string[] = [];

function temporary(prefix: string): string {
  const map = mkdtempSync(path.join(tmpdir(), prefix));
  temporaryDirs.push(map);
  return map;
}

afterAll(() => {
  for (const map of temporaryDirs) rmSync(map, { recursive: true, force: true });
});

const approved = '---\nstatus: approved\nnamespace: kit-probe-notities\n---\n\n# kit-probe-notities\n';

let output: Record<string, string> = {};

function content(filePath: string): string {
  return output[filePath] ?? '';
}

beforeAll(async () => {
  const root = temporary('new-resource-lijst-');
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(path.join(root, 'docs/specs/kit-probe-notities.md'), approved);
  const p = await plan(root, 'kit-probe-notities', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
  output = Object.fromEntries(p.files.map(({ filePath, content: text }) => [filePath, text]));
});

describe('contract (lijstpagina/AC-8)', () => {
  test('the list input is a strict search/sort/page schema from defineTableSearch, no cursor', () => {
    const contract = content('src/shared/contracts/kit-probe-notities.ts');

    expect(contract).toContain("from '#core/shared/table-search.ts'");
    expect(contract).toMatch(/defineTableSearch\(\s*\{/);
    expect(contract).toMatch(/tablePageSchema\(\s*kitProbeNotitiesItem\s*\)/);
    expect(contract).toMatch(/sorts:\s*\[\s*'newest',\s*'oldest'\s*\]/);
    expect(contract).toMatch(/kitProbeNotitiesSearch\.api/);
    expect(contract).not.toMatch(/input:\s*z\.object\(\{\s*cursor/);
  });
});

describe('web route (lijstpagina/AC-8)', () => {
  test('validateSearch uses the web schema; the cursor is not in the URL', () => {
    const route = content('src/web/routes/_app/kit-probe-notities.tsx');

    expect(route).toMatch(/validateSearch:\s*kitProbeNotitiesSearch\.web/);
    expect(route).not.toContain('cursor');
  });
});

describe('queries (lijstpagina/AC-8)', () => {
  test('the search, with its page, goes to useTablePage as key and request', () => {
    const queries = content('src/web/features/kit-probe-notities/queries.ts');

    expect(queries).toMatch(/list:\s*\(\s*\w+/);
    expect(queries).toMatch(/useQuery\(\s*useTablePage\(/);
    expect(queries).toMatch(/queryKey:\s*kitProbeNotitiesKeys\.list\b/);
    expect(queries).toContain("from '#core/web/lib/table-page.ts'");
  });
});

describe('page (lijstpagina/AC-8)', () => {
  test('uses useListSearch and ListToolbar, no own navigation or cursor in the URL', () => {
    const page = content('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx');

    expect(page).toContain('useListSearch');
    expect(page).toContain('ListToolbar');
    expect(page).not.toMatch(/cursor/);
  });

  test('shows the rows of one page with page numbers, nothing merged', () => {
    const page = content('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx');

    expect(page).toContain('<PagedView');
    expect(page).toMatch(/rows=\{data\.items\}/);
    expectAbsent(page, /uniqueById|data\.pages/, { recognizes: ['uniqueById(rows)', 'data.pages.flatMap'] });
  });
});

describe('loading (loading-and-messages/AC-27)', () => {
  test('loading-and-messages/AC-27: the AsyncView of the page gets a table skeleton with columns.length', () => {
    const page = content('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx');
    const view = /<AsyncView\b[\s\S]*?<\/AsyncView>/.exec(page)?.[0] ?? '';

    expect(view).toMatch(/skeleton=\{\s*<Skeleton\s+shape="table"\s+columns=\{columns\.length\}\s*\/>\s*\}/);
    expect(page).toMatch(/import \{[^}]*\bSkeleton,[^}]*\} from '#web\/ui\/index\.ts';/);
  });
});

describe('texts (lijstpagina/AC-8)', () => {
  test('search, sort and empty-with-filters verbatim from the spec', () => {
    // Only the block of the new resource counts: 'Zoeken' and 'Nieuwste eerst' are already in the block of accounts.
    const text = content('src/web/copy/ui.ts').split(/^\s*kitProbeNotities:\s*\{/m)[1] ?? '';

    expect(text).toContain("'Zoeken'");
    expect(text).toContain("'Nieuwste eerst'");
    expect(text).toContain("'Oudste eerst'");
    expect(text).toContain("'Niets gevonden. Pas je zoekopdracht aan.'");
  });
});

// Really load the generated contract module: in a directory inside the repo (so that '#core/*' and zod resolve), with
// the generated ids.ts and the permissions after the gate change, and the real kit.ts.
const searchModule = z.object({
  kitProbeNotitiesSearch: z.object({ api: z.instanceof(z.ZodType), web: z.instanceof(z.ZodType) }),
  kitProbeNotitiesItem: z.instanceof(z.ZodType),
});
const worktree = path.join(import.meta.dirname, `.tmp-lijst-${String(process.pid)}`);
let search: z.infer<typeof searchModule>['kitProbeNotitiesSearch'] | undefined;
let item: z.infer<typeof searchModule>['kitProbeNotitiesItem'] | undefined;
describe('generated contract, really loaded (lijstpagina/AC-8)', () => {
  beforeAll(async () => {
    const root = temporary('new-resource-lijst-mod-');
    for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    writeFileSync(path.join(root, 'docs/specs/kit-probe-notities.md'), approved);
    const p = await plan(root, 'kit-probe-notities', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
    const write = (filePath: string, text: string) => {
      mkdirSync(path.dirname(path.join(worktree, filePath)), { recursive: true });
      writeFileSync(path.join(worktree, filePath), text);
    };
    // limits.ts added (spec suite-volgt-contract): the generated contract imports NOTITIES_PAGE_SIZE for pageSize.
    for (const filePath of ['src/shared/contracts/kit-probe-notities.ts', 'src/shared/ids.ts', 'src/shared/limits.ts'])
      write(filePath, p.files.find((b) => b.filePath === filePath)?.content ?? '');
    write('src/shared/contracts/kit.ts', readFileSync('src/shared/contracts/kit.ts', 'utf8'));
    // ADR 0046 point 32: permissions.ts is no longer a gate change but a file the script writes itself.
    expect(p.files.map((b) => b.filePath)).toContain('src/shared/permissions.ts');
    write('src/shared/permissions.ts', p.files.find((b) => b.filePath === 'src/shared/permissions.ts')?.content ?? '');
    const mod: unknown = await import(
      pathToFileURL(path.join(worktree, 'src/shared/contracts/kit-probe-notities.ts')).href
    );
    const parsed = searchModule.safeParse(mod);
    search = parsed.success ? parsed.data.kitProbeNotitiesSearch : undefined;
    item = parsed.success ? parsed.data.kitProbeNotitiesItem : undefined;
  });

  afterAll(() => {
    rmSync(worktree, { recursive: true, force: true });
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
    expect(item?.safeParse({ ...row, created: row.createdAt }).success).toBe(false);
  });

  test.each([
    ['unknown key', { onzin: 'x' }],
    ['too long q', { q: 'x'.repeat(101) }],
    ['invalid sort', { sort: 'nonsense' }],
  ])('api: %s is refused', (_, input) => {
    expect(search?.api.safeParse(input).success).toBe(false);
  });

  test('web: invalid values fall back to the default, without an error', () => {
    const result = search?.web.safeParse({ sort: 'nonsense', q: 'x'.repeat(101), onzin: 1, page: 'abc' });
    expect(result?.success).toBe(true);
    expect(result?.data).toStrictEqual({});
  });

  test('web: the page is in the search params, page 1 is left out', () => {
    expect(search?.web.safeParse({ page: 3 }).data).toStrictEqual({ page: 3 });
    expect(search?.web.safeParse({ page: 1 }).data).toStrictEqual({});
  });
});

describe('generated spec (phase 1, lijstpagina/AC-8)', () => {
  let spec = '';
  beforeAll(async () => {
    const root = temporary('new-resource-lijst-spec-');
    for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    const p = await plan(root, 'kit-probe-notities');
    spec = p.files.find(({ filePath }) => filePath === 'docs/specs/kit-probe-notities.md')?.content ?? '';
  });

  // CHANGED (lijstpagina/AC-8): the spec skeleton is English since part Y (K2, K5);
  // "zoeken" and "sorteren|sortering" become "search" and "sort|sorting". AC text holds: the AC asks for search and
  // sorting in the generated list, which the skeleton still names.
  test('asks about search and sorting', () => {
    expect(spec).toMatch(/search/i);
    expect(spec).toMatch(/sort|sorting/i);
    expect(spec).toContain('`/api/kit-probe-notities?q=&sort=&page=`');
  });

  // CHANGED (spec page-buttons): a page number takes the place of the cursor bound to the sort.
  test('names no cursor', () => {
    expect(spec).not.toBe('');
    expectAbsent(spec, /cursor/i, { recognizes: ['cursor', 'Cursor', 'decodeListCursor', 'cursorKeys'] });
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
    const root = temporary('new-resource-lijst-namen-');
    for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    const skeleton = await plan(root, 'kit-probe-notities');
    const files = [
      content('src/shared/contracts/kit-probe-notities.ts'),
      content('src/api/routes/kit-probe-notities.ts'),
      content('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx'),
      skeleton.files.find(({ filePath }) => filePath === 'docs/specs/kit-probe-notities.md')?.content ?? '',
    ];

    for (const text of files) {
      expect(text).not.toBe('');
      expectAbsent(text, /nieuwste|oudste|aangemaakt/i, { recognizes: ['nieuwste', 'oudste', 'Aangemaakt'] });
    }
  });
});

// CHANGED (spec page-buttons, design 5): the range under the table is the status line now; PagedView says it, with the
// texts of the kit.
describe('status line of the generated page (lijstpagina/AC-8)', () => {
  test('the page leaves the range and the loading state to PagedView', () => {
    const page = content('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx');

    expect(page).toMatch(/<PagedView[^>]*busy=\{query\.isPlaceholderData\}/);
    expectAbsent(page, /aria-live|\.shown\(|\.loading\b/, {
      recognizes: ['aria-live="polite"', 'copy.kitProbeNotities.shown(1)', 'copy.kitProbeNotities.loading'],
    });
  });

  test('copy: no own loading or shown text', () => {
    const block = content('src/web/copy/ui.ts').split(/^\s*kitProbeNotities:\s*\{/m)[1] ?? '';

    expect(block).toContain("'Zoeken'");
    expectAbsent(block.split(/^ {2}\},?$/m)[0] ?? '', /\b(loading|shown):/, {
      recognizes: ['loading:', 'shown:'],
      allows: ['loadingMore:'],
    });
  });
});

// Shape instead of text (B4): look at the generated files as a syntax tree.
function makeTree(filePath: string): ts.SourceFile {
  return ts.createSourceFile(filePath, content(filePath), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function find<Node extends ts.Node>(root: ts.Node, is: (node: ts.Node) => node is Node): Node[] {
  const found: Node[] = [];
  const visit = (node: ts.Node) => {
    if (is(node)) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

function properties(literal: ts.ObjectLiteralExpression): string[] {
  return literal.properties.map((property) => property.name?.getText() ?? '');
}

// CHANGED (spec page-buttons): uniqueById and useInfiniteQuery leave the generated list; it asks one page at a time.
describe('shape of the generated page and queries (lijstpagina/AC-8)', () => {
  test('nothing is merged: the page imports no uniqueById', () => {
    const source = makeTree('src/web/features/kit-probe-notities/kit-probe-notities-page.tsx');
    const imports = find(source, ts.isImportDeclaration).map((i) => i.getText());

    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((text) => text.includes('uniqueById'))).toStrictEqual([]);
  });

  test('useQuery with useTablePage: search, queryKey and fetchPage', () => {
    const source = makeTree('src/web/features/kit-probe-notities/queries.ts');
    const call = find(source, ts.isCallExpression).find((c) => c.expression.getText() === 'useTablePage');
    const options = call?.arguments[0];

    expect(call?.parent.getText() ?? '').toMatch(/^useQuery\(/);
    expect(options !== undefined && ts.isObjectLiteralExpression(options)).toBe(true);
    if (options === undefined || !ts.isObjectLiteralExpression(options)) return;
    expect(properties(options)).toEqual(expect.arrayContaining(['search', 'queryKey', 'fetchPage']));
  });

  test('the key factory list() takes a search as parameter and puts it in the key', () => {
    const source = makeTree('src/web/features/kit-probe-notities/queries.ts');
    const keys = find(source, ts.isVariableDeclaration).find((d) => d.name.getText() === 'kitProbeNotitiesKeys');
    const literal =
      keys?.initializer !== undefined ? find(keys.initializer, ts.isObjectLiteralExpression)[0] : undefined;
    const list = literal?.properties.find((e) => e.name?.getText() === 'list');

    expect(list !== undefined && ts.isPropertyAssignment(list) && ts.isArrowFunction(list.initializer)).toBe(true);
    if (list === undefined || !ts.isPropertyAssignment(list) || !ts.isArrowFunction(list.initializer)) return;
    const parameter = list.initializer.parameters[0]?.name.getText() ?? '';
    expect(parameter).not.toBe('');
    expect(find(list.initializer.body, ts.isIdentifier).map((i) => i.text)).toContain(parameter);
  });

  test('the GET call sends the whole search that fetchPage gets, page included', () => {
    const source = makeTree('src/web/features/kit-probe-notities/queries.ts');
    const call = find(source, ts.isCallExpression).find((c) =>
      c.getText().startsWith("api.call('GET /kit-probe-notities'"),
    );
    const arrow = call?.parent;

    expect(arrow !== undefined && ts.isArrowFunction(arrow)).toBe(true);
    if (arrow === undefined || !ts.isArrowFunction(arrow)) return;
    expect(call?.arguments[1]?.getText()).toBe(arrow.parameters[0]?.name.getText());
  });
});

// List query helpers (lijstpagina/AC-23, lesson #662): the template points to the shared helpers instead of its own
// escape.
describe('route and spec point to the list query helpers (lijstpagina/AC-23)', () => {
  // CHANGED (spec page-buttons, "Also affects" AC-23): tablePage takes the place of decodeListCursor.
  test('the generated route names tablePage, containsPattern and list-query.ts', () => {
    const route = content('src/api/routes/kit-probe-notities.ts');

    expect(route).toContain('tablePage');
    expect(route).not.toContain('decodeListCursor');
    expect(route).toContain('containsPattern');
    expect(route).toContain('#core/api/route/list-query.ts');
  });

  test('the generated route no longer holds the old sentence "escape `%`, `_` en `\\` in `q`"', () => {
    expect(content('src/api/routes/kit-probe-notities.ts')).not.toContain('escape `%`, `_` en `\\` in `q`');
  });

  // CHANGED (lijstpagina/AC-23, AC text holds): the spec skeleton is English since part Y (K2, K5);
  // the pinned sentence is the translated form of the same span. The AC quotes the Dutch sentence, so its text follows.
  // CHANGED (spec page-buttons): without a cursor the paragraph no longer names decodeListCursor.
  test('the generated spec keeps the sentence "In `q`, `%`, `_` and `\\` are escaped" and names containsPattern with it', async () => {
    const root = temporary('new-resource-lijst-ac23-');
    for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    const p = await plan(root, 'kit-probe-notities');
    const spec = p.files.find(({ filePath }) => filePath === 'docs/specs/kit-probe-notities.md')?.content ?? '';
    const sentence = 'In `q`, `%`, `_` and `\\` are escaped';
    const paragraph = spec.split(/\n\s*\n/).find((block) => block.includes(sentence)) ?? '';

    expect(spec).toContain(sentence);
    expect(paragraph).toContain('containsPattern');
    expect(paragraph).not.toContain('decodeListCursor');
  });
});
