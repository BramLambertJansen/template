import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// scripts/runner.sh: images eerst binnenhalen, elke poging begrensd met `timeout`, zodat een hangende pull (gezien op
// mcr.microsoft.com, PR #101) niet de 30 minuten van gate:slow opeet. docker en timeout zijn stubs op PATH.
const SCRIPT = path.join(import.meta.dirname, '../../scripts/runner.sh');
const dirs: string[] = [];

// timeout-stub: logt zijn argumenten. Zolang HANGS > 0 telt hij af en geeft 124 (zoals de echte bij een time-out);
// anders voert hij het commando na de duur uit.
const TIMEOUT = `
echo "timeout $*" >> "$STUB_DIR/log"
hangs=$(cat "$STUB_DIR/hangs")
if (( hangs > 0 )); then echo $((hangs - 1)) > "$STUB_DIR/hangs"; exit 124; fi
while [[ "$1" == -* ]]; do shift; done
shift
exec "$@"
`;
// docker-stub: logt zijn argumenten en faalt een `run` van een dienst die in $STUB_DIR/rood staat (één naam per regel).
const DOCKER = `
echo "docker $*" >> "$STUB_DIR/log"
for arg; do last="$arg"; done
if [[ "$*" == *" run --rm --build "* ]] && grep -qxF -- "$last" "$STUB_DIR/rood"; then exit 1; fi
exit 0
`;

