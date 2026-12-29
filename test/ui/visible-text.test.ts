import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

// Spec ui-language, AC-9: no screen writes a text itself; it takes it from a language set. The scan reads the syntax
// tree of every production file and reports JSX text and the values of the naming attributes.

const ROOT = path.resolve(import.meta.dirname, '../..');
const NAMING = new Set(['aria-label', 'placeholder', 'title', 'alt']);
const NOT_PRODUCTION = /\.test(-helper)?\.tsx?$|\.gen\.ts$/;
// The language files themselves, and the design-system catalog, which is English in every app (spec, point 9).
const NOT_A_SCREEN = [
  /^src\/(core\/)?web\/copy\//,
  /^src\/web\/dev\/texts\.(en|nl)\.ts$/,
  /^src\/web\/features\/design-system\//,
];
// Test suites of core that ship with the kit, so an app can run them; no screen of an app renders them.
const EXCLUDED: Readonly<Record<string, string>> = {
  'src/core/web/account/testing.tsx': 'the stand-in screens of the account test suite',
  'src/core/web/ui/testing.tsx': 'the shell contract suite, with screens of its own',
};
// Names that are the same in every language: a brand or a product. APP_NAME is a constant, not a literal.
const ALLOWED: ReadonlySet<string> = new Set<string>();

const hasLetter = (text: string): boolean => /\p{L}/u.test(text);

/** The fixed texts an expression can show: literals and template parts, also behind a condition or a fallback. */
function written(node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
  if (ts.isParenthesizedExpression(node)) return written(node.expression);
  if (ts.isConditionalExpression(node)) return [...written(node.whenTrue), ...written(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return written(node.right);
  return [];
}

function valueTexts(value: ts.JsxAttributeValue | undefined): string[] {
  if (value === undefined) return [];
  if (ts.isStringLiteral(value)) return [value.text];
  return ts.isJsxExpression(value) && value.expression !== undefined ? written(value.expression) : [];
}

/** What one node puts on a screen: text between tags, `{'text'}` as a child, or the value of a naming attribute. */
function shownBy(node: ts.Node): string[] {
  if (ts.isJsxText(node)) return [node.text.replace(/&[a-z]+;/g, '')];
  if (ts.isJsxAttribute(node)) return NAMING.has(node.name.getText()) ? valueTexts(node.initializer) : [];
  const isChild = ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent));
  return isChild && node.expression !== undefined ? written(node.expression) : [];
}

/** `file:line: 'text'` for every text the source writes on a screen itself. */
function findings(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    for (const shown of shownBy(node).map((value) => value.trim())) {
      if (!hasLetter(shown) || ALLOWED.has(shown)) continue;
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      found.push(`${file}:${String(line)}: '${shown}'`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const isScreen = (file: string): boolean =>
  !NOT_PRODUCTION.test(file) && !NOT_A_SCREEN.some((form) => form.test(file)) && !Object.hasOwn(EXCLUDED, file);

// An app may write its own texts out in its own screens, so src/web is scanned in the template only (lesson #983). The
// list the starter is assembled from is only there in the template; an app has no factory scripts to ask.
const folders = existsSync(path.join(ROOT, '.kit/starter.json')) ? ['src/core/web', 'src/web'] : ['src/core/web'];
const screens = folders
  .flatMap((folder) => globSync(`${folder}/**/*.{ts,tsx}`, { cwd: ROOT }))
  .map((file) => file.split(path.sep).join('/'))
  .filter(isScreen);

describe('ui-language/AC-9: a screen takes its texts from the language sets', () => {
  test('no production file writes a visible text itself', () => {
    expect(screens).toContain('src/core/web/ui/list-toolbar.tsx');

    expect(screens.flatMap((file) => findings(file, readFileSync(path.join(ROOT, file), 'utf8')))).toStrictEqual([]);
  });

  test.each(Object.keys(EXCLUDED))('the excluded suite %s still needs its exception', (file) => {
    expect(findings(file, readFileSync(path.join(ROOT, file), 'utf8'))).not.toStrictEqual([]);
  });

  test.each([
    ['JSX text', '<p>Saved</p>', 'Saved'],
    ['an attribute literal', '<input aria-label="Search" />', 'Search'],
    ['a literal in braces', "<img alt={'Logo'} />", 'Logo'],
    ['a template with a fixed part', '<input placeholder={`Page ${String(n)}`} />', 'Page'],
    ['a text behind a condition', "<a title={open ? 'Close' : undefined} />", 'Close'],
    ['an expression as a child', "<p>{'Saved'}</p>", 'Saved'],
    ['a fallback as a child', "<p>{name ?? 'Unknown'}</p>", 'Unknown'],
  ])('self-test: the scan reports %s', (_what, code, shown) => {
    expect(findings('x.tsx', `const a = 1;\n${code};\n`)).toStrictEqual([`x.tsx:2: '${shown}'`]);
  });

  test.each([
    ['a text from a set', '<p>{texts.saved}</p>'],
    ['an attribute that names nothing', '<div className="flex" data-slot="card" />'],
    ['a template without a letter in its fixed part', '<p>{`${a} · ${b}`}</p>'],
    ['signs and entities', '<p>&times; 1/2</p>'],
  ])('self-test: the scan passes %s', (_what, code) => {
    expect(findings('x.tsx', `${code};\n`)).toStrictEqual([]);
  });
});
