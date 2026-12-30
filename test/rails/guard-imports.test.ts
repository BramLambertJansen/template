import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { guardEntries, guardImportViolations } from '../../scripts/kit/guard-imports.mjs';

// Lesson #432: code that the guard (`.github/workflows/guard.yml`, without install, R-CI-07) or a hook
// (only its own hook directory is there at runtime, R-ROLE-09) runs loads only Node builtins and files that are there
// then. Locally node_modules and the whole repo are there, so lint, typecheck and unit tests do not see the difference.
const fixtures = path.join(import.meta.dirname, 'fixtures/guard-imports');
const flag = path.join(import.meta.dirname, 'fixtures/guard-imports-flag');

describe('entry points', () => {
  test('come from the run steps of guard.yml and from both hook directories', () => {
    expect(guardEntries(fixtures)).toEqual([
      '.claude/hooks/stub.mjs',
      'rails/hooks/hook.mjs',
      'scripts/kit/clean.mjs',
      'scripts/kit/dirty.mjs',
    ]);
  });

  test('a node call in a form the check does not know fails closed', () => {
    expect(() => guardEntries(flag)).toThrow(/unknown node call.*--no-warnings/);
  });
});

describe('violations in the fixtures', async () => {
  const violations = await guardImportViolations(fixtures);
  const byFrom = (from: string) => violations.filter((violation) => violation.from === from);

  test.each([
    ['scripts/kit/deep.mjs', 'typescript', 'npm-package'],
    ['rails/hooks/lib/dynamic.mjs', 'vitest', 'npm-package'],
    ['rails/hooks/lib/required.mjs', 'typescript', 'npm-package'],
    ['rails/hooks/lib/required.mjs', 'module', 'node:module'],
    ['rails/hooks/lib/bare.mjs', 'module', 'node:module'],
    ['scripts/kit/unknown.mjs', 'package-that-does-not-exist', 'npm-package'],
    ['rails/hooks/hook.mjs', '../../scripts/kit/unknown.mjs', 'outside-hook-directory'],
    ['.claude/hooks/stub.mjs', '../../rails/hooks/lib/required.mjs', 'outside-hook-directory'],
  ])('%s → %s (%s)', (from, to, reason) => {
    expect(byFrom(from)).toContainEqual({ from, to, reason });
  });

  test('builtins, relative imports (a guard script also to rails/hooks/lib) and unreachable files do not count', () => {
    const files = new Set(violations.map((violation) => violation.from));
    for (const file of [
      'scripts/kit/clean.mjs',
      'scripts/kit/helpers.mjs',
      'scripts/kit/dirty.mjs',
      'scripts/kit/loose.mjs',
      'rails/hooks/lib/shared.mjs',
    ]) {
      expect(files.has(file), file).toBe(false);
    }
    expect(violations).toHaveLength(8);
  });
});

describe('this repo', () => {
  test('has guard jobs and hooks as entry points', () => {
    const entries = guardEntries(process.cwd());
    // CHANGED (templateregime AC-7, ADR 0089 point 5): the jobs `document-status` and `diff-guard` are gone, so their
    // scripts are no longer an entry point.
    expect(entries).not.toContain('scripts/kit/check-document-status.mjs');
    expect(entries).toContain('scripts/kit/check-core.mjs');
    expect(entries).not.toContain('scripts/kit/diff-guard.mjs');
    expect(entries).toContain('rails/hooks/role-gate.mjs');
    expect(entries).toContain('.claude/hooks/loader.mjs');
  });

  test('everything guard and hooks load uses only Node builtins and own files', async () => {
    expect(await guardImportViolations(process.cwd())).toEqual([]);
  });
});
