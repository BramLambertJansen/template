import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// scripts/runner.sh: pull the images first, each attempt bounded by `timeout`, so that a hanging pull (seen on
// mcr.microsoft.com, PR #101) does not eat up the 30 minutes of gate:slow. docker and timeout are stubs on PATH.
const SCRIPT = path.join(import.meta.dirname, '../../scripts/runner.sh');
const dirs: string[] = [];

// timeout stub: logs its arguments. While HANGS > 0 it counts down and returns 124 (like the real one on a timeout);
// otherwise it runs the command after the duration.
const TIMEOUT = `
echo "timeout $*" >> "$STUB_DIR/log"
hangs=$(cat "$STUB_DIR/hangs")
if (( hangs > 0 )); then echo $((hangs - 1)) > "$STUB_DIR/hangs"; exit 124; fi
while [[ "$1" == -* ]]; do shift; done
shift
exec "$@"
`;
// docker stub: logs its arguments and fails a `run` of a service listed in $STUB_DIR/rood (one name per line).
const DOCKER = `
echo "docker $*" >> "$STUB_DIR/log"
for arg; do last="$arg"; done
if [[ "$*" == *" run --rm --build "* ]] && grep -qxF -- "$last" "$STUB_DIR/rood"; then exit 1; fi
exit 0
`;

