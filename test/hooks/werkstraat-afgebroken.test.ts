import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { lastLines } from '../../rails/hooks/lib/werkstraat.mjs';

// Follow-up to lesson #720 (see werkstraat-startfout.test.ts): "kon niet starten" belongs only to a process that did not
// start (ENOENT, EACCES). A timeout (ETIMEDOUT) or an exceeded maxBuffer (ENOBUFS) means that the process did run:
// then `run` reports "afgebroken na <ms> ms: <commando>" or "uitvoer te groot: <commando>" respectively, with the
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
  expect(existsSync(RUN_MODULE), 'rails/hooks/lib/run.mjs bestaat nog niet (export createRun)').toBe(true);
  const module: unknown = await import(pathToFileURL(RUN_MODULE).href);
  const createRun =
    typeof module === 'object' && module !== null && 'createRun' in module ? module.createRun : undefined;
  expect(typeof createRun, 'rails/hooks/lib/run.mjs exporteert createRun niet').toBe('function');
  if (typeof createRun !== 'function') throw new Error('createRun ontbreekt');
  const run: unknown = Reflect.apply(createRun, undefined, [root]);
  if (typeof run !== 'function') throw new Error('createRun geeft geen functie');
  return (command, args, timeout) => {
    const result: unknown = Reflect.apply(run, undefined, [command, args, timeout === undefined ? {} : { timeout }]);
    if (!isRunResult(result)) throw new Error('run geeft geen { code, output }');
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

describe('werkstraat run: een proces dat wel startte maar is afgebroken', () => {
  test('timeout: meldt "afgebroken na <ms> ms: <commando>" en houdt de gedeeltelijke stdout en stderr', async () => {
    const run = await laadRunCommand();
    const script =
      'process.stdout.write("deel-stdout\\n"); process.stderr.write("deel-stderr\\n"); setTimeout(() => {}, 60000);';

    const result = run(process.execPath, ['-e', script], 1500);

    expect(result.code).toBe(1);
    expect(result.output).toContain(`afgebroken na 1500 ms: ${process.execPath}`);
    expect(result.output).toContain('deel-stdout');
    expect(result.output).toContain('deel-stderr');
    expect(result.output).not.toContain('kon niet starten');
  });

  test('timeout: noemt de timeout die is meegegeven, niet een vaste waarde', async () => {
    const run = await laadRunCommand();

    const result = run(process.execPath, ['-e', 'setTimeout(() => {}, 60000);'], 700);

    expect(result.code).toBe(1);
    expect(result.output).toContain('afgebroken na 700 ms');
    expect(result.output).not.toContain('afgebroken na 1500 ms');
  });

  test('maxBuffer (ENOBUFS): meldt "uitvoer te groot: <commando>" en houdt de uitvoer tot de grens', async () => {
    const run = await laadRunCommand();
    // More than the 32 MiB maxBuffer of run; the head is at the front and so survives in the partial output.
    const script = 'process.stdout.write("begin-uitvoer\\n"); process.stdout.write("x".repeat(40 * 1024 * 1024));';

    const result = run(process.execPath, ['-e', script]);

    expect(result.code).toBe(1);
    expect(result.output).toContain(`uitvoer te groot: ${process.execPath}`);
    expect(result.output).toContain('begin-uitvoer');
    expect(result.output).not.toContain('kon niet starten');
    expect(result.output).not.toContain('afgebroken na');
  });

  // The hook cuts the output of a red check down to the last lines (lastLines in lib/werkstraat.mjs). So the error line
  // is at the end: at the front it would drop out of the message with a lot of output (review point on #798).
  test.each([
    {
      naam: 'een timeout',
      script: 'for (let i = 0; i < 200; i += 1) console.log("regel " + i); setTimeout(() => {}, 60_000);',
      timeout: 1500,
      melding: 'afgebroken na 1500 ms',
    },
    {
      naam: 'te veel uitvoer',
      script: 'process.stdout.write(("regel\\n").repeat(8 * 1024 * 1024));',
      timeout: undefined,
      melding: 'uitvoer te groot',
    },
  ])('$naam met veel regels: de foutregel overleeft de inkorting van de hook', async ({ script, timeout, melding }) => {
    const run = await laadRunCommand();

    const result = run(process.execPath, ['-e', script], timeout);

    expect(result.code).toBe(1);
    expect(result.output.split('\n').length).toBeGreaterThan(50);
    expect(lastLines(result.output, 5)).toContain(melding);
  });
});

describe('werkstraat run: een proces dat niet startte houdt "kon niet starten"', () => {
  test('ENOENT: een commando dat niet bestaat meldt "kon niet starten: <commando> (ENOENT)" met code 1', async () => {
    const run = await laadRunCommand();

    const result = run('werkstraat-bestaat-niet-xyz', ['--versie']);

    expect(result.code).toBe(1);
    expect(result.output).toContain('kon niet starten: werkstraat-bestaat-niet-xyz (ENOENT)');
    expect(result.output).not.toContain('afgebroken na');
    expect(result.output).not.toContain('uitvoer te groot');
  });

  test('EACCES: een bestand zonder uitvoerrechten meldt "kon niet starten: <commando> (EACCES)" met code 1', async () => {
    const run = await laadRunCommand();
    const script = path.join(tijdelijkeMap('werkstraat-afgebroken-eacces-'), 'geen-rechten.sh');
    writeFileSync(script, '#!/bin/sh\nexit 0\n');
    chmodSync(script, 0o644);

    const result = run(script, []);

    expect(result.code).toBe(1);
    expect(result.output).toContain(`kon niet starten: ${script} (EACCES)`);
    expect(result.output).not.toContain('afgebroken na');
  });

  test('een gewoon rood proces houdt zijn eigen exitcode en uitvoer, zonder foutmelding van run', async () => {
    const run = await laadRunCommand();

    const result = run(
      process.execPath,
      ['-e', 'process.stdout.write("uit\\n"); process.stderr.write("err\\n"); process.exit(3);'],
      5000,
    );

    expect(result.code).toBe(3);
    expect(result.output).toBe('uit\nerr\n');
  });
});
