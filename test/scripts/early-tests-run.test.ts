import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import {
  HEAD,
  WAIT_FILE,
  cli,
  commitAll,
  project,
  removeProjects,
  withBase,
  withStubRunner,
  write,
} from './early-tests-project.ts';

// Spec early-tests: what makes a real run red (AC-6) and what the db part hands to the runner (AC-7). The other cases
// of both are in early-tests.test.ts.
const LONG = 90_000;
afterAll(removeProjects);

const REAL_BLOCK = /✗ early-tests: \d+ real failures/;
const HOOK = "expect(501, 'NOT_IMPLEMENTED').toBe(200)";

// Each case runs next to the waiting file, so that only the case itself can make the run red.
const RED: readonly (readonly [name: string, source: string, named: string])[] = [
  ['a failing hook', `beforeAll(() => { throw new Error('seed broke'); });\ntest('t', () => {});`, 'seed broke'],
  ['a beforeAll that fails on a 501', `beforeAll(() => { ${HOOK}; });\ntest('t', () => {});`, 'case.int.test.ts'],
  ['an afterAll that fails on a 501', `afterAll(() => { ${HOOK}; });\ntest('t', () => {});`, 'case.int.test.ts'],
  ['a file that does not load', "import './missing.ts';\ntest('t', () => {});", 'case.int.test.ts'],
  [
    'an unhandled error',
    "test('t', async () => {\n  setTimeout(() => { throw new Error('stray boom'); });\n  await new Promise((r) => setTimeout(r, 50));\n});",
    'stray boom',
  ],
];

async function intRun(source: string) {
  const dir = project({ 'test/wait.int.test.ts': WAIT_FILE, 'test/case.int.test.ts': `${HEAD}${source}\n` });
  return cli(dir, 'int', { env: { EARLY_TESTS: 'test/case.int.test.ts\ntest/wait.int.test.ts' } });
}

describe('early-tests/AC-6: what makes a run red', () => {
  test.concurrent(
    'early-tests/AC-6 a beforeEach is the first step of its test: a 501 waits, another cause is red',
    async ({ expect }) => {
      const [waits, red] = await Promise.all([
        intRun(`beforeEach(() => { ${HOOK}; });\ntest('t', () => {});`),
        intRun("beforeEach(() => { throw new Error('seed broke'); });\ntest('t', () => {});"),
      ]);

      expect(waits.code, waits.output).toBe(0);
      expect(waits.block).toContain('… early-tests: 3 tests wait');
      expect(red.code, red.output).not.toBe(0);
      expect(red.block).toContain('seed broke');
    },
    LONG,
  );

  test.concurrent(
    'early-tests/AC-6 one real failure: red, with file, test name and first line',
    async ({ expect }) => {
      const r = await intRun("describe('group', () => { test('wrong sum', () => expect(1 + 1).toBe(3)); });");

      expect(r.code, r.output).not.toBe(0);
      expect(r.block).toContain('✗ early-tests: 1 real failures');
      expect(r.block).toMatch(/^ {2}test\/case\.int\.test\.ts > group > wrong sum: expected 2 to be 3/m);
      expect(r.block).toContain('… early-tests: 2 tests wait');
    },
    LONG,
  );

  test.concurrent(
    'early-tests/AC-6 a missed refusal: red, listed apart with the closing line',
    async ({ expect }) => {
      const r = await intRun("test('guard', () => expect(501, 'NOT_IMPLEMENTED').toBe(403));");

      expect(r.code, r.output).not.toBe(0);
      expect(r.block).toContain('✗ early-tests: 1 tests expected a refusal and got 501');
      expect(r.block).toMatch(/^ {2}test\/case\.int\.test\.ts > guard: /m);
      expect(r.block).toContain(
        '  the guard let the request through, or the handler still has to refuse it: check which',
      );
      expect(r.block).not.toContain('real failures');
    },
    LONG,
  );

  test.concurrent.each(RED)(
    'early-tests/AC-6 %s: red and named',
    async (_name, source, named) => {
      const r = await intRun(source);

      expect(r.code, r.output).not.toBe(0);
      expect(r.block).toMatch(REAL_BLOCK);
      expect(r.block).toContain(named);
    },
    LONG,
  );

  test(
    'early-tests/AC-6 a skipped test in unit is red and named; a clean run says in how many files',
    async () => {
      const clean = withBase(project());
      const skipped = withBase(project());
      write(clean, { 'test/ok.test.ts': `${HEAD}test('ok', () => {});\n` });
      write(skipped, { 'test/skip.test.ts': `${HEAD}test.skip('left out', () => {});\n` });
      commitAll(clean);
      commitAll(skipped);

      const [green, red] = await Promise.all([cli(clean, 'unit'), cli(skipped, 'unit')]);

      expect(green.code, green.output).toBe(0);
      expect(green.block).toContain('✓ early-tests: no real failures in 1 test files');
      expect(red.code, red.output).not.toBe(0);
      expect(red.block).toContain('test/skip.test.ts > left out');
    },
    LONG,
  );
});

