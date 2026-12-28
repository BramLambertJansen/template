import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { DELEN, deel, deelUitArgs, gateFast, snelleGates } from '../../scripts/kit/gate-fast.mjs';
import { CHECK, draaiNode, nieuweWerkmap } from '../scripts/proef-fixture';
import { maakBron } from '../scripts/trial-fixture'; // CHANGED (old-app-route-removed): a source that assembles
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

function uniek(lijst: readonly string[]): boolean {
  return new Set(lijst).size === lijst.length;
}

describe('ci-in-delen/AC-1: the shards cover exactly snelleGates()', () => {
  test('ci-in-delen/AC-1 the union is snelleGates(), every gate in exactly one shard except test:unit', () => {
    const delen = DELEN.map((naam) => deel(naam));
    const scripts = delen.flatMap((d) => d?.scripts ?? []);

    expect(DELEN).toStrictEqual(['checks', 'test-1', 'test-2']);
    expect([...new Set(scripts)].toSorted()).toStrictEqual([...snelleGates()].toSorted());
    expect(scripts.filter((s) => s === 'test:unit')).toHaveLength(2);
    expect(uniek(scripts.filter((s) => s !== 'test:unit'))).toBe(true);
    expect(deel('test-1')?.args).toStrictEqual({ 'test:unit': ['--shard=1/2'] });
    expect(deel('test-2')?.args).toStrictEqual({ 'test:unit': ['--shard=2/2'] });
  });

  test('ci-in-delen/AC-1 a new fast gate falls in shard checks', () => {
    expect(deel('checks', ['lint', 'new', 'test:unit'])?.scripts).toStrictEqual(['lint', 'new']);
  });

  test('ci-in-delen/AC-1 check:new-resource uses the same shard definition', () => {
    const bron = readFileSync(path.join(ROOT, 'scripts/kit/check-new-resource.mjs'), 'utf8');
    // CHANGED (old-app-route-removed, ADR 0133): the scripts are those of the starter, no longer snelleGates(); the
    // shard names and the choice still come from gate-fast.mjs. What each part runs: old-app-route-removed/AC-6.
    const names = /import \{([^}]*)\} from '\.\/gate-fast\.mjs';/.exec(bron)?.[1] ?? '';
    expect(names.split(',').map((name) => name.trim())).toEqual(
      expect.arrayContaining(['DELEN', 'deel', 'deelUitArgs']),
    );
  });
});

