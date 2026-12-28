import { existsSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { jobLines } from '../../scripts/kit/ci-cause.mjs';
import { bewaardPad, draaiNode, nieuweWerkmap, overgebleven, ROOT, type Uitslag, type Werkmap } from './proef-fixture';
import {
  LOG_PROBE,
  maakBron,
  packageJson,
  runCheckCli,
  schrijfDriver,
  starterFastChecks,
  steps,
  type BronOptions,
} from './trial-fixture';

// docs/template/specs/old-app-route-removed.md, PR 1: the trial copy of check:new-resource is the assembled starter.
const PREFIX = 'new-resource-';
const NAAM = 'check:new-resource';
const red = (script: string): string => `✗ ${NAAM}: ${script} fails after new:resource in the starter`;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const PROBES: Record<string, string> = {
  'log.mjs': LOG_PROBE,
  // Succeeds where the file of the template exists, so not in the starter (lesson #334).
  'needs-template.mjs': "import { readFileSync } from 'node:fs';\nreadFileSync('unlisted.txt');\n",
  // Red as soon as the generator has written its file.
  'generated.mjs': "import { existsSync } from 'node:fs';\nif (existsSync('generated.txt')) process.exit(1);\n",
  'typecheck.mjs': [
    "console.log(\"src/shared/entry.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\");",
    'process.exit(2);',
    '',
  ].join('\n'),
};
const SCRIPTS: Record<string, string> = {
  first: 'node probe/log.mjs first',
  second: 'node probe/log.mjs second',
  'needs-template': 'node probe/needs-template.mjs',
  'no-generated': 'node probe/generated.mjs',
  typecheck: 'node probe/typecheck.mjs',
};

interface Run extends Uitslag {
  werkmap: Werkmap;
  log: string;
}

function run(
  scripts: readonly string[],
  { mode = 'ok', flags = [], ...options }: BronOptions & { mode?: string; flags?: string[] } = {},
): Run {
  const werkmap = nieuweWerkmap(dirs);
  maakBron(werkmap, { scripts: SCRIPTS, probes: PROBES, ...options });
  const log = path.join(werkmap.base, 'log.jsonl');
  const result = draaiNode([schrijfDriver(werkmap), werkmap.bron, JSON.stringify(scripts), ...flags], werkmap.bron, {
    TMPDIR: werkmap.tmp,
    LOG: log,
    MODE: mode,
  });
  return { ...result, werkmap, log };
}

const lastLine = (text: string): string | undefined => text.split('\n').findLast((line) => line.trim() !== '');

describe('old-app-route-removed/AC-1: the trial is the assembled starter', () => {
  test('old-app-route-removed/AC-1 the generator and then every script run once, in that order, in one copy, with the closing line', () => {
    const r = run(['second', 'first'], { flags: ['--bewaar'] });
    expect(r.code, r.alles).toBe(0);
    expect(lastLine(r.stdout)).toBe(`${NAAM}: time-entries passes the fast checks of the starter`);
    const done = steps(r.log);
    expect(done.map(({ step }) => step)).toEqual(['generator', 'second', 'first']);
    const copy = realpathSync(bewaardPad(r.stdout));
    expect(done.map(({ cwd }) => realpathSync(cwd))).toEqual([copy, copy, copy]);
    expect(overgebleven(r.werkmap, PREFIX)).toEqual([path.basename(copy)]);
  });

  test('old-app-route-removed/AC-1 the copy has the package.json of starter/ and the card, and nothing the manifest leaves out', () => {
    const r = run(['first'], { flags: ['--bewaar'] });
    expect(r.code, r.alles).toBe(0);
    const copy = bewaardPad(r.stdout);
    expect(JSON.parse(readFileSync(path.join(copy, 'package.json'), 'utf8'))).toMatchObject({ name: 'app' });
    const present = ['.kit/owned.json', 'probe/log.mjs', 'unlisted.txt', 'starter'].filter((file) =>
      existsSync(path.join(copy, file)),
    );
    expect(present).toEqual(['.kit/owned.json', 'probe/log.mjs']);
  });
});

describe('old-app-route-removed/AC-2: a script that needs the template', () => {
  test('old-app-route-removed/AC-2 it succeeds in the source and the check ends with exit 1 and its name', () => {
    const r = run(['needs-template']);
    expect(draaiNode(['probe/needs-template.mjs'], r.werkmap.bron, {}).code, 'green in the source').toBe(0);
    expect(r.code, r.alles).toBe(1);
    expect(lastLine(r.stderr)).toBe(red('needs-template'));
    expect(overgebleven(r.werkmap, PREFIX)).toEqual([]);
  });
});

describe('old-app-route-removed/AC-3: a generator step that turns a script red', () => {
  test('old-app-route-removed/AC-3 without the generated file both scripts run and the check is green', () => {
    const r = run(['no-generated', 'first']);
    expect(r.code, r.alles).toBe(0);
    expect(steps(r.log).map(({ step }) => step)).toEqual(['generator', 'first']);
  });

  test('old-app-route-removed/AC-3 with the generated file the check ends with exit 1 and the later script does not run', () => {
    const r = run(['no-generated', 'first'], { mode: 'write' });
    expect(r.code, r.alles).toBe(1);
    expect(lastLine(r.stderr)).toBe(red('no-generated'));
    expect(steps(r.log).map(({ step }) => step)).toEqual(['generator']);
  });
});

describe('old-app-route-removed/AC-4: a starter that cannot be assembled', () => {
  test('old-app-route-removed/AC-4 a manifest with a missing file: exit 1, the reason, nothing runs and no copy stays', () => {
    const r = run(['first'], { missing: ['gone.txt'], flags: ['--bewaar'] });
    expect(r.code, r.alles).toBe(1);
    expect(r.stderr).toContain(`✗ ${NAAM}: the starter cannot be assembled: manifest file "gone.txt" does not exist`);
    expect(steps(r.log)).toEqual([]);
    expect(overgebleven(r.werkmap, PREFIX)).toEqual([]);
  });
});

describe('old-app-route-removed/AC-5: the scripts of the trial', () => {
  test('old-app-route-removed/AC-5 they are the matrix of job fast of the starter, in both directions, and scripts of the starter', () => {
    const matrix = starterFastChecks();
    expect(matrix).toContain('typecheck');
    const r = runCheckCli(nieuweWerkmap(dirs), []);
    expect(r.code, r.alles).toBe(0);
    expect(r.ran.map(({ step }) => step).toSorted()).toEqual(matrix.toSorted());
    const scripts = Object.keys(packageJson('starter/package.json').scripts);
    expect(matrix.filter((name) => !scripts.includes(name))).toEqual([]);
  });
});

describe('old-app-route-removed/AC-6: the parts of the trial', () => {
  test.each(['checks', 'test-1', 'test-2'])('old-app-route-removed/AC-6 part %s runs its share and says so', (part) => {
    const half = part === 'checks' ? null : `--shard=${part.slice(-1)}/2`;
    const share =
      half === null ? starterFastChecks().filter((script) => script !== 'test:unit') : [`test:unit ${half}`];
    const r = runCheckCli(nieuweWerkmap(dirs), ['--deel', part]);
    expect(r.code, r.alles).toBe(0);
    expect(r.ran.map(({ step, args }) => [step, ...args].join(' ')).toSorted()).toEqual(share.toSorted());
    expect(lastLine(r.stdout)).toBe(
      `${NAAM} (${part}): time-entries passes part ${part} of the fast checks of the starter`,
    );
  });
});

describe('old-app-route-removed/AC-7: the linked node_modules is what an app installs', () => {
  function versions(file: string): Record<string, string> {
    const { dependencies, devDependencies } = packageJson(file);
    return { ...dependencies, ...devDependencies };
  }

  test('old-app-route-removed/AC-7 starter/package.json and package.json hold the same packages and versions, both ways', () => {
    const starter = versions('starter/package.json');
    expect(Object.keys(starter).length).toBeGreaterThan(30);
    // A package of the template alone would resolve in the trial through the link, and be missing in an app.
    expect(starter).toEqual(versions('package.json'));
    // The lockfile of the template goes along unchanged, so the indirect versions are the same too.
    const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, '.kit/starter.json'), 'utf8'));
    expect(z.object({ rootFiles: z.array(z.string()) }).parse(manifest).rootFiles).toContain('pnpm-lock.yaml');
    expect(existsSync(path.join(ROOT, 'starter/pnpm-lock.yaml'))).toBe(false);
  });
});

describe('old-app-route-removed/AC-14: the CI cause of a red typecheck in the trial', () => {
  test('old-app-route-removed/AC-14 ci-cause finds the TypeScript error in the output that the check wrote', () => {
    const r = run(['typecheck']);
    expect(r.code, r.alles).toBe(1);
    const log = `${r.alles}\n##[error]Process completed with exit code 1.\n`;
    expect(jobLines(log, () => ['(no cause recognised)'])).toEqual([
      "src/shared/entry.ts:3:7 TS2322: Type 'string' is not assignable to type 'number'.",
    ]);
  });
});