describe('early-tests/AC-6: no result is red', () => {
  test.concurrent(
    'early-tests/AC-6 a teardown that fails after green tests: red',
    async ({ expect }) => {
      const dir = project({ 'test/ok.int.test.ts': `${HEAD}test('ok', () => {});\n` });
      write(dir, {
        'teardown.ts': "export function teardown() { throw new Error('teardown broke'); }\n",
        'vitest.config.ts':
          "export default { test: { globalSetup: ['./teardown.ts'], projects: [{ test: { name: 'int', include: ['test/*.int.test.ts'] } }] } };\n",
      });

      const r = await cli(dir, 'int', { env: { EARLY_TESTS: 'all' } });

      expect(r.code, r.output).not.toBe(0);
      expect(r.output).toContain('teardown broke');
      expect(r.output).not.toContain('✓ early-tests');
    },
    LONG,
  );

  test.concurrent(
    'early-tests/AC-7 the whole suite without a single test file: red',
    async ({ expect }) => {
      const r = await cli(project(), 'int', { env: { EARLY_TESTS: 'all' } });

      expect(r.code, r.output).not.toBe(0);
      expect(r.output).not.toContain('✓ early-tests');
    },
    LONG,
  );
});

describe('early-tests/AC-7: the db part and the runner', () => {
  test.concurrent.each([
    [
      'is missing',
      (runner: string) => {
        rmSync(runner);
      },
    ],
    [
      'is killed',
      (runner: string) => {
        writeFileSync(runner, '#!/usr/bin/env bash\nkill -9 $$\n');
      },
    ],
  ])(
    'early-tests/AC-7 db ends red when the runner %s',
    async (_name, breakRunner) => {
      const stub = withStubRunner(project());
      withBase(stub.dir);
      write(stub.dir, { 'db/tests/x.sql': 'select 1;\n' });
      commitAll(stub.dir);
      breakRunner(path.join(stub.dir, 'scripts/runner.sh'));

      const r = await cli(stub.dir, 'db', stub);

      expect(r.code, r.output).toBe(1);
    },
    LONG,
  );

  test.concurrent.each([
    ['only pgTAP', 'db/tests/x.sql', 'early|none'],
    ['one integration test', 'test/new.int.test.ts', 'early|test/new.int.test.ts'],
    ['a file no test loads', 'test/data.json', 'early|all'],
  ])(
    'early-tests/AC-7 db with %s changed starts the runner with EARLY_TESTS',
    async (_name, file, call) => {
      const stub = withStubRunner(project());
      withBase(stub.dir);
      write(stub.dir, { [file]: '{}\n' });
      commitAll(stub.dir);

      const r = await cli(stub.dir, 'db', stub);

      expect(r.code, r.output).toBe(0);
      expect(stub.calls()).toStrictEqual([call]);
    },
    LONG,
  );

  test(
    'early-tests/AC-7 db ends red when the runner ends red',
    async () => {
      const stub = withStubRunner(project(), 1);
      withBase(stub.dir);
      write(stub.dir, { 'db/tests/x.sql': 'select 1;\n' });
      commitAll(stub.dir);

      const r = await cli(stub.dir, 'db', stub);

      expect(stub.calls(), r.output).toStrictEqual(['early|none']);
      expect(r.code, r.output).not.toBe(0);
    },
    LONG,
  );
});
