import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { secdefLines } from '../../scripts/kit/check-secdef.mjs';

// Spec migratiepoorten, rule 8 (review K2): `"search_path"` in quotes also changes the search_path afterwards.
const NAME = 'alter-search-path-quotes.sql';

test('migratiepoorten/AC-8: alter function … set "search_path" and reset "search_path" fail with quotes too', () => {
  const sql = readFileSync(`test/rails/fixtures/secdef-poorten/${NAME}`, 'utf8');
  const message = (line: number): string =>
    `db/migrations/${NAME}:${String(line)}: app.a changes search_path through alter; the value belongs in create function (\`set search_path = ''\`), not in alter (R-DB-09)`;

  expect(secdefLines([{ name: NAME, sql }])).toStrictEqual([message(6), message(7)]);
});
