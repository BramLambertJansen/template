import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { secdefRegels } from '../../scripts/kit/check-secdef.mjs';

// Spec migratiepoorten, rule 8 (review K2): `"search_path"` in quotes also changes the search_path afterwards.
const NAAM = 'alter-search-path-quotes.sql';

test('migratiepoorten/AC-8: alter function … set "search_path" en reset "search_path" falen ook met aanhalingstekens', () => {
  const sql = readFileSync(`test/rails/fixtures/secdef-poorten/${NAAM}`, 'utf8');
  const melding = (regel: number): string =>
    `db/migrations/${NAAM}:${String(regel)}: app.a changes search_path through alter; the value belongs in create function (\`set search_path = ''\`), not in alter (R-DB-09)`;

  expect(secdefRegels([{ naam: NAAM, sql }])).toStrictEqual([melding(6), melding(7)]);
});
