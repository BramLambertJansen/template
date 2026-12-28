import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Spec guard-one-reader, AC-3 and AC-4: the reader imports nothing, the app gets the same bytes, and the assembled app
// has every file that its guard imports.

const REPO = path.join(import.meta.dirname, '../..');
const READER = 'rails/hooks/lib/shell-exact.mjs';
const SHIPPED = 'starter/hooks/lib/shell-exact.mjs';
const IN_APP = '.claude/hooks/lib/shell-exact.mjs';

const read = (name: string): Buffer => readFileSync(path.join(REPO, name));

/** The module text that a node names, when it is a form of import; `?` when the text is not literal. */
function named(node: ts.Node): string | null {
  const literal = (at: ts.Node | undefined): string => (at !== undefined && ts.isStringLiteralLike(at) ? at.text : '?');
  if (ts.isImportDeclaration(node) || ts.isJSDocImportTag(node)) return literal(node.moduleSpecifier);
  if (ts.isExportDeclaration(node)) return node.moduleSpecifier === undefined ? null : literal(node.moduleSpecifier);
  if (ts.isImportTypeNode(node))
    return literal(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined);
  if (!ts.isCallExpression(node)) return null;
  const { expression } = node;
  const loads =
    expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(expression) && expression.text === 'require');
  return loads ? literal(node.arguments[0]) : null;
}

/** Every module that a JavaScript text names, also in its type comments. */
function importsOf(text: string): string[] {
  const source = ts.createSourceFile('x.mjs', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found: string[] = [];
  const walk = (node: ts.Node): void => {
    const name = named(node);
    if (name !== null) found.push(name);
    // `getChildren`, not `forEachChild`: only this one visits the comments with types.
    for (const child of node.getChildren(source)) walk(child);
  };
  walk(source);
  return found;
}

describe('guard-one-reader/AC-3 the helper that finds the imports', () => {
  test.each([
    "import a from 'x';",
    "import 'x';",
    "export * from 'x';",
    "export { a } from 'x';",
    "const a = await import('x');",
    "const a = require('x');",
    "/** @typedef {import('x').A} A */\nexport const a = 1;",
    "/** @param {import('x').A} a */\nexport function f(a) { return a; }",
    "/** @import { A } from 'x' */\nexport const a = 1;",
  ])('guard-one-reader/AC-3 sees %s', (sample) => {
    expect([...new Set(importsOf(sample))]).toStrictEqual(['x']);
  });
});

describe('guard-one-reader/AC-3 the reader ships as it is', () => {
  test('guard-one-reader/AC-3 the reader of the kit has no import', () => {
    expect(importsOf(read(READER).toString('utf8'))).toStrictEqual([]);
  });

  test('guard-one-reader/AC-3 the reader of the starter holds the same bytes', () => {
    expect(read(SHIPPED).toString('utf8')).toBe(read(READER).toString('utf8'));
    expect(read(SHIPPED).equals(read(READER))).toBe(true);
  });
});

describe('guard-one-reader/AC-4 the assembled app has what its guard imports', () => {
  test('guard-one-reader/AC-4 the plan has the reader with class kit', () => {
    if (!inTemplate(REPO)) return;
    const { overlay, classes } = plan(REPO);

    expect(overlay.filter(({ to }) => to === IN_APP).map(({ from }) => from)).toStrictEqual([SHIPPED]);
    expect(classes.get(IN_APP)).toBe('kit');
  });

  test('guard-one-reader/AC-4 the guard has exactly one relative import, and it is in the plan', () => {
    if (!inTemplate(REPO)) return;
    const { overlay, classes } = plan(REPO);
    const guard = overlay.find(({ to }) => to === '.claude/hooks/guard.mjs');
    const text = guard?.text ?? read(guard?.from ?? 'missing').toString('utf8');
    const relative = importsOf(text)
      .filter((name) => !name.startsWith('node:'))
      .map((name) => path.posix.join('.claude/hooks', name));

    // Also a package name would show here, and the app has none to give its guard.
    expect(relative).toStrictEqual([IN_APP]);
    expect(relative.filter((file) => !classes.has(file))).toStrictEqual([]);
  });
});
