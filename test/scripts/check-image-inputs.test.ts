import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { TEMPLATE_VERSION } from '../../src/core/shared/template-version.ts';

const root = path.join(import.meta.dirname, '../..');
const script = readFileSync(path.join(root, 'scripts/check-image.sh'), 'utf8');
const dbDockerfile = readFileSync(path.join(root, 'db/docker/Dockerfile'), 'utf8');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(dir: string, name: string, content: string) {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function stub(dir: string, name: string, content: string) {
  write(dir, `stubs/${name}`, `#!/bin/bash\nset -euo pipefail\n${content}\n`);
  chmodSync(path.join(dir, 'stubs', name), 0o755);
}

function dockerStub(dir: string) {
  // Only this synthetic script sees the Docker calls. It starts no containers.
  stub(
    dir,
    'docker',
    `printf '%s\\n' "$*" >> "$STUB_DIR/docker.log"
if [[ "$1" == run && "$*" == *"--entrypoint id"* ]]; then echo 1000; exit 0; fi
if [[ "$1" == run ]]; then
  detached=0; unreachable=0; app_env=''
  for arg in "$@"; do
    if [[ "$arg" == -d ]]; then detached=1; fi
    if [[ "$arg" == JOBS_DATABASE_URL=*db.invalid* ]]; then unreachable=1; fi
    # The last -e APP_ENV wins, as in docker.
    if [[ "$arg" == APP_ENV=* ]]; then app_env="\${arg#APP_ENV=}"; fi
  done
  # APP_ENV rule (create-server/AC-16): the image refuses local and test. STUB_REFUSED_* breaks one of the two.
  if [[ "$app_env" == local || "$app_env" == test ]]; then
    message='- APP_ENV: local and test are refused when NODE_ENV is production'
    code=1
    if [[ "$app_env" == "\${STUB_REFUSED_ENV:-}" ]]; then
      message="\${STUB_REFUSED_OUTPUT:-$message}"
      code="\${STUB_REFUSED_EXIT:-1}"
    fi
    printf '%s\\n' "$message" >&2
    exit "$code"
  fi
  # Startup check (jobs/AC-17): an app that starts in the foreground with an unreachable jobs database must stop.
  if [[ "$detached" == 0 && "$unreachable" == 1 ]]; then
    echo 'Error: startup check: no connection as app_jobs (Error); check JOBS_DATABASE_URL' >&2
    exit "\${STUB_UNREACHABLE_EXIT:-1}"
  fi
fi
if [[ "$1" == inspect ]]; then
  if [[ "$*" == *State.ExitCode* ]]; then echo 0; else echo PATH=/usr/bin; fi
  exit 0
fi
[[ "$1" == run && "$*" == *"@playwright/test/cli.js"* ]] || exit 0
touch "$STUB_DIR/browser-started"
record_mount() {
  printf '%s|%s|%s\\n' "$1" "$2" "$3" >> "$STUB_DIR/mounts"
  if [[ "$2" == /repo ]]; then
    printf '%s\\n' "$1" > "$STUB_DIR/snapshot"
    find "$1" -mindepth 1 ! -type d -printf '%P\\n' | sort > "$STUB_DIR/inputs"
    cat "$1/package.json" > "$STUB_DIR/package-content"
    cat "$1/e2e/prod-spa.smoke.spec.ts" > "$STUB_DIR/smoke-content"
  fi
}
while [[ "$#" -gt 0 ]]; do
  case "$1" in
    -v|--volume) IFS=: read -r source target mode <<< "$2"; record_mount "$source" "$target" "$mode"; shift 2 ;;
    --volume=*) IFS=: read -r source target mode <<< "\${1#*=}"; record_mount "$source" "$target" "$mode"; shift ;;
    --mount)
      source=''; target=''; mode=rw
      IFS=, read -ra parts <<< "$2"
      for part in "\${parts[@]}"; do
        case "$part" in
          source=*|src=*) source="\${part#*=}" ;;
          target=*|dst=*|destination=*) target="\${part#*=}" ;;
          readonly|ro|readonly=true) mode=ro ;;
        esac
      done
      record_mount "$source" "$target" "$mode"; shift 2 ;;
    *) shift ;;
  esac
done
exit "\${STUB_BROWSER_EXIT:-0}"`,
  );
}

function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-image-inputs-'));
  dirs.push(dir);
  write(dir, 'scripts/check-image.sh', script);
  write(dir, 'package.json', '{"name":"smoke-fixture","private":true}');
  write(dir, 'playwright.smoke.config.ts', 'export default { testDir: "e2e" };');
  write(dir, 'e2e/prod-spa.smoke.spec.ts', '// baseline smoke');
  write(dir, 'db/docker/Dockerfile', dbDockerfile);
  write(dir, 'compose.yaml', 'services:\n  ui-runner:\n    image: mcr.microsoft.com/playwright:v1.63.0-noble\n');
  // The script reads the expected version from the source file (spec release-versie, AC-9).
  write(
    dir,
    'src/core/shared/template-version.ts',
    readFileSync(path.join(root, 'src/core/shared/template-version.ts'), 'utf8'),
  );
  write(dir, '.gitignore', 'node_modules/\n.env*\n*.private\nstubs/\n');
  mkdirSync(path.join(dir, 'node_modules/@playwright/test'), { recursive: true });
  for (const args of [
    ['init', '-q'],
    ['add', '.'],
  ]) {
    const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
  }
  dockerStub(dir);
  stub(dir, 'timeout', '[[ "$1" != --kill-after=* ]] || shift\nshift\nexec "$@"');
  stub(
    dir,
    'curl',
    `case "\${!#}" in
  */api/health) printf '{"ok":true,"version":"${TEMPLATE_VERSION}"}' ;;
  */api/ready) printf 503 ;;
  */admin/accounts) printf "content-security-policy: default-src 'self'\\ncache-control: no-cache\\n" ;;
  */assets/*) printf 'cache-control: public, max-age=31536000, immutable\\n' ;;
  */api/does-not-exist) printf '{"code":"NOT_FOUND","requestId":"fixture"}' ;;
  */) printf '<script src="/assets/fixture.js"></script>' ;;
  *) echo 'unexpected curl call' >&2; exit 97 ;;
esac`,
  );
  return dir;
}

