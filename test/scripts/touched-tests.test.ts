import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { touchedTests } from '../../scripts/kit/touched-tests.mjs';
import { GIT_ENV } from '../support/git-env.ts';

const REPO = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(REPO, 'scripts/kit/touched-tests.mjs');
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
async function dryRun(dir: string) {
  const lines: string[] = [];
  const args: string[] = [];
  const code = await touchedTests(dir, {
    run: (opdracht) => {
      lines.push('<run>');
      args.push(...opdracht.args);
      return 0;
    },
    print: (line) => lines.push(line),
  });
  return { code, args, output: lines.join('\n') };
}

/** The real Vitest of this repository on a tiny project; its bin with node, `pnpm exec` would touch node_modules. */
async function withVitest(dir: string) {
  let output = '';
  const code = await touchedTests(dir, {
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

/** A project whose one test imports ./a.ts (never its full path), leaves a marker and expects 1. */
function project(): string {
  const dir = repository({
    'package.json': '{ "private": true, "type": "module" }\n',
    'vitest.config.mjs': [
      "export default { cacheDir: '.cache', test: { projects: [",
      "  { cacheDir: '.cache', test: { name: 'unit', include: ['test/**/*.test.ts'] } },",
      "  { cacheDir: '.cache', test: { name: 'web', include: ['src/**/*.test.tsx'] } },",
      '] } };',
    ].join('\n'),
    'test/lib/a.ts': 'export const a = 1;\n',
    'test/lib/a.test.ts': [
      "import { writeFileSync } from 'node:fs';",
      "import { expect, test } from 'vitest';",
      "import { a } from './a.ts';",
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
  test('a unit test that names a changed file by its full path runs', async () => {
    const dir = repository({
      'docs/x.md': 'x\n',
      'test/named.test.ts': "const file = 'docs/x.md';\n",
      'src/named.test.tsx': "const file = 'docs/x.md';\n",
      'test/other.test.ts': "const file = 'docs/y.md';\n",
    });
    write(dir, { 'docs/x.md': 'changed\n' });

    const run = await dryRun(dir);

    expect(run.output.split('\n')[0]).toBe('touched-tests: 1 changed files, 2 tests name one');
    expect(run.args).toEqual(expect.arrayContaining(['related', 'test/named.test.ts', 'src/named.test.tsx']));
    expect(run.args).not.toContain('test/other.test.ts');
  });

  test('a unit test that imports a changed file runs', async () => {
    const dir = project();
    write(dir, { 'test/lib/a.ts': 'export const a = 1; // changed\n' });

    const run = await withVitest(dir);

    expect(run.code, run.output).toBe(0);
    expect(existsSync(path.join(dir, 'ran'))).toBe(true);
  }, 60_000);

  test('committed, uncommitted, untracked and deleted files all count as changed', async () => {
    const dir = repository({ 'src/committed.ts': 'a\n', 'src/dirty.ts': 'a\n', 'src/deleted.ts': 'a\n' });
    write(dir, { 'src/committed.ts': 'b\n' });
    commit(dir);
    write(dir, { 'src/dirty.ts': 'b\n', 'src/untracked é.ts': 'b\n' });
    rmSync(path.join(dir, 'src/deleted.ts'));

    const run = await dryRun(dir);

    expect(run.output).toContain('touched-tests: 4 changed files, 0 tests name one');
    expect(run.args).toEqual(
      expect.arrayContaining(['src/committed.ts', 'src/dirty.ts', 'src/untracked é.ts', 'src/deleted.ts']),
    );
  });

  test('an integration or e2e test that names a changed file is printed as not run here', async () => {
    const dir = repository({
      'src/a.ts': 'a\n',
      'test/db.int.test.ts': "const file = 'src/a.ts';\n",
      'e2e/page.spec.ts': "const file = 'src/a.ts';\n",
    });
    write(dir, { 'src/a.ts': 'b\n' });

    const run = await dryRun(dir);

    expect(run.output).toContain('not run here: e2e/page.spec.ts');
    expect(run.output).toContain('not run here: test/db.int.test.ts');
    expect(run.args).not.toContain('test/db.int.test.ts');
    expect(run.args).not.toContain('e2e/page.spec.ts');
  });

  test('a red test gives exit code 1 and its name', async () => {
    const dir = project();
    write(dir, { 'test/lib/a.ts': 'export const a = 2;\n' });

    const run = await withVitest(dir);

    expect(run.output).toContain('the value of a stays one');
    expect(run.code).toBe(1);

    // A deleted file: only the import reaches the test, which then goes red.
    rmSync(path.join(dir, 'test/lib/a.ts'));
    const gone = await withVitest(dir);

    expect(gone.output).toContain('0 tests name one');
    expect(gone.output).toContain('test/lib/a.test.ts');
    expect(gone.code).toBe(1);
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

  test('a fresh branch with only an untracked file counts that file and no file of the last landed PR', async () => {
    const dir = repository({ 'src/a.ts': 'a\n' }, false);
    write(dir, { 'src/a.ts': 'the last landed PR\n' });
    commit(dir);
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    write(dir, { 'src/new.ts': 'new\n' });

    const run = await dryRun(dir);

    expect(run.output).toContain('touched-tests: 1 changed files, 0 tests name one');
    expect(run.args).toContain('src/new.ts');
    expect(run.args).not.toContain('src/a.ts');
  });

  // CHANGED (english-part-tests-retired, ADR 0132, R-TEST-02): a strings fixture chooses no part test any more; the
  // by-path test of an added file still runs.
  test('the by-path tests of the pre-push for a changed file run too', async () => {
    const dir = repository({
      'src/a.ts': 'a\n',
      'test/scripts/starter-classes.test.ts': '// names no path\n',
    });
    write(dir, { 'src/a.ts': 'b\n', 'src/new.ts': 'new\n' });

    const run = await dryRun(dir);

    expect(run.args).toContain('test/scripts/starter-classes.test.ts');
  });

  // REMOVED with owner approval (ADR 0132, 27 December 2026): "an unreadable fixture of those tests is named, and the exit
  // code is 1"; no by-path rule reads a fixture any more.

  test('a changed file that would make Vitest run the whole suite is not passed on, and the output says that the pre-push and CI run it', async () => {
    const triggers = {
      'package.json': '{ "private": true, "type": "module" }\n',
      'vite.config.ts': 'export default {};\n',
      'vitest.config.mjs': [
        "import { name } from './config/name.mjs';",
        "export default { test: { globalSetup: ['./setup/global.ts'], projects: [",
        "  { test: { name, setupFiles: ['./setup/each.ts'] } },",
        '] } };',
      ].join('\n'),
      'config/name.mjs': "export const name = 'unit';\n",
      'setup/global.ts': 'export default () => {};\n',
      'setup/each.ts': "import './deeper.ts';\n",
      'setup/deeper.ts': 'export {};\n',
    };
    const dir = repository({ ...triggers, 'src/a.ts': 'a\n', 'test/named.test.ts': "const file = 'package.json';\n" });
    write(dir, { 'src/a.ts': 'b\n' });
    for (const [file, text] of Object.entries(triggers)) write(dir, { [file]: `${text}\n` });

    const run = await dryRun(dir);

    expect(run.args).toEqual(expect.arrayContaining(['src/a.ts', 'test/named.test.ts']));
    for (const file of Object.keys(triggers)) expect(run.args).not.toContain(file);
    const line = run.output.split('\n').find((text) => text.includes('pre-push and CI'));
    for (const file of Object.keys(triggers)) expect(line).toContain(file);
  });

  test('the names of the chosen tests that name a changed file are printed before the run', async () => {
    const dir = repository({ 'src/a.ts': 'a\n', 'test/named.test.ts': "const file = 'src/a.ts';\n" });
    write(dir, { 'src/a.ts': 'b\n' });

    const run = await dryRun(dir);

    const lines = run.output.split('\n');
    expect(lines).toContain('names a changed file: test/named.test.ts');
    expect(lines.indexOf('names a changed file: test/named.test.ts')).toBeLessThan(lines.indexOf('<run>'));
  });

  test('a changed integration or e2e test is itself printed as not run here', async () => {
    const dir = repository({ 'test/db.int.test.ts': '// a\n' });
    write(dir, { 'test/db.int.test.ts': '// b\n', 'e2e/new.spec.ts': '// new\n' });

    const run = await dryRun(dir);

    expect(run.output).toContain('not run here: test/db.int.test.ts');
    expect(run.output).toContain('not run here: e2e/new.spec.ts');
  });

  test('without origin/main it prints the reason and exits 1', () => {
    const dir = repository({ 'src/a.ts': 'a\n' }, false);

    const r = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8' });

    expect(r.stdout).toContain('origin/main is missing');
    expect(r.status).toBe(1);
  });
});

describe('folder listings', () => {
  const listing = 'test/list.test.ts';
  const file = 'docs/sub/page.md';

  async function change(source: string, changed = file) {
    const dir = repository({ [listing]: source, [changed]: 'before' });
    write(dir, { [changed]: 'after' });
    return dryRun(dir);
  }

  test('a unit test that lists a folder runs when a file in that folder changes', async () => {
    const run = await change("fs.readdirSync('docs/sub')");
    expect(run.args).toContain(listing);
  });

  test('a test that lists a folder with git ls-files or a glob runs when a file under it changes', async () => {
    for (const source of [
      "execFileSync('git', ['ls-files', '--', 'docs/**.md'])",
      `execSync("git ls-files -- 'docs/**.md'")`,
      "globSync('docs/**/*.md')",
      "await glob('docs/*')",
    ])
      expect((await change(source)).args, source).toContain(listing);
  });

  test('a folder that comes from a constant at the top of the test file counts too', async () => {
    const source =
      "const ROOT = path.resolve(import.meta.dirname, '..'); const folder = path.join(ROOT, 'docs'); await readdir(folder)";
    expect((await change(source)).args).toContain(listing);
  });

  test('an added and a deleted file in a listed folder count as changed', async () => {
    const dir = repository({ [listing]: "readdirSync('docs')", [file]: 'old' });
    rmSync(path.join(dir, file));
    expect((await dryRun(dir)).args).toContain(listing);
    write(dir, { [file]: 'old', 'docs/new.md': 'new' });
    expect((await dryRun(dir)).args).toContain(listing);
  });

  test('a folder whose name only starts the same does not choose the test', async () => {
    expect((await change("globSync('docs/**')", 'docs-old/x.md')).args).not.toContain(listing);
  });

  test('a listing of a folder without a changed file does not choose the test', async () => {
    expect((await change("readdirSync('src'); // glob('docs/*')")).args).not.toContain(listing);
  });

  test('an integration or e2e test that lists a folder with a changed file is printed as not run here', async () => {
    const tests = ['test/db.int.test.ts', 'e2e/app.spec.ts'];
    const dir = repository(Object.fromEntries(tests.map((name) => [name, "readdirSync('docs')"])));
    write(dir, { [file]: 'new' });
    const run = await dryRun(dir);
    for (const name of tests) {
      expect(run.output).toContain(`not run here: ${name}`);
      expect(run.args).not.toContain(name);
    }
  });

  test('the output names each test that was chosen because it lists a folder', async () => {
    const dir = repository({ [listing]: "readdir('docs')", 'test/other.test.ts': "glob('docs/**')" });
    write(dir, { [file]: 'new' });
    const { output } = await dryRun(dir);
    expect(output).toContain(`lists a changed folder: ${listing}`);
    expect(output).toContain('lists a changed folder: test/other.test.ts');
  });
});

describe('--readers', () => {
  function readers(dir: string, ...paths: string[]) {
    return spawnSync(process.execPath, [SCRIPT, '--readers', ...paths], { cwd: dir, encoding: 'utf8' });
  }

  test('--readers lists a test that names the file by its full path, without any change in the repository', () => {
    const dir = repository({
      'docs/x.md': 'x',
      'test/named.test.ts': "const file = 'docs/x.md';",
      'test/rails/fixtures/sample.test.ts': "const file = 'docs/x.md';",
    });

    const run = readers(dir, './docs/x.md');

    expect(run.status).toBe(0);
    expect(run.stdout).toContain('docs/x.md:\n  test/named.test.ts (names the full path)');
    expect(run.stdout).toContain('  test/rails/fixtures/sample.test.ts (names the full path) [not a test]');
  });

  test('--readers lists a test that reads a folder with the file in it, and one that imports the file directly', () => {
    const dir = repository({
      'src/lib/a.ts': 'export const a = 1;',
      'src/lib/b.ts': "export { a } from './a.ts';",
      'test/folder.test.ts': "const folder = path.join(import.meta.dirname, '..', 'src'); readdirSync(folder);",
      'test/import.test.ts': "import { a } from '../src/lib/a';",
      'test/indirect.test.ts': "import { a } from '../src/lib/b.ts';",
    });

    const run = readers(dir, 'src/lib/a.ts');

    expect(run.status).toBe(0);
    expect(run.stdout).toContain('test/folder.test.ts (lists a containing folder)');
    expect(run.stdout).toContain('test/import.test.ts (imports directly)');
    expect(run.stdout).not.toContain('test/indirect.test.ts');
    expect(run.stdout).toContain('Transitive imports are not followed.');
  });

  test('an integration or e2e test is listed and marked as not run here', () => {
    const dir = repository({
      'src/a.ts': 'export {};',
      'test/db.int.test.ts': "import '../src/a.ts';",
      'e2e/page.spec.ts': "globSync('src/**');",
    });

    const run = readers(dir, 'src/a.ts');

    expect(run.status).toBe(0);
    expect(run.stdout).toContain('test/db.int.test.ts (names the full path, imports directly) [not run here]');
    expect(run.stdout).toContain('e2e/page.spec.ts (lists a containing folder) [not run here]');
  });

  test('each test is listed once per file, with every reason', () => {
    const dir = repository({
      'src/a.ts': 'export {};',
      'src/b.ts': 'export {};',
      'test/all.test.ts': "import '../src/a.ts'; const file = 'src/a.ts'; readdirSync('src');",
    });

    const run = readers(dir, 'src/a.ts', 'src/b.ts');

    expect(run.status).toBe(0);
    expect(run.stdout.split('\n').slice(1)).toEqual([
      'src/a.ts:',
      '  test/all.test.ts (names the full path, lists a containing folder, imports directly)',
      'src/b.ts:',
      '  test/all.test.ts (lists a containing folder)',
      '',
    ]);
  });

  test('--readers starts no test and gives exit code 0, also when no test reads the file', () => {
    const dir = repository(
      {
        'src/a.ts': 'export {};',
        'src/b.ts': 'export {};',
        'vitest.config.mjs': 'throw new Error("Vitest must not load this config");',
        'test/reader.test.ts': "throw new Error('Tests must not run'); const file = 'src/a.ts';",
      },
      false,
    );

    const run = readers(dir, 'src/a.ts', 'src/b.ts');

    expect(run.status).toBe(0);
    expect(run.stderr).toBe('');
    expect(run.stdout).toContain('test/reader.test.ts');
    expect(run.stdout).toContain('src/b.ts:\n  No readers found by this scan.');
  });

  test('a path that does not exist, and --readers without a path, give an error and exit code 1', () => {
    const dir = repository({ 'docs/x.md': 'x' });

    const missing = readers(dir, 'docs/x.md', 'docs/missing.md');
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('docs/missing.md');
    expect(missing.stderr).toContain('does not exist');

    const empty = readers(dir);
    expect(empty.status).toBe(1);
    expect(empty.stderr).toContain('--readers requires at least one file path');
  });

  test('--readers lists a test that imports the file through a # alias, and one that only refers to it by a relative path or an alias', () => {
    const dir = repository({
      'package.json': '{"imports":{"#shared/*":"./src/shared/*"}}',
      'src/shared/a.ts': 'export const a = 1;',
      'src/shared/b.tsx': 'export const b = 1;',
      'src/shared/no-test.ts': "export { a } from './a.ts';",
      'src/web/alias.test.ts': "import { a } from '#shared/a.ts';",
      'src/web/mock.test.ts': "vi.mock('#shared/a.ts', () => ({}));",
      'src/web/other.test.ts':
        "import { b } from '#shared/b.tsx'; import gone from '#shared/gone.ts'; vi.mock('#else/a.ts');",
      'src/shared/url.test.ts': "readFileSync(new URL('./a.ts', import.meta.url));",
    });

    const run = readers(dir, 'src/shared/a.ts', 'src/shared/b.tsx');

    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.stdout.split('\n').slice(1)).toEqual([
      'src/shared/a.ts:',
      '  src/shared/url.test.ts (refers to it)',
      '  src/web/alias.test.ts (imports directly)',
      '  src/web/mock.test.ts (refers to it)',
      'src/shared/b.tsx:',
      '  src/web/other.test.ts (imports directly)',
      '',
    ]);
  });

  test('--readers also lists a helper, a fixture, source code and a pgTAP test that name the full path, each with its mark', () => {
    const dir = repository({
      'docs/x.md': 'x',
      'docs/y.md': 'docs/x.md',
      'test/security/fixtures.ts': "readFileSync('docs/x.md');",
      'test/scripts/fixtures/recall.json': '{"file":"docs/x.md"}',
      'e2e/support.ts': "const file = 'docs/x.md';",
      'db/tests/x.test.sql': '-- docs/x.md',
      'src/a.ts': '// docs/x.md',
    });

    const run = readers(dir, 'docs/x.md', './docs/x.md');

    expect(run.status).toBe(0);
    expect(run.stdout.split('\n').slice(1)).toEqual([
      'docs/x.md:',
      '  db/tests/x.test.sql (names the full path) [not run here]',
      '  e2e/support.ts (names the full path) [not a test]',
      '  src/a.ts (names the full path) [not a test]',
      '  test/scripts/fixtures/recall.json (names the full path) [not a test]',
      '  test/security/fixtures.ts (names the full path) [not a test]',
      '',
    ]);
  });

  test('--readers says what the scan cannot find, also when it finds a reader', () => {
    const dir = repository({ 'src/a.ts': 'export {};', 'test/a.test.ts': "import '../src/a.ts';" });

    const [first] = readers(dir, 'src/a.ts').stdout.split('\n');

    expect(first).toContain('Transitive imports are not followed.');
    expect(first).toContain(
      'A path or folder that comes from a variable, a parameter, a helper or separate parts is not found.',
    );
  });

  test('--readers lists a test with a folder glob from the root, and does not call a fixture an integration test', () => {
    const dir = repository({
      'src/web/a.tsx': 'export {};',
      'src/glob.test.ts': "import.meta.glob('/src/web/*.tsx');",
      'test/rails/fixtures/x.int.test.ts': "import 'src/web/a.tsx';",
    });

    const run = readers(dir, 'src/web/a.tsx');

    expect(run.stdout.split('\n').slice(1)).toEqual([
      'src/web/a.tsx:',
      '  src/glob.test.ts (lists a containing folder)',
      '  test/rails/fixtures/x.int.test.ts (names the full path) [not a test]',
      '',
    ]);
  });

  test('--readers from a folder inside the repository is an error and not an empty list', () => {
    const dir = repository({ 'docs/x.md': 'x', 'test/a.test.ts': "readFileSync('docs/x.md');" });

    const run = readers(path.join(dir, 'docs'), 'x.md');

    expect(run.status).toBe(1);
    expect(run.stderr).toContain('run --readers from the root of the repository');
    expect(run.stdout).toBe('');
  });

  test('--readers refuses an absolute path, a path outside the repository and a folder', () => {
    const dir = repository({ 'docs/x.md': 'x' });

    for (const refused of [path.join(dir, 'docs/x.md'), '../x.md']) {
      const run = readers(dir, refused);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain(`expected a repository-relative file path: ${refused}`);
      expect(run.stdout).toBe('');
    }
    const folder = readers(dir, 'docs');
    expect(folder.status).toBe(1);
    expect(folder.stderr).toContain('is not a regular file: docs');
  });

  test('without --readers the output for a changed file stays the same', async () => {
    const dir = repository({
      'docs/x.md': 'x',
      'test/named.test.ts': "const file = 'docs/x.md';",
      'test/folder.test.ts': "readdirSync('docs');",
      'e2e/page.spec.ts': "const file = 'docs/x.md';",
    });
    write(dir, { 'docs/x.md': 'changed' });

    const run = await dryRun(dir);

    expect(run.output).toBe(
      [
        'touched-tests: 1 changed files, 2 tests name one',
        'not run here: e2e/page.spec.ts',
        'names a changed file: test/named.test.ts',
        'lists a changed folder: test/folder.test.ts',
        '<run>',
      ].join('\n'),
    );
  });
});
