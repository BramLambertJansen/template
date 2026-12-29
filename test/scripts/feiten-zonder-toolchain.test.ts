import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';

// `hoofdstuk` and `pad` load no dependencies: they also work when the toolchain preflight fails (pnpm is missing), so
// an agent can read the rulebook and the path table while the owner repairs the toolchain. The other sections do stop.
const REPO = path.join(import.meta.dirname, '../..');
const empty = mkdtempSync(path.join(tmpdir(), 'without-pnpm-'));
afterAll(() => {
  rmSync(empty, { recursive: true, force: true });
});

/** feiten.mjs with a PATH without pnpm; Node itself via its absolute path. */
function facts(...args: string[]) {
  return spawnSync(process.execPath, ['scripts/kit/feiten.mjs', ...args], {
    cwd: REPO,
    encoding: 'utf8',
    env: { ...process.env, PATH: empty, CLAUDECODE: undefined },
  });
}

describe('feiten.mjs without a working toolchain', () => {
  test('an ordinary section stops with the toolchain message', () => {
    const out = facts('specs');
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('✗ toolchain missing');
  });

  test('hoofdstuk prints the chapter', () => {
    const out = facts('hoofdstuk', '10');
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('## 10.');
    expect(out.stderr).not.toContain('toolchain missing');
  });

  test('pad prints the level', () => {
    const out = facts('pad', 'notities.md');
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('notities.md: schrijven vrij (standaard), besluit eigenaar (standaard)');
  });
});
