import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// nieuwe-app-script/AC-15 (docs/template/specs/nieuwe-app-script.md, How it works 10, OV-5): `pnpm reading-path` measures
// the playbook `docs/nieuwe-app.md` as kind `playbook` against 35 KB. A measurement, never red (ADR 0065 point 2): only
// that the kind exists, has its target value and unit and reports an overrun, with exit code 0. No test demands the
// limit itself: the measured size of the playbook is in the PR as evidence. Beside test/rails/reading-budget.test.ts, which
// stays unchanged.
const root = path.join(import.meta.dirname, '../..');
const KB = 1024;
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function write(dir: string, files: Record<string, string>) {
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
}

/** A repo with `base` committed as origin/main and `now` after that in the worktree (added, not committed). */
function repo(base: Record<string, string>, now: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'leesbudget-playbook-'));
  dirs.push(dir);
  git(dir, 'init', '-q');
  write(dir, { 'package.json': '{}\n', ...base });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  write(dir, now);
  git(dir, 'add', '-A');
  return dir;
}

function readPath(cwd: string, args: string[] = []) {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/kit/reading-path.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function field(x: unknown, ...names: string[]): unknown {
  for (const n of names) x = typeof x === 'object' && x !== null ? new Map(Object.entries(x)).get(n) : undefined;
  return x;
}

const bytes = (n: number) => 'x'.repeat(n);

describe(
  'nieuwe-app-script/AC-15 the kind playbook in pnpm reading-path: a measurement, never red',
  { timeout: 60_000 },
  () => {
    test('nieuwe-app-script/AC-15: --json gives the kind playbook with target value 35 KB, unit bytes and the playbook as the largest', () => {
      const r = readPath(repo({}, { 'docs/nieuwe-app.md': bytes(40 * KB) }), ['--json']);
      expect(r.status, r.stderr).toBe(0);
      const data: unknown = JSON.parse(r.stdout);
      expect(field(data, 'measurements', 'playbook')).toStrictEqual({
        aimValue: 35 * KB,
        unit: 'bytes',
        count: 1,
        above: 1,
        largest: [{ name: 'docs/nieuwe-app.md', value: 40 * KB }],
      });
    });

    test('nieuwe-app-script/AC-15: the text output shows playbook with its target value, also below the limit, without a notice', () => {
      const r = readPath(repo({ 'docs/nieuwe-app.md': bytes(30 * KB) }));
      expect(r.status, r.stderr).toBe(0);
      const lines = r.stdout.split('\n');
      expect(lines).toContain('playbook: 1, target value 35 KB');
      expect(lines.filter((line) => line.startsWith('let op: playbook'))).toStrictEqual([]);
    });

    test('nieuwe-app-script/AC-15: newly above 35 KB gives a notice and exit code 0, never red', () => {
      const r = readPath(repo({ 'docs/nieuwe-app.md': bytes(30 * KB) }, { 'docs/nieuwe-app.md': bytes(40 * KB) }));
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout.split('\n')).toContain(
        'let op: playbook: docs/nieuwe-app.md 40 KB, nieuw boven de streefwaarde 35 KB',
      );
    });

    test('nieuwe-app-script/AC-15: only docs/nieuwe-app.md counts as playbook, no other file', () => {
      const r = readPath(
        repo({}, { 'docs/app-naslag.md': bytes(40 * KB), 'docs/operations/nieuwe-app.md': bytes(40 * KB) }),
        ['--json'],
      );
      expect(r.status, r.stderr).toBe(0);
      expect(field(JSON.parse(r.stdout), 'measurements', 'playbook', 'count')).toBe(0);
    });
  },
);