function run(suite: string, hangs: number, red: string[] = []) {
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
  // --sta-wijzigingen-toe: the test is about the pull, not about the HEAD check (and a worktree can be dirty).
  const result = spawnSync('bash', [script, suite, '--sta-wijzigingen-toe'], {
    encoding: 'utf8',
    cwd: dir,
    env: { HOME: dir, TMPDIR: tmpdir(), PATH: `${dir}:/usr/bin:/bin`, STUB_DIR: dir },
  });
  const calls = readFileSync(path.join(dir, 'log'), 'utf8').split('\n').filter(Boolean);
  const pulls = calls.filter((call) => call.startsWith('timeout '));
  const runs = calls.filter((call) => call.startsWith('docker ') && call.includes(' run --rm --build '));
  return { status: result.status, stderr: result.stderr, pulls, runs };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('scripts/runner.sh: pulling images', () => {
  test('ui: one bounded pull of ui-runner and its dependencies, then the run', () => {
    const { status, pulls, runs } = run('ui', 0);

    expect(status).toBe(0);
    expect(pulls).toHaveLength(1);
    expect(pulls[0]).toMatch(/^timeout --kill-after=\S+ 300 docker compose /);
    expect(pulls[0]).toMatch(/ pull --ignore-buildable --include-deps ui-runner$/);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatch(/ run --rm --build ui-runner$/);
  });

  test('db: pulls the images of test-pgtap and runner', () => {
    const { status, pulls } = run('db', 0);

    expect(status).toBe(0);
    expect(pulls[0]).toMatch(/ pull --ignore-buildable --include-deps test-pgtap runner$/);
  });

  test('one hanging pull: second attempt, then just the tests', () => {
    const { status, pulls, runs } = run('ui', 1);

    expect([status, pulls.length, runs.length]).toStrictEqual([0, 2, 1]);
  });

  test('keeps hanging: after three attempts a clear error and no tests', () => {
    const { status, stderr, pulls, runs } = run('ui', 3);

    expect([status, pulls.length, runs.length]).toStrictEqual([1, 3, 0]);
    expect(stderr).toContain('pulling images failed after 3 attempts');
  });
});

// Lesson #1080: for db every service runs, also after a red one, so that one CI round shows all pgTAP and integration
// failures. gen stays fail-fast: gen-schema depends on gen-snapshot.
describe('scripts/runner.sh: red services', () => {
  test('db: red test-pgtap still runs the integration tests and ends red', () => {
    const { status, stderr, runs } = run('db', 0, ['test-pgtap']);

    expect(status).toBe(1);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatch(/ run --rm --build test-pgtap$/);
    expect(runs[1]).toMatch(/ run --rm --build runner$/);
    expect(stderr).toContain('✗ red: test-pgtap');
  });

  test('db: both red, the summary names both', () => {
    const { status, stderr, runs } = run('db', 0, ['test-pgtap', 'runner']);

    expect([status, runs.length]).toStrictEqual([1, 2]);
    expect(stderr).toContain('✗ red: test-pgtap runner');
  });

  test('gen: red gen-snapshot stops at once, gen-schema does not run', () => {
    const { status, runs } = run('gen', 0, ['gen-snapshot']);

    expect(status).toBe(1);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatch(/ run --rm --build gen-snapshot$/);
  });
});

// Spec early-tests: the suite of the early CI job runs all of pgTAP and then only the selected integration tests.
describe('scripts/runner.sh: suite early', () => {
  test('early-tests/AC-8 early pulls and runs test-pgtap and then early-runner', () => {
    const { status, stderr, pulls, runs } = run('early', 0);

    expect(status, stderr).toBe(0);
    expect(pulls[0]).toMatch(/ pull --ignore-buildable --include-deps test-pgtap early-runner$/);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatch(/ run --rm --build test-pgtap$/);
    expect(runs[1]).toMatch(/ run --rm --build early-runner$/);
  });

  test.each([['test-pgtap'], ['early-runner'], ['test-pgtap', 'early-runner']])(
    'early-tests/AC-8 early with red %s %s: both run and the suite ends red',
    (...red) => {
      const { status, stderr, runs } = run('early', 0, red);

      expect([status, runs.length]).toStrictEqual([1, 2]);
      expect(stderr).toContain(`✗ red: ${red.join(' ')}`);
    },
  );

  test('early-tests/AC-8 a red early-runner prints no service logs after its own list; a red test-pgtap does', () => {
    expect(run('early', 0, ['early-runner']).stderr).not.toContain('Logs of the test services');
    expect(run('early', 0, ['test-pgtap']).stderr).toContain('test-pgtap failed. Logs of the test services');
  });
});

// The block of one service or anchor in compose.yaml: the lines indented deeper than its own line.
function composeBlock(header: RegExp): string {
  const lines = readFileSync(path.join(import.meta.dirname, '../../compose.yaml'), 'utf8').split('\n');
  const start = lines.findIndex((line) => header.test(line));
  expect(start, `${header.source} is missing in compose.yaml`).toBeGreaterThanOrEqual(0);
  const indent = (line: string): number => line.length - line.trimStart().length;
  const own = indent(lines[start] ?? '');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() !== '' && indent(line) <= own);
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

describe('compose.yaml: early-runner', () => {
  test('early-tests/AC-8 early-runner is the runner: same anchor and image, no own isolation settings', () => {
    const early = composeBlock(/^ {2}early-runner:/);
    const image = /^ {4}image: .+$/m.exec(composeBlock(/^ {2}runner:/))?.[0];

    expect(early).toMatch(/^ {4}<<: \*runner$/m);
    expect(early).toContain(image);
    expect(early).toMatch(/early-tests\.mjs\W+int/);
    const own = [...early.matchAll(/^ {4}([\w<]+):/gm)].map((match) => match[1]);
    expect(own.filter((key) => !['<<', 'image', 'command', 'environment'].includes(key ?? ''))).toStrictEqual([]);
  });

  test('early-tests/AC-8 only early-runner gets EARLY_TESTS, next to all variables of runner', () => {
    const early = composeBlock(/^ {2}early-runner:/);
    const anchor = /^ {2}environment: &([\w-]+)$/m.exec(composeBlock(/^x-runner:/))?.[1];
    const all = readFileSync(path.join(import.meta.dirname, '../../compose.yaml'), 'utf8');

    expect(anchor, 'the environment of x-runner has an anchor to merge').toBeDefined();
    expect(early).toContain(`<<: *${anchor ?? ''}`);
    expect(early).toMatch(/^ {6}EARLY_TESTS: \$\{EARLY_TESTS(:-)?\}$/m);
    expect([...all.matchAll(/^\s*EARLY_TESTS:/gm)]).toHaveLength(1);
    expectAbsent(composeBlock(/^ {2}runner:/), /environment:/, {
      recognizes: ['    environment:', '    environment: {}'],
      allows: ['    <<: *runner'],
    });
  });
});
