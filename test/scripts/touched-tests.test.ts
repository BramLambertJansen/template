import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { touchedTests } from '../../scripts/kit/touched-tests.mjs';
import { GIT_ENV } from '../support/git-env.ts';

const REPO = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(REPO, 'scripts/kit/touched-tests.mjs');
const STRINGS = 'test/scripts/fixtures/english-conversion/strings/d.json';
const PART = 'test/scripts/english-strings-d.test.ts';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(dir: string, files: Readonly<Record<string, string>>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
}

function git(dir: string, ...args: string[]): void {
  const r = spawnSync('git', args, { cwd: dir, env: { ...process.env, ...GIT_ENV }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
}

function commit(dir: string): void {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'step');
}

/** A repository on a fresh branch whose head is origin/main. */
function repository(files: Readonly<Record<string, string>>, origin = true): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'touched-tests-')));
  dirs.push(dir);
  git(dir, 'init', '-q');
  write(dir, { '.gitignore': 'node_modules\n.cache\nran\n', ...files });
  commit(dir);
  if (origin) git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'switch', '-qc', 'feature');
  return dir;
}

/** Runs the command in `dir` with a runner that only records what Vitest would get. */
function dryRun(dir: string) {
  const lines: string[] = [];
  const args: string[] = [];
  const code = touchedTests(dir, {
    run: (opdracht) => {
      args.push(...opdracht.args);
      return 0;
    },
    print: (line) => lines.push(line),
  });
  return { code, args, output: lines.join('\n') };
}

/** The real Vitest of this repository on a tiny project; its bin with node, `pnpm exec` would touch node_modules. */
function withVitest(dir: string) {
  let output = '';
  const code = touchedTests(dir, {
    run: (opdracht) => {
      const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('VITEST')));
      const bin = path.join(dir, 'node_modules/vitest/vitest.mjs');
      const r = spawnSync(process.execPath, [bin, ...opdracht.args.slice(2)], {
        cwd: dir,
        env: { ...env, VITEST_FS_MODULE_CACHE_PATH: path.join(dir, '.cache/modules') },
        encoding: 'utf8',
      });
      output += `${r.stdout}${r.stderr}`;
      return r.status ?? 1;
    },
    print: (line) => {
      output += `${line}\n`;
    },
  });
  return { code, output };
}

/** A project whose one test imports src/a.ts, leaves a marker and expects 1. */
function project(): string {
  const dir = repository({
    'package.json': '{ "private": true, "type": "module" }\n',
    'vitest.config.mjs': [
      "export default { cacheDir: '.cache', test: { projects: [",
      "  { cacheDir: '.cache', test: { name: 'unit', include: ['test/**/*.test.ts'] } },",
      "  { cacheDir: '.cache', test: { name: 'web', include: ['src/**/*.test.tsx'] } },",
      '] } };',
    ].join('\n'),
    'src/a.ts': 'export const a = 1;\n',
    'test/a.test.ts': [
      "import { writeFileSync } from 'node:fs';",
      "import { expect, test } from 'vitest';",
      "import { a } from '../src/a.ts';",
      "test('the value of a stays one', () => {",
      "  writeFileSync('ran', 'yes');",
      '  expect(a).toBe(1);',
      '});',
    ].join('\n'),
  });
  symlinkSync(path.join(REPO, 'node_modules'), path.join(dir, 'node_modules'));
  return dir;
}

