import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

// tests-naar-vermogen/AC-6, branch "cage works": locally tests skip while the cage does start. Then there is still one
// ⚠ line, but without the cage reason. The outcome of the cage is fixed in the fixture config (`provide: { kooi }`, the
// shape that test/setup/vermogen.ts provides), so that the test measures the same everywhere. Same setup as
// vermogen-reporter.test.ts.
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const VITEST = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');
const REPORTER = path.join(ROOT, 'test', 'setup', 'skip-reporter.ts');
const CI_NAMEN = ['CI', 'GITHUB_ACTIONS'];

let map = '';

const CONFIG = `export default {
  test: {
    reporters: ['default', ${JSON.stringify(REPORTER)}],
    globals: true,
    projects: [
      {
        test: {
          name: 'unit',
          include: ['*.test.ts'],
          provide: { kooi: { soort: 'goed', melding: 'goed' } },
        },
      },
    ],
  },
};
`;

beforeAll(() => {
  map = mkdtempSync(path.join(tmpdir(), 'vermogen-reporter-kooi-goed-'));
  writeFileSync(path.join(map, 'unit.config.mjs'), CONFIG);
  writeFileSync(
    path.join(map, 'skip.test.ts'),
    "test.skip('skips', () => {});\ntest.todo('still to do');\ntest.skip('skips too', () => {});\ntest('runs', () => { expect(1).toBe(1); });\n",
  );
});

afterAll(() => {
  rmSync(map, { recursive: true, force: true });
});

function draai(bestand: string) {
  const schoon = Object.fromEntries(Object.entries(process.env).filter(([naam]) => !CI_NAMEN.includes(naam)));
  const r = spawnSync(
    process.execPath,
    [VITEST, 'run', '--root', map, '--config', path.join(map, 'unit.config.mjs'), '--no-color', bestand],
    { cwd: map, encoding: 'utf8', env: { ...schoon, CI: '', GITHUB_ACTIONS: '' }, timeout: 60_000 },
  );
  return { code: r.status, uit: `${r.stdout}\n${r.stderr}` };
}

const regels = (uit: string, begin: string) =>
  uit
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r.startsWith(begin));

describe('reporter locally with a working cage (AC-6)', () => {
  test('AC-6: cage works and tests skipped: exit code 0 and one ⚠ line without a cage reason', () => {
    const { code, uit } = draai('skip.test.ts');

    expect(code, uit).toBe(0);
    expect(regels(uit, '⚠ ')).toStrictEqual([
      '⚠ overgeslagen: 3 tests; ze draaien in CI, waar overslaan rood is (ADR 0088)',
    ]);
    expect(uit).not.toContain('want de kooi kan hier niet starten');
    expect(uit).not.toContain('✗ overgeslagen in CI');
  });
});
