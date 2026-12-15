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
  'disable row level security is not allowed; allowed: RLS stays enabled and forced, do not turn it off (R-DB-05)';
const NOFORCE =
  "no force row level security is not allowed; allowed: only on app.retention as `alter table app.retention no force row level security;`, then only `insert into app.retention [(…)] values (…);` with only literal values (`'…'`, `null`, `interval '…'`), then `alter table app.retention force row level security;`, in the same migration, in that order and without comments in between (R-DB-17)";

function regel(naam: string, nummer: number, melding: string): string {
  return `db/migrations/${naam}:${String(nummer)}: ${melding}`;
}

test('migratiepoorten/AC-5: disable row level security in an execute string of a do block fails', () => {
  expect(fixture('dynamisch-disable.sql')).toStrictEqual([regel('dynamisch-disable.sql', 3, UIT)]);
  // Green control: comments and harmless dynamic SQL do not count.
  expect(fixture('dynamisch-onschuldig.sql')).toStrictEqual([]);
});

test('migratiepoorten/AC-5: no force row level security in an execute format(...) fails', () => {
  expect(fixture('dynamisch-no-force.sql')).toStrictEqual([regel('dynamisch-no-force.sql', 2, NOFORCE)]);
});

test('migratiepoorten/AC-5: disable row level security in a dollar-quoted execute fails (regression guard)', () => {
  expect(fixture('dynamisch-dollar.sql')).toStrictEqual([regel('dynamisch-dollar.sql', 2, UIT)]);
});

test('migratiepoorten/AC-5: a deliberate fail-closed choice, the text disable row level security in comment on fails too', () => {
  expect(fixture('commentaar-tekst-rls-uit.sql')).toStrictEqual([regel('commentaar-tekst-rls-uit.sql', 3, UIT)]);
});
