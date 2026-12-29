import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, test } from 'vitest';

// meting-kerncijfers/AC-3/AC-4: scripts/kit/reading-path.mjs (`pnpm reading-path [--json] [--ref <git-ref>]`).
// Shape: exports SCENARIOS (Record<naam, string[]>) and a pure leespad(lees, scenarios) with lees(pad) => string | null
// (null = does not exist); returns Record<naam, { bytes: number, ontbreekt: string[] }>. The CLI reads from
// process.cwd(); --json gives { "scenarios": <the same> }. main runs only when the script is started directly (not on
// import).
const root = process.cwd();
const script = path.join(root, 'scripts/kit/reading-path.mjs');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

// CHANGED (spec app-agentregels, R-TEST-02): `CLAUDE.md` imports `docs/app.md`, so it counts in both scenarios.
const NEW = [
  'AGENTS.md',
  'CLAUDE.md',
  'docs/app.md',
  '.claude/agents/architect.md',
  '.claude/skills/spec/SKILL.md',
  'docs/framework.md',
  'docs/golden-path.md',
  'docs/dod.md',
];
const LIGHT = ['AGENTS.md', 'CLAUDE.md', 'docs/app.md', '.claude/agents/developer.md'];
const REVIEW = ['.claude/agents/reviewer.md', 'docs/dod.md', 'docs/framework.md'];

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function field(x: unknown, ...names: string[]): unknown {
  for (const n of names) x = isRecord(x) ? x[n] : undefined;
  return x;
}

async function load(): Promise<Record<string, unknown> | undefined> {
  try {
    const mod: unknown = await import(pathToFileURL(script).href);
    return isRecord(mod) ? mod : undefined;
  } catch {
    return undefined;
  }
}

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'reading-path-'));
  dirs.push(dir);
  git(dir, 'init', '-q');
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
  return dir;
}

function commit(dir: string, notice: string) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', notice);
}

// Each file gets its own length (ASCII, so bytes = characters).
function fullPath(): Record<string, string> {
  const all = new Set([...NEW, ...LIGHT, ...REVIEW]);
  return Object.fromEntries([...all].map((p, i) => [p, 'x'.repeat(10 * (i + 1))]));
}

const sum = (f: Record<string, string>, ps: string[]) => ps.reduce((n, p) => n + (f[p]?.length ?? 0), 0);

function cli(cwd: string, args: string[]) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 5000 });
}

test('meting-kerncijfers/AC-3: SCENARIOS holds the three fixed reading paths', async () => {
  const mod = await load();
  const sc = mod?.['SCENARIOS'];
  expect(field(sc, 'nieuwe-feature')).toEqual(NEW);
  expect(field(sc, 'lichte-fix')).toEqual(LIGHT);
  expect(field(sc, 'review')).toEqual(REVIEW);
});

test('meting-kerncijfers/AC-3: leespad(lees, scenarios) sums bytes and reports missing files', async () => {
  const mod = await load();
  const fn = mod?.['readPath'];
  expect(typeof fn).toBe('function');
  if (typeof fn !== 'function') return;
  const content: Record<string, string> = { a: 'abc', b: 'é' }; // é = 2 bytes
  const read = (p: string) => content[p] ?? null;
  const out: unknown = Reflect.apply(fn, undefined, [read, { s1: ['a', 'b'], s2: ['a', 'no'], s3: [] }]);
  expect(field(out, 's1', 'bytes')).toBe(5);
  expect(field(out, 's1', 'missing')).toEqual([]);
  expect(field(out, 's2', 'bytes')).toBe(3);
  expect(field(out, 's2', 'missing')).toEqual(['no']);
  expect(field(out, 's3', 'bytes')).toBe(0);
});

test('meting-kerncijfers/AC-3: CLI --json from the worktree sums per scenario', () => {
  const f = fullPath();
  const r = cli(repo(f), ['--json']);

  expect(r.status).toBe(0);
  const data: unknown = JSON.parse(r.stdout);
  expect(field(data, 'scenarios', 'nieuwe-feature', 'bytes')).toBe(sum(f, NEW));
  expect(field(data, 'scenarios', 'lichte-fix', 'bytes')).toBe(sum(f, LIGHT));
  expect(field(data, 'scenarios', 'review', 'bytes')).toBe(sum(f, REVIEW));
  expect(field(data, 'scenarios', 'review', 'missing')).toEqual([]);
});

