import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import ts from 'typescript';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { expectAbsent } from '../support/absence.ts';

// Acceptance tests resource-generator/AC-5 and AC-7 (docs/template/specs/resource-generator.md): the generated list is
// a DataTable inside AsyncView, and the templates point to the example for a custom row. CHANGED by spec page-buttons
// ("Also affects", PR 1): AC-5 is PagedView around DataTable, without loadMore, refresh or an own status line.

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

const temporary: string[] = [];
const approved = '---\nstatus: approved\nnamespace: kit-probe-notities\n---\n\n# kit-probe-notities\n';

afterAll(() => {
  for (const map of temporary) rmSync(map, { recursive: true, force: true });
});

function worktree(spec: boolean): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-vorm-'));
  temporary.push(root);
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  if (spec) writeFileSync(path.join(root, 'docs/specs/kit-probe-notities.md'), approved);
  return root;
}

let output: Record<string, string> = {};
let skeleton = '';

function content(filePath: string): string {
  return output[filePath] ?? '';
}

beforeAll(async () => {
  const p = await plan(worktree(true), 'kit-probe-notities', {
    roles: ['user'],
    now: new Date('2000-01-01T00:00:00Z'),
  });
  output = Object.fromEntries(p.files.map(({ filePath, content: text }) => [filePath, text]));
  const s = await plan(worktree(false), 'kit-probe-notities');
  skeleton = s.files.find(({ filePath }) => filePath === 'docs/specs/kit-probe-notities.md')?.content ?? '';
});

const PAGE = 'src/web/features/kit-probe-notities/kit-probe-notities-page.tsx';

function section(text: string, heading: string): string {
  const parts = text.split(/^## /m);
  const part = parts.find((d) => d.startsWith(`${heading}\n`));
  return part ?? '';
}

function importedFromUi(): string[] {
  const source = ts.createSourceFile(PAGE, content(PAGE), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names: string[] = [];
  source.forEachChild((node) => {
    if (!ts.isImportDeclaration(node) || !node.moduleSpecifier.getText().includes('#web/ui/index.ts')) return;
    const bindings = node.importClause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings))
      for (const element of bindings.elements) names.push((element.propertyName ?? element.name).text);
  });
  return names;
}

describe('the generated list page (resource-generator/AC-5)', () => {
  test('resource-generator/AC-5: DataTable inside PagedView, without loadMore', () => {
    const page = content(PAGE);

    expect(page).toMatch(/<PagedView[\s\S]*<DataTable[\s\S]*<\/PagedView>/);
    expectAbsent(page, /loadMore|fetchNextPage/, { recognizes: ['loadMore={', 'query.fetchNextPage()'] });
  });

  test('resource-generator/AC-5: the rows of the page and busy from isPlaceholderData', () => {
    const page = content(PAGE);

    expect(page).toMatch(/rows=\{data\.items\}/);
    expect(page).toMatch(/<PagedView[^>]*(?<!aria-)busy=\{query\.isPlaceholderData\}/);
    expect(page).not.toContain('uniqueById');
  });

  test('resource-generator/AC-5: no own status line beside the range of PagedView', () => {
    const page = content(PAGE);

    expect(page).toContain('PagedView');
    expectAbsent(page, /aria-live/, { recognizes: ['aria-live="polite"'] });
  });

  test('resource-generator/AC-5: no import of Table, TableRow or Button from #web/ui/index.ts', () => {
    const names = importedFromUi();

    expect(names).toContain('PagedView');
    expect(names).toContain('DataTable');
    expect(names).not.toContain('Table');
    expect(names).not.toContain('TableRow');
    expect(names).not.toContain('Button');
  });

  test('resource-generator/AC-5: AsyncView without the prop refresh, so it keeps the rows with its own notice', () => {
    const page = content(PAGE);

    expect(page).toContain('<AsyncView');
    expect(page).not.toContain('refresh=');
  });

  test('resource-generator/AC-5: the copy block has no texts for loading more or refreshing', () => {
    const block =
      content('src/web/copy/ui.ts')
        .split(/^\s*kitProbeNotities:\s*\{/m)[1]
        ?.split(/^ {2}\},?$/m)[0] ?? '';

    expect(block).toContain('title:');
    expectAbsent(block, /\b(more|loadingMore|refreshing|stale):/, {
      recognizes: ['more:', 'loadingMore:', 'refreshing:', 'stale:'],
    });
  });
});

describe('spec and route point to the example (resource-generator/AC-7)', () => {
  // CHANGED (resource-generator/AC-7): the spec skeleton is English since part Y (K2,
  // K5); the section is "Copy the shape of". AC text holds: that heading is the pair of "Copy the shape of" in the
  // shared word table, and the section still names files.ts, .returning() and NOT_FOUND.
  test('resource-generator/AC-7: "Copy the shape of" names src/api/routes/files.ts, .returning() and NOT_FOUND', () => {
    const copy = section(skeleton, 'Copy the shape of');

    expect(copy).toContain('src/api/routes/files.ts');
    expect(copy).toContain('.returning()');
    expect(copy).toContain('NOT_FOUND');
  });

  // CHANGED (resource-generator/AC-7): the section is "Reuse and UX". AC text holds:
  // that heading is the pair of "Reuse and UX" in the shared word table.
  test('resource-generator/AC-7: "Reuse and UX" names DataTable', () => {
    expect(section(skeleton, 'Reuse and UX')).toContain('DataTable');
  });

  // CHANGED (resource-generator/AC-7): the section is "Routes and error codes" and
  // "UUID-vorm" becomes "UUID shape"; the Dutch absence check stays and the English one stands beside it. AC text holds:
  // the heading is the word-table pair, and the AC (English) says the contract checks the UUID form.
  test('resource-generator/AC-7: "Routes and error codes" says that the contract checks the UUID shape, not only the length', () => {
    expect(skeleton).not.toContain('controleert alleen lengte');
    expect(skeleton).not.toContain('checks only the length');
    expect(section(skeleton, 'Routes and error codes')).toContain('UUID shape');
  });

  test('resource-generator/AC-7: the generated route names src/api/routes/files.ts', () => {
    expect(content('src/api/routes/kit-probe-notities.ts')).toContain('src/api/routes/files.ts');
  });
});
