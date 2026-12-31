import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { tablePageParam, tableTotal } from '../../src/core/shared/table-search.ts';
import { appUiTextsEn } from '../../src/web/copy/ui.en.ts';
import { appUiTextsNl } from '../../src/web/copy/ui.nl.ts';
import { expectAbsent } from '../support/absence.ts';

// Spec page-buttons, AC-18 to AC-20 (docs/template/specs/page-buttons.md, design 5): what pnpm new:resource makes has a
// table with page numbers. The contract module is really loaded, the other files are read as a syntax tree.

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
const EXAMPLE = 'src/web/features/design-system/paged-view-example.tsx';
const PAGE = 'src/web/features/notities/notities-page.tsx';
const QUERIES = 'src/web/features/notities/queries.ts';
const ROUTE = 'src/api/routes/notities.ts';
const CONTRACT = 'src/shared/contracts/notities.ts';
const NOW = new Date('2000-01-01T00:00:00Z');
// The longest resource name the spec names.
const LONG_NAME = 'kit-probe-notities-with-a-very-long-name';

const temporaryDirs: string[] = [];

afterAll(() => {
  for (const map of temporaryDirs) rmSync(map, { recursive: true, force: true });
});

function copyOfRepo(name: string, approved: boolean): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-pages-'));
  temporaryDirs.push(root);
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  if (approved) {
    writeFileSync(
      path.join(root, `docs/specs/${name}.md`),
      `---\nstatus: approved\nnamespace: ${name}\n---\n\n# ${name}\n`,
    );
  }
  return root;
}

let output: Record<string, string> = {};
let skeleton = '';

function content(filePath: string): string {
  return output[filePath] ?? '';
}

const migrationOf = (files: Readonly<Record<string, string>>): string =>
  Object.entries(files).find(([filePath]) => /^db\/migrations\/\d{14}_[\w-]+\.sql$/.test(filePath))?.[1] ?? '';

async function generate(name: string): Promise<Record<string, string>> {
  const p = await plan(copyOfRepo(name, true), name, { roles: ['user'], now: NOW });
  return Object.fromEntries(p.files.map(({ filePath, content: text }) => [filePath, text]));
}

beforeAll(async () => {
  output = await generate('notities');
  const p = await plan(copyOfRepo('notities', false), 'notities');
  skeleton = p.files.find(({ filePath }) => filePath === 'docs/specs/notities.md')?.content ?? '';
}, 60_000);

function tree(filePath: string): ts.SourceFile {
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

const callsOf = (root: ts.Node, name: string): ts.CallExpression[] =>
  find(root, ts.isCallExpression).filter((call) => call.expression.getText() === name);

const elementsOf = (root: ts.Node, tag: string): ts.JsxOpeningLikeElement[] =>
  find(
    root,
    (node): node is ts.JsxOpeningLikeElement => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node),
  ).filter((element) => element.tagName.getText() === tag);

