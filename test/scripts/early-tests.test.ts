import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { judge, testPaths } from '../../scripts/kit/early-tests.mjs';
import { REAL, REFUSAL, WAITING } from './early-tests-forms.ts';
import {
  CLI,
  ROOT,
  WAIT_FILE,
  cli,
  commitAll,
  marking,
  project,
  ran,
  removeProjects,
  withBase,
  withStubRunner,
  write,
} from './early-tests-project.ts';

// Spec early-tests (docs/template/specs/early-tests.md): which tests the early CI job runs, and which of their failures
// only wait for the implementation.
const LONG = 90_000;
afterAll(removeProjects);

describe('early-tests/AC-1: only test paths count', () => {
  test('early-tests/AC-1 test paths stay in order, product code and test documentation drop out', () => {
    const counts = [
      'test/support/absence.ts',
      'db/tests/roles.sql',
      'src/core/shared/cursor.test.ts',
      'src/web/ui/button.test.tsx',
      'src/core/api/db/testing.ts',
      'src/web/lib/testing.tsx',
      'src/api/customers.test-helper.ts',
      'test/rails/fixtures/case/notes.md',
      'test/scripts/fixtures/a.json',
    ];
    const other = [
      'src/api/server.ts',
      'src/web/lib/latest.ts',
      'src/api/testing-utils.ts',
      'src/api/mytesting.ts',
      'contest/entry.ts',
      'db/migrations/20260101000000_x.sql',
      'docs/framework.md',
      'package.json',
      'e2e/login.spec.ts',
      'test/docs/readme.md',
    ];

    expect(testPaths([...other.slice(0, 5), ...counts, ...other.slice(5)])).toStrictEqual(counts);
  });

  test(
    'early-tests/AC-1 a branch with product code, documentation and a deleted test runs nothing and starts no stack',
    async () => {
      const base = project({ 'src/a.ts': 'export const a = 1;\n' });
      write(base, { 'test/old.test.ts': marking(base, 'old'), 'test/old.int.test.ts': marking(base, 'old-int') });
      const stub = withStubRunner(base);
      withBase(stub.dir);
      write(base, { 'src/a.ts': 'export const a = 2;\n', 'test/readme.md': '# Notes\n' });
      rmSync(path.join(base, 'test/old.test.ts'));
      rmSync(path.join(base, 'test/old.int.test.ts'));
      commitAll(base);

      const [unit, db] = await Promise.all([cli(base, 'unit', stub), cli(base, 'db', stub)]);

      expect([unit.code, db.code], unit.output + db.output).toStrictEqual([0, 0]);
      expect(unit.block).toContain('✓ early-tests: no new or changed unit tests');
      expect(db.block).toContain('✓ early-tests: no new or changed integration tests');
      expect(stub.calls()).toStrictEqual([]);
    },
    LONG,
  );
});

const list = z.union([z.literal('all'), z.array(z.string())]);
const selection = z.object({ unit: list, int: list, pgtap: z.boolean(), unlinked: z.array(z.string()) });
type Selection = z.infer<typeof selection>;

