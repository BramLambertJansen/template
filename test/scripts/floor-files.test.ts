import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { FLOOR_OUTCOMES, KERN_BESTANDEN, vloerBestanden, VLOER_EIGEN } from '../../scripts/kit/floor.mjs';
import { hardeRedenen } from '../../scripts/kit/pr-merge.mjs';

// Spec minimum-route/AC-4: the floor files live in floor.mjs, without imports, and pr-merge.mjs uses them.
const KIT = path.join(import.meta.dirname, '../../scripts/kit');
const FLOOR: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.kit/floor.json'), 'utf8'));
const OWN = [
  '.kit/floor.json',
  'scripts/kit/floor.mjs',
  'scripts/kit/floor-tests.mjs',
  'scripts/kit/floor-gate.mjs',
  'scripts/kit/pr-merge.mjs',
  'scripts/kit/merge-door.mjs',
  'scripts/kit/route.mjs',
  'scripts/kit/own-skills.mjs',
  'test/hooks/rolhek-aanvalscorpus.ts',
  'test/hooks/rolhek-padcorpus.ts',
  'test/security/resources.ts',
  'test/security/app/oracle.ts',
  'test/security/app/resources.ts',
  'db/tests/app/security.psql',
  'db/tests/kit/tables.psql',
];

const parsed = (file: string) =>
  ts.createSourceFile(file, readFileSync(path.join(KIT, file), 'utf8'), ts.ScriptTarget.Latest, true);

/** Every module specifier that a file loads: imports, re-exports and `import()`. */
function loads(file: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined)
      found.push(node.moduleSpecifier.getText());
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) found.push(node.getText());
    ts.forEachChild(node, visit);
  };
  visit(parsed(file));
  return found;
}

/** The names declared at the top level of a file. */
function declared(file: string): string[] {
  return parsed(file).statements.flatMap((statement) => {
    if (ts.isFunctionDeclaration(statement)) return [statement.name?.text ?? ''];
    if (!ts.isVariableStatement(statement)) return [];
    return statement.declarationList.declarations.map((declaration) => declaration.name.getText());
  });
}

/** The names a file imports from `./floor.mjs`. */
function fromFloor(file: string): string[] {
  return parsed(file).statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.getText() !== "'./floor.mjs'") return [];
    const bindings = statement.importClause?.namedBindings;
    return bindings !== undefined && ts.isNamedImports(bindings)
      ? bindings.elements.map((element) => element.name.text)
      : [];
  });
}

describe('minimum-route/AC-4: floor.mjs holds the floor files', () => {
  test('minimum-route/AC-4: VLOER_EIGEN is the own files, route.mjs included, and floor.mjs has no import', () => {
    expect([...VLOER_EIGEN].sort()).toStrictEqual([...OWN].sort());
    expect(loads('floor.mjs')).toStrictEqual([]);
  });

  test('minimum-route/AC-4: KERN_BESTANDEN is the two lefthook files', () => {
    expect([...KERN_BESTANDEN].sort()).toStrictEqual(['lefthook-local.yml', 'lefthook.yml']);
  });

  test('minimum-route/AC-4: vloerBestanden adds the files of the list to the own files', () => {
    const list = {
      $comment: 'x',
      outcomes: Object.fromEntries(
        FLOOR_OUTCOMES.map((name) => [name, [{ file: `test/${name}.test.ts`, titles: ['a'] }]]),
      ),
    };

    const files = vloerBestanden(list);

    const listed = FLOOR_OUTCOMES.map((name) => `test/${name}.test.ts`);
    expect([...files].sort()).toStrictEqual([...OWN, ...listed].sort());
  });

  test.each([
    ['null', null],
    ['of the wrong shape', { outcomes: 'x' }],
  ])('minimum-route/AC-4: vloerBestanden throws on a list that is %s', (_name, list) => {
    expect(() => vloerBestanden(list)).toThrow(/floor list/);
  });

  test('minimum-route/AC-4: pr-merge.mjs uses them from floor.mjs, without a copy of its own', () => {
    expect(fromFloor('pr-merge.mjs')).toEqual(expect.arrayContaining(['KERN_BESTANDEN', 'vloerBestanden']));
    const copies = declared('pr-merge.mjs').filter((name) =>
      ['VLOER_EIGEN', 'KERN_BESTANDEN', 'vloerBestanden'].includes(name),
    );
    expect(copies).toStrictEqual([]);
  });

  test('minimum-route/AC-4: hardeRedenen refuses scripts/kit/route.mjs as a floor file', () => {
    expect(hardeRedenen([{ filename: 'scripts/kit/route.mjs', status: 'modified' }], FLOOR)).toStrictEqual([
      'touches a floor file (scripts/kit/route.mjs): the owner lands it',
    ]);
  });
});