interface RunOptions {
  browserExit?: number;
  scriptPath?: string;
  unreachableExit?: number;
  refused?: { env: 'local' | 'test'; exit: number; output?: string };
}

function run(dir: string, options: RunOptions = {}) {
  const result = spawnSync('bash', [options.scriptPath ?? 'scripts/check-image.sh', 'app:fixture'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      HOME: dir,
      TMPDIR: tmpdir(),
      PATH: `${dir}/stubs:/usr/bin:/bin`,
      SMOKE_BROWSER: '1',
      STUB_DIR: `${dir}/stubs`,
      STUB_BROWSER_EXIT: String(options.browserExit ?? 0),
      STUB_UNREACHABLE_EXIT: String(options.unreachableExit ?? 1),
      STUB_REFUSED_ENV: options.refused?.env ?? '',
      STUB_REFUSED_EXIT: String(options.refused?.exit ?? 1),
      STUB_REFUSED_OUTPUT: options.refused?.output ?? '',
    },
  });
  const snapshotFile = path.join(dir, 'stubs/snapshot');
  // Even with a failing cleanup assertion no temporary test projection stays behind.
  if (existsSync(snapshotFile)) dirs.push(readFileSync(snapshotFile, 'utf8').trim());
  return result;
}

test('browser-smoke reads only current smoke input and separate read-only dependencies', () => {
  const dir = fixture();
  write(dir, 'package.json', '{"name":"smoke-fixture-current","private":true}');
  write(dir, 'e2e/prod-spa.smoke.spec.ts', '// current smoke');
  write(dir, 'e2e/nested/extra.smoke.spec.ts', '// new smoke');
  write(dir, '.gitignore', 'node_modules/\n.env*\n*.private\nstubs/\ne2e/ignored/\n');
  write(dir, 'e2e/ignored/private.smoke.spec.ts', '// ignored smoke');
  write(dir, 'e2e/.env.local/private.smoke.spec.ts', '// secret in an env directory');
  const tracked = spawnSync('git', ['add', '-f', 'e2e/.env.local'], { cwd: dir, encoding: 'utf8' });
  if (tracked.status !== 0) throw new Error(tracked.stderr);
  for (const name of ['.env', '.env.local', '.env.example', 'notes.md', 'secret.private', 'e2e/token.private']) {
    write(dir, name, 'synthetic secret');
  }
  write(dir, 'e2e/other.spec.ts', '// no smoke');
  write(dir, 'src/private.ts', '// not needed for the smoke');

  const result = run(dir);

  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(readFileSync(path.join(dir, 'stubs/inputs'), 'utf8').trim().split('\n')).toEqual([
    'e2e/nested/extra.smoke.spec.ts',
    'e2e/prod-spa.smoke.spec.ts',
    'package.json',
    'playwright.smoke.config.ts',
  ]);
  const snapshot = readFileSync(path.join(dir, 'stubs/snapshot'), 'utf8').trim();
  expect(readFileSync(path.join(dir, 'stubs/mounts'), 'utf8').trim().split('\n')).toEqual(
    expect.arrayContaining([`${snapshot}|/repo|ro`, `${dir}/node_modules|/repo/node_modules|ro`]),
  );
  expect(readFileSync(path.join(dir, 'stubs/package-content'), 'utf8')).toContain('smoke-fixture-current');
  expect(readFileSync(path.join(dir, 'stubs/smoke-content'), 'utf8')).toBe('// current smoke');
});