// Vitest's own split (the sequencer of the config), the same one `vitest run --shard` uses.
const VITEST_DELEN = `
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
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', VITEST_DELEN], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const uit = new Map<string, string[]>(
      Object.entries(z.record(z.string(), z.array(z.string())).parse(JSON.parse(r.stdout))),
    );
    const [alle = [], een = [], twee = []] = [uit.get('all'), uit.get('1/2'), uit.get('2/2')];

    expect(alle.length).toBeGreaterThan(100);
    expect(een.length).toBeGreaterThan(0);
    expect(twee.length).toBeGreaterThan(0);
    expect(een.filter((bestand) => twee.includes(bestand))).toStrictEqual([]);
    expect([...een, ...twee].toSorted()).toStrictEqual([...alle].toSorted());
  }, 60_000);
});

describe('ci-in-delen/AC-3 and AC-4: local and with an unknown shard', () => {
  test('ci-in-delen/AC-3 without --deel no shard choice; with a shard the closing line names that shard', async () => {
    expect(deelUitArgs([])).toBeNull();
    let tekst = '';
    const code = await gateFast(
      { scripts: ['lint'], naam: 'gate:fast (checks)' },
      (script) => Promise.resolve({ script, code: 0, output: '', seconds: 0 }),
      (t) => {
        tekst += t;
      },
    );
    expect(code).toBe(0);
    expect(tekst).toContain('✓ gate:fast (checks) green\n');
  });

  test.each([
    ['scripts/kit/gate-fast.mjs', 'gate:fast'],
    ['scripts/kit/check-new-resource.mjs', 'check:new-resource'],
  ])('ci-in-delen/AC-4 %s --deel bogus: exit code ≠ 0 and the message, without a gate', (script, naam) => {
    const r = spawnSync(process.execPath, [script, '--deel', 'bogus'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(`✗ ${naam}: unknown shard bogus; pick checks, test-1 or test-2`);
    expect(r.stdout).toBe('');
  });

  test('ci-in-delen/AC-4 scripts/kit/gate-fast.mjs --deel bogus: also with little memory exit code ≠ 0, the message and empty stdout', () => {
    const r = spawnSync(process.execPath, ['scripts/kit/gate-fast.mjs', '--deel', 'bogus'], {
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
  ])('ci-in-delen/AC-5 summary job %s is named %s, needs %s, if always(), red unless success', (...rij) => {
    const [id, naam, deelJob, needs] = rij;
    const blok = job(id);
    expect(blok).toMatch(new RegExp(`^ {4}name: ${naam}$`, 'm'));
    expect(blok.split('\n')).toContain(`    needs: ${needs}`);
    expect(blok).toMatch(/^ {4}if: always\(\)$/m);
    expect(blok).toContain(`RESULT: \${{ needs.${deelJob}.result }}`);
    expect(blok).toMatch(/if \[ "\$RESULT" != "success" \]; then[\s\S]*exit 1/);
  });

  test.each(['gate-fast-part', 'new-resource-part', 'gate-slow-part'])(
    'ci-in-delen/AC-5 matrix job %s: fail-fast false, no if at job level, no paths filter',
    (id) => {
      const blok = job(id);
      expect(blok).toMatch(/^ {6}fail-fast: false$/m);
      // CHANGED (docs-lane/AC-7): gate-slow-part has exactly one job-level `if`, the lane of the classifier.
      const laneIf = "    if: needs.docs-lane.outputs.lane == 'full'\n";
      expect(blok.includes(laneIf)).toBe(id === 'gate-slow-part');
      expectAbsent(id === 'gate-slow-part' ? blok.replace(laneIf, '') : blok, /^ {4}if:/m, {
        recognizes: ['    if: always()', "    if: github.event_name == 'push'"],
        allows: ["      - if: matrix.deel == 'checks'", '    needs: gate-fast-part'],
      });
      expectAbsent(CI, /^\s+paths(-ignore)?:/m, {
        recognizes: ['    paths:', '      paths-ignore:'],
        allows: ['          path: .runner-output/'],
      });
    },
  );

  // CHANGED (docs-lane/AC-7): the copy takes its shards from the lane; anything but `docs` still runs all three.
  test.each([
    ['gate-fast-part', /^ {8}deel: \[checks, test-1, test-2\]$/m],
    [
      'new-resource-part',
      /^ {8}deel: \$\{\{ fromJSON\(needs\.docs-lane\.outputs\.lane == 'docs' && '\["checks"\]' \|\| '\["checks","test-1","test-2"\]'\) \}\}$/m,
    ],
  ])('ci-in-delen/AC-6 %s runs exactly the shards checks, test-1 and test-2 with the full history', (id, matrix) => {
    const blok = job(id);
    expect(blok).toMatch(matrix);
    expect(blok).toContain('--deel "$DEEL"');
    expect(blok).toMatch(/^ {10}fetch-depth: 0$/m);
    expect(blok).toContain('node scripts/kit/kooi.mjs --proef');
  });

  test('ci-in-delen/AC-6 build, docs-drift and leespad only in shard checks', () => {
    const blok = job('gate-fast-part');
    expect(blok).toMatch(/- if: matrix\.deel == 'checks'\n\s+run: pnpm build\n/);
    expect(blok).toMatch(/- if: matrix\.deel == 'checks'\n\s+run: pnpm check:docs-drift\n/);
    expect(blok).toMatch(/- if: always\(\) && matrix\.deel == 'checks'\n\s+run: pnpm leespad\n/);
  });
});

// Dummy values only to build the list: e2e/support reads them on load, but --list connects to nothing.
const LIJST_ENV = {
  APP_ORIGIN: 'http://localhost:5173',
  AUTH_DATABASE_URL: 'postgres://lijst@127.0.0.1:1/lijst',
  AUTH_SECRET: 'only-for-the-list-0123456789abcdef',
  CLIENT_IP_HEADER: 'x-list-ip',
  MAILPIT_URL: 'http://127.0.0.1:1',
  MIGRATOR_DATABASE_URL: 'postgres://lijst@127.0.0.1:1/lijst',
};

function e2eLijst(uiDeel: string): string[] {
  const cli = path.join(ROOT, 'node_modules/@playwright/test/cli.js');
  const r = spawnSync(process.execPath, [cli, 'test', '--list'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...LIJST_ENV, UI_DEEL: uiDeel, RUNNER: '' },
  });
  expect(r.status, r.stderr + r.stdout).toBe(0);
  return r.stdout.split('\n').filter((regel) => regel.includes(' › '));
}

describe('ci-in-delen/AC-7: the two halves of ui:check', () => {
  test('ci-in-delen/AC-7 together exactly the list without a shard, without overlap', () => {
    const [alle, een, twee] = [e2eLijst(''), e2eLijst('1/2'), e2eLijst('2/2')];

    expect(alle.length).toBeGreaterThan(10);
    expect(een.length).toBeGreaterThan(0);
    expect(twee.length).toBeGreaterThan(0);
    expect(een.filter((t) => twee.includes(t))).toStrictEqual([]);
    expect([...een, ...twee].toSorted()).toStrictEqual([...alle].toSorted());
  }, 60_000);

  test('ci-in-delen/AC-7 an invalid UI_DEEL fails instead of silently running everything or nothing', () => {
    const cli = path.join(ROOT, 'node_modules/@playwright/test/cli.js');
    const r = spawnSync(process.execPath, [cli, 'test', '--list'], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, ...LIJST_ENV, UI_DEEL: '3/2', RUNNER: '' },
    });
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toContain('UI_DEEL must be 1/2 or 2/2');
  });

  test('ci-in-delen/AC-7 compose passes UI_DEEL on to the runner', () => {
    expect(readFileSync(path.join(ROOT, 'compose.yaml'), 'utf8')).toContain('UI_DEEL: ${UI_DEEL:-}');
  });
});

// One shard in the copy of check:new-resource: the driver calls draaiProef with the scripts and arguments of a shard.
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function draaiDeel(naam: string, scripts: Record<string, string>) {
  const werkmap = nieuweWerkmap(dirs);
  maakBron(werkmap, {
    scripts,
    probes: {
      'args.mjs': "console.log('argumenten: ' + process.argv.slice(2).join(' '));\n",
      'rood.mjs': 'process.exit(1);\n',
    },
  });
  const driver = path.join(werkmap.base, 'driver.mjs');
  writeFileSync(
    driver,
    [
      `import { draaiProef } from ${JSON.stringify(CHECK)};`,
      `import { deel } from ${JSON.stringify(path.join(ROOT, 'scripts/kit/gate-fast.mjs'))};`,
      'const [bron, naam] = process.argv.slice(2);',
      "const d = deel(naam, ['lint', 'test:unit']);",
      'process.exitCode = await draaiProef(bron, d.scripts, {',
      '  genereer: async () => {},',
      '  naam: `check:new-resource (${naam})`,',
      "  onderwerp: 'time-entries',",
      '  deel: naam,',
      '  args: d.args,',
      '});',
      '',
    ].join('\n'),
  );
  return draaiNode([driver, werkmap.bron, naam], werkmap.bron, { TMPDIR: werkmap.tmp });
}

describe('ci-in-delen/AC-6: a shard in the copy of check:new-resource', () => {
  test('ci-in-delen/AC-6 test-1 passes --shard=1/2 on and names the shard in the closing line', () => {
    const r = draaiDeel('test-1', { lint: 'node probe/rood.mjs', 'test:unit': 'node probe/args.mjs' });
    expect(r.code, r.alles).toBe(0);
    expect(r.stdout).toContain('argumenten: --shard=1/2');
    // CHANGED (old-app-route-removed/AC-6): the last line names the starter.
    expect(r.stdout).toContain(
      'check:new-resource (test-1): time-entries passes part test-1 of the fast checks of the starter',
    );
  });

  test('ci-in-delen/AC-6 a gate that is red only in shard checks makes only that shard red', () => {
    const scripts = { lint: 'node probe/rood.mjs', 'test:unit': 'node probe/args.mjs' };
    const checks = draaiDeel('checks', scripts);
    expect(checks.code).not.toBe(0);
    expect(checks.stderr).toContain('✗ check:new-resource (checks): lint fails after');
    expect(draaiDeel('test-2', scripts).code).toBe(0);
  });
});
