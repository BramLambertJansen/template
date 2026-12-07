import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// Spec schaduwmodus/AC-22 (B-13): after green CI, `pnpm pr:verify` prints the `schaduw: ` lines from the logs of the
// gate:fast parts on the head SHA. `gh` is a stub on PATH that logs every endpoint it is asked for.
const CLI = path.resolve(import.meta.dirname, '../../scripts/kit/pr-verify.mjs');
const BRANCH = 'claude/shadow-hits';
const REPOSITORY = 'example/template';
const ACTIONS = 15368;
const ROOTS: string[] = [];
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

interface Run {
  id: number;
  name: string;
  sha?: string;
  status?: string;
  conclusion?: string | null;
  app?: number;
}

interface Fixture {
  root: string;
  bin: string;
  log: string;
  head: string;
}

function git(root: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function write(root: string, file: string, content: string) {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

const logEndpoint = (id: number) => `repos/${REPOSITORY}/actions/jobs/${String(id)}/logs`;

/** The gh stub: the PR, the given check runs, and per job id a log text (absent id: exit 2, unreadable). */
function stubGh(fixture: Fixture, runs: Run[], logs: Record<number, string>) {
  const pr = {
    number: 329,
    state: 'open',
    merged: false,
    base: { ref: 'main', repo: { full_name: REPOSITORY } },
    head: { repo: { full_name: REPOSITORY }, ref: BRANCH, sha: fixture.head },
  };
  const checks = {
    check_runs: runs.map((run) => ({
      id: run.id,
      name: run.name,
      head_sha: run.sha ?? fixture.head,
      status: run.status ?? 'completed',
      conclusion: run.conclusion === undefined ? 'success' : run.conclusion,
      app: { id: run.app ?? ACTIONS },
    })),
  };
  const texts = Object.fromEntries(Object.entries(logs).map(([id, text]) => [logEndpoint(Number(id)), text]));
  const script = `#!${process.execPath}
import { appendFileSync } from 'node:fs';
const endpoint = process.argv[3] ?? '';
appendFileSync(${JSON.stringify(fixture.log)}, endpoint + '\\n');
const texts = ${JSON.stringify(texts)};
if (endpoint === 'repos/${REPOSITORY}/pulls/329') {
  console.log(${JSON.stringify(JSON.stringify(pr))});
} else if (endpoint === 'repos/${REPOSITORY}/commits/${fixture.head}/check-runs?per_page=100&page=1') {
  console.log(${JSON.stringify(JSON.stringify(checks))});
} else if (Object.hasOwn(texts, endpoint)) {
  process.stdout.write(texts[endpoint]);
} else {
  process.exitCode = 2;
}
`;
  write(fixture.bin, 'gh', script);
  chmodSync(path.join(fixture.bin, 'gh'), 0o755);
}

function fixture(): Fixture {
  const temp = mkdtempSync(path.join(tmpdir(), 'pr-verify-schaduw-'));
  ROOTS.push(temp);
  const root = path.join(temp, 'repo');
  mkdirSync(root);
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['config', 'remote.origin.url', `https://github.com/${REPOSITORY}.git`]);
  write(root, '.claude/gates.json', JSON.stringify({ werkmapNegeer: [] }));
  write(root, '.claude/decisions.json', JSON.stringify({ version: 1, requiredChecks: ['gate:fast'], decisions: [] }));
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'test: base']);
  const head = git(root, ['rev-parse', 'HEAD']);
  git(root, ['update-ref', 'refs/remotes/origin/main', head]);
  git(root, ['switch', '-q', '-c', BRANCH]);
  const result = { root, head, bin: path.join(temp, 'bin'), log: path.join(temp, 'gh.log') };
  writeFileSync(result.log, '');
  return result;
}

function run(setup: Fixture) {
  const result = spawnSync(process.execPath, [CLI, '329'], {
    cwd: setup.root,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, PATH: `${setup.bin}:${process.env['PATH'] ?? ''}` },
  });
  expect(result.error).toBeUndefined();
  return {
    status: result.status,
    stdout: result.stdout,
    output: result.stdout + result.stderr,
    logRequests: readFileSync(setup.log, 'utf8')
      .trim()
      .split('\n')
      .filter((endpoint) => endpoint.includes('/actions/jobs/')),
  };
}

