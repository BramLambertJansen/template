import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import ts from 'typescript';
import { plan } from '../../scripts/kit/new-resource.mjs';

// Acceptatietests resource-generator/AC-5 en AC-7 (docs/template/specs/resource-generator.md): de gegenereerde lijst is een
// DataTable met loadMore binnen AsyncView met refresh, en de sjablonen wijzen naar het voorbeeld voor een eigen rij.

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
const goedgekeurd = '---\nstatus: goedgekeurd\nnamespace: notities\n---\n\n# notities\n';

afterAll(() => {
  for (const map of tijdelijk) rmSync(map, { recursive: true, force: true });
});

function werkmap(spec: boolean): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-vorm-'));
  tijdelijk.push(root);
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  if (spec) writeFileSync(path.join(root, 'docs/specs/notities.md'), goedgekeurd);
  return root;
}

let uitvoer: Record<string, string> = {};
let skelet = '';

function inhoud(pad: string): string {
  return uitvoer[pad] ?? '';
}

beforeAll(async () => {
  const p = await plan(werkmap(true), 'notities', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
  uitvoer = Object.fromEntries(p.bestanden.map(({ pad, inhoud: tekst }) => [pad, tekst]));
  const s = await plan(werkmap(false), 'notities');
  skelet = s.bestanden.find(({ pad }) => pad === 'docs/specs/notities.md')?.inhoud ?? '';
});

const PAGINA = 'src/web/features/notities/notities-page.tsx';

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

describe('de gegenereerde lijstpagina (resource-generator/AC-5)', () => {
  test('resource-generator/AC-5: DataTable met loadMore: hasMore, loading en onLoadMore uit de query', () => {
    const pagina = inhoud(PAGINA);

    expect(pagina).toContain('DataTable');
    expect(pagina).toContain('loadMore');
    expect(pagina).toMatch(/hasMore:\s*query\.hasNextPage|hasMore=\{query\.hasNextPage/);
    expect(pagina).toMatch(/loading:\s*query\.isFetchingNextPage|loading=\{query\.isFetchingNextPage/);
    expect(pagina).toMatch(/onLoadMore[^\n]*fetchNextPage/);
  });

  test('resource-generator/AC-5: rows via uniqueById(data.pages.flatMap en busy uit isPlaceholderData', () => {
    const pagina = inhoud(PAGINA);

    expect(pagina).toContain('uniqueById(data.pages.flatMap');
    expect(pagina).toMatch(/(?<!aria-)busy=\{query\.isPlaceholderData\}/);
  });

  test('resource-generator/AC-5: de statusregel met aria-live blijft', () => {
    expect(inhoud(PAGINA)).toMatch(/aria-live=["{]+polite/);
  });

  test('resource-generator/AC-5: geen import van Table, TableRow of Button uit #web/ui/index.ts', () => {
    const namen = importeerdUitUi();

    expect(namen).toContain('DataTable');
    expect(namen).not.toContain('Table');
    expect(namen).not.toContain('TableRow');
    expect(namen).not.toContain('Button');
  });

  test('resource-generator/AC-5: AsyncView krijgt refresh met de teksten refreshing en stale', () => {
    const pagina = inhoud(PAGINA);

    expect(pagina).toContain('refresh={{');
    expect(pagina).toContain('refreshingLabel: copy.notities.refreshing');
    expect(pagina).toContain('staleLabel: copy.notities.stale');
  });

  test('resource-generator/AC-5: het copy-blok heeft loadingMore, refreshing en stale', () => {
    const blok = inhoud('src/web/copy/ui.ts').split(/^\s*notities:\s*\{/m)[1] ?? '';

    expect(blok).toMatch(/\bloadingMore:/);
    expect(blok).toMatch(/\brefreshing:/);
    expect(blok).toMatch(/\bstale:/);
  });
});

describe('spec en route wijzen naar het voorbeeld (resource-generator/AC-7)', () => {
  test('resource-generator/AC-7: "Kopieer de vorm van" noemt src/api/routes/files.ts, .returning() en NOT_FOUND', () => {
    const kopieer = sectie(skelet, 'Kopieer de vorm van');

    expect(kopieer).toContain('src/api/routes/files.ts');
    expect(kopieer).toContain('.returning()');
    expect(kopieer).toContain('NOT_FOUND');
  });

  test('resource-generator/AC-7: "Hergebruik en UX" noemt DataTable', () => {
    expect(sectie(skelet, 'Hergebruik en UX')).toContain('DataTable');
  });

  test('resource-generator/AC-7: "Routes en foutcodes" zegt dat het contract de UUID-vorm controleert, niet alleen de lengte', () => {
    expect(skelet).not.toContain('controleert alleen lengte');
    expect(sectie(skelet, 'Routes en foutcodes')).toContain('UUID-vorm');
  });

  test('resource-generator/AC-7: de gegenereerde route noemt src/api/routes/files.ts', () => {
    expect(inhoud('src/api/routes/notities.ts')).toContain('src/api/routes/files.ts');
  });
});