// One process for all calls on the same root: Vitest's own selection, outside this test run.
function select(root: string, calls: readonly (readonly string[])[]): Selection[] {
  const driver = `
    const { selectTests } = await import(${JSON.stringify(pathToFileURL(CLI).href)});
    const out = [];
    for (const paths of ${JSON.stringify(calls)}) out.push(await selectTests(${JSON.stringify(root)}, paths));
    process.stdout.write('\\n' + JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', driver], { cwd: root, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return z.array(selection).parse(JSON.parse(r.stdout.slice(r.stdout.lastIndexOf('\n') + 1)));
}

describe('early-tests/AC-2: from a changed path to tests (this repository)', () => {
  let results: Selection[] = [];
  beforeAll(() => {
    results = select(ROOT, [
      ['test/security/fixtures.ts'],
      ['test/scripts/gate-push.test.ts'],
      ['test/security/self.int.test.ts'],
      ['db/tests/roles.sql'],
      ['db/tests/roles.sql', 'test/security/fixtures.ts', 'test/scripts/gate-push.test.ts'],
    ]);
  }, LONG);

  test('early-tests/AC-2 test/security/fixtures.ts selects the integration suites and unit tests that load it', () => {
    const [fixtures] = results;

    const int = z.array(z.string()).parse(fixtures?.int);
    const unit = z.array(z.string()).parse(fixtures?.unit);

    expect(int).toEqual(expect.arrayContaining(['test/security/routes.int.test.ts', 'test/security/self.int.test.ts']));
    expect(unit).toEqual(
      expect.arrayContaining(['test/security/sample-for.test.ts', 'test/security/mfa-doorgang.test.ts']),
    );
    expect(unit).not.toContain('test/scripts/gate-push.test.ts');
    expect(int).toStrictEqual(int.toSorted());
    expect(unit).toStrictEqual(unit.toSorted());
    expect([fixtures?.pgtap, fixtures?.unlinked]).toStrictEqual([false, []]);
  });

  test('early-tests/AC-2 a changed test file selects exactly that file, a db/tests file selects pgTAP', () => {
    expect(results.slice(1, 4)).toStrictEqual([
      { unit: ['test/scripts/gate-push.test.ts'], int: [], pgtap: false, unlinked: [] },
      { unit: [], int: ['test/security/self.int.test.ts'], pgtap: false, unlinked: [] },
      { unit: [], int: [], pgtap: true, unlinked: [] },
    ]);
  });

  test('early-tests/AC-2 a helper, a test file and a pgTAP file together select the union', () => {
    const [fixtures, , , , all] = results;

    expect(all).toStrictEqual({
      unit: [...z.array(z.string()).parse(fixtures?.unit), 'test/scripts/gate-push.test.ts'].toSorted(),
      int: fixtures?.int,
      pgtap: true,
      unlinked: [],
    });
  });
});

describe('early-tests/AC-2 and AC-3: links through modules, and the fallback', () => {
  const UNLINKED = ['test/data.json', 'test/rails/fixtures/skipped.test.ts', 'test/setup/env.ts', 'test/setup/new.ts'];
  let results: Selection[] = [];
  beforeAll(() => {
    const dir = project({
      'test/support/leaf.ts': 'export const leaf = 1;\n',
      'test/support/middle.ts': "export { leaf } from './leaf.ts';\n",
      'test/a.int.test.ts': "import { leaf } from './support/middle.ts';\nexport const a = leaf;\n",
      'src/b.test.tsx': "import { leaf } from '../test/support/middle.ts';\nexport const b = leaf;\n",
      'test/data.json': '{}\n',
      'test/rails/fixtures/skipped.test.ts': 'export {};\n',
      'test/setup/new.ts': 'export {};\n',
    });
    results = select(dir, [['test/support/leaf.ts'], ...UNLINKED.map((file) => [file])]);
  }, LONG);

  test('early-tests/AC-2 a helper loaded through another module selects the web and integration files', () => {
    expect(results[0]).toStrictEqual({
      unit: ['src/b.test.tsx'],
      int: ['test/a.int.test.ts'],
      pgtap: false,
      unlinked: [],
    });
  });

  test.each(UNLINKED.map((file, index) => [file, index + 1] as const))(
    'early-tests/AC-3 %s cannot be linked: both suites whole',
    (file, index) => {
      expect(results[index]).toMatchObject({ unit: 'all', int: 'all', unlinked: [file] });
    },
  );

  test(
    'early-tests/AC-3 the unit part prints the fallback line and runs the whole suite',
    async () => {
      const dir = project({ 'test/data.json': '{}\n' });
      write(dir, { 'test/other.test.ts': marking(dir, 'other') });
      withBase(dir);
      write(dir, { 'test/data.json': '{ "a": 1 }\n' });
      commitAll(dir);

      const r = await cli(dir, 'unit');

      expect(r.code, r.output).toBe(0);
      expect(r.output).toContain('early-tests: cannot link test/data.json to a test; running the whole suite');
      expect(ran(dir, 'other'), r.output).toBe(true);
    },
    LONG,
  );
});

// A git that fails on the diff of the changed files only; the calls of the comparison base go to the real one.
function brokenGit(dir: string): Record<string, string> {
  const dirs = (process.env['PATH'] ?? '').split(path.delimiter);
  const real = dirs.map((entry) => path.join(entry, 'git')).find((file) => existsSync(file)) ?? '/usr/bin/git';
  write(dir, {
    'bin/git': [
      '#!/usr/bin/env bash',
      'diff=0; quiet=0',
      'for arg; do [[ "$arg" == diff ]] && diff=1; [[ "$arg" == --quiet ]] && quiet=1; done',
      'if ((diff && !quiet)); then echo "fatal: stub diff broke" >&2; exit 128; fi',
      `exec ${real} "$@"`,
      '',
    ].join('\n'),
  });
  chmodSync(path.join(dir, 'bin/git'), 0o755);
  return { PATH: `${path.join(dir, 'bin')}:${process.env['PATH'] ?? ''}` };
}

describe('early-tests/AC-4: cannot tell is red', () => {
  const nothing = 'no new or changed';

  test.each(['unit', 'db'])(
    'early-tests/AC-4 %s without origin/main: red, names the base, never "nothing changed"',
    async (part) => {
      const dir = withBase(project());
      spawnSync('git', ['update-ref', '-d', 'refs/remotes/origin/main'], { cwd: dir });

      const r = await cli(dir, part);

      expect(r.code, r.output).not.toBe(0);
      expect(r.output).toContain('origin/main is missing');
      expect(r.output).not.toContain(nothing);
    },
    LONG,
  );

  test(
    'early-tests/AC-4 a first commit without a parent: red, never "nothing changed"',
    async () => {
      const r = await cli(withBase(project()), 'unit');

      expect(r.code, r.output).not.toBe(0);
      expect(r.output).toContain('no base');
      expect(r.output).not.toContain(nothing);
    },
    LONG,
  );

  test.each(['unit', 'db'])(
    'early-tests/AC-4 %s with a failing git diff: red and names the git error',
    async (part) => {
      const dir = withBase(project());
      write(dir, { 'test/new.test.ts': 'export {};\n' });
      commitAll(dir);

      const r = await cli(dir, part, { env: brokenGit(dir) });

      expect(r.code, r.output).not.toBe(0);
      expect(r.output).toContain('stub diff broke');
      expect(r.output).not.toContain(nothing);
    },
    LONG,
  );

  test(
    'early-tests/AC-4 a failing selection is red and names the cause',
    async () => {
      const dir = withBase(project());
      write(dir, { 'test/x.ts': 'export {};\n', 'vitest.config.ts': "throw new Error('broken config boom');\n" });
      commitAll(dir);

      const r = await cli(dir, 'unit');

      expect(r.code, r.output).not.toBe(0);
      expect(r.output).toContain('broken config boom');
      expect(r.output).not.toContain(nothing);
    },
    LONG,
  );
});

describe('early-tests/AC-5: waiting, missed refusal or real', () => {
  test.each(WAITING)('early-tests/AC-5 waits: %s', (_name, errors) => {
    expect(judge(errors)).toBe('waiting');
  });

  test.each(REFUSAL)('early-tests/AC-5 missed refusal: %s', (_name, errors) => {
    expect(judge(errors)).toBe('refusal');
  });

  test.each(REAL)('early-tests/AC-5 real: %s', (_name, errors) => {
    expect(judge(errors)).toBe('real');
  });
});

describe('early-tests/AC-6: the result of a real run', () => {
  test(
    'early-tests/AC-6 only waiting tests: exit code 0 and the waiting line',
    async () => {
      const dir = project({ 'test/wait.int.test.ts': WAIT_FILE });

      const r = await cli(dir, 'int', { env: { EARLY_TESTS: 'all' } });

      expect(r.code, r.output).toBe(0);
      expect(r.block).toContain('… early-tests: 2 tests wait for the implementation (501 NOT_IMPLEMENTED)');
      expect(r.block).not.toContain('✗');
    },
    LONG,
  );
});

describe('early-tests/AC-7: what runs in the container', () => {
  function marked(): string {
    const dir = project({ 'test/plain.ts': 'export {};\n' });
    write(dir, { 'test/a.int.test.ts': marking(dir, 'a'), 'test/b.int.test.ts': marking(dir, 'b') });
    return dir;
  }

  test.concurrent(
    'early-tests/AC-7 EARLY_TESTS with one file runs only that file',
    async ({ expect }) => {
      const dir = marked();

      const r = await cli(dir, 'int', { env: { EARLY_TESTS: 'test/a.int.test.ts\n' } });

      expect(r.code, r.output).toBe(0);
      expect([ran(dir, 'a'), ran(dir, 'b')]).toStrictEqual([true, false]);
    },
    LONG,
  );

  test.concurrent.each(['test/gone.int.test.ts', 'test/plain.ts'])(
    'early-tests/AC-7 %s is selected but Vitest does not run it: red and named',
    async (file) => {
      const r = await cli(marked(), 'int', { env: { EARLY_TESTS: `test/a.int.test.ts\n${file}` } });

      expect(r.code, r.output).not.toBe(0);
      expect(r.block).toContain(file);
    },
    LONG,
  );

  test.concurrent(
    'early-tests/AC-7 EARLY_TESTS=none: exit code 0 and no test runs',
    async ({ expect }) => {
      const dir = marked();

      const r = await cli(dir, 'int', { env: { EARLY_TESTS: 'none' } });

      expect(r.code, r.output).toBe(0);
      expect([ran(dir, 'a'), ran(dir, 'b')]).toStrictEqual([false, false]);
    },
    LONG,
  );

  test.concurrent.each([
    ['missing', {}],
    ['empty', { EARLY_TESTS: '' }],
  ])(
    'early-tests/AC-7 EARLY_TESTS %s: red, names the variable, no test runs',
    async (_name, env) => {
      const dir = marked();

      const r = await cli(dir, 'int', { env });

      expect(r.code, r.output).not.toBe(0);
      expect([ran(dir, 'a'), ran(dir, 'b')]).toStrictEqual([false, false]);
      expect(r.output).toContain('EARLY_TESTS');
    },
    LONG,
  );

  test('early-tests/AC-7 an unknown part gives exit code 2', async () => {
    const r = await cli(project(), 'bogus');

    expect(r.code, r.output).toBe(2);
  });
});