const GATE: Run = { id: 900, name: 'gate:fast' };
const HIT = 'schaduw: a: x';
const HIT_B = 'schaduw: b: y';
const BOM = String.fromCharCode(0xfeff);

function stamp(line: string) {
  return `2026-12-07T10:00:00.1234567Z ${line}`;
}

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('schaduwmodus/AC-22: pr:verify prints the shadow hits of the gate:fast parts', () => {
  test('reads only the latest run per part on the head SHA from GitHub Actions and prints each hit once', () => {
    const setup = fixture();
    const other = 'f'.repeat(40);
    stubGh(
      setup,
      [
        GATE,
        { id: 20, name: 'gate:fast (test-1)' },
        { id: 10, name: 'gate:fast (checks)' },
        { id: 11, name: 'gate:fast (checks)' },
        { id: 30, name: 'gate:fast (test-2)', sha: other },
        { id: 31, name: 'gate:fast (test-2)', app: 1 },
      ],
      {
        10: `${stamp('schaduw: old: stale')}\n`,
        11: `${BOM}${stamp('##[group]Run pnpm gate:fast')}\n${stamp(HIT)}\n${stamp('✓ gate:fast')}\n${stamp(HIT)}\n`,
        20: `${stamp(HIT)}\n${stamp(HIT_B)}\n`,
      },
    );

    const result = run(setup);

    expect(result.status).toBe(0);
    expect(result.logRequests.toSorted()).toStrictEqual([logEndpoint(11), logEndpoint(20)]);
    const lines = result.stdout.split('\n');
    expect(lines.filter((line) => line.startsWith('schaduw: '))).toStrictEqual([HIT, HIT_B]);
    expect(lines.indexOf(HIT)).toBeGreaterThan(lines.indexOf('gate:fast: success'));
    expect(result.output).not.toContain('stale');
    expect(result.output).not.toContain('No shadow hits');
    expect(result.output).not.toContain('Shadow hits unknown');
  });

  test('without hits it says so, with exit code 0', () => {
    const setup = fixture();
    stubGh(setup, [GATE, { id: 10, name: 'gate:fast (checks)' }], { 10: `${stamp('✓ ratchet')}\n` });

    const result = run(setup);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('No shadow hits in the gate:fast log.');
    expect(result.logRequests).toStrictEqual([logEndpoint(10)]);
  });

  test('without a part on the head SHA the hits are unknown, with exit code 0', () => {
    const setup = fixture();
    stubGh(setup, [GATE], {});

    const result = run(setup);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Shadow hits unknown: no gate:fast part on ${setup.head}.`);
    expect(result.logRequests).toStrictEqual([]);
  });

  test('an unreadable log makes those hits unknown; the readable part still prints, exit code 0', () => {
    const setup = fixture();
    stubGh(setup, [GATE, { id: 10, name: 'gate:fast (checks)' }, { id: 20, name: 'gate:fast (test-1)' }], {
      20: `${stamp(HIT)}\n`,
    });

    const result = run(setup);

    expect(result.status).toBe(0);
    const lines = result.stdout.split('\n');
    const unknown = 'Shadow hits unknown: the log of gate:fast (checks) is not readable.';
    expect(lines).toContain(unknown);
    expect(lines).toContain(HIT);
    expect(lines.indexOf(HIT)).toBeLessThan(lines.indexOf(unknown));
    expect(result.stdout).not.toContain('No shadow hits');
  });

  test.each([
    { name: 'red', gate: { ...GATE, conclusion: 'failure' } },
    { name: 'pending', gate: { ...GATE, status: 'in_progress', conclusion: null } },
  ])('$name CI reads no log', ({ gate }) => {
    const setup = fixture();
    stubGh(setup, [gate, { id: 10, name: 'gate:fast (checks)' }], { 10: `${stamp(HIT)}\n` });

    const result = run(setup);

    expect(result.status).toBe(1);
    expect(result.logRequests).toStrictEqual([]);
    expect(result.output).not.toContain(HIT);
  });
});
