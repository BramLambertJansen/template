import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { PARTS, part, partFromArgs, gateFast, fastGates } from '../../scripts/kit/gate-fast.mjs';
import { CHECK, runNode, newWorktree } from '../scripts/trial-base-fixture.ts';
import { makeSource } from '../scripts/trial-fixture'; // CHANGED (old-app-route-removed): a source that assembles
import { expectAbsent } from '../support/absence';
import { envWith } from '../support/env-pairs.ts'; // CHANGED (english-conversion-expand/AC-44)
import { expandAliases } from './workflow-text.ts';

// Spec ci-in-delen (ADR 0076): the slow CI jobs in shards, without skipping anything. These tests prove that the shards
// together cover exactly the whole, without overlap, and that the required names remain.
const ROOT = path.join(import.meta.dirname, '../..');
// CHANGED (workflow-shared-steps): the shared steps of ci.yml stand once, so read it with its aliases written out.
const CI = expandAliases(readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8'));

function job(id: string): string {
  const start = CI.search(new RegExp(`^ {2}${id}:\\s*$`, 'm'));
  expect(start, `job ${id} is missing in ci.yml`).toBeGreaterThanOrEqual(0);
  const rest = CI.slice(start).split('\n').slice(1).join('\n');
  const next = rest.search(/^ {2}[\w-]+:\s*$/m);
  return next === -1 ? rest : rest.slice(0, next);
}

function unique(list: readonly string[]): boolean {
  return new Set(list).size === list.length;
}

describe('ci-in-delen/AC-1: the shards cover exactly fastGates()', () => {
  test('ci-in-delen/AC-1 the union is fastGates(), every gate in exactly one shard except test:unit', () => {
    const parts = PARTS.map((name) => part(name));
    const scripts = parts.flatMap((d) => d?.scripts ?? []);

    expect(PARTS).toStrictEqual(['checks', 'test-1', 'test-2']);
    expect([...new Set(scripts)].toSorted()).toStrictEqual([...fastGates()].toSorted());
    expect(scripts.filter((s) => s === 'test:unit')).toHaveLength(2);
    expect(unique(scripts.filter((s) => s !== 'test:unit'))).toBe(true);
    expect(part('test-1')?.args).toStrictEqual({ 'test:unit': ['--shard=1/2'] });
    expect(part('test-2')?.args).toStrictEqual({ 'test:unit': ['--shard=2/2'] });
  });

  test('ci-in-delen/AC-1 a new fast gate falls in shard checks', () => {
    expect(part('checks', ['lint', 'new', 'test:unit'])?.scripts).toStrictEqual(['lint', 'new']);
  });

  test('ci-in-delen/AC-1 check:new-resource uses the same shard definition', () => {
    const source = readFileSync(path.join(ROOT, 'scripts/kit/check-new-resource.mjs'), 'utf8');
    // CHANGED (old-app-route-removed, ADR 0133): the scripts are those of the starter, no longer snelleGates(); the
    // shard names and the choice still come from gate-fast.mjs. What each part runs: old-app-route-removed/AC-6.
    const names = /import \{([^}]*)\} from '\.\/gate-fast\.mjs';/.exec(source)?.[1] ?? '';
    expect(names.split(',').map((name) => name.trim())).toEqual(
      expect.arrayContaining(['PARTS', 'part', 'partFromArgs']),
    );
  });
});

// Vitest's own split (the sequencer of the config), the same one `vitest run --shard` uses.
const VITEST_PARTS = `
import { createVitest } from 'vitest/node';
const uit = {};
for (const shard of ['all', '1/2', '2/2']) {
  const v = await createVitest('test', { project: ['unit', 'web'], watch: false, run: true, ...(shard === 'all' ? {} : { shard }) });
  const specs = await v.globTestSpecifications();
  const lijst = shard === 'all' ? specs : await new v.config.sequence.sequencer(v).shard(specs);
  uit[shard] = lijst.map((s) => s.project.name + ' ' + s.moduleId);
  await v.close();
}
process.stdout.write(JSON.stringify(uit));
`;

describe('ci-in-delen/AC-2: the two halves of test:unit', () => {
  test('ci-in-delen/AC-2 together exactly all test files, without overlap', () => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', VITEST_PARTS], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const out = new Map<string, string[]>(
      Object.entries(z.record(z.string(), z.array(z.string())).parse(JSON.parse(r.stdout))),
    );
    const [all = [], one = [], two = []] = [out.get('all'), out.get('1/2'), out.get('2/2')];

    expect(all.length).toBeGreaterThan(100);
    expect(one.length).toBeGreaterThan(0);
    expect(two.length).toBeGreaterThan(0);
    expect(one.filter((file) => two.includes(file))).toStrictEqual([]);
    expect([...one, ...two].toSorted()).toStrictEqual([...all].toSorted());
  }, 60_000);
});

