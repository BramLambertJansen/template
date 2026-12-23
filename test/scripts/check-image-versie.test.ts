import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { TEMPLATE_VERSION } from '../../src/core/shared/template-version.ts';

// Spec release-versie (docs/template/specs/release-versie.md), AC-9: scripts/check-image.sh compares `version` from
// GET /api/health with TEMPLATE_VERSION from the source file; with EXPECT_BUILD_SHA it demands that `build`, without it
// demands that `build` is missing. With a simulated docker and curl (the shape of check-image-inputs.test.ts): no
// container starts.
const ROOT = path.join(import.meta.dirname, '../..');
const VERSION_FILE = 'src/core/shared/template-version.ts';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function stub(dir: string, name: string, content: string) {
  const file = path.join(dir, 'stubs', name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `#!/bin/bash\nset -euo pipefail\n${content}\n`);
  chmodSync(file, 0o755);
}

function fixture(options: { versionFile?: string | null } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-image-versie-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  cpSync(path.join(ROOT, 'scripts/check-image.sh'), path.join(dir, 'scripts/check-image.sh'));
  // The script reads the Postgres image for the jobs sidecar from db/docker/Dockerfile (spec achtergrondtaken, jobs/AC-17).
  mkdirSync(path.join(dir, 'db/docker'), { recursive: true });
  cpSync(path.join(ROOT, 'db/docker/Dockerfile'), path.join(dir, 'db/docker/Dockerfile'));
  if (options.versionFile !== null) {
    mkdirSync(path.dirname(path.join(dir, VERSION_FILE)), { recursive: true });
    writeFileSync(
      path.join(dir, VERSION_FILE),
      options.versionFile ?? readFileSync(path.join(ROOT, VERSION_FILE), 'utf8'),
    );
  }
  stub(
    dir,
    'docker',
    `if [[ "$1" == run && "$*" == *"--entrypoint id"* ]]; then echo 1000; exit 0; fi
# The APP_ENV rule (spec create-server, AC-16): the image refuses local and test; the last -e APP_ENV wins.
app_env=''
for arg in "$@"; do
  if [[ "$arg" == APP_ENV=* ]]; then app_env="\${arg#APP_ENV=}"; fi
done
if [[ "$1" == run && ( "$app_env" == local || "$app_env" == test ) ]]; then echo '- APP_ENV: local and test are refused when NODE_ENV is production' >&2; exit 1; fi
# The startup check (spec achtergrondtaken, jobs/AC-17): in the foreground with an unreachable jobs database the image stops.
if [[ "$1" == run && " $* " != *" -d "* && "$*" == *"JOBS_DATABASE_URL=postgres://app_jobs:"*"@db.invalid"* ]]; then echo 'opstartcontrole: geen verbinding als app_jobs (Error)' >&2; exit 1; fi
if [[ "$1" == inspect ]]; then
  if [[ "$*" == *State.ExitCode* ]]; then echo 0; else echo PATH=/usr/bin; fi
fi
exit 0`,
  );
  stub(
    dir,
    'curl',
    `case "\${!#}" in
  */api/health) printf '%s' "$STUB_HEALTH" ;;
  */api/ready) printf 503 ;;
  */admin/accounts) printf "content-security-policy: default-src 'self'\\ncache-control: no-cache\\n" ;;
  */assets/*) printf 'cache-control: public, max-age=31536000, immutable\\n' ;;
  */api/bestaat-niet) printf '{"code":"NOT_FOUND","requestId":"fixture"}' ;;
  */) printf '<script src="/assets/fixture.js"></script>' ;;
  *) echo 'unexpected curl call' >&2; exit 97 ;;
esac`,
  );
  return dir;
}

function run(dir: string, health: string, expectBuildSha?: string) {
  return spawnSync('bash', ['scripts/check-image.sh', 'app:fixture'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      HOME: dir,
      TMPDIR: tmpdir(),
      PATH: `${dir}/stubs:/usr/bin:/bin`,
      STUB_HEALTH: health,
      ...(expectBuildSha === undefined ? {} : { EXPECT_BUILD_SHA: expectBuildSha }),
    },
  });
}

const body = (fields: Record<string, unknown>) => JSON.stringify(fields);
const OK = body({ ok: true, version: TEMPLATE_VERSION });
const OK_BUILD = body({ ok: true, version: TEMPLATE_VERSION, build: 'abc1234' });

test('release-versie/AC-9: succeeds with ok and the version from the source file, without EXPECT_BUILD_SHA', () => {
  const result = run(fixture(), OK);

  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(result.stdout).toContain(`version ${TEMPLATE_VERSION}`);
  expect(result.stdout).toContain('✓ stopped cleanly after SIGTERM');
});

test('release-versie/AC-9: an empty EXPECT_BUILD_SHA counts as not set', () => {
  expect(run(fixture(), OK, '').status).toBe(0);
  expect(run(fixture(), OK_BUILD, '').status).toBe(1);
});

test.each([
  ['another version', body({ ok: true, version: '9.9.9' })],
  ['a missing version', body({ ok: true })],
  ['a version with a prefix', body({ ok: true, version: `v${TEMPLATE_VERSION}` })],
  ['ok false', body({ ok: false, version: TEMPLATE_VERSION })],
  ['an empty response', ''],
])('release-versie/AC-9: fails with %s', (_case, health) => {
  const result = run(fixture(), health);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('GET /api/health');
  expect(result.stdout).not.toContain('✓ liveness');
});

test('release-versie/AC-9: fails when build is present without EXPECT_BUILD_SHA', () => {
  const result = run(fixture(), OK_BUILD);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('build');
  expect(result.stdout).not.toContain('✓ liveness');
});

test('release-versie/AC-9: with EXPECT_BUILD_SHA=abc1234 it succeeds with build abc1234', () => {
  const result = run(fixture(), OK_BUILD, 'abc1234');

  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('build abc1234');
});

test.each([
  ['without build', OK],
  ['with another build', body({ ok: true, version: TEMPLATE_VERSION, build: 'def5678' })],
  ['with a longer build', body({ ok: true, version: TEMPLATE_VERSION, build: 'abc12345' })],
  ['with the right build and another version', body({ ok: true, version: '9.9.9', build: 'abc1234' })],
])('release-versie/AC-9: with EXPECT_BUILD_SHA=abc1234 it fails %s', (_case, health) => {
  const result = run(fixture(), health, 'abc1234');

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('GET /api/health');
  expect(result.stdout).not.toContain('✓ liveness');
});

test('release-versie/AC-9: the expected version comes from the source file, not from the script', () => {
  const dir = fixture({ versionFile: "export const TEMPLATE_VERSION = '7.8.9';\n" });

  expect(run(dir, body({ ok: true, version: '7.8.9' })).status).toBe(0);
  expect(run(dir, OK).status).toBe(1);
});

test('release-versie/AC-9: without the source file the script stops with a message that names the file', () => {
  const result = run(fixture({ versionFile: null }), OK);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(VERSION_FILE);
});
