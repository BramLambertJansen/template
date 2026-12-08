import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { expect, test } from 'vitest';

const root = path.join(import.meta.dirname, '../..');

// Lesson #693: run on its own, check-docs gave no output and exit 0, while only the ratchet compares with the baseline.
test('check-docs los gedraaid geeft geen groen maar verwijst naar pnpm ratchet', () => {
  const result = spawnSync(process.execPath, ['scripts/kit/check-docs.mjs'], { cwd: root, encoding: 'utf8' });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('pnpm ratchet');
});