function attribute(element: ts.JsxOpeningLikeElement | undefined, name: string): string | undefined {
  const found = element?.attributes.properties.find(
    (property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === name,
  );
  return found?.initializer?.getText();
}

// The block of the resource in the generated language set.
function textsBlock(): string {
  const after = content('src/web/copy/ui.ts').split(/^ {2}notities:\s*\{/m)[1] ?? '';
  return after.split(/^ {2}\},?$/m)[0] ?? '';
}

describe('the generated contract (page-buttons/AC-18)', () => {
  const contractShape = z.object({
    input: z.instanceof(z.ZodObject),
    output: z.instanceof(z.ZodObject),
    method: z.literal('GET'),
  });
  let contract: z.infer<typeof contractShape> | undefined;
  let size = 0;

  beforeAll(async () => {
    const worktree = path.join(import.meta.dirname, `.tmp-pages-${String(process.pid)}`);
    temporaryDirs.push(worktree);
    for (const filePath of [CONTRACT, 'src/shared/ids.ts', 'src/shared/permissions.ts', 'src/shared/limits.ts']) {
      mkdirSync(path.dirname(path.join(worktree, filePath)), { recursive: true });
      writeFileSync(path.join(worktree, filePath), content(filePath));
    }
    cpSync('src/shared/contracts/kit.ts', path.join(worktree, 'src/shared/contracts/kit.ts'));
    const modules = z.record(z.string(), z.unknown());
    const loaded = modules.parse(await import(pathToFileURL(path.join(worktree, CONTRACT)).href));
    const limits = modules.parse(await import(pathToFileURL(path.join(worktree, 'src/shared/limits.ts')).href));
    contract = contractShape.safeParse(loaded['notitiesListContract']).data;
    size = z.number().parse(limits['NOTITIES_PAGE_SIZE']);
  }, 60_000);

  const accepts = (input: unknown) => contract?.input.safeParse(input).success;

  test('page-buttons/AC-18: page is a whole number from 1 to 10,000, also as query text', () => {
    expect(contract?.input.safeParse({}).data).toMatchObject({ page: 1, limit: size });
    for (const page of [1, 2, 10_000, '3']) expect(accepts({ page }), String(page)).toBe(true);
    for (const page of [0, 10_001, 1.5, 'abc']) expect(accepts({ page }), String(page)).toBe(false);
    expect(contract?.input.shape['page']).toBe(tablePageParam);
  });

  test('page-buttons/AC-18: limit goes up to the page size, and cursor is refused', () => {
    expect(accepts({ limit: 1 })).toBe(true);
    expect(accepts({ limit: size })).toBe(true);
    expect(accepts({ limit: size + 1 })).toBe(false);
    expect(accepts({ limit: 0 })).toBe(false);
    expect(accepts({ q: 'ada', sort: 'oldest' })).toBe(true);
    expect(accepts({ cursor: 'abc' })).toBe(false);
  });

  test('page-buttons/AC-18: the answer is that of tablePageSchema', () => {
    const item = { id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b', createdAt: '2026-01-01T12:00:00.000Z' };
    const answer = { items: [item], page: 1, pageSize: size, total: { count: 1, more: false } };

    expect(contract?.output.safeParse(answer).success).toBe(true);
    expect(contract?.output.safeParse({ items: [item], nextCursor: null }).success).toBe(false);
    expect(contract?.output.safeParse({ ...answer, nextCursor: null }).success).toBe(false);
    expect(contract?.output.safeParse({ items: [item], page: 1, pageSize: size }).success).toBe(false);
    // The suite recognises a table by this very schema.
    expect(contract?.output.shape['total']).toBe(tableTotal);
  });
});

describe('the generated screen (page-buttons/AC-19)', () => {
  test('page-buttons/AC-19: PagedView around DataTable, busy from isPlaceholderData', () => {
    const page = tree(PAGE);
    const views = find(page, ts.isJsxElement).filter((node) => node.openingElement.tagName.getText() === 'PagedView');

    expect(views).toHaveLength(1);
    const [view] = views;
    if (view === undefined) return;
    expect(elementsOf(view, 'DataTable')).toHaveLength(1);
    expect(elementsOf(page, 'DataTable')).toHaveLength(1);
    expect(attribute(view.openingElement, 'busy')).toBe('{query.isPlaceholderData}');
    expect(attribute(view.openingElement, 'label')).toBe('{copy.notities.title}');
    expect(attribute(view.openingElement, 'result')).toBeDefined();
  });

  test('page-buttons/AC-19: no loadMore, uniqueById or fetchNextPage, and no own status line or refresh', () => {
    const page = content(PAGE);

    expect(page).not.toBe('');
    expectAbsent(page, /loadMore|uniqueById|fetchNextPage|aria-live|refresh=/, {
      recognizes: ['loadMore={', 'uniqueById(', 'query.fetchNextPage()', 'aria-live="polite"', 'refresh={{'],
    });
  });

  // The object that useQuery gets through useTablePage, in the tree it is given: nodes of two parses are never equal.
  function tablePageOptions(queries: ts.SourceFile): ts.ObjectLiteralExpression | undefined {
    const [query] = callsOf(queries, 'useQuery');
    const [inner] = query === undefined ? [] : callsOf(query, 'useTablePage');
    if (inner === undefined || query?.arguments[0] !== inner) return undefined;
    const options = inner.arguments[0];
    return options !== undefined && ts.isObjectLiteralExpression(options) ? options : undefined;
  }

  test('page-buttons/AC-19: useQuery with useTablePage, and the search in the call', () => {
    const queries = tree(QUERIES);
    const options = tablePageOptions(queries);
    const named = (name: string) => options?.properties.find((property) => property.name?.getText() === name);

    expect(options).toBeDefined();
    expect(named('search')).toBeDefined();
    expect(named('queryKey')?.getText()).toMatch(/notitiesKeys\.list\b/);

    const [call] = callsOf(queries, 'api.call');
    expect(call?.arguments[0]?.getText()).toBe("'GET /notities'");
    // What is asked is what fetchPage gets: the whole search.
    const arrow = call?.parent;
    expect(arrow !== undefined && ts.isArrowFunction(arrow) && named('fetchPage') === arrow.parent).toBe(true);
    if (arrow === undefined || !ts.isArrowFunction(arrow)) return;
    expect(call?.arguments[1]?.getText()).toBe(arrow.parameters[0]?.name.getText());
  });

  test('page-buttons/AC-19: the key factory puts the search in the key', () => {
    const keys = find(tree(QUERIES), ts.isVariableDeclaration).find((node) => node.name.getText() === 'notitiesKeys');
    const [list] =
      keys === undefined
        ? []
        : find(keys, ts.isPropertyAssignment).filter((property) => property.name.getText() === 'list');
    const [factory] = list === undefined ? [] : find(list, ts.isArrowFunction);
    const parameter = factory?.parameters[0]?.name.getText() ?? '';

    expect(parameter).not.toBe('');
    expect(factory === undefined ? [] : find(factory.body, ts.isIdentifier).map((node) => node.text)).toContain(
      parameter,
    );
  });

  test('page-buttons/AC-19: the page and the spec skeletons name the catalogue example and not files-page.tsx', () => {
    const starter = readFileSync('starter/scripts/kit/templates/spec.md.tmpl', 'utf8');

    for (const [name, text] of Object.entries({ page: content(PAGE), skeleton, starter })) {
      expect(text, name).toContain(EXAMPLE);
      expectAbsent(text, /files-page\.tsx/, { recognizes: ['src/web/features/files/files-page.tsx'] });
    }
  });

  test('page-buttons/AC-19: route, page, query and texts name no cursor and no "Load more"', () => {
    const texts = [content(ROUTE), content(PAGE), content(QUERIES), textsBlock()];
    const templates = ['en', 'nl'].map((language) =>
      readFileSync(`scripts/kit/templates/copy.${language}.ts.tmpl`, 'utf8'),
    );

    for (const text of [...texts, ...templates]) {
      expect(text).not.toBe('');
      expectAbsent(text, /cursor|load ?more|meer laden|\b(more|loadingMore|loading|refreshing|stale|shown):/i, {
        recognizes: [
          'Cursor',
          'loadMore',
          appUiTextsEn.files.more,
          appUiTextsNl.files.more,
          'more:',
          'loadingMore:',
          'stale:',
          'shown:',
        ],
        allows: ['emptyFiltered:', 'search:'],
      });
    }
  });
});

describe('the generated migration, route and spec skeleton (page-buttons/AC-20)', () => {
  const indexes = (sql: string): string[] =>
    sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .match(/create\s+(unique\s+)?index[^;]*;/gi) ?? [];

  test('page-buttons/AC-20: exactly one index, on (owner_id, created_at desc, id desc)', () => {
    expect(indexes(migrationOf(output)).map((index) => index.replace(/\s+/g, ' '))).toStrictEqual([
      'create index notities_owner_created_idx on public.notities (owner_id, created_at desc, id desc);',
    ]);
  });

  test('page-buttons/AC-20: the index name of a resource name of 40 characters fits in 63', async () => {
    expect(LONG_NAME).toHaveLength(40);
    const [index] = indexes(migrationOf(await generate(LONG_NAME)));
    const name = /index\s+(\S+)/i.exec(index ?? '')?.[1] ?? '';

    expect(name).toBe(`${LONG_NAME.replaceAll('-', '_')}_owner_created_idx`);
    expect(name.length).toBeLessThanOrEqual(63);
  }, 60_000);

  test('page-buttons/AC-20: the comment in the route names tablePage, input.limit and containsPattern', () => {
    const comments = content(ROUTE)
      .split('\n')
      .filter((line) => line.trimStart().startsWith('//'))
      .join('\n');

    expect(comments).toMatch(/\btablePage\b/);
    expect(comments).toContain('input.limit');
    expect(comments).toContain('containsPattern');
  });

  test('page-buttons/AC-20: the spec skeleton names ?q=&sort=&page=, PagedView and an index per sort order', () => {
    const flat = skeleton.replace(/\s+/g, ' ');

    expect(flat).toContain('?q=&sort=&page=');
    expect(flat).toContain('PagedView');
    expect(flat).toMatch(/index[^.]{0,40}per sort|per sort[^.]{0,40}index/i);
  });
});
