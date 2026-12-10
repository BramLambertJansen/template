import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { lastLines } from '../../rails/hooks/lib/werkstraat.mjs';

// Follow-up to lesson #720 (see werkstraat-startfout.test.ts): "could not start" belongs only to a process that did not
// start (ENOENT, EACCES). A timeout (ETIMEDOUT) or an exceeded maxBuffer (ENOBUFS) means that the process did run:
// then `run` reports "aborted after <ms> ms: <commando>" or "output too large: <commando>" respectively, with the
// partial output there was. The code stays 1 (red) in all three cases.
//
// Contract for the developer: the `run` from makeDeps (rails/hooks/werkstraat.mjs) moves to
// rails/hooks/lib/run.mjs as `createRun(root)`, which returns `(command, args, options)` (at most three parameters,
// R-CODE-02), with options `{ timeout?, env? }` and as result `{ code, output }`; werkstraat.mjs uses it (the entry script cannot be imported: it reads stdin and
// calls process.exit). Via the entry script a timeout cannot be seen: the output of the 5000 ms calls
// (git fetch, gh, claude --version) never reaches a hook message.
const RUN_MODULE = path.join(process.cwd(), 'rails/hooks/lib/run.mjs');

interface RunResult {
  code: number;
  output: string;
}

function isRunResult(value: unknown): value is RunResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    typeof value.code === 'number' &&
    'output' in value &&
    typeof value.output === 'string'
  );
}

/** Loads `createRun` and makes the `run` for `root`; if it is missing, the test fails on an assertion with the reason. */
async function laadRunCommand(): Promise<(command: string, args: readonly string[], timeout?: number) => RunResult> {
  expect(existsSync(RUN_MODULE), 'rails/hooks/lib/run.mjs does not exist yet (export createRun)').toBe(true);
  const module: unknown = await import(pathToFileURL(RUN_MODULE).href);
  const createRun =
    typeof module === 'object' && module !== null && 'createRun' in module ? module.createRun : undefined;
  expect(typeof createRun, 'rails/hooks/lib/run.mjs does not export createRun').toBe('function');
  if (typeof createRun !== 'function') throw new Error('createRun is missing');
  const run: unknown = Reflect.apply(createRun, undefined, [root]);
  if (typeof run !== 'function') throw new Error('createRun does not return a function');
  return (command, args, timeout) => {
    const result: unknown = Reflect.apply(run, undefined, [command, args, timeout === undefined ? {} : { timeout }]);
    if (!isRunResult(result)) throw new Error('run does not return { code, output }');
    return result;
  };
}

const tmpDirs: string[] = [];
const root = tijdelijkeMap('werkstraat-afgebroken-root-');

function tijdelijkeMap(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
});

describe('werkstraat run: a process that did start but was aborted', () => {
  test('timeout: reports "aborted after <ms> ms: <commando>" and keeps the partial stdout and stderr', async () => {
    const run = await laadRunCommand();
    const script =
      'process.stdout.write("partial-stdout\\n"); process.stderr.write("partial-stderr\\n"); setTimeout(() => {}, 60000);';

    const result = run(process.execPath, ['-e', script], 1500);

    expect(result.code).toBe(1);
    expect(result.output).toContain(`aborted after 1500 ms: ${process.execPath}`);
    expect(result.output).toContain('partial-stdout');
    expect(result.output).toContain('partial-stderr');
    expect(result.output).not.toContain('could not start');
  });

  test('timeout: names the timeout that was passed, not a fixed value', async () => {
    const run = await laadRunCommand();

    const result = run(process.execPath, ['-e', 'setTimeout(() => {}, 60000);'], 700);

    expect(result.code).toBe(1);
    expect(result.output).toContain('aborted after 700 ms');
    expect(result.output).not.toContain('aborted after 1500 ms');
  });

  test('maxBuffer (ENOBUFS): reports "output too large: <commando>" and keeps the output up to the limit', async () => {
    const run = await laadRunCommand();
    // More than the 32 MiB maxBuffer of run; the head is at the front and so survives in the partial output.
    const script = 'process.stdout.write("begin-output\\n"); process.stdout.write("x".repeat(40 * 1024 * 1024));';

    const result = run(process.execPath, ['-e', script]);

    expect(result.code).toBe(1);
    expect(result.output).toContain(`output too large: ${process.execPath}`);
    expect(result.output).toContain('begin-output');
    expect(result.output).not.toContain('could not start');
    expect(result.output).not.toContain('aborted after');
  });

  // The hook cuts the output of a red check down to the last lines (lastLines in lib/werkstraat.mjs). So the error line
  // is at the end: at the front it would drop out of the message with a lot of output (review point on #798).
  test.each([
    {
      naam: 'a timeout',
      script: 'for (let i = 0; i < 200; i += 1) console.log("line " + i); setTimeout(() => {}, 60_000);',
      timeout: 1500,
      melding: 'aborted after 1500 ms',
    },
    {
      naam: 'too much output',
      script: 'process.stdout.write(("line\\n").repeat(8 * 1024 * 1024));',
      timeout: undefined,
      melding: 'output too large',
    },
  ])(
    '$naam with many lines: the error line survives the truncation by the hook',
    async ({ script, timeout, melding }) => {
      const run = await laadRunCommand();

      const result = run(process.execPath, ['-e', script], timeout);

      expect(result.code).toBe(1);
      expect(result.output.split('\n').length).toBeGreaterThan(50);
      expect(lastLines(result.output, 5)).toContain(melding);
    },
  );
});

describe('werkstraat run: a process that did not start keeps "could not start"', () => {
  test('ENOENT: a command that does not exist reports "could not start: <commando> (ENOENT)" with code 1', async () => {
    const run = await laadRunCommand();

    const result = run('werkstraat-does-not-exist-xyz', ['--version']);

    expect(result.code).toBe(1);
    expect(result.output).toContain('could not start: werkstraat-does-not-exist-xyz (ENOENT)');
    expect(result.output).not.toContain('aborted after');
    expect(result.output).not.toContain('output too large');
  });

  test('EACCES: a file without execute permission reports "could not start: <commando> (EACCES)" with code 1', async () => {
    const run = await laadRunCommand();
    const script = path.join(tijdelijkeMap('werkstraat-afgebroken-eacces-'), 'no-permission.sh');
    writeFileSync(script, '#!/bin/sh\nexit 0\n');
    chmodSync(script, 0o644);

    const result = run(script, []);

    expect(result.code).toBe(1);
    expect(result.output).toContain(`could not start: ${script} (EACCES)`);
    expect(result.output).not.toContain('aborted after');
  });

  test('a plain red process keeps its own exit code and output, without an error message from run', async () => {
    const run = await laadRunCommand();

    const result = run(
      process.execPath,
      ['-e', 'process.stdout.write("out\\n"); process.stderr.write("err\\n"); process.exit(3);'],
      5000,
    );

    expect(result.code).toBe(3);
    expect(result.output).toBe('out\nerr\n');
  });
});
