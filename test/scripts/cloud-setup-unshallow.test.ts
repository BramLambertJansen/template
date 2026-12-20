import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// cloud-setup/unshallow (lesson #1558): scripts/cloud-setup.sh unshallows a shallow clone. Same approach as
// test/scripts/cloud-setup.test.ts: mise, curl and git are stubs on PATH that log their calls; nothing goes over the network.
// The git stub answers `rev-parse --is-shallow-repository` with GIT_SHALLOW (default false) and fails `fetch` with GIT_FETCH_FAIL.
const SCRIPT = path.join(import.meta.dirname, '../../scripts/cloud-setup.sh');
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function stub(dir: string, name: string, body: string) {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
}

function run(extra: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), 'cloud-unshallow-'));
  dirs.push(root);
  const home = path.join(root, 'home');
  const stubs = path.join(root, 'stubs');
  const log = path.join(root, 'log');
  mkdirSync(home);
  mkdirSync(stubs);
  writeFileSync(log, '');
  stub(stubs, 'mise', 'echo "mise $*" >> "$STUB_LOG"\n[[ "$1" != current ]] || echo 9.9.9');
  stub(stubs, 'bwrap', 'true');
  stub(stubs, 'socat', 'true');
  stub(
    stubs,
    'git',
    [
      'echo "git $*" >> "$STUB_LOG"',
      'case "$1" in',
      '  rev-parse) echo "${GIT_SHALLOW:-false}" ;;',
      '  fetch) [[ -z "${GIT_FETCH_FAIL:-}" ]] || exit 128 ;;',
      'esac',
    ].join('\n'),
  );
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: { HOME: home, TMPDIR: tmpdir(), PATH: `${stubs}:/usr/bin:/bin`, STUB_LOG: log, ...extra },
  });
  const aanroepen = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  return {
    status: result.status,
    stderr: result.stderr,
    git: aanroepen.filter((regel) => regel.startsWith('git ')),
    aanroepen,
  };
}

// An explicit refspec, so origin/main is updated also when the clone's fetch refspec does not map main.
const FETCH = 'git fetch --unshallow origin +refs/heads/main:refs/remotes/origin/main';
// The command the notice names for a person to run by hand.
const HINT = 'git fetch --unshallow origin main';

describe('cloud-setup/unshallow', () => {
  test('cloud-setup/unshallow: a shallow clone is unshallowed with an explicit refspec for origin/main', () => {
    const { status, git } = run({ GIT_SHALLOW: 'true' });

    expect(status).toBe(0);
    expect(git).toContain(FETCH);
  });

  test('cloud-setup/unshallow: a full clone runs no fetch at all', () => {
    const { status, git } = run({ GIT_SHALLOW: 'false' });

    expect(status).toBe(0);
    expect(git.filter((regel) => regel.startsWith('git fetch'))).toStrictEqual([]);
  });

  test('cloud-setup/unshallow: a failing fetch gives a ! notice naming the command and the script continues', () => {
    const { status, stderr, aanroepen } = run({ GIT_SHALLOW: 'true', GIT_FETCH_FAIL: '1' });

    expect(status).toBe(0);
    expect(stderr).toContain('! ');
    expect(stderr).toContain(HINT);
    expect(aanroepen).toContain('mise install');
  });

  test('cloud-setup/unshallow: the unshallow happens before the toolchain steps', () => {
    const { aanroepen } = run({ GIT_SHALLOW: 'true' });

    expect(aanroepen.indexOf(FETCH)).toBeGreaterThanOrEqual(0);
    expect(aanroepen.indexOf(FETCH)).toBeLessThan(aanroepen.indexOf('mise trust'));
  });
});
