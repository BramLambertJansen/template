import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migratieVormRegels } from '../../scripts/kit/check-migrations.mjs';

// Migration gates (spec migratiepoorten, rule 5 and AC-5): the strict retention window.
const FIXTURES = 'test/rails/fixtures/migrations-vorm';

function fixture(naam: string): unknown {
  return migratieVormRegels([{ naam, sql: readFileSync(path.join(FIXTURES, naam), 'utf8') }]);
}

const NOFORCE =
  "no force row level security is niet toegestaan; toegestaan: alleen op app.retention als `alter table app.retention no force row level security;`, daarna alleen `insert into app.retention [(…)] values (…);` met alleen letterlijke waarden (`'…'`, `null`, `interval '…'`), daarna `alter table app.retention force row level security;`, in dezelfde migratie, in die volgorde en zonder commentaar ertussen (R-DB-17)";

function regel(naam: string, nummer: number, melding: string): string {
  return `db/migrations/${naam}:${String(nummer)}: ${melding}`;
}

test('migratiepoorten/AC-5: an upsert hidden behind a nested comment and a quote is refused', () => {
  const naam = 'venster-nested-comment-upsert.sql';
  expect(fixture(naam)).toStrictEqual([regel(naam, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a force statement swallowed by a nested comment is refused', () => {
  const naam = 'venster-nested-comment-force.sql';
  expect(fixture(naam)).toStrictEqual([regel(naam, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a function call as a value in the window is refused', () => {
  const naam = 'venster-function-call.sql';
  expect(fixture(naam)).toStrictEqual([regel(naam, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: returning in the window is refused', () => {
  const naam = 'venster-returning.sql';
  expect(fixture(naam)).toStrictEqual([regel(naam, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a cast value in the window is refused', () => {
  const naam = 'venster-cast.sql';
  expect(fixture(naam)).toStrictEqual([regel(naam, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a line comment inside the window is refused', () => {
  const naam = 'venster-line-comment.sql';
  expect(fixture(naam)).toStrictEqual([regel(naam, 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: a block comment inside the window is refused', () => {
  const naam = 'venster-block-comment.sql';
  expect(fixture(naam)).toStrictEqual([regel(naam, 2, NOFORCE)]);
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
