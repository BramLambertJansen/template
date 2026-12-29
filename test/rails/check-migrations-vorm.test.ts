import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import * as checkMigrations from '../../scripts/kit/check-migrations.mjs';
import { secdefLines, viewLines } from '../../scripts/kit/check-secdef.mjs';
import { plan } from '../../scripts/kit/new-resource.mjs';

// Migration gates, part B (spec migratiepoorten, AC-4, AC-5, AC-11, AC-12, AC-13): the shape of a migration. The test
// surface is fixed in the spec: check-migrations exports `migratieVormRegels(bestanden)` with
// `bestanden: { naam, sql }[]`. The export does not exist yet; the tests read it through the namespace, so that
// typecheck and lint pass.
const FIXTURES = 'test/rails/fixtures/migrations-vorm';

type File = { name: string; sql: string };

function isTextsList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((line) => typeof line === 'string');
}

function formStrict(files: File[]): string[] {
  const fn: unknown = Reflect.get(checkMigrations, 'migratieVormRegels');
  if (typeof fn !== 'function')
    throw new Error('scripts/kit/check-migrations.mjs does not export migratieVormRegels yet');
  const out: unknown = Reflect.apply(fn, undefined, [files]);
  if (!isTextsList(out)) throw new Error('migratieVormRegels does not give a list of error lines');
  return out;
}

// As long as the export is missing this gives an empty list, so that the failing cases fail on an assertion (not on an
// import). AC-11 and AC-13 use `vormStreng`: they guard green and must fail when the export is missing.
function form(files: File[]): string[] {
  return typeof Reflect.get(checkMigrations, 'migratieVormRegels') === 'function' ? formStrict(files) : [];
}

function fixture(name: string): string[] {
  return form([{ name, sql: readFileSync(path.join(FIXTURES, name), 'utf8') }]);
}

// The literal messages (AC-12): `db/migrations/<bestand>:<regel>: <wat is fout>; toegestaan: <vorm> (<R-id>)`.
const DOWN =
  'SQL after -- migrate:down; allowed: only comments and whitespace, because a migration has no down (R-DB-07)';
const OFF =
  'disable row level security is not allowed; allowed: RLS stays enabled and forced, do not turn it off (R-DB-05)';
const NOFORCE =
  "no force row level security is not allowed; allowed: only on app.retention as `alter table app.retention no force row level security;`, then only `insert into app.retention [(…)] values (…);` with only literal values (`'…'`, `null`, `interval '…'`), then `alter table app.retention force row level security;`, in the same migration, in that order and without comments in between (R-DB-17)";
const TRANSACTION =
  'no force row level security in a migration with `transaction:false`; allowed: the exception of R-DB-17 only inside the migration transaction, leave out `transaction:false` (R-DB-17)';

function line(name: string, number: number, message: string): string {
  return `db/migrations/${name}:${String(number)}: ${message}`;
}

describe('migratiepoorten/AC-4: no down', () => {
  test('migratiepoorten/AC-4: drop function after -- migrate:down fails with file, line and R-DB-07', () => {
    expect(fixture('down-drop-function.sql')).toStrictEqual([line('down-drop-function.sql', 5, DOWN)]);
  });

  test('migratiepoorten/AC-4: create table after -- migrate:down fails on the line of the statement, not of the comment', () => {
    expect(fixture('down-create-table.sql')).toStrictEqual([line('down-create-table.sql', 7, DOWN)]);
  });

  test('migratiepoorten/AC-4: the marker --migrate:down without a space counts too', () => {
    expect(fixture('down-zonder-spatie.sql')).toStrictEqual([line('down-zonder-spatie.sql', 4, DOWN)]);
  });

  test('migratiepoorten/AC-4: a down section with only comments and whitespace, or no down section, is green', () => {
    expect(fixture('down-commentaar.sql')).toStrictEqual([]);
    expect(fixture('geen-down.sql')).toStrictEqual([]);
    // Without this control a check that always gives an empty list would pass.
    expect(fixture('down-drop-function.sql')).toHaveLength(1);
  });

  test('migratiepoorten/AC-4: -- migrate:up transaction:false with no force row level security fails', () => {
    expect(fixture('transactie-false-no-force.sql')).toStrictEqual([
      line('transactie-false-no-force.sql', 2, TRANSACTION),
    ]);
  });
});

