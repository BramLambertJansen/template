import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec privacy, deel A: het registersjabloon noemt elke tabel waarvoor een migratie een rij in app.retention invoegt. De bron
// zijn de migraties zelf (de snapshot bevat geen rijen); een app-tabel uit de generator valt er dus ook onder.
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

describe('privacy/AC-2: het privacyregister volgt app.retention', () => {
  test('privacy/AC-2: elke tabel met een rij in app.retention staat in de tabel Bewaartermijnen', () => {
    const register = readFileSync(REGISTER, 'utf8');
    const tables = retentionTables();
    expect(tables.length).toBeGreaterThan(0);
    expect(missingTables(register, tables)).toStrictEqual([]);
  });

  test('privacy/AC-2: de parser vindt rijen over meerdere regels en in meerdere blokken', () => {
    const sql = [
      "insert into app.retention values\n  ('app.a', null, null, 'app', 'x'),\n  ('better_auth.\"b\"', 'c', interval '1 day', 'auth', 'y');",
      "insert into app.retention values ('public.c', null, null, 'app', 'z (met, komma)');",
    ].join('\n');
    expect(insertedTables(sql)).toStrictEqual(['app.a', 'better_auth."b"', 'public.c']);
  });

  test('privacy/AC-2: een tabel die ontbreekt in het register wordt gevonden', () => {
    const register = '| `app.a` | — | — | app | x |';
    expect(missingTables(register, ['app.a', 'app.b'])).toStrictEqual(['app.b']);
    expect(missingTables('noemt `app.b` alleen in lopende tekst', ['app.b'])).toStrictEqual(['app.b']);
  });
});
