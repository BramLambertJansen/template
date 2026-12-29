import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

// tests-naar-vermogen/AC-5 (the ⚠ line), AC-6 (reporter and CI marker): vitest runs on a fixture with one skip and one
// todo, with the reporter test/setup/skip-reporter.ts. The outcome of the cage is fixed in the fixture config
// (`provide: { kooi }` = the shape that test/setup/capability.ts provides), so the test measures the same everywhere.
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const VITEST = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');
const REPORTER = path.join(ROOT, 'test', 'setup', 'skip-reporter.ts');
const REASON = '✗ kooi: fixture does not start';
const CI_NAMES = ['CI', 'GITHUB_ACTIONS'];

let map = '';

function config(projectName: string): string {
  return `export default {
  test: {
    reporters: ['default', ${JSON.stringify(REPORTER)}],
    globals: true,
    projects: [
      {
        test: {
          name: ${JSON.stringify(projectName)},
          include: ['*.test.ts'],
          provide: { kooi: { kind: 'start-niet', message: ${JSON.stringify(REASON)} } },
        },
      },
    ],
  },
};
`;
}

beforeAll(() => {
  map = mkdtempSync(path.join(tmpdir(), 'vermogen-reporter-'));
  writeFileSync(path.join(map, 'unit.config.mjs'), config('unit'));
  writeFileSync(path.join(map, 'int.config.mjs'), config('int'));
  writeFileSync(path.join(map, 'schoon.test.ts'), "test('just runs', () => { expect(1).toBe(1); });\n");
  writeFileSync(
    path.join(map, 'skip.test.ts'),
    "test.skip('skips', () => {});\ntest.todo('still to do');\ntest('runs too', () => { expect(1).toBe(1); });\n",
  );
});

afterAll(() => {
  rmSync(map, { recursive: true, force: true });
});

function run(file: string, env: Record<string, string>, config = 'unit.config.mjs') {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !CI_NAMES.includes(name)));
  const r = spawnSync(
    process.execPath,
    [VITEST, 'run', '--root', map, '--config', path.join(map, config), '--no-color', file],
    { cwd: map, encoding: 'utf8', env: { ...clean, ...env }, timeout: 60_000 },
  );
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}

const lines = (out: string, begin: string) =>
  out
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r.startsWith(begin));

describe('reporter locally (AC-5, AC-6)', () => {
  test('AC-6: without a CI marker: exit code 0 and exactly one ⚠ line with the count and the reason', () => {
    const { code, out } = run('skip.test.ts', {});

    expect(code, out).toBe(0);
    expect(lines(out, '⚠ ')).toStrictEqual([
      `⚠ skipped: 2 tests, because the cage cannot start here (${REASON}); they run in CI, where skipping is red (ADR 0088)`,
    ]);
    expect(out).not.toContain('✗ skipped in CI');
  });

  test('AC-6: without a skipped test no ⚠ line and exit code 0', () => {
    const { code, out } = run('schoon.test.ts', {});

    expect(code, out).toBe(0);
    expect(lines(out, '⚠ ')).toStrictEqual([]);
  });

  test.each([
    ['CI', ''],
    ['CI', 'false'],
    ['CI', '0'],
    ['GITHUB_ACTIONS', ''],
    ['GITHUB_ACTIONS', 'false'],
    ['GITHUB_ACTIONS', '0'],
  ])('AC-6: %s=%j does not count as CI: exit code 0 with a ⚠ line', (name, value) => {
    const { code, out } = run('skip.test.ts', { [name]: value });

    expect(code, out).toBe(0);
    expect(lines(out, '⚠ skipped: 2 tests')).toHaveLength(1);
    expect(lines(out, '✗ skipped in CI')).toStrictEqual([]);
  });
});

describe('reporter in CI (AC-6)', () => {
  test.each([
    ['CI', 'true'],
    ['CI', '1'],
    ['GITHUB_ACTIONS', 'true'],
  ])('AC-6: %s=%s: exit code not 0 and every skipped and todo test with the CI message', (name, value) => {
    const { code, out } = run('skip.test.ts', { [name]: value });

    expect(code, out).not.toBe(0);
    const messages = lines(out, '✗ skipped in CI: ');
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatch(/^✗ skipped in CI: .*skip\.test\.ts > skips; in CI no test is skipped \(ADR 0088\)$/);
    expect(messages[1]).toMatch(
      /^✗ skipped in CI: .*skip\.test\.ts > still to do; in CI no test is skipped \(ADR 0088\)$/,
    );
    expect(lines(out, '⚠ ')).toStrictEqual([]);
  });

  test('AC-6: in CI without a skipped test the run is green', () => {
    const { code, out } = run('schoon.test.ts', { CI: 'true' });

    expect(code, out).toBe(0);
    expect(lines(out, '✗ skipped in CI')).toStrictEqual([]);
  });

  test('AC-6: the project int does not count, not even in CI', () => {
    const { code, out } = run('skip.test.ts', { CI: 'true' }, 'int.config.mjs');

    expect(code, out).toBe(0);
    expect(lines(out, '✗ skipped in CI')).toStrictEqual([]);
    expect(lines(out, '⚠ ')).toStrictEqual([]);
  });
});