describe('migratiepoorten/AC-5: no RLS off', () => {
  test('migratiepoorten/AC-5: disable row level security always fails, also in upper case and in schema app', () => {
    expect(fixture('disable-rls.sql')).toStrictEqual([
      line('disable-rls.sql', 2, OFF),
      line('disable-rls.sql', 3, OFF),
    ]);
  });

  test('migratiepoorten/AC-5: no force row level security fails, also when followed by force', () => {
    expect(fixture('no-force-public.sql')).toStrictEqual([line('no-force-public.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: no force on app.retention followed by something other than inserts into app.retention fails', () => {
    expect(fixture('retention-andere-statement.sql')).toStrictEqual([
      line('retention-andere-statement.sql', 2, NOFORCE),
    ]);
    expect(fixture('retention-insert-elders.sql')).toStrictEqual([line('retention-insert-elders.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: no force on app.retention without a closing force fails', () => {
    expect(fixture('retention-zonder-force.sql')).toStrictEqual([line('retention-zonder-force.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: the exact R-DB-17 shape is green; a comment inside the window fails (issue #1304, option 2)', () => {
    expect(fixture('retention-exact.sql')).toStrictEqual([]);
    // Upper case and quotes stay green (test/rails/check-migrations-venster.test.ts); this fixture has comments inside
    // the window, which the strict window of issue #1304 (option 2) refuses.
    expect(fixture('retention-exact-hoofdletters.sql')).toStrictEqual([
      line('retention-exact-hoofdletters.sql', 3, NOFORCE),
    ]);
    // The same shape on another table is no exception.
    expect(fixture('no-force-public.sql')).toHaveLength(1);
  });

  test('migratiepoorten/AC-5: an upsert (on conflict do update) in the retention window is refused', () => {
    expect(fixture('retention-on-conflict-update.sql')).toStrictEqual([
      line('retention-on-conflict-update.sql', 2, NOFORCE),
    ]);
  });

  test('migratiepoorten/AC-5: on conflict do nothing in the retention window is refused too', () => {
    expect(fixture('retention-on-conflict-nothing.sql')).toStrictEqual([
      line('retention-on-conflict-nothing.sql', 2, NOFORCE),
    ]);
  });

  test('migratiepoorten/AC-5: insert ... select in the retention window is refused', () => {
    expect(fixture('retention-insert-select.sql')).toStrictEqual([line('retention-insert-select.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: a scalar subquery inside values in the retention window is refused', () => {
    expect(fixture('retention-values-subquery.sql')).toStrictEqual([line('retention-values-subquery.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: insert with a column list and quoted "select" or "on conflict" text stays green', () => {
    expect(fixture('retention-column-list.sql')).toStrictEqual([]);
  });

  test("migratiepoorten/AC-5: an upsert hidden behind an escape string E'\\'' in the retention window is refused", () => {
    expect(fixture('retention-escape-string.sql')).toStrictEqual([line('retention-escape-string.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: a plain backslash in an insert inside the retention window is refused (fail-closed)', () => {
    expect(fixture('retention-backslash.sql')).toStrictEqual([line('retention-backslash.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: an update hidden behind a $a$ inside an identifier (t$a$) in the retention window is refused', () => {
    expect(fixture('retention-dollar-name.sql')).toStrictEqual([line('retention-dollar-name.sql', 2, NOFORCE)]);
  });

  test('migratiepoorten/AC-5: an on conflict hidden behind a quoted name containing a single quote in the retention window is refused', () => {
    expect(fixture('retention-quoted-name-quote.sql')).toStrictEqual([
      line('retention-quoted-name-quote.sql', 2, NOFORCE),
    ]);
  });
});

describe('migratiepoorten/AC-12: every message names file, line, norm and allowed shape', () => {
  const FORM = /^db\/migrations\/[\w.-]+\.sql:[1-9]\d*: .+; allowed: .+ \(R-DB-\d{2}\)$/;

  test.each([
    ['down-drop-function.sql', DOWN],
    ['down-zonder-spatie.sql', DOWN],
    ['disable-rls.sql', OFF],
    ['no-force-public.sql', NOFORCE],
    ['retention-zonder-force.sql', NOFORCE],
    ['transactie-false-no-force.sql', TRANSACTION],
  ])('migratiepoorten/AC-12: %s gives a message in the fixed shape', (name, message) => {
    const errors = fixture(name);

    expect(errors.length).toBeGreaterThan(0);
    for (const error of errors) {
      expect(error).toMatch(FORM);
      expect(error).toContain(message);
      expect(error.startsWith(`db/migrations/${name}:`)).toBe(true);
    }
  });
});

// The migration that pnpm new:resource writes, from the unchanged template (like test/rails/new-resource.test.ts).
const NEEDED = [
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
  'docs/operations/privacyregister.md',
];

async function generatedMigration(): Promise<File> {
  const root = mkdtempSync(path.join(tmpdir(), 'migratiepoorten-test-'));
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(
    path.join(root, 'docs/specs/invoices.md'),
    '---\nstatus: goedgekeurd\nnamespace: invoices\n---\n\n# invoices\n',
  );
  const p = await plan(root, 'invoices', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
  const migration = p.files.find(({ filePath }) => /^db\/migrations\/\d{14}_invoices\.sql$/.test(filePath));
  if (migration === undefined) throw new Error('the generator wrote no migration');
  return { name: path.posix.basename(migration.filePath), sql: migration.content };
}

test('migratiepoorten/AC-11: the migration of pnpm new:resource passes check-migrations and check-secdef', async () => {
  const migration = await generatedMigration();

  expect(migration.sql).toContain('alter table app.retention no force row level security;');
  expect(formStrict([migration])).toStrictEqual([]);
  expect(secdefLines([migration])).toStrictEqual([]);
  expect(viewLines([migration])).toStrictEqual([]);
});

test('migratiepoorten/AC-13: all existing migrations in db/migrations are green under the new rules', () => {
  const dir = 'db/migrations';
  const migrations = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(path.join(dir, name), 'utf8') }));

  expect(migrations.length).toBeGreaterThan(10);
  expect(formStrict(migrations)).toStrictEqual([]);
  expect(secdefLines(migrations)).toStrictEqual([]);
  expect(viewLines(migrations)).toStrictEqual([]);
});
