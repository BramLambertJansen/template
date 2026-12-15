import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { ROLE_NAME_MAX_LENGTH } from '../../src/core/shared/limits.ts';

// Spec rollenregister, AC-14 (R-CODE-07): a limit from limits.ts with a CHECK of the same value gets an equality test.
// The database proves the limit itself in db/tests/roles.sql (33 characters: CHECK); here the text of the migration.
describe('ROLE_NAME_MAX_LENGTH and the CHECK on app.roles.name', () => {
  const dir = path.join(import.meta.dirname, '../../db/migrations');
  const texts = readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .map((file) => readFileSync(path.join(dir, file), 'utf8'))
    .filter((text) => /create table app\.roles\b/i.test(text));
  const table = /create table app\.roles\b[\s\S]*?\n\);/i.exec(texts[0] ?? '')?.[0] ?? '';

  test('rollenregister/AC-14: exactly one migration creates app.roles', () => {
    expect(texts).toHaveLength(1);
  });

  test('rollenregister/AC-14: the CHECK on the name limits it to ROLE_NAME_MAX_LENGTH characters', () => {
    expect(table).toMatch(new RegExp(`length\\(name\\)\\s*<=\\s*${String(ROLE_NAME_MAX_LENGTH)}\\b`));
  });

  test('rollenregister/AC-14: the CHECK on the name requires ^[a-z][a-z0-9_]*$, like defineRoles', () => {
    expect(table).toContain('^[a-z][a-z0-9_]*$');
  });
});
