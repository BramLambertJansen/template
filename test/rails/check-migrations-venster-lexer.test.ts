import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migratieVormRegels } from '../../scripts/kit/check-migrations.mjs';
import { lexPostgres } from '../../scripts/kit/postgres-tokens.mjs';

// Migration gates (spec migratiepoorten, AC-5): the lexer reads comments and E-strings like Postgres.
const FIXTURES = 'test/rails/fixtures/migrations-vorm';

function fixture(naam: string): string[] {
  const regels: unknown = migratieVormRegels([{ naam, sql: readFileSync(path.join(FIXTURES, naam), 'utf8') }]);
  return Array.isArray(regels) ? regels.map(String) : [];
}

const UIT =
  'disable row level security is niet toegestaan; toegestaan: RLS blijft aan en geforceerd, zet het niet uit (R-DB-05)';
const NOFORCE =
  "no force row level security is niet toegestaan; toegestaan: alleen op app.retention als `alter table app.retention no force row level security;`, daarna alleen `insert into app.retention [(…)] values (…);` met alleen letterlijke waarden (`'…'`, `null`, `interval '…'`), daarna `alter table app.retention force row level security;`, in dezelfde migratie, in die volgorde en zonder commentaar ertussen (R-DB-17)";

function eindigtOpRegel(melding: string): boolean {
  return melding.endsWith('(R-DB-17)') || melding.endsWith('(R-DB-05)');
}

test('migratiepoorten/AC-5: a line comment ends at a lone CR, so the hidden no force is refused', () => {
  const naam = 'venster-cr-line-comment.sql';
  const regels = fixture(naam);
  expect(regels.length).toBeGreaterThan(0);
  expect(regels.every((r) => r.startsWith(`db/migrations/${naam}:`) && eindigtOpRegel(r))).toBe(true);
  expect(regels[0]).toContain(NOFORCE);
});

test('migratiepoorten/AC-5: an E-string continued over a newline keeps its backslash escapes, no force is refused', () => {
  const naam = 'venster-estring-continuation.sql';
  const regels = fixture(naam);
  expect(regels.length).toBeGreaterThan(0);
  expect(regels.every((r) => r.startsWith(`db/migrations/${naam}:`) && eindigtOpRegel(r))).toBe(true);
  expect(regels[0]).toContain(NOFORCE);
});

test('migratiepoorten/AC-5: an E-string continuation does not hide a disable row level security', () => {
  const naam = 'venster-estring-continuation-disable.sql';
  const regels = fixture(naam);
  expect(regels.length).toBeGreaterThan(0);
  expect(regels.every((r) => r.startsWith(`db/migrations/${naam}:`) && eindigtOpRegel(r))).toBe(true);
  expect(regels.some((r) => r.includes(UIT) || r.includes(NOFORCE))).toBe(true);
});

interface Token {
  soort: string;
  tekst: string;
  regel: number;
}

function lex(sql: string): { tokens: Token[]; fout: number | null } {
  return lexPostgres(sql);
}

test('migratiepoorten/AC-5: lexer, a lone CR ends a line comment', () => {
  const { tokens } = lex('-- a\rselect 1');
  expect(tokens.some((t) => t.soort === 'word' && t.tekst.toLowerCase() === 'select')).toBe(true);
});

function strings(sql: string): string[] {
  const { tokens, fout } = lex(sql);
  expect(fout).toBeNull();
  return tokens.filter((t) => t.soort === 'string' || t.soort === 'estring').map((t) => t.tekst);
}

test('migratiepoorten/AC-5: lexer, an E-string continuation exposes no and force as words', () => {
  const sql = "select e'x'\n'\\' '; alter table app.retention no/**/force row level security; -- '\n";
  const { tokens, fout } = lex(sql);
  const woorden = tokens.filter((t) => t.soort === 'word').map((t) => t.tekst.toLowerCase());
  expect(fout).toBeNull();
  expect(woorden.some((w, i) => w === 'no' && woorden[i + 1] === 'force')).toBe(true);
});

test('migratiepoorten/AC-5: lexer, a plain string continues after a newline, also across a line comment', () => {
  expect(strings("select 'a'\n'b';")).toHaveLength(1);
  expect(strings("select 'a' -- c\n'b';")).toHaveLength(1);
  // Without a newline there is no continuation.
  expect(strings("select 'a' 'b';")).toHaveLength(2);
});

test('migratiepoorten/AC-5: lexer, a block comment stops a string continuation', () => {
  expect(strings("select 'a'\n/* c */'b';")).toHaveLength(2);
});
