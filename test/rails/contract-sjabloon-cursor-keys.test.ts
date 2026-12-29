import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import ts from 'typescript';

// Acceptance test lijstpagina/AC-16 (lesson #444): the contract template of pnpm new:resource declares the cursor
// budget (`cursorKeys`) for every sort it ships: 'newest' and 'oldest'.
const TEMPLATE = 'scripts/kit/templates/contract.ts.tmpl';

function defineListSearchArgument(): ts.ObjectLiteralExpression | undefined {
  const source = ts.createSourceFile(TEMPLATE, readFileSync(TEMPLATE, 'utf8'), ts.ScriptTarget.Latest, true);
  let found: ts.ObjectLiteralExpression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText() === 'defineListSearch') {
      const argument = node.arguments[0];
      if (argument !== undefined && ts.isObjectLiteralExpression(argument)) found = argument;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function property(literal: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  const found = literal.properties.find(
    (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText().replaceAll("'", '') === name,
  );
  return found?.initializer;
}

describe('contract template (lijstpagina/AC-16)', () => {
  test('defineListSearch gets cursorKeys with a non-empty list for newest and oldest', () => {
    const config = defineListSearchArgument();
    expect(config).toBeDefined();
    if (config === undefined) return;

    const cursorKeys = property(config, 'cursorKeys');
    expect(cursorKeys !== undefined && ts.isObjectLiteralExpression(cursorKeys)).toBe(true);
    if (cursorKeys === undefined || !ts.isObjectLiteralExpression(cursorKeys)) return;

    for (const sorting of ['newest', 'oldest']) {
      const lengths = property(cursorKeys, sorting);
      expect(lengths !== undefined && ts.isArrayLiteralExpression(lengths), sorting).toBe(true);
      if (lengths === undefined || !ts.isArrayLiteralExpression(lengths)) continue;
      expect(lengths.elements.length, sorting).toBeGreaterThan(0);
    }
  });
});
