import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { SCENARIOS } from '../../scripts/kit/reading-path.mjs';

// app-agentregels/AC-5 (docs/template/specs/app-agentregels.md): `CLAUDE.md` imports `docs/app.md`, `pnpm reading-path`
// counts the file in every scenario with `CLAUDE.md` ("nieuwe-feature" and "lichte-fix", not "review") and measures it
// as kind `app` against 60 lines: a notice, never red.
const root = path.join(import.meta.dirname, '../..');
const LET_OP = 'let op: app: docs/app.md 61 regels, nieuw boven de streefwaarde 60 regels';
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

/** A repo with `base` committed as origin/main and `now` then in the worktree (added, not committed). */
function repo(base: Record<string, string>, now: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'app-agentregels-leespad-'));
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

const lines = (n: number) => 'r\n'.repeat(n);

function field(x: unknown, ...names: string[]): unknown {
  for (const n of names) x = typeof x === 'object' && x !== null ? new Map(Object.entries(x)).get(n) : undefined;
  return x;
}

/** The bytes of files per scenario, from `pnpm reading-path --json` in `dir`. */
function bytes(dir: string): Record<string, unknown> {
  const r = readPath(dir, ['--json']);
  expect(r.status, r.stderr).toBe(0);
  const data: unknown = JSON.parse(r.stdout);
  return Object.fromEntries(
    ['nieuwe-feature', 'lichte-fix', 'review'].map((name) => [name, field(data, 'scenarios', name, 'bytes')]),
  );
}

/** The lines of a Markdown text outside a code block (``` or ~~~). */
function outsideCodeBlock(text: string): string[] {
  let fence = '';
  return text.split('\n').filter((line) => {
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? '';
    if (fence === '') {
      fence = open;
      return open === '';
    }
    if (open.startsWith(fence) && open[0] === fence[0]) fence = '';
    return false;
  });
}

describe('app-agentregels/AC-5 CLAUDE.md imports docs/app.md', () => {
  test('app-agentregels/AC-5: CLAUDE.md has the line @docs/app.md outside a code block, right below @AGENTS.md', () => {
    const outside = outsideCodeBlock(readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'));

    expect(outside).toContain('@docs/app.md');
    expect(outside[outside.indexOf('@AGENTS.md') + 1]).toBe('@docs/app.md');
  });
});

describe('app-agentregels/AC-5 leespad counts docs/app.md along', { timeout: 60_000 }, () => {
  test('app-agentregels/AC-5: SCENARIOS names docs/app.md in every scenario with CLAUDE.md and in no other', () => {
    const withClaude = Object.entries(SCENARIOS).filter(([, paths]) => paths.includes('CLAUDE.md'));
    const withApp = Object.entries(SCENARIOS).filter(([, paths]) => paths.includes('docs/app.md'));

    expect(withClaude.map(([name]) => name)).toStrictEqual(['nieuwe-feature', 'lichte-fix']);
    expect(withApp.map(([name]) => name)).toStrictEqual(['nieuwe-feature', 'lichte-fix']);
  });

  test('app-agentregels/AC-5: the CLI counts the bytes of docs/app.md in nieuwe-feature and lichte-fix and not in review', () => {
    const base = { 'AGENTS.md': 'a'.repeat(100), 'CLAUDE.md': 'c'.repeat(10), 'docs/dod.md': 'd'.repeat(30) };
    // é counts two bytes: 1 + 2 + 1 = 4 characters, 5 bytes per line.
    const app = 'aé\n\n'.repeat(7);

    const without = bytes(repo(base));
    const withIt = bytes(repo({ ...base, 'docs/app.md': app }));

    expect(without).toStrictEqual({ 'nieuwe-feature': 140, 'lichte-fix': 110, review: 30 });
    expect(withIt).toStrictEqual({ 'nieuwe-feature': 140 + 35, 'lichte-fix': 110 + 35, review: 30 });
  });

  test('app-agentregels/AC-5: without docs/app.md it is in ontbreekt of the two scenarios, not of review', () => {
    const r = readPath(repo({ 'AGENTS.md': 'a' }), ['--json']);
    expect(r.status, r.stderr).toBe(0);
    const data: unknown = JSON.parse(r.stdout);

    expect(field(data, 'scenarios', 'nieuwe-feature', 'missing')).toContain('docs/app.md');
    expect(field(data, 'scenarios', 'lichte-fix', 'missing')).toContain('docs/app.md');
    expect(field(data, 'scenarios', 'review', 'missing')).not.toContain('docs/app.md');
  });
});

describe('app-agentregels/AC-5 the kind app: 60 lines, only a notice', { timeout: 60_000 }, () => {
  test.each([
    ['a base of 60 lines', { 'docs/app.md': lines(60) }],
    ['a base of 3 lines (the stub)', { 'docs/app.md': lines(3) }],
    ['a base without the file', {}],
  ])('app-agentregels/AC-5: 61 lines against %s gives the notice and exit 0', (_name, base) => {
    const r = readPath(repo(base, { 'docs/app.md': lines(61) }));

    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.split('\n')).toContain(LET_OP);
  });

  test('app-agentregels/AC-5: 60 lines does not give the notice', () => {
    const r = readPath(repo({ 'docs/app.md': lines(3) }, { 'docs/app.md': lines(60) }));

    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.split('\n').filter((line) => line.startsWith('let op: app'))).toStrictEqual([]);
    // The metric itself is there: the kind exists, with its target value.
    expect(r.stdout.split('\n')).toContain('app: 1, target value 60 regels');
  });

  test('app-agentregels/AC-5: --json gives the kind app with target value 60 lines and the number above it', () => {
    const r = readPath(repo({}, { 'docs/app.md': lines(61) }), ['--json']);
    expect(r.status, r.stderr).toBe(0);
    const data: unknown = JSON.parse(r.stdout);

    expect(field(data, 'measurements', 'app')).toStrictEqual({
      aimValue: 60,
      unit: 'regels',
      count: 1,
      above: 1,
      largest: [{ name: 'docs/app.md', value: 61 }],
    });
    expect(field(data, 'letOp')).toStrictEqual([LET_OP]);
  });

  test('app-agentregels/AC-5: only docs/app.md counts as kind app, no other file with that name', () => {
    const r = readPath(repo({}, { 'docs/operations/app.md': lines(61), 'docs/app.md.bak': lines(61) }), ['--json']);
    expect(r.status, r.stderr).toBe(0);

    expect(field(JSON.parse(r.stdout), 'measurements', 'app', 'count')).toBe(0);
  });
});
