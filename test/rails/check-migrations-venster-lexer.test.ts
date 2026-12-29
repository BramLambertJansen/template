import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migrationFormLines } from '../../scripts/kit/check-migrations.mjs';
import { lexPostgres } from '../../scripts/kit/postgres-tokens.mjs';

// Migration gates (spec migratiepoorten, AC-5): the lexer reads comments and E-strings like Postgres.
const FIXTURES = 'test/rails/fixtures/migrations-vorm';

function fixture(name: string): string[] {
  const lines: unknown = migrationFormLines([{ name, sql: readFileSync(path.join(FIXTURES, name), 'utf8') }]);
  return Array.isArray(lines) ? lines.map(String) : [];
}

const OFF =
  'disable row level security is not allowed; allowed: RLS stays enabled and forced, do not turn it off (R-DB-05)';
const NOFORCE =
  "no force row level security is not allowed; allowed: only on app.retention as `alter table app.retention no force row level security;`, then only `insert into app.retention [(…)] values (…);` with only literal values (`'…'`, `null`, `interval '…'`), then `alter table app.retention force row level security;`, in the same migration, in that order and without comments in between (R-DB-17)";

function endsAtLine(message: string): boolean {
  return message.endsWith('(R-DB-17)') || message.endsWith('(R-DB-05)');
}

test('migratiepoorten/AC-5: a line comment ends at a lone CR, so the hidden no force is refused', () => {
  const name = 'venster-cr-line-comment.sql';
  const lines = fixture(name);
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.every((r) => r.startsWith(`db/migrations/${name}:`) && endsAtLine(r))).toBe(true);
  expect(lines[0]).toContain(NOFORCE);
});

test('migratiepoorten/AC-5: an E-string continued over a newline keeps its backslash escapes, no force is refused', () => {
  const name = 'venster-estring-continuation.sql';
  const lines = fixture(name);
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.every((r) => r.startsWith(`db/migrations/${name}:`) && endsAtLine(r))).toBe(true);
  expect(lines[0]).toContain(NOFORCE);
});

test('migratiepoorten/AC-5: an E-string continuation does not hide a disable row level security', () => {
  const name = 'venster-estring-continuation-disable.sql';
  const lines = fixture(name);
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.every((r) => r.startsWith(`db/migrations/${name}:`) && endsAtLine(r))).toBe(true);
  expect(lines.some((r) => r.includes(OFF) || r.includes(NOFORCE))).toBe(true);
});

interface Token {
  kind: string;
  text: string;
  line: number;
}

function lex(sql: string): { tokens: Token[]; error: number | null } {
  return lexPostgres(sql);
}

test('migratiepoorten/AC-5: lexer, a lone CR ends a line comment', () => {
  const { tokens } = lex('-- a\rselect 1');
  expect(tokens.some((t) => t.kind === 'word' && t.text.toLowerCase() === 'select')).toBe(true);
});

function strings(sql: string): string[] {
  const { tokens, error } = lex(sql);
  expect(error).toBeNull();
  return tokens.filter((t) => t.kind === 'string' || t.kind === 'estring').map((t) => t.text);
}

test('migratiepoorten/AC-5: lexer, an E-string continuation exposes no and force as words', () => {
  const sql = "select e'x'\n'\\' '; alter table app.retention no/**/force row level security; -- '\n";
  const { tokens, error } = lex(sql);
  const words = tokens.filter((t) => t.kind === 'word').map((t) => t.text.toLowerCase());
  expect(error).toBeNull();
  expect(words.some((w, i) => w === 'no' && words[i + 1] === 'force')).toBe(true);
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
