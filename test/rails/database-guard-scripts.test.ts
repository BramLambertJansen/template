import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { expectNegativeTable } from '../support/negative-table.ts';

// Spec production-database-guard, AC-8: every script that names DATABASE_URL or imports `pg` is on this list, guarded
// or with a reason why not. A new one turns this red until it is added here.

const REPO = path.join(import.meta.dirname, '../..');
const FOLDERS = ['scripts', 'starter/scripts'];

type Entry = { guard: 'helper' | 'migrate.mjs' } | { guard: 'none'; reason: string };
const SCRIPTS: Record<string, Entry> = {
  'scripts/account-recover.mjs': { guard: 'helper' },
  'scripts/admin-create.mjs': { guard: 'helper' },
  'scripts/integration-switch.mjs': { guard: 'helper' },
  'scripts/db-migrate.sh': { guard: 'migrate.mjs' },
  'scripts/db/migrate.mjs': { guard: 'helper' },
  'scripts/db-introspect.mjs': { guard: 'helper' },
  'scripts/seed.mjs': { guard: 'helper' },
  'scripts/dev.mjs': { guard: 'helper' },
  'starter/scripts/dev.mjs': { guard: 'helper' },
  'scripts/auth-schema.mjs': { guard: 'none', reason: 'its pg.Pool never connects' },
  'scripts/doctor.sh': { guard: 'none', reason: 'compares port numbers, never connects' },
  'scripts/check-image.sh': { guard: 'none', reason: 'sets its own URLs: db.invalid or its own container' },
  'scripts/kit/nieuwe-app.mjs': {
    guard: 'none',
    reason: 'psql connects only to the host in the committed .env.example, never .env.local',
  },
};

/** All nodes of a JavaScript file; a comment or a string that looks like code is not one. */
function nodes(source: string): ts.Node[] {
  const all: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    all.push(node);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('script.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS));
  return all;
}

const isScript = (file: string) => /\.[cm]?[jt]s$/.test(file);
/** Any module name `pg`, however it is loaded (import, require, a renamed createRequire). */
const loadsPg = (source: string) =>
  nodes(source).some((node) => ts.isStringLiteralLike(node) && /^pg(?:\/|$)/.test(node.text));
const reaches = (file: string, source: string) =>
  source.includes('DATABASE_URL') || (isScript(file) && loadsPg(source));

const read = (file: string) => readFileSync(path.join(REPO, file), 'utf8');

function found(): string[] {
  return FOLDERS.flatMap((folder) =>
    readdirSync(path.join(REPO, folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(REPO, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')),
  )
    .filter((file) => reaches(file, read(file)))
    .sort();
}

/** The script imports the helper and calls it. */
function callsGuard(source: string): boolean {
  const all = nodes(source);
  const imports = all.some(
    (node) =>
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.endsWith('/database-guard.mjs'),
  );
  return imports && all.some((node) => ts.isCallExpression(node) && node.expression.getText() === 'guardDatabase');
}

const USES: Record<'helper' | 'migrate.mjs', (source: string) => boolean> = {
  helper: callsGuard,
  // A shell script has no AST here: a line that is not a comment calls migrate.mjs.
  'migrate.mjs': (source) => /^[^#\n]*\bnode scripts\/db\/migrate\.mjs\b/m.test(source),
};

describe('production-database-guard/AC-8: no script reaches a database unguarded', () => {
  test('production-database-guard/AC-8 every script that takes a database URL is guarded or listed with a reason', () => {
    expect(found()).toStrictEqual(Object.keys(SCRIPTS).sort());
    const unguarded = Object.entries(SCRIPTS)
      .filter(([file, entry]) => entry.guard !== 'none' && !USES[entry.guard](read(file)))
      .map(([file]) => file);
    expect(unguarded, 'guarded scripts that do not use the guard').toStrictEqual([]);
  });

  test('production-database-guard/AC-8 every exception has a reason', () => {
    for (const [file, entry] of Object.entries(SCRIPTS))
      if (entry.guard === 'none') expect(entry.reason.trim(), file).not.toBe('');
  });

  test.each([
    "const url = process.env['DATABASE_URL'];",
    'psql "$JOBS_DATABASE_URL"',
    "import pg from 'pg';",
    "import { Client } from 'pg';",
    "const { default: pg } = await import('pg');",
    "const pg = require('pg');",
    "const load = createRequire(import.meta.url);\nconst pg = load('pg');",
  ])('production-database-guard/AC-8 the scan sees a new script with: %s', (source) => {
    expect(reaches('new.mjs', source)).toBe(true);
  });

  test('production-database-guard/AC-8 the scan leaves other scripts alone', () => {
    expect(
      reaches('new.mjs', "import path from 'node:path';\nimport x from './pg-helpers.mjs';\n// a database URL"),
    ).toBe(false);
  });
  test('production-database-guard/AC-8 only an import with a call counts as guarded', () => {
    const line = "import { guardDatabase } from './db/database-guard.mjs';";
    expectNegativeTable({
      base: `${line}\nawait guardDatabase({});`,
      check: callsGuard,
      cases: [
        { name: 'import in a comment', change: (base) => base.replace(line, `/* ${line} */`) },
        { name: 'no call', change: () => line },
        { name: 'call in a comment', change: (base) => base.replace('await', '// await') },
        { name: 'another module', change: (base) => base.replace('database-guard', 'other') },
      ],
    });
  });
});
