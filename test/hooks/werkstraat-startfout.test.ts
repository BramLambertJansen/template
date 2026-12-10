import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Lesson #720: a check that cannot start (ENOENT: pnpm is missing) may not look like a red check with empty output.
// The hook then reports "could not start: <commando> (<foutcode>)"; the result stays red (decision block).
// The real entry script (rails/hooks/werkstraat.mjs) with a PATH that holds only git, without pnpm.
const root = process.cwd();

function findOnPath(name: string): string {
  const dirs = (process.env['PATH'] ?? '').split(path.delimiter);
  const found = dirs.map((dir) => path.join(dir, name)).find((file) => existsSync(file));
  if (found === undefined) throw new Error(`${name} is not on the PATH of the test`);
  return found;
}

/** A temporary directory with only `git` in it (and optionally a fake pnpm), as the only PATH directory for the hook. */
function binDir(fakePnpm?: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'werkstraat-bin-'));
  symlinkSync(findOnPath('git'), path.join(dir, 'git'));
  if (fakePnpm !== undefined) {
    writeFileSync(path.join(dir, 'pnpm'), `#!/bin/sh\n${fakePnpm}\n`);
    chmodSync(path.join(dir, 'pnpm'), 0o755);
  }
  return dir;
}

/** A git repo with one uncommitted .ts file, so the Stop hook starts its checks. */
function repoMetWijziging(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'werkstraat-startfout-'));
  const git = (...args: string[]) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'tmp' }));
  git('init', '-b', 'startfout');
  git('add', '.');
  git('commit', '-m', 'init');
  writeFileSync(path.join(dir, 'new.ts'), 'export const x = 1;\n');
  return dir;
}

function runHook(event: string, payload: object, bin: string) {
  const result = spawnSync(process.execPath, [path.join(root, 'rails/hooks/werkstraat.mjs'), event], {
    cwd: root,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, PATH: bin },
  });
  return { status: result.status, stdout: result.stdout };
}

describe('werkstraat-hook: a check that cannot start', () => {
  test('stop: a missing pnpm blocks and reports "could not start: pnpm (ENOENT)"', () => {
    const result = runHook('stop', { cwd: repoMetWijziging() }, binDir());

    expect(result.stdout).toContain('"decision":"block"');
    expect(result.stdout).toMatch(/could not start: pnpm[^"]*\(ENOENT\)/);
  });

  test('stop: the start error is shown with every check that does not start (typecheck, lint and unit)', () => {
    const result = runHook('stop', { cwd: repoMetWijziging() }, binDir());

    expect((result.stdout.match(/could not start: pnpm/g) ?? []).length).toBe(3);
  });

  test('subagent-stop tester: a missing pnpm blocks and reports the start error', () => {
    const result = runHook('subagent-stop', { agent_type: 'tester', cwd: repoMetWijziging() }, binDir());

    expect(result.stdout).toContain('"decision":"block"');
    expect(result.stdout).toMatch(/could not start: pnpm[^"]*\(ENOENT\)/);
  });

  test('stop: a check that does start but is red keeps its own output and gets no start error', () => {
    const bin = binDir('echo "typecheck broken: TS2322"; exit 1');

    const result = runHook('stop', { cwd: repoMetWijziging() }, bin);

    expect(result.stdout).toContain('"decision":"block"');
    expect(result.stdout).toContain('typecheck broken: TS2322');
    expect(result.stdout).not.toContain('could not start');
  });

  test('stop: a green check reports no start error and does not block', () => {
    const bin = binDir('exit 0');

    const result = runHook('stop', { cwd: repoMetWijziging() }, bin);

    expect(result).toStrictEqual({ status: 0, stdout: '' });
  });
});
