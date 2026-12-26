// Spec app-lessons/AC-31: the command in an assembled starter.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { assembleApp, removeApps, runInApp } from './helpers/assembled-app.ts';

const REPO = path.join(import.meta.dirname, '../..');
const FILES = ['scripts/kit/app-lesson.mjs', 'scripts/kit/lesson-lint.mjs'];

afterAll(removeApps);

/** Every module that the code imports, also by `import()` and `export … from`. */
function imports(source: string): string[] {
  const tree = ts.createSourceFile('x.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const from = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier : undefined;
    if (from !== undefined && ts.isStringLiteral(from)) found.push(from.text);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      found.push(node.arguments[0]?.getText(tree) ?? '');
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe('the assembled starter', () => {
  test('app-lessons/AC-31: the reader of imports sees every form', () => {
    const source = "import a from 'node:a';\nimport 'b';\nexport * from './c';\nawait import('d');\n";
    expect(imports(source)).toStrictEqual(['node:a', 'b', './c', "'d'"]);
  });

  test('app-lessons/AC-31: both files ship as class kit and import only node:, kit-card.mjs and the linter', () => {
    if (!inTemplate(REPO)) return;
    const { classes } = plan(REPO);
    expect(FILES.map((file) => classes.get(file))).toStrictEqual(['kit', 'kit']);
    const [command = [], linter = []] = FILES.map((file) => imports(readFileSync(path.join(REPO, file), 'utf8')));
    const others = (found: string[], allowed: string[]) =>
      found.filter((name) => !name.startsWith('node:') && !allowed.includes(name));
    expect(command).toContain('./lesson-lint.mjs');
    expect(command).toContain('./kit-card.mjs');
    expect(others(command, ['./kit-card.mjs', './lesson-lint.mjs'])).toStrictEqual([]);
    expect(others(linter, ['./kit-card.mjs'])).toStrictEqual([]);
  });

  test('app-lessons/AC-31: pnpm issue:leerpunt without words prints the question line there', async () => {
    if (!inTemplate(REPO)) return;
    const app = assembleApp();
    const manifest = z
      .object({ scripts: z.record(z.string(), z.string()) })
      .parse(JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8')));
    expect(manifest.scripts['issue:leerpunt']).toBe('node scripts/kit/app-lesson.mjs');
    expect(existsSync(path.join(app, 'scripts/kit/app-lesson.mjs'))).toBe(true);

    const ran = await runInApp(app, ['scripts/kit/app-lesson.mjs']);

    expect(ran).toStrictEqual({
      status: 1,
      output:
        'issue:leerpunt: answer first, as the last word --opens-app=no or --opens-app=yes: does this open a running app or its data, this app or another one made from the kit? In doubt yes.\n',
    });
  });
});