// dbDeel: DB_DEEL reaches the script through the environment, never as an extra argument (ci-in-delen/AC-9).
function run(suite: string, hangs: number, { red = [], dbDeel }: { red?: string[]; dbDeel?: string } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'runner-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'scripts'));
  mkdirSync(path.join(dir, 'node_modules'));
  const script = path.join(dir, 'scripts/runner.sh');
  writeFileSync(script, readFileSync(SCRIPT, 'utf8'));
  const init = spawnSync('git', ['init', '-q'], { cwd: dir, encoding: 'utf8' });
  if (init.status !== 0) throw new Error(init.stderr);
  writeFileSync(path.join(dir, 'timeout'), `#!/usr/bin/env bash\n${TIMEOUT}`);
  writeFileSync(path.join(dir, 'docker'), `#!/usr/bin/env bash\n${DOCKER}\n`);
  chmodSync(path.join(dir, 'timeout'), 0o755);
  chmodSync(path.join(dir, 'docker'), 0o755);
  writeFileSync(path.join(dir, 'hangs'), String(hangs));
  writeFileSync(path.join(dir, 'log'), '');
  writeFileSync(path.join(dir, 'rood'), red.map((service) => `${service}\n`).join(''));
  // --sta-wijzigingen-toe: de test gaat over de pull, niet over de HEAD-controle (en een werkmap kan vuil zijn).
  const result = spawnSync('bash', [script, suite, '--sta-wijzigingen-toe'], {
    encoding: 'utf8',
    cwd: dir,
    env: {
      HOME: dir,
      TMPDIR: tmpdir(),
      PATH: `${dir}:/usr/bin:/bin`,
      STUB_DIR: dir,
      ...(dbDeel === undefined ? {} : { DB_DEEL: dbDeel }),
    },
  });
  const calls = readFileSync(path.join(dir, 'log'), 'utf8').split('\n').filter(Boolean);
  const pulls = calls.filter((call) => call.startsWith('timeout '));
  const runs = calls.filter((call) => call.startsWith('docker ') && call.includes(' run --rm --build '));
  return { status: result.status, stderr: result.stderr, pulls, runs };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('scripts/runner.sh: images binnenhalen', () => {
  test('ui: één begrensde pull van ui-runner en zijn afhankelijkheden, daarna de run', () => {
    const { status, pulls, runs } = run('ui', 0);

    expect(status).toBe(0);
    expect(pulls).toHaveLength(1);
    expect(pulls[0]).toMatch(/^timeout --kill-after=\S+ 300 docker compose /);
    expect(pulls[0]).toMatch(/ pull --ignore-buildable --include-deps ui-runner$/);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatch(/ run --rm --build ui-runner$/);
  });

  test('db: haalt de images van test-pgtap en runner binnen', () => {
    const { status, pulls } = run('db', 0);

    expect(status).toBe(0);
    expect(pulls[0]).toMatch(/ pull --ignore-buildable --include-deps test-pgtap runner$/);
  });

  test('één hangende pull: tweede poging, daarna gewoon de tests', () => {
    const { status, pulls, runs } = run('ui', 1);

    expect([status, pulls.length, runs.length]).toStrictEqual([0, 2, 1]);
  });

  test('blijft hangen: na drie pogingen een duidelijke fout en geen tests', () => {
    const { status, stderr, pulls, runs } = run('ui', 3);

    expect([status, pulls.length, runs.length]).toStrictEqual([1, 3, 0]);
    expect(stderr).toContain('images binnenhalen faalde na 3 pogingen');
  });
});

// Leerpunt #1080: bij db draait elke dienst, ook na een rode, zodat één CI-ronde alle pgTAP- en integratiefouten toont.
// gen blijft fail-fast: gen-schema hangt af van gen-snapshot.
describe('scripts/runner.sh: rode diensten', () => {
  test('db: rode test-pgtap draait de integratietests toch en eindigt rood', () => {
    const { status, stderr, runs } = run('db', 0, { red: ['test-pgtap'] });

    expect(status).toBe(1);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatch(/ run --rm --build test-pgtap$/);
    expect(runs[1]).toMatch(/ run --rm --build runner$/);
    expect(stderr).toContain('✗ rood: test-pgtap');
  });

  test('db: beide rood, het overzicht noemt beide', () => {
    const { status, stderr, runs } = run('db', 0, { red: ['test-pgtap', 'runner'] });

    expect([status, runs.length]).toStrictEqual([1, 2]);
    expect(stderr).toContain('✗ rood: test-pgtap runner');
  });

  test('gen: rode gen-snapshot stopt meteen, gen-schema draait niet', () => {
    const { status, runs } = run('gen', 0, { red: ['gen-snapshot'] });

    expect(status).toBe(1);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatch(/ run --rm --build gen-snapshot$/);
  });
});

// The db values of the gate-slow-part matrix in ci.yml (the parts of test:db).
function matrixDbDelen(): string[] {
  const ci = readFileSync(path.join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
  return [...ci.matchAll(/^ {10}- \{[^}]*\bdb: "?(\d\/\d)"?[ ,}]/gm)].map(([, waarde = '']) => waarde);
}

describe('scripts/runner.sh: ci-in-delen/AC-9 DB_DEEL', () => {
  test('ci-in-delen/AC-9 db with DB_DEEL=1/2: pgTAP first, then the int runner', () => {
    const { status, pulls, runs } = run('db', 0, { dbDeel: '1/2' });

    expect(status).toBe(0);
    expect(pulls[0]).toMatch(/ pull --ignore-buildable --include-deps test-pgtap runner$/);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatch(/ run --rm --build test-pgtap$/);
    expect(runs[1]).toMatch(/ run --rm --build runner$/);
  });

  test('ci-in-delen/AC-9 db with DB_DEEL=2/2: pulls and runs only the int runner', () => {
    const { status, pulls, runs } = run('db', 0, { dbDeel: '2/2' });

    expect(status).toBe(0);
    expect(pulls).toHaveLength(1);
    expect(pulls[0]).toMatch(/ pull --ignore-buildable --include-deps runner$/);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatch(/ run --rm --build runner$/);
  });

  test('ci-in-delen/AC-9 db with an empty DB_DEEL: pgTAP and the int runner, as before', () => {
    const { status, pulls, runs } = run('db', 0, { dbDeel: '' });

    expect(status).toBe(0);
    expect(pulls[0]).toMatch(/ pull --ignore-buildable --include-deps test-pgtap runner$/);
    expect(runs.map((r) => r.split(' ').at(-1))).toStrictEqual(['test-pgtap', 'runner']);
  });

  test('ci-in-delen/AC-9 db with an invalid DB_DEEL: exit code != 0, the message, nothing pulled or run', () => {
    const { status, stderr, pulls, runs } = run('db', 0, { dbDeel: '3/2' });

    expect(status).not.toBe(0);
    expect(stderr).toContain('✗ test:db: DB_DEEL must be 1/2 or 2/2, got 3/2');
    expect(pulls).toStrictEqual([]);
    expect(runs).toStrictEqual([]);
  });

  test('ci-in-delen/AC-9 DB_DEEL for another suite: exit code != 0, the message, nothing pulled or run', () => {
    const { status, stderr, pulls, runs } = run('ui', 0, { dbDeel: '1/2' });

    expect(status).not.toBe(0);
    expect(stderr).toContain('✗ runner: DB_DEEL only applies to test:db');
    expect(pulls).toStrictEqual([]);
    expect(runs).toStrictEqual([]);
  });

  test('ci-in-delen/AC-9 across the db values of the CI matrix, pgTAP runs exactly once and the int runner once per part', () => {
    const waarden = matrixDbDelen();
    const alleRuns = waarden.flatMap((waarde) => run('db', 0, { dbDeel: waarde }).runs.map((r) => r.split(' ').at(-1)));

    expect(waarden).toStrictEqual(['1/2', '2/2']);
    expect(alleRuns.filter((dienst) => dienst === 'test-pgtap')).toHaveLength(1);
    expect(alleRuns.filter((dienst) => dienst === 'runner')).toHaveLength(2);
  });
});
