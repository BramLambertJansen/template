import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migratieVormRegels } from '../../scripts/kit/check-migrations.mjs';

// Migration gates (spec migratiepoorten, AC-5): dynamic SQL and text in a statement do not circumvent the RLS rule.
const FIXTURES = 'test/rails/fixtures/migrations-vorm';

function fixture(naam: string): unknown {
  return migratieVormRegels([{ naam, sql: readFileSync(path.join(FIXTURES, naam), 'utf8') }]);
}

const UIT =
  'disable row level security is niet toegestaan; toegestaan: RLS blijft aan en geforceerd, zet het niet uit (R-DB-05)';
const NOFORCE =
  "no force row level security is niet toegestaan; toegestaan: alleen op app.retention als `alter table app.retention no force row level security;`, daarna alleen `insert into app.retention [(…)] values (…);` met alleen letterlijke waarden (`'…'`, `null`, `interval '…'`), daarna `alter table app.retention force row level security;`, in dezelfde migratie, in die volgorde en zonder commentaar ertussen (R-DB-17)";

function regel(naam: string, nummer: number, melding: string): string {
  return `db/migrations/${naam}:${String(nummer)}: ${melding}`;
}

test('migratiepoorten/AC-5: disable row level security in een execute-string van een do-blok faalt', () => {
  expect(fixture('dynamisch-disable.sql')).toStrictEqual([regel('dynamisch-disable.sql', 3, UIT)]);
  // Green control: comments and harmless dynamic SQL do not count.
  expect(fixture('dynamisch-onschuldig.sql')).toStrictEqual([]);
});

test('migratiepoorten/AC-5: no force row level security in een execute format(...) faalt', () => {
  expect(fixture('dynamisch-no-force.sql')).toStrictEqual([regel('dynamisch-no-force.sql', 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: disable row level security in een dollar-quoted execute faalt (regressiewacht)', () => {
  expect(fixture('dynamisch-dollar.sql')).toStrictEqual([regel('dynamisch-dollar.sql', 2, UIT)]);
});

test('migratiepoorten/AC-5: bewuste fail-closed keuze, de tekst disable row level security in comment on faalt ook', () => {
  expect(fixture('commentaar-tekst-rls-uit.sql')).toStrictEqual([regel('commentaar-tekst-rls-uit.sql', 3, UIT)]);
});
