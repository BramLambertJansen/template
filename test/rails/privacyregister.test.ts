import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec privacy, deel A: the register template names every table for which a migration inserts a row into app.retention.
// The source is the migrations themselves (the snapshot holds no rows); an app table from the generator is covered too.
const REGISTER = 'docs/operations/privacyregister.md';
const MIGRATIONS = 'db/migrations';

function insertedTables(sql: string): string[] {
  const tables: string[] = [];
  for (const block of sql.matchAll(/insert into app\.retention values([\s\S]*?);/gi)) {
    for (const row of (block[1] ?? '').matchAll(/\(\s*'([^']+)'\s*,/g)) {
      if (row[1] !== undefined) tables.push(row[1]);
    }
  }
  return tables;
}

function missingTables(register: string, tables: readonly string[]): string[] {
  return tables.filter((table) => !register.includes(`| \`${table}\` |`));
}

function retentionTables(): string[] {
  const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql'));
  return [...new Set(files.flatMap((name) => insertedTables(readFileSync(`${MIGRATIONS}/${name}`, 'utf8'))))].sort();
}

describe('privacy/AC-2: the privacy register follows app.retention', () => {
  test('privacy/AC-2: every table with a row in app.retention is in the table Retention periods', () => {
    const register = readFileSync(REGISTER, 'utf8');
    const tables = retentionTables();
    expect(tables.length).toBeGreaterThan(0);
    expect(missingTables(register, tables)).toStrictEqual([]);
  });

  test('privacy/AC-2: the parser finds rows over several lines and in several blocks', () => {
    const sql = [
      "insert into app.retention values\n  ('app.a', null, null, 'app', 'x'),\n  ('better_auth.\"b\"', 'c', interval '1 day', 'auth', 'y');",
      "insert into app.retention values ('public.c', null, null, 'app', 'z (with, comma)');",
    ].join('\n');
    expect(insertedTables(sql)).toStrictEqual(['app.a', 'better_auth."b"', 'public.c']);
  });

  test('privacy/AC-2: a table missing from the register is found', () => {
    const register = '| `app.a` | — | — | app | x |';
    expect(missingTables(register, ['app.a', 'app.b'])).toStrictEqual(['app.b']);
    expect(missingTables('names `app.b` only in running text', ['app.b'])).toStrictEqual(['app.b']);
  });
});
