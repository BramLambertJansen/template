import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, describe, expect, test } from 'vitest';
import { collisions, names, NewResourceError, plan } from '../../scripts/kit/new-resource.mjs';

// Spec ui-language (D5, part B1): pnpm new:resource writes the texts of the new screen in the language of
// APP_LANGUAGE, Dutch in an app from before that constant, and its page formats with the language of the app.
const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/lib/nav.ts',
];
// The smallest ui.ts the generator writes in: what the app has of its own plays no part here.
const UI = "export const copy = {\n  home: { title: 'Home' },\n} as const;\n";
const SPEC = '---\nstatus: approved\nnamespace: kit-probe-notes\n---\n\n# kit-probe-notes\n';
const APP = (line: string) => `export const APP_NAME = 'App';\n${line}\n`;

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function repo(app: string | null): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-language-'));
  dirs.push(root);
  for (const file of NEEDED) cpSync(file, path.join(root, file), { recursive: true });
  write(root, 'src/web/copy/ui.ts', UI);
  write(root, 'docs/specs/kit-probe-notes.md', SPEC);
  if (app !== null) write(root, 'src/shared/app.ts', app);
  return root;
}

async function generated(app: string | null): Promise<Record<string, string>> {
  const built = await plan(repo(app), 'kit-probe-notes', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
  return Object.fromEntries(built.files.map(({ filePath, content }) => [filePath, content]));
}

/** The texts of the new block, by key; a function is called with a sample. */
function textsOf(ui: string): Record<string, string> {
  const source = ts.createSourceFile('ui.ts', ui, ts.ScriptTarget.Latest, true);
  const found: Record<string, string> = {};
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node)) {
      const value = node.initializer;
      if (ts.isStringLiteral(value)) found[node.name.getText(source)] = value.text;
      if (ts.isArrowFunction(value)) found[node.name.getText(source)] = value.body.getText(source);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const DUTCH = { empty: 'Nog niets.', search: 'Zoeken', newest: 'Nieuwste eerst', created: 'Aangemaakt' };
const ENGLISH = { empty: 'Nothing here yet.', search: 'Search', newest: 'Newest first', created: 'Created' };

describe('ui-language: new:resource writes the texts in the language of the app', () => {
  test.each([
    ['en', APP("export const APP_LANGUAGE: UiLanguage = 'en';"), ENGLISH],
    ['en behind as const', APP("export const APP_LANGUAGE = 'en' as const;"), ENGLISH],
    ['en behind satisfies', APP("export const APP_LANGUAGE = 'en' satisfies UiLanguage;"), ENGLISH],
    ['nl', APP("export const APP_LANGUAGE: UiLanguage = 'nl';"), DUTCH],
    ['no constant', APP(''), DUTCH],
    ['no app.ts', null, DUTCH],
  ])('%s', async (_, app, texts) => {
    const written = textsOf((await generated(app))['src/web/copy/ui.ts'] ?? '');

    expect(written).toMatchObject(texts);
  });

  test('the two languages have the same keys and no English file holds a Dutch text', async () => {
    const english = textsOf((await generated(APP("export const APP_LANGUAGE = 'en';")))['src/web/copy/ui.ts'] ?? '');
    const dutch = textsOf((await generated(APP("export const APP_LANGUAGE = 'nl';")))['src/web/copy/ui.ts'] ?? '');

    expect(Object.keys(english)).toStrictEqual(Object.keys(dutch));
    const same = Object.keys(english).filter((key) => english[key] === dutch[key]);
    // `home: { title: 'Home' }` of the fixture and the generated title, the name of the resource.
    expect(same).toStrictEqual(['title']);
  });

  test('the generated texts have the keys newest and oldest and not nieuwste and oudste, in English and in Dutch', async () => {
    for (const language of ['en', 'nl']) {
      const app = APP(`export const APP_LANGUAGE = '${language}';`);
      const keys = Object.keys(textsOf((await generated(app))['src/web/copy/ui.ts'] ?? ''));

      expect(keys, language).toEqual(expect.arrayContaining(['newest', 'oldest']));
      expect(keys, language).not.toContain('nieuwste');
      expect(keys, language).not.toContain('oudste');
    }
  });

  test.each([
    "export const APP_LANGUAGE = 'de';",
    'export const APP_LANGUAGE = fromElsewhere();',
    'export { language as APP_LANGUAGE };',
  ])('refuses %s: the generator has no texts for it and must not guess', async (line) => {
    await expect(generated(APP(line))).rejects.toThrow(NewResourceError);
    await expect(generated(APP(line))).rejects.toThrow('APP_LANGUAGE');
  });

  test('the generated page takes its format from useFormat() and makes the columns inside the component', async () => {
    const page = (await generated(null))['src/web/features/kit-probe-notes/kit-probe-notes-page.tsx'] ?? '';
    const source = ts.createSourceFile('page.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const moduleNames = source.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => statement.declarationList.declarations.map((found) => found.name.getText(source)));
    const imports = source.statements.filter(ts.isImportDeclaration).map((found) => found.getText(source));

    expect(moduleNames).not.toContain('columns');
    expect(page).toContain('const format = useFormat();');
    expect(page).toContain('const columns');
    expect(imports.filter((line) => line.includes('lib/format'))).toStrictEqual([]);
  });
});

describe('ui-language: a text group in a language file of the app is taken', () => {
  test.each(['ui.ts', 'ui.en.ts', 'ui.nl.ts'])('%s', (file) => {
    const root = repo(null);
    write(root, `src/web/copy/${file}`, "export const texts = {\n  kitProbeNotes: { title: 'x' },\n} as const;\n");

    expect(collisions(root, names('kit-probe-notes'))).toStrictEqual(['teksten copy.kitProbeNotes']);
  });

  test('a name in no file is free', () => {
    const root = repo(null);
    write(root, 'src/web/copy/ui.en.ts', "export const texts = {\n  other: { title: 'x' },\n} as const;\n");

    expect(collisions(root, names('kit-probe-notes'))).toStrictEqual([]);
  });
});