test.each([0, 23])('temporary smoke projection disappears after browser exit %s', (browserExit) => {
  const dir = fixture();

  const result = run(dir, { browserExit });

  expect(result.status).toBe(browserExit === 0 ? 0 : 1);
  if (browserExit !== 0) expect(result.stderr).toContain('browser smoke of the production SPA fails');
  const snapshot = readFileSync(path.join(dir, 'stubs/snapshot'), 'utf8').trim();
  expect(existsSync(snapshot)).toBe(false);
  expect(existsSync(path.join(dir, 'package.json'))).toBe(true);
  expect(existsSync(path.join(dir, 'node_modules/@playwright/test'))).toBe(true);
});

test.each(['package.json', 'playwright.smoke.config.ts', 'e2e', 'e2e/prod-spa.smoke.spec.ts', 'node_modules'])(
  'refuses a symlink in the selected smoke input: %s',
  (name) => {
    const dir = fixture();
    const target = path.join(dir, 'symlink-target');
    renameSync(path.join(dir, name), target);
    symlinkSync(target, path.join(dir, name));

    const result = run(dir);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/symlink|safe path/);
    expect(existsSync(path.join(dir, 'stubs/browser-started'))).toBe(false);
  },
);

test('refuses a symlinked parent of a nested smoke file', () => {
  const dir = fixture();
  write(dir, 'e2e/linked/nested.smoke.spec.ts', '// tracked smoke');
  const tracked = spawnSync('git', ['add', 'e2e/linked'], { cwd: dir, encoding: 'utf8' });
  if (tracked.status !== 0) throw new Error(tracked.stderr);
  rmSync(path.join(dir, 'e2e/linked'), { recursive: true });
  write(dir, 'outside/nested.smoke.spec.ts', '// source outside e2e');
  symlinkSync(path.join(dir, 'outside'), path.join(dir, 'e2e/linked'));

  const result = run(dir);

  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/symlink|safe path/);
  expect(existsSync(path.join(dir, 'stubs/browser-started'))).toBe(false);
});

test('refuses a repository that is reached through a symlink', () => {
  const dir = fixture();
  const outside = mkdtempSync(path.join(tmpdir(), 'check-image-link-'));
  dirs.push(outside);
  const linked = path.join(outside, 'repo');
  symlinkSync(dir, linked);

  const result = run(dir, { scriptPath: path.join(linked, 'scripts/check-image.sh') });

  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/symlink|safe path/);
  expect(existsSync(path.join(dir, 'stubs/browser-started'))).toBe(false);
});

// jobs/AC-17: the jobs connection of the image (startup check, jobs/AC-44). The stub logs every docker call.
function dockerCalls(dir: string): string[][] {
  return readFileSync(path.join(dir, 'stubs/docker.log'), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.split(' '));
}

const isRun = (args: string[]) => args[0] === 'run';
const isDetached = (args: string[]) => args.includes('-d');
const jobsUrl = (args: string[]) => args.find((arg) => arg.startsWith('JOBS_DATABASE_URL='));
const dockerfileImage = /^FROM (\S+)/m.exec(dbDockerfile)?.[1] ?? '';
const sidecarIndex = (calls: string[][]) => calls.findIndex((args) => isRun(args) && args.includes(dockerfileImage));
// The two APP_ENV starts (create-server/AC-16) also use db.invalid; they are not the jobs startup check.
const appEnvOf = (args: string[]) => args.findLast((arg) => arg.startsWith('APP_ENV='));
const unreachableIndex = (calls: string[][]) =>
  calls.findIndex(
    (args) =>
      isRun(args) &&
      !isDetached(args) &&
      appEnvOf(args) === 'APP_ENV=staging' &&
      jobsUrl(args)?.includes('db.invalid') === true,
  );
