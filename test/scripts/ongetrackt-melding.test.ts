import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { messages } from '../../scripts/kit/ratchet.mjs';

// Lesson #966: ratchet and `feiten specs` read only tracked files. An untracked spec, ADR or test file is
// reported (never red, not counted); other untracked files are not named.
const FACTS = path.join(import.meta.dirname, '../../scripts/kit/feiten.mjs');
const COUNTED = ['docs/template/specs/x.md', 'docs/template/adr/9999-nieuw.md', 'test/scripts/nieuw.test.ts'];
const DOES_NOT_COUNT = ['notities.txt', 'src/hulp.ts'];

function git(dir: string, ...args: string[]) {
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], { cwd: dir, stdio: 'pipe' });
}

function write(dir: string, filePath: string, content: string) {
  mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
  writeFileSync(path.join(dir, filePath), content);
}

function makeRepo(withUntracked: boolean) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ongetrackt-'));
  git(dir, 'init', '-q');
  write(dir, 'README.md', 'base\n');
  git(dir, 'add', 'README.md');
  git(dir, 'commit', '-q', '-m', 'init');
  if (withUntracked) {
    write(dir, COUNTED[0] ?? '', '# Spec x\n\n## Acceptance criteria\n\n- AC-1: something.\n');
    write(dir, COUNTED[1] ?? '', '# ADR 9999\n');
    write(dir, COUNTED[2] ?? '', "import { test } from 'vitest';\ntest('x', () => {});\n");
    for (const filePath of DOES_NOT_COUNT) write(dir, filePath, 'nothing\n');
  }
  return dir;
}

describe('ongetrackt-melding', () => {
  const original = process.cwd();
  let dir = '';

  beforeEach(() => {
    dir = '';
  });

  afterEach(() => {
    process.chdir(original);
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  test('ratchet meldingen has the key ongetrackt', () => {
    expect(Object.keys(messages)).toContain('ongetrackt');
  });

  test('ratchet: one notice with untracked, every counted path and git add; files that do not count are left out', async () => {
    dir = makeRepo(true);
    process.chdir(dir);
    expect(Object.keys(messages)).toContain('ongetrackt');
    const run = Object.entries(messages).find(([name]) => name === 'ongetrackt')?.[1];
    expect(run).toBeTypeOf('function');

    const lines = (await run?.()) ?? [];

    expect(lines).toHaveLength(1);
    const message = lines[0] ?? '';
    expect(message).toContain('untracked');
    expect(message).toContain('git add');
    for (const filePath of COUNTED) expect(message).toContain(filePath);
    for (const filePath of DOES_NOT_COUNT) expect(message).not.toContain(filePath);
  });

  test('ratchet: without untracked counted files an empty list', async () => {
    dir = makeRepo(false);
    process.chdir(dir);
    expect(Object.keys(messages)).toContain('ongetrackt');
    const run = Object.entries(messages).find(([name]) => name === 'ongetrackt')?.[1];
    expect(run).toBeTypeOf('function');

    expect(await run?.()).toStrictEqual([]);
  });

  test('feiten specs: one line with untracked, the paths and git add; files that do not count are left out', () => {
    dir = makeRepo(true);

    const r = spawnSync('node', [FACTS, 'specs'], { cwd: dir, encoding: 'utf8' });

    expect(r.status).toBe(0);
    const lines = r.stderr.split('\n').filter((line) => line.includes('untracked'));
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? '';
    expect(line).toContain('git add');
    for (const filePath of COUNTED) expect(line).toContain(filePath);
    for (const filePath of DOES_NOT_COUNT) expect(r.stderr + r.stdout).not.toContain(filePath);
    // stdout stays the facts output itself (meting-stuurt/AC-4 measures it as feitenBytes).
    expect(r.stdout).not.toContain('untracked');
  });

  test('ratchet: ignored files left out, paths with a space included; shortened after ten paths', async () => {
    dir = makeRepo(false);
    write(dir, '.gitignore', 'genegeerd/\n');
    write(dir, 'genegeerd/x.test.ts', 'x\n');
    write(dir, 'test/scripts/has space.test.ts', 'x\n');
    for (let i = 0; i < 11; i += 1) write(dir, `test/scripts/n${String(i).padStart(2, '0')}.test.ts`, 'x\n');
    process.chdir(dir);
    const run = Object.entries(messages).find(([name]) => name === 'ongetrackt')?.[1];

    const message = (await run?.())?.[0] ?? '';

    expect(message).toContain('12 file(s)');
    expect(message).toContain('test/scripts/has space.test.ts');
    expect(message).not.toContain('genegeerd/');
    expect(message).toContain('… and 2 more');
  });

  test('feiten specs --json: stdout stays JSON, the notice is on stderr', () => {
    dir = makeRepo(true);

    const r = spawnSync('node', [FACTS, 'specs', '--json'], { cwd: dir, encoding: 'utf8' });

    expect(r.status).toBe(0);
    expect(() => {
      JSON.parse(r.stdout);
    }).not.toThrow();
    expect(r.stderr).toContain('untracked');
  });

  test('feiten specs: without untracked counted files no line with untracked', () => {
    dir = makeRepo(false);

    const r = spawnSync('node', [FACTS, 'specs'], { cwd: dir, encoding: 'utf8' });

    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).not.toContain('untracked');
  });
});
