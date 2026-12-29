import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';

// Ticket 42: when docker could not be reached, `pnpm test:db` blamed the registry. The real runner.sh runs in a fixture
// repo, like runner-gen-diensten.test.ts, with stubs for docker and timeout (like runner.test.ts, so no test waits).
const SCRIPT = readFileSync(path.join(import.meta.dirname, '../../scripts/runner.sh'), 'utf8');
const PULL_ERROR = 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock.\n';
const DOCKER_MESSAGE =
  '✗ docker cannot be reached: not installed, not running, or no access. Fix that, or push and let CI run it.\n';
const REGISTRY_MESSAGE =
  '✗ pulling images failed after 3 attempts; the registry is slow or unreachable. Run the job again later.\n';
const dirs: string[] = [];

const DOCKER = `#!/bin/bash
case " $* " in
  *" info "*) echo info >> "$STUB_DIR/calls"; exit "$INFO_EXIT" ;;
  *" pull "*) echo pull >> "$STUB_DIR/calls"; printf '%s' "$PULL_ERROR" >&2; exit "$PULL_EXIT" ;;
esac
`;
// Logs its arguments. With INFO_HANGS it ends `docker info` with 124, as the real one does when the time is up;
// otherwise it runs the command after the duration.
const TIMEOUT = `#!/bin/bash
echo "timeout $*" >> "$STUB_DIR/timeouts"
if [[ -n "$INFO_HANGS" && " $* " == *" docker info "* ]]; then exit 124; fi
while [[ "$1" == -* ]]; do shift; done
shift
exec "$@"
`;

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(dir: string, name: string, content: string): void {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function lines(file: string): string[] {
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
}

/** Runs the db suite while every pull fails with `pull`; `info` is the exit code of `docker info`, or it hangs. */
function runWithFailingPull({ pull, info }: { pull: number; info: number | 'hangs' }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'runner-without-docker-'));
  dirs.push(dir);
  write(dir, 'scripts/runner.sh', SCRIPT);
  write(dir, 'package.json', '{}');
  write(dir, '.gitignore', 'node_modules/\n.runner-output/\nstubs/\n');
  mkdirSync(path.join(dir, 'node_modules'));
  for (const args of [
    ['init', '-q'],
    ['add', '.'],
  ]) {
    const git = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    if (git.status !== 0) throw new Error(git.stderr);
  }
  for (const [name, stub] of Object.entries({ docker: DOCKER, timeout: TIMEOUT })) {
    write(dir, `stubs/${name}`, stub);
    chmodSync(path.join(dir, 'stubs', name), 0o755);
  }
  const result = spawnSync('bash', ['scripts/runner.sh', 'db', '--sta-wijzigingen-toe'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      HOME: dir,
      TMPDIR: tmpdir(),
      PATH: `${dir}/stubs:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      STUB_DIR: `${dir}/stubs`,
      PULL_ERROR,
      PULL_EXIT: String(pull),
      INFO_EXIT: info === 'hangs' ? '0' : String(info),
      INFO_HANGS: info === 'hangs' ? 'yes' : '',
    },
  });
  return {
    status: result.status,
    stderr: result.stderr,
    calls: lines(path.join(dir, 'stubs/calls')),
    timeouts: lines(path.join(dir, 'stubs/timeouts')),
  };
}

/** Three pulls, docker never asked, and the registry named: what a hung pull has to give. */
function expectRegistryWithoutQuestion(pull: number): void {
  const { status, stderr, calls } = runWithFailingPull({ pull, info: 1 });

  expect(calls).toStrictEqual(['pull', 'pull', 'pull']);
  expect(stderr.endsWith(REGISTRY_MESSAGE), stderr).toBe(true);
  expect(status).toBe(1);
}

test('docker does not answer, exit 1: one attempt, then exactly the message about docker, with the error of the pull above it', () => {
  const { status, stderr, calls } = runWithFailingPull({ pull: 1, info: 1 });

  expect(calls).toStrictEqual(['pull', 'info']);
  expect(stderr).toBe(PULL_ERROR + DOCKER_MESSAGE);
  expect(status).toBe(1);
});

test('docker is not installed, exit 127: one attempt, then the message about docker', () => {
  const { status, stderr, calls } = runWithFailingPull({ pull: 127, info: 127 });

  expect(calls).toStrictEqual(['pull', 'info']);
  expect(stderr).toBe(PULL_ERROR + DOCKER_MESSAGE);
  expect(status).toBe(1);
});

test('the question to docker is bounded to 30 seconds', () => {
  const { status, stderr, calls, timeouts } = runWithFailingPull({ pull: 1, info: 'hangs' });

  expect(timeouts.filter((call) => call.endsWith(' docker info'))).toStrictEqual([
    'timeout --kill-after=10s 30 docker info',
  ]);
  // The stub ended the question with 124 before docker ran.
  expect(calls).toStrictEqual(['pull']);
  expect(stderr).toBe(PULL_ERROR + DOCKER_MESSAGE);
  expect(status).toBe(1);
});

test('docker answers but the pull fails: three attempts, and the message names the registry', () => {
  const { status, stderr, calls } = runWithFailingPull({ pull: 1, info: 0 });

  expect(calls.filter((call) => call === 'pull')).toHaveLength(3);
  expect(stderr.endsWith(REGISTRY_MESSAGE), stderr).toBe(true);
  expect(status).toBe(1);
});

test('a pull that hangs, exit 124: three attempts, docker is not asked, and the message names the registry', () => {
  expectRegistryWithoutQuestion(124);
});

test('a pull that is killed after the hang, exit 137: three attempts, docker is not asked, and the message names the registry', () => {
  expectRegistryWithoutQuestion(137);
});
