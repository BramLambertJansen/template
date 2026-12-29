import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migrationFormLines } from '../../scripts/kit/check-migrations.mjs';

// Migration gates (spec migratiepoorten, rule 5 and AC-5): the strict retention window.
const FIXTURES = 'test/rails/fixtures/migrations-vorm';

function fixture(name: string): unknown {
  return migrationFormLines([{ name, sql: readFileSync(path.join(FIXTURES, name), 'utf8') }]);
}

const NOFORCE =
  "no force row level security is not allowed; allowed: only on app.retention as `alter table app.retention no force row level security;`, then only `insert into app.retention [(…)] values (…);` with only literal values (`'…'`, `null`, `interval '…'`), then `alter table app.retention force row level security;`, in the same migration, in that order and without comments in between (R-DB-17)";

function line(name: string, number: number, message: string): string {
  return `db/migrations/${name}:${String(number)}: ${message}`;
}

test('migratiepoorten/AC-5: an upsert hidden behind a nested comment and a quote is refused', () => {
  const name = 'venster-nested-comment-upsert.sql';
  expect(fixture(name)).toStrictEqual([line(name, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a force statement swallowed by a nested comment is refused', () => {
  const name = 'venster-nested-comment-force.sql';
  expect(fixture(name)).toStrictEqual([line(name, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a function call as a value in the window is refused', () => {
  const name = 'venster-function-call.sql';
  expect(fixture(name)).toStrictEqual([line(name, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: returning in the window is refused', () => {
  const name = 'venster-returning.sql';
  expect(fixture(name)).toStrictEqual([line(name, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a cast value in the window is refused', () => {
  const name = 'venster-cast.sql';
  expect(fixture(name)).toStrictEqual([line(name, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a line comment inside the window is refused', () => {
  const name = 'venster-line-comment.sql';
  expect(fixture(name)).toStrictEqual([line(name, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a block comment inside the window is refused', () => {
  const name = 'venster-block-comment.sql';
  expect(fixture(name)).toStrictEqual([line(name, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: upper case, extra whitespace, quoted names and multi-row inserts stay allowed', () => {
  expect(fixture('venster-green-uppercase.sql')).toStrictEqual([]);
});

test('migratiepoorten/AC-5: comments outside the window and comment characters in a string stay allowed', () => {
  expect(fixture('venster-green-comments-outside.sql')).toStrictEqual([]);
});

test('migratiepoorten/AC-5: a function with a dollar-quoted body before the window stays allowed', () => {
  expect(fixture('venster-green-function-before.sql')).toStrictEqual([]);
});
