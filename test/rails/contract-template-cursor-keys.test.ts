import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import ts from 'typescript';

// Acceptance test lijstpagina/AC-16 (lesson #444). CHANGED by spec page-buttons ("Also affects", PR 1): the generated
// list is a table with page numbers, so the contract template of pnpm new:resource declares no cursor budget any more:
// it uses `defineTableSearch` and has no `cursorKeys`.
const TEMPLATE = 'scripts/kit/templates/contract.ts.tmpl';

function callArguments(name: string): ts.ObjectLiteralExpression[] {
  const source = ts.createSourceFile(TEMPLATE, readFileSync(TEMPLATE, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: ts.ObjectLiteralExpression[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText() === name) {
      const argument = node.arguments[0];
      if (argument !== undefined && ts.isObjectLiteralExpression(argument)) found.push(argument);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('contract template (lijstpagina/AC-16)', () => {
  test('lijstpagina/AC-16: defineTableSearch with the sorts and the page size, and no cursorKeys', () => {
    const configs = callArguments('defineTableSearch');

    expect(configs).toHaveLength(1);
    expect(callArguments('defineListSearch')).toStrictEqual([]);
    const names = configs[0]?.properties.map((property) => property.name?.getText().replaceAll("'", '')) ?? [];
    expect(names.toSorted()).toStrictEqual(['filters', 'pageSize', 'sorts']);
  });
});
