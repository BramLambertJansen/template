import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import ts from 'typescript';
import { plan } from '../../scripts/kit/new-resource.mjs';

// Acceptance tests resource-generator/AC-5 and AC-7 (docs/template/specs/resource-generator.md): the generated list is
// a DataTable with loadMore inside AsyncView with refresh, and the templates point to the example for a custom row.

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

const tijdelijk: string[] = [];
const goedgekeurd = '---\nstatus: goedgekeurd\nnamespace: kit-probe-notities\n---\n\n# kit-probe-notities\n';

afterAll(() => {
  for (const map of tijdelijk) rmSync(map, { recursive: true, force: true });
});

function werkmap(spec: boolean): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-vorm-'));
  tijdelijk.push(root);
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  if (spec) writeFileSync(path.join(root, 'docs/specs/kit-probe-notities.md'), goedgekeurd);
  return root;
}

let uitvoer: Record<string, string> = {};
let skelet = '';

function inhoud(pad: string): string {
  return uitvoer[pad] ?? '';
}

beforeAll(async () => {
  const p = await plan(werkmap(true), 'kit-probe-notities', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
  uitvoer = Object.fromEntries(p.bestanden.map(({ pad, inhoud: tekst }) => [pad, tekst]));
  const s = await plan(werkmap(false), 'kit-probe-notities');
  skelet = s.bestanden.find(({ pad }) => pad === 'docs/specs/kit-probe-notities.md')?.inhoud ?? '';
});

const PAGINA = 'src/web/features/kit-probe-notities/kit-probe-notities-page.tsx';

function sectie(tekst: string, kop: string): string {
  const delen = tekst.split(/^## /m);
  const deel = delen.find((d) => d.startsWith(`${kop}\n`));
  return deel ?? '';
}

function importeerdUitUi(): string[] {
  const bron = ts.createSourceFile(PAGINA, inhoud(PAGINA), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const namen: string[] = [];
  bron.forEachChild((node) => {
    if (!ts.isImportDeclaration(node) || !node.moduleSpecifier.getText().includes('#web/ui/index.ts')) return;
    const bindingen = node.importClause?.namedBindings;
    if (bindingen !== undefined && ts.isNamedImports(bindingen))
      for (const element of bindingen.elements) namen.push((element.propertyName ?? element.name).text);
  });
  return namen;
}

describe('the generated list page (resource-generator/AC-5)', () => {
  test('resource-generator/AC-5: DataTable with loadMore: hasMore, loading and onLoadMore from the query', () => {
    const pagina = inhoud(PAGINA);

    expect(pagina).toContain('DataTable');
    expect(pagina).toContain('loadMore');
    expect(pagina).toMatch(/hasMore:\s*query\.hasNextPage|hasMore=\{query\.hasNextPage/);
    expect(pagina).toMatch(/loading:\s*query\.isFetchingNextPage|loading=\{query\.isFetchingNextPage/);
    expect(pagina).toMatch(/onLoadMore[^\n]*fetchNextPage/);
  });

  test('resource-generator/AC-5: rows via uniqueById(data.pages.flatMap and busy from isPlaceholderData', () => {
    const pagina = inhoud(PAGINA);

    expect(pagina).toContain('uniqueById(data.pages.flatMap');
    expect(pagina).toMatch(/(?<!aria-)busy=\{query\.isPlaceholderData\}/);
  });

  test('resource-generator/AC-5: the status line with aria-live stays', () => {
    expect(inhoud(PAGINA)).toMatch(/aria-live=["{]+polite/);
  });

  test('resource-generator/AC-5: no import of Table, TableRow or Button from #web/ui/index.ts', () => {
    const namen = importeerdUitUi();

    expect(namen).toContain('DataTable');
    expect(namen).not.toContain('Table');
    expect(namen).not.toContain('TableRow');
    expect(namen).not.toContain('Button');
  });

  test('resource-generator/AC-5: AsyncView gets refresh with the texts refreshing and stale', () => {
    const pagina = inhoud(PAGINA);

    expect(pagina).toContain('refresh={{');
    expect(pagina).toContain('refreshingLabel: copy.kitProbeNotities.refreshing');
    expect(pagina).toContain('staleLabel: copy.kitProbeNotities.stale');
  });

  test('resource-generator/AC-5: the copy block has loadingMore, refreshing and stale', () => {
    const blok = inhoud('src/web/copy/ui.ts').split(/^\s*kitProbeNotities:\s*\{/m)[1] ?? '';

    expect(blok).toMatch(/\bloadingMore:/);
    expect(blok).toMatch(/\brefreshing:/);
    expect(blok).toMatch(/\bstale:/);
  });
});

describe('spec and route point to the example (resource-generator/AC-7)', () => {
  // CHANGED (resource-generator/AC-7, english-conversion-strings/AC-32): the spec skeleton is English since part Y (K2,
  // K5); the section is "Copy the shape of". AC text holds: that heading is the pair of "Kopieer de vorm van" in the
  // shared word table, and the section still names files.ts, .returning() and NOT_FOUND.
  test('resource-generator/AC-7: "Copy the shape of" names src/api/routes/files.ts, .returning() and NOT_FOUND', () => {
    const kopieer = sectie(skelet, 'Copy the shape of');

    expect(kopieer).toContain('src/api/routes/files.ts');
    expect(kopieer).toContain('.returning()');
    expect(kopieer).toContain('NOT_FOUND');
  });

  // CHANGED (resource-generator/AC-7, english-conversion-strings/AC-32): the section is "Reuse and UX". AC text holds:
  // that heading is the pair of "Hergebruik en UX" in the shared word table.
  test('resource-generator/AC-7: "Reuse and UX" names DataTable', () => {
    expect(sectie(skelet, 'Reuse and UX')).toContain('DataTable');
  });

  // CHANGED (resource-generator/AC-7, english-conversion-strings/AC-32): the section is "Routes and error codes" and
  // "UUID-vorm" becomes "UUID shape"; the Dutch absence check stays and the English one stands beside it. AC text holds:
  // the heading is the word-table pair, and the AC (English) says the contract checks the UUID form.
  test('resource-generator/AC-7: "Routes and error codes" says that the contract checks the UUID shape, not only the length', () => {
    expect(skelet).not.toContain('controleert alleen lengte');
    expect(skelet).not.toContain('checks only the length');
    expect(sectie(skelet, 'Routes and error codes')).toContain('UUID shape');
  });

  test('resource-generator/AC-7: the generated route names src/api/routes/files.ts', () => {
    expect(inhoud('src/api/routes/kit-probe-notities.ts')).toContain('src/api/routes/files.ts');
  });
});