test('meting-kerncijfers/AC-3: text output names each scenario with its bytes', () => {
  const f = fullPath();
  const r = cli(repo(f), []);
  expect(r.status).toBe(0);
  for (const name of ['nieuwe-feature', 'lichte-fix', 'review']) expect(r.stdout).toContain(name);
  expect(r.stdout).toContain(String(sum(f, REVIEW)));
});

test('meting-kerncijfers/AC-3: a missing file counts 0 and is in ontbreekt (no crash)', () => {
  const f = fullPath();
  const dir = repo(f);
  rmSync(path.join(dir, 'docs/golden-path.md'));

  const r = cli(dir, ['--json']);

  expect(r.status).toBe(0);
  const data: unknown = JSON.parse(r.stdout);
  expect(field(data, 'scenarios', 'nieuwe-feature', 'bytes')).toBe(
    sum(
      f,
      NEW.filter((p) => p !== 'docs/golden-path.md'),
    ),
  );
  expect(field(data, 'scenarios', 'nieuwe-feature', 'missing')).toEqual(['docs/golden-path.md']);
});

test('meting-kerncijfers/AC-3: --ref reads through git show, not from the worktree', () => {
  const f = fullPath();
  const dir = repo(f);
  commit(dir, 'base');
  writeFileSync(path.join(dir, 'AGENTS.md'), 'y'.repeat(9999)); // worktree differs from HEAD
  rmSync(path.join(dir, 'docs/dod.md')); // and a file is missing only in the worktree

  const r = cli(dir, ['--json', '--ref', 'HEAD']);

  expect(r.status).toBe(0);
  const data: unknown = JSON.parse(r.stdout);
  expect(field(data, 'scenarios', 'lichte-fix', 'bytes')).toBe(sum(f, LIGHT));
  expect(field(data, 'scenarios', 'review', 'bytes')).toBe(sum(f, REVIEW));
  expect(field(data, 'scenarios', 'review', 'missing')).toEqual([]);
});

test('meting-kerncijfers/AC-3: a file that does not exist at the ref counts 0 and is in ontbreekt', () => {
  const f = fullPath();
  const dir = repo(f);
  commit(dir, 'base');
  rmSync(path.join(dir, 'docs/dod.md'));
  commit(dir, 'gone');

  const old = cli(dir, ['--json', '--ref', 'HEAD~1']);
  expect(old.status).toBe(0);
  expect(field(JSON.parse(old.stdout), 'scenarios', 'review', 'missing')).toEqual([]);

  const now = cli(dir, ['--json', '--ref', 'HEAD']);
  expect(now.status).toBe(0);
  const data: unknown = JSON.parse(now.stdout);
  expect(field(data, 'scenarios', 'review', 'missing')).toEqual(['docs/dod.md']);
  expect(field(data, 'scenarios', 'review', 'bytes')).toBe(sum(f, ['.claude/agents/reviewer.md', 'docs/framework.md']));
});

test.each([
  [['--ref', 'does-not-exist-xyz']],
  [['--ref', '--upload-pack=touch pwn']],
  [['--ref', '-x']],
  [['--ref=-x']],
])('meting-kerncijfers/AC-3: an invalid ref or one starting with - %j gives an error message and exit 1', (args) => {
  const dir = repo(fullPath());
  commit(dir, 'base');
  expect(cli(dir, ['--ref', 'HEAD']).status).toBe(0); // the script exists and a valid ref works

  const r = cli(dir, args);

  expect(r.status).toBe(1);
  expect(r.stderr.length).toBeGreaterThan(0);
  expect(r.stdout).not.toContain('"scenarios"');
  expect(() => readFileSync(path.join(dir, 'pwn'))).toThrow();
});

test('meting-kerncijfers/AC-4: package.json has the script leespad', () => {
  const pkg: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  expect(field(pkg, 'scripts', 'leespad')).toBe('node scripts/kit/reading-path.mjs');
});
