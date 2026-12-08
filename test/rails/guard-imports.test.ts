import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { guardEntries, guardImportViolations } from '../../scripts/kit/guard-imports.mjs';

// Lesson #432: code that the guard (`.github/workflows/guard.yml`, without install, R-CI-07) or a hook
// (only its own hook directory is there at runtime, R-ROLE-09) runs loads only Node builtins and files that are there
// then. Locally node_modules and the whole repo are there, so lint, typecheck and unit tests do not see the difference.
const fixtures = path.join(import.meta.dirname, 'fixtures/guard-imports');
const vlag = path.join(import.meta.dirname, 'fixtures/guard-imports-vlag');

describe('ingangen', () => {
  test('komen uit de run-stappen van guard.yml en uit beide hookmappen', () => {
    expect(guardEntries(fixtures)).toEqual([
      '.claude/hooks/stub.mjs',
      'rails/hooks/haak.mjs',
      'scripts/kit/schoon.mjs',
      'scripts/kit/vuil.mjs',
    ]);
  });

  test('een node-aanroep in een vorm die de check niet kent, faalt dicht', () => {
    expect(() => guardEntries(vlag)).toThrow(/onbekende node-aanroep.*--no-warnings/);
  });
});

describe('overtredingen in de fixtures', async () => {
  const violations = await guardImportViolations(fixtures);
  const byFrom = (from: string) => violations.filter((violation) => violation.from === from);

  test.each([
    ['scripts/kit/diep.mjs', 'typescript', 'npm-pakket'],
    ['rails/hooks/lib/dynamisch.mjs', 'vitest', 'npm-pakket'],
    ['rails/hooks/lib/vereist.mjs', 'typescript', 'npm-pakket'],
    ['rails/hooks/lib/vereist.mjs', 'module', 'node:module'],
    ['rails/hooks/lib/kaal.mjs', 'module', 'node:module'],
    ['scripts/kit/onbekend.mjs', 'bestaat-niet-pakket', 'npm-pakket'],
    ['rails/hooks/haak.mjs', '../../scripts/kit/onbekend.mjs', 'buiten-hookmap'],
    ['.claude/hooks/stub.mjs', '../../rails/hooks/lib/vereist.mjs', 'buiten-hookmap'],
  ])('%s → %s (%s)', (from, to, reason) => {
    expect(byFrom(from)).toContainEqual({ from, to, reason });
  });

  test('builtins, relatieve imports (een guard-script ook naar rails/hooks/lib) en onbereikbare bestanden tellen niet', () => {
    const files = new Set(violations.map((violation) => violation.from));
    for (const file of [
      'scripts/kit/schoon.mjs',
      'scripts/kit/hulp.mjs',
      'scripts/kit/vuil.mjs',
      'scripts/kit/los.mjs',
      'rails/hooks/lib/gedeeld.mjs',
    ]) {
      expect(files.has(file), file).toBe(false);
    }
    expect(violations).toHaveLength(8);
  });
});

describe('deze repo', () => {
  test('heeft guard-jobs en hooks als ingang', () => {
    const entries = guardEntries(process.cwd());
    // CHANGED (templateregime AC-7, ADR 0089 point 5): the jobs `document-status` and `diff-guard` are gone, so their
    // scripts are no longer an entry point.
    expect(entries).not.toContain('scripts/kit/check-document-status.mjs');
    expect(entries).toContain('scripts/kit/check-core.mjs');
    expect(entries).not.toContain('scripts/kit/diff-guard.mjs');
    expect(entries).toContain('rails/hooks/rolhek.mjs');
    expect(entries).toContain('.claude/hooks/laden.mjs');
  });

  test('alles wat guard en hooks laden, gebruikt alleen Node-builtins en eigen bestanden', async () => {
    expect(await guardImportViolations(process.cwd())).toEqual([]);
  });
});
