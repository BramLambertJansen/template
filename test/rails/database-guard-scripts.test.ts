import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec production-database-guard, AC-8: every script that names DATABASE_URL or imports `pg` is on this list, guarded
// or with a reason why not. A new one turns this red until it is added here.

const REPO = path.join(import.meta.dirname, '../..');
const FOLDERS = ['scripts', 'starter/scripts'];

type Entry = { guard: 'helper' | 'migrate.mjs' } | { guard: 'none'; reason: string };
const SCRIPTS: Record<string, Entry> = {
  'scripts/admin-create.mjs': { guard: 'helper' },
  'scripts/integration-switch.mjs': { guard: 'helper' },
  'scripts/db-migrate.sh': { guard: 'migrate.mjs' },
  'scripts/db/migrate.mjs': { guard: 'helper' },
  'scripts/db-introspect.mjs': { guard: 'helper' },
  'scripts/seed.mjs': { guard: 'helper' },
  'scripts/dev.mjs': { guard: 'helper' },
  'scripts/auth-schema.mjs': { guard: 'none', reason: 'its pg.Pool never connects' },
  'scripts/doctor.sh': { guard: 'none', reason: 'compares port numbers, never connects' },
  'scripts/check-image.sh': { guard: 'none', reason: 'sets its own URLs: db.invalid or its own container' },
  'scripts/kit/nieuwe-app.mjs': {
    guard: 'none',
    reason: 'psql connects only to the host in the committed .env.example, never .env.local',
  },
};

const PG_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"`])pg(?:\/[^'"`]*)?\1/;
const reaches = (source: string) => source.includes('DATABASE_URL') || PG_IMPORT.test(source);

const read = (file: string) => readFileSync(path.join(REPO, file), 'utf8');

function found(): string[] {
  return FOLDERS.flatMap((folder) =>
    readdirSync(path.join(REPO, folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(REPO, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')),
  )
    .filter((file) => reaches(read(file)))
    .sort();
}

/** An import of the helper at the start of a line (so not in a comment), or for a shell script the call of migrate.mjs. */
const USES: Record<'helper' | 'migrate.mjs', RegExp> = {
  helper: /^(?:import\s[^;]*?\bfrom\s*|(?:const\s[^;\n]*=\s*)?await import\(\s*)['"]\.[^'"]*database-guard\.mjs['"]/m,
  'migrate.mjs': /^[^#\n]*\bnode scripts\/db\/migrate\.mjs\b/m,
};

describe('production-database-guard/AC-8: no script reaches a database unguarded', () => {
  test('production-database-guard/AC-8 every script that takes a database URL is guarded or listed with a reason', () => {
    expect(found()).toStrictEqual(Object.keys(SCRIPTS).sort());
    const unguarded = Object.entries(SCRIPTS)
      .filter(([file, entry]) => entry.guard !== 'none' && !USES[entry.guard].test(read(file)))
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
  ])('production-database-guard/AC-8 the scan sees a new script with: %s', (source) => {
    expect(reaches(source)).toBe(true);
  });

  test('production-database-guard/AC-8 the scan leaves other scripts alone', () => {
    expect(reaches("import path from 'node:path';\nimport x from './pg-helpers.mjs';\n// a database URL")).toBe(false);
  });
});