describe('ci-in-delen/AC-3 and AC-4: local and with an unknown shard', () => {
  test('ci-in-delen/AC-3 without --shard no shard choice; with a shard the closing line names that shard', async () => {
    expect(partFromArgs([])).toBeNull();
    let text = '';
    const code = await gateFast(
      { scripts: ['lint'], name: 'gate:fast (checks)' },
      (script) => Promise.resolve({ script, code: 0, output: '', seconds: 0 }),
      (t) => {
        text += t;
      },
    );
    expect(code).toBe(0);
    expect(text).toContain('✓ gate:fast (checks) green\n');
  });

  test.each([
    ['scripts/kit/gate-fast.mjs', 'gate:fast'],
    ['scripts/kit/check-new-resource.mjs', 'check:new-resource'],
  ])('ci-in-delen/AC-4 %s --shard bogus: exit code ≠ 0 and the message, without a gate', (script, name) => {
    const r = spawnSync(process.execPath, [script, '--shard', 'bogus'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(`✗ ${name}: unknown shard bogus; pick checks, test-1 or test-2`);
    expect(r.stdout).toBe('');
  });

  test('ci-in-delen/AC-4 scripts/kit/gate-fast.mjs --shard bogus: also with little memory exit code ≠ 0, the message and empty stdout', () => {
    const r = spawnSync(process.execPath, ['scripts/kit/gate-fast.mjs', '--shard', 'bogus'], {
      cwd: ROOT,
      encoding: 'utf8',
      env: envWith(process.env, { GATE_WEINIG_GEHEUGEN: '1' }), // CHANGED (english-conversion-expand/AC-44)
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('✗ gate:fast: unknown shard bogus; pick checks, test-1 or test-2');
    expect(r.stdout).toBe('');
  });
});

describe('ci-in-delen/AC-5 to AC-7: ci.yml', () => {
  // CHANGED (docs-lane/AC-7): gate-slow also needs the classifier; its `needs` line is a column of its own.
  test.each([
    ['gate-fast', 'gate:fast', 'gate-fast-part', 'gate-fast-part'],
    ['new-resource', 'check:new-resource', 'new-resource-part', 'new-resource-part'],
    ['gate-slow', 'gate:slow', 'gate-slow-part', '[docs-lane, gate-slow-part]'],
  ])('ci-in-delen/AC-5 summary job %s is named %s, needs %s, if always(), red unless success', (...row) => {
    const [id, name, partJob, needs] = row;
    const block = job(id);
    expect(block).toMatch(new RegExp(`^ {4}name: ${name}$`, 'm'));
    expect(block.split('\n')).toContain(`    needs: ${needs}`);
    expect(block).toMatch(/^ {4}if: always\(\)$/m);
    expect(block).toContain(`RESULT: \${{ needs.${partJob}.result }}`);
    expect(block).toMatch(/if \[ "\$RESULT" != "success" \]; then[\s\S]*exit 1/);
  });

  test.each(['gate-fast-part', 'new-resource-part', 'gate-slow-part'])(
    'ci-in-delen/AC-5 matrix job %s: fail-fast false, no if at job level, no paths filter',
    (id) => {
      const block = job(id);
      expect(block).toMatch(/^ {6}fail-fast: false$/m);
      // CHANGED (docs-lane/AC-7): gate-slow-part has exactly one job-level `if`, the lane of the classifier.
      const laneIf = "    if: needs.docs-lane.outputs.lane == 'full'\n";
      expect(block.includes(laneIf)).toBe(id === 'gate-slow-part');
      expectAbsent(id === 'gate-slow-part' ? block.replace(laneIf, '') : block, /^ {4}if:/m, {
        recognizes: ['    if: always()', "    if: github.event_name == 'push'"],
        allows: ["      - if: matrix.shard == 'checks'", '    needs: gate-fast-part'],
      });
      expectAbsent(CI, /^\s+paths(-ignore)?:/m, {
        recognizes: ['    paths:', '      paths-ignore:'],
        allows: ['          path: .runner-output/'],
      });
    },
  );

  // CHANGED (docs-lane/AC-7): the copy takes its shards from the lane; anything but `docs` still runs all three.
  test.each([
    ['gate-fast-part', /^ {8}shard: \[checks, test-1, test-2\]$/m],
    [
      'new-resource-part',
      /^ {8}shard: \$\{\{ fromJSON\(needs\.docs-lane\.outputs\.lane == 'docs' && '\["checks"\]' \|\| '\["checks","test-1","test-2"\]'\) \}\}$/m,
    ],
  ])('ci-in-delen/AC-6 %s runs exactly the shards checks, test-1 and test-2 with the full history', (id, matrix) => {
    const block = job(id);
    expect(block).toMatch(matrix);
    expect(block).toContain('--shard "$SHARD"');
    expect(block).toMatch(/^ {10}fetch-depth: 0$/m);
    expect(block).toContain('node scripts/kit/cage.mjs --trial');
  });

  test('ci-in-delen/AC-6 build, docs-drift and leespad only in shard checks', () => {
    const block = job('gate-fast-part');
    expect(block).toMatch(/- if: matrix\.shard == 'checks'\n\s+run: pnpm build\n/);
    expect(block).toMatch(/- if: matrix\.shard == 'checks'\n\s+run: pnpm check:docs-drift\n/);
    expect(block).toMatch(/- if: always\(\) && matrix\.shard == 'checks'\n\s+run: pnpm reading-path\n/);
  });
});

// Dummy values only to build the list: e2e/support reads them on load, but --list connects to nothing.
const LIST_ENV = {
  APP_ORIGIN: 'http://localhost:5173',
  AUTH_DATABASE_URL: 'postgres://lijst@127.0.0.1:1/lijst',
  AUTH_SECRET: 'only-for-the-list-0123456789abcdef',
  CLIENT_IP_HEADER: 'x-list-ip',
  MAILPIT_URL: 'http://127.0.0.1:1',
  MIGRATOR_DATABASE_URL: 'postgres://lijst@127.0.0.1:1/lijst',
};

function e2eList(uiPart: string): string[] {
  const cli = path.join(ROOT, 'node_modules/@playwright/test/cli.js');
  const r = spawnSync(process.execPath, [cli, 'test', '--list'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...LIST_ENV, UI_SHARD: uiPart, RUNNER: '' },
  });
  expect(r.status, r.stderr + r.stdout).toBe(0);
  return r.stdout.split('\n').filter((line) => line.includes(' › '));
}

describe('ci-in-delen/AC-7: the two halves of ui:check', () => {
  test('ci-in-delen/AC-7 together exactly the list without a shard, without overlap', () => {
    const [all, one, two] = [e2eList(''), e2eList('1/2'), e2eList('2/2')];

    expect(all.length).toBeGreaterThan(10);
    expect(one.length).toBeGreaterThan(0);
    expect(two.length).toBeGreaterThan(0);
    expect(one.filter((t) => two.includes(t))).toStrictEqual([]);
    expect([...one, ...two].toSorted()).toStrictEqual([...all].toSorted());
  }, 60_000);

  test('ci-in-delen/AC-7 an invalid UI_SHARD fails instead of silently running everything or nothing', () => {
    const cli = path.join(ROOT, 'node_modules/@playwright/test/cli.js');
    const r = spawnSync(process.execPath, [cli, 'test', '--list'], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, ...LIST_ENV, UI_SHARD: '3/2', RUNNER: '' },
    });
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toContain('UI_SHARD must be 1/2 or 2/2');
  });

  test('ci-in-delen/AC-7 compose passes UI_SHARD on to the runner', () => {
    expect(readFileSync(path.join(ROOT, 'compose.yaml'), 'utf8')).toContain('UI_SHARD: ${UI_SHARD:-}');
  });
});

// One shard in the copy of check:new-resource: the driver calls runTrial with the scripts and arguments of a shard.
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runPart(name: string, scripts: Record<string, string>) {
  const worktree = newWorktree(dirs);
  makeSource(worktree, {
    scripts,
    probes: {
      'args.mjs': "console.log('argumenten: ' + process.argv.slice(2).join(' '));\n",
      'rood.mjs': 'process.exit(1);\n',
    },
  });
  const driver = path.join(worktree.base, 'driver.mjs');
  writeFileSync(
    driver,
    [
      `import { runTrial } from ${JSON.stringify(CHECK)};`,
      `import { part } from ${JSON.stringify(path.join(ROOT, 'scripts/kit/gate-fast.mjs'))};`,
      'const [source, name] = process.argv.slice(2);',
      "const d = part(name, ['lint', 'test:unit']);",
      'process.exitCode = await runTrial(source, d.scripts, {',
      '  generate: async () => {},',
      '  name: `check:new-resource (${name})`,',
      "  subject: 'time-entries',",
      '  part: name,',
      '  args: d.args,',
      '});',
      '',
    ].join('\n'),
  );
  return runNode([driver, worktree.source, name], worktree.source, { TMPDIR: worktree.tmp });
}

describe('ci-in-delen/AC-6: a shard in the copy of check:new-resource', () => {
  test('ci-in-delen/AC-6 test-1 passes --shard=1/2 on and names the shard in the closing line', () => {
    const r = runPart('test-1', { lint: 'node probe/rood.mjs', 'test:unit': 'node probe/args.mjs' });
    expect(r.code, r.all).toBe(0);
    expect(r.stdout).toContain('argumenten: --shard=1/2');
    // CHANGED (old-app-route-removed/AC-6): the last line names the starter.
    expect(r.stdout).toContain(
      'check:new-resource (test-1): time-entries passes part test-1 of the fast checks of the starter',
    );
  });

  test('ci-in-delen/AC-6 a gate that is red only in shard checks makes only that shard red', () => {
    const scripts = { lint: 'node probe/rood.mjs', 'test:unit': 'node probe/args.mjs' };
    const checks = runPart('checks', scripts);
    expect(checks.code).not.toBe(0);
    expect(checks.stderr).toContain('✗ check:new-resource (checks): lint fails after');
    expect(runPart('test-2', scripts).code).toBe(0);
  });
});