describe('touched-tests', () => {
  test('a unit test that names a changed file by its full path runs', () => {
    const dir = repository({
      'docs/x.md': 'x\n',
      'test/named.test.ts': "const file = 'docs/x.md';\n",
      'src/named.test.tsx': "const file = 'docs/x.md';\n",
      'test/other.test.ts': "const file = 'docs/y.md';\n",
    });
    write(dir, { 'docs/x.md': 'changed\n' });

    const run = dryRun(dir);

    expect(run.output.split('\n')[0]).toBe('touched-tests: 1 changed files, 2 tests name one');
    expect(run.args).toEqual(expect.arrayContaining(['related', 'test/named.test.ts', 'src/named.test.tsx']));
    expect(run.args).not.toContain('test/other.test.ts');
  });

  test('a unit test that imports a changed file runs', () => {
    const dir = project();
    write(dir, { 'src/a.ts': 'export const a = 1; // changed\n' });

    const run = withVitest(dir);

    expect(run.code, run.output).toBe(0);
    expect(existsSync(path.join(dir, 'ran'))).toBe(true);
  }, 60_000);

  test('committed, uncommitted, untracked and deleted files all count as changed', () => {
    const dir = repository({ 'src/committed.ts': 'a\n', 'src/dirty.ts': 'a\n', 'src/deleted.ts': 'a\n' });
    write(dir, { 'src/committed.ts': 'b\n' });
    commit(dir);
    write(dir, { 'src/dirty.ts': 'b\n', 'src/untracked é.ts': 'b\n' });
    rmSync(path.join(dir, 'src/deleted.ts'));

    const run = dryRun(dir);

    expect(run.output).toContain('touched-tests: 4 changed files, 0 tests name one');
    expect(run.args).toEqual(
      expect.arrayContaining(['src/committed.ts', 'src/dirty.ts', 'src/untracked é.ts', 'src/deleted.ts']),
    );
  });

  test('an integration or e2e test that names a changed file is printed as not run here', () => {
    const dir = repository({
      'src/a.ts': 'a\n',
      'test/db.int.test.ts': "const file = 'src/a.ts';\n",
      'e2e/page.spec.ts': "const file = 'src/a.ts';\n",
    });
    write(dir, { 'src/a.ts': 'b\n' });

    const run = dryRun(dir);

    expect(run.output).toContain('not run here: e2e/page.spec.ts');
    expect(run.output).toContain('not run here: test/db.int.test.ts');
    expect(run.args).not.toContain('test/db.int.test.ts');
    expect(run.args).not.toContain('e2e/page.spec.ts');
  });

  test('a red test gives exit code 1 and its name', () => {
    const dir = project();
    write(dir, { 'src/a.ts': 'export const a = 2;\n' });

    const run = withVitest(dir);

    expect(run.output).toContain('the value of a stays one');
    expect(run.code).toBe(1);
  }, 60_000);

  test('a clean fresh branch from main says that nothing changed and exits 0', () => {
    const dir = repository({ 'src/a.ts': 'a\n' }, false);
    write(dir, { 'src/a.ts': 'the last landed PR\n' });
    commit(dir);
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

    const r = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8' });

    expect(r.stdout).toBe('touched-tests: 0 changed files, 0 tests name one\nnothing changed\n');
    expect(r.status).toBe(0);
  });

  test('a fresh branch with only an untracked file counts that file and no file of the last landed PR', () => {
    const dir = repository({ 'src/a.ts': 'a\n' }, false);
    write(dir, { 'src/a.ts': 'the last landed PR\n' });
    commit(dir);
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    write(dir, { 'src/new.ts': 'new\n' });

    const run = dryRun(dir);

    expect(run.output).toContain('touched-tests: 1 changed files, 0 tests name one');
    expect(run.args).toContain('src/new.ts');
    expect(run.args).not.toContain('src/a.ts');
  });

  test('the by-path tests of the pre-push for a changed file run too', () => {
    const dir = repository({
      'src/a.ts': 'a\n',
      [STRINGS]: JSON.stringify({ files: ['src/a.ts'] }),
      [PART]: '// names no path\n',
    });
    write(dir, { 'src/a.ts': 'b\n' });

    const run = dryRun(dir);

    expect(run.args).toContain(PART);
  });

  test('an unreadable fixture of those tests is named, and the exit code is 1', () => {
    const dir = repository({ 'src/a.ts': 'a\n', [STRINGS]: '{', [PART]: '// part\n' });
    write(dir, { 'src/a.ts': 'b\n' });

    const run = dryRun(dir);

    expect(run.output).toContain(`${STRINGS} is unreadable`);
    expect(run.code).toBe(1);
  });

  test('without origin/main it prints the reason and exits 1', () => {
    const dir = repository({ 'src/a.ts': 'a\n' }, false);

    const r = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8' });

    expect(r.stdout).toContain('origin/main is missing');
    expect(r.status).toBe(1);
  });
});
