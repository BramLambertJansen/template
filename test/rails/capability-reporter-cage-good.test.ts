import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

// tests-naar-vermogen/AC-6, branch "cage works": locally tests skip while the cage does start. Then there is still one
// ⚠ line, but without the cage reason. The outcome of the cage is fixed in the fixture config (`provide: { kooi }`, the
// shape that test/setup/capability.ts provides), so that the test measures the same everywhere. Same setup as
// capability-reporter.test.ts.
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const VITEST = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');
const REPORTER = path.join(ROOT, 'test', 'setup', 'skip-reporter.ts');
const CI_NAMES = ['CI', 'GITHUB_ACTIONS'];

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
          provide: { kooi: { kind: 'goed', message: 'goed' } },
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

function run(file: string) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !CI_NAMES.includes(name)));
  const r = spawnSync(
    process.execPath,
    [VITEST, 'run', '--root', map, '--config', path.join(map, 'unit.config.mjs'), '--no-color', file],
    { cwd: map, encoding: 'utf8', env: { ...clean, CI: '', GITHUB_ACTIONS: '' }, timeout: 60_000 },
  );
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}

const lines = (out: string, begin: string) =>
  out
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r.startsWith(begin));

describe('reporter locally with a working cage (AC-6)', () => {
  test('AC-6: cage works and tests skipped: exit code 0 and one ⚠ line without a cage reason', () => {
    const { code, out } = run('skip.test.ts');

    expect(code, out).toBe(0);
    expect(lines(out, '⚠ ')).toStrictEqual(['⚠ skipped: 3 tests; they run in CI, where skipping is red (ADR 0088)']);
    expect(out).not.toContain('because the cage cannot start here');
    expect(out).not.toContain('✗ skipped in CI');
  });
});