const appIndex = (calls: string[][], after = -1) =>
  calls.findIndex((args, index) => index > after && isRun(args) && isDetached(args) && args.includes('app:fixture'));

test('jobs/AC-17: the image first starts with an unreachable JOBS_DATABASE_URL (without -d) and must fail', () => {
  const dir = fixture();

  const result = run(dir);

  expect(result.status).toBe(0);
  const calls = dockerCalls(dir);
  const unreachable = unreachableIndex(calls);
  expect(unreachable).toBeGreaterThanOrEqual(0);
  expect(unreachable).toBeLessThan(appIndex(calls));
});

test('jobs/AC-17: an image that starts without an error with an unreachable jobs database turns the script red', () => {
  const dir = fixture();

  const result = run(dir, { unreachableExit: 0 });

  expect(result.status).not.toBe(0);
  expect(existsSync(path.join(dir, 'stubs/browser-started'))).toBe(false);
  expect(appIndex(dockerCalls(dir))).toBe(-1);
});

test('jobs/AC-17: then a Postgres sidecar starts with the image from db/docker/Dockerfile, and the app points to it', () => {
  const dir = fixture();

  const result = run(dir);

  expect(result.status).toBe(0);
  expect(dockerfileImage).toMatch(/^postgres:.+@sha256:/);
  const calls = dockerCalls(dir);
  const sidecar = sidecarIndex(calls);
  expect(sidecar).toBeGreaterThanOrEqual(0);
  const sidecarArgs = calls[sidecar] ?? [];
  expect(isDetached(sidecarArgs)).toBe(true);
  expect(sidecarArgs).toContain('POSTGRES_USER=app_jobs');
  const password = sidecarArgs.find((arg) => arg.startsWith('POSTGRES_PASSWORD='))?.slice('POSTGRES_PASSWORD='.length);
  expect(password).toBeTruthy();
  expect(password).not.toBe('app_jobs');

  // The image is pulled (via timeout) and the sidecar hangs on a non-internal bridge.
  const pull = calls.findIndex((args) => args[0] === 'pull' && args.includes(dockerfileImage));
  expect(pull).toBeGreaterThanOrEqual(0);
  expect(pull).toBeLessThan(sidecar);
  const network = calls.findIndex(
    (args) => args[0] === 'network' && args[1] === 'create' && !args.includes('--internal'),
  );
  expect(network).toBeGreaterThanOrEqual(0);
  expect(network).toBeLessThan(sidecar);

  // The app starts after the sidecar; its JOBS_DATABASE_URL uses app_jobs with the password of the sidecar.
  const app = appIndex(calls, sidecar);
  expect(app).toBeGreaterThan(sidecar);
  const url = jobsUrl(calls[app] ?? []);
  expect(url).toBeDefined();
  const parsed = new URL((url ?? '').slice('JOBS_DATABASE_URL='.length));
  expect(parsed.username).toBe('app_jobs');
  expect(parsed.password).toBe(password);
  expect(parsed.hostname).not.toContain('invalid');
  expect(sidecarArgs).toContain(parsed.hostname);
});

test('jobs/AC-17: the order is: unreachable start, sidecar, app, then the other checks (browser-smoke)', () => {
  const dir = fixture();

  run(dir);

  const calls = dockerCalls(dir);
  const sidecar = sidecarIndex(calls);
  expect(unreachableIndex(calls)).toBeGreaterThanOrEqual(0);
  expect(unreachableIndex(calls)).toBeLessThan(sidecar);
  expect(sidecar).toBeLessThan(appIndex(calls, sidecar));
  expect(existsSync(path.join(dir, 'stubs/browser-started'))).toBe(true);
});

test.each(['local', 'test'] as const)(
  'create-server/AC-16: an image that starts with APP_ENV=%s turns the script red',
  (env) => {
    const dir = fixture();

    const result = run(dir, { refused: { env, exit: 0 } });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`the image starts with APP_ENV=${env}`);
    expect(appIndex(dockerCalls(dir))).toBe(-1);
  },
);

test.each(['local', 'test'] as const)(
  'create-server/AC-16: an image that stops with APP_ENV=%s with another message turns the script red',
  (env) => {
    const dir = fixture();

    const result = run(dir, {
      refused: { env, exit: 1, output: 'Error: startup check: no connection as app_jobs (Error)' },
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      `the image stopped with APP_ENV=${env}, but not with the message of the APP_ENV rule`,
    );
    expect(appIndex(dockerCalls(dir))).toBe(-1);
  },
);
