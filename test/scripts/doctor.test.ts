import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { doctorShort } from '../../rails/hooks/lib/werkstraat.mjs';

const ROOT = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];
type Options = { stack?: boolean; fail?: string; hooks?: boolean; osRelease?: string | null; repoPath?: string };

function stub(root: string, name: string, body: string) {
  const file = path.join(root, 'bin', name);
  writeFileSync(file, `#!/usr/bin/env bash\nprintf '%s\\n' '${name}' >> "$STUB_LOG"\n${body}\n`);
  chmodSync(file, 0o755);
}

function fixture(options: Options) {
  const root = mkdtempSync(path.join(tmpdir(), 'doctor-'));
  dirs.push(root);
  for (const folder of ['bin', 'scripts', '.git/hooks']) mkdirSync(path.join(root, folder), { recursive: true });
  for (const file of ['mise.toml', 'package.json', 'scripts/doctor.sh', 'scripts/bootstrap.sh'])
    cpSync(path.join(ROOT, file), path.join(root, file));
  if (options.hooks !== false) {
    writeFileSync(path.join(root, '.git/hooks/pre-commit'), '#!/bin/sh\nlefthook run pre-commit\n');
    chmodSync(path.join(root, '.git/hooks/pre-commit'), 0o755);
  }
  writeFileSync(path.join(root, 'log'), '');
  if (options.osRelease !== null)
    writeFileSync(path.join(root, 'os-release'), options.osRelease ?? 'NAME="Ubuntu"\nID=ubuntu\nVERSION_ID="24.04"\n');
  stub(
    root,
    'mise',
    `
if [[ -n "\${STUB_FAIL:-}" && " $* " == *" $STUB_FAIL "* ]]; then exit 3; fi
if [[ "\${1:-}" != exec || "\${4:-}" != --version && "\${4:-}" != version ]]; then exit 0; fi
tool="$3"
if [[ "$tool" == pnpm ]]; then sed -nE 's/.*"packageManager": "pnpm@([^"]+)".*/\\1/p' package.json
else
  version=$(sed -nE 's/^'"$tool"' = "([^"]+)"/\\1/p' mise.toml)
  [[ "$tool" == node ]] && printf v
  printf '%s\\n' "$version"
fi`,
  );
  stub(root, 'sysctl', '[[ "$*" == *max_user_watches* ]] && echo 524288 || echo 0');
  stub(root, 'timeout', '[[ "$STUB_STACK" == up ]]');
  for (const tool of ['bwrap', 'docker']) stub(root, tool, `[[ "$STUB_FAIL" != ${tool} ]]`);
  for (const tool of ['git', 'gh', 'jq', 'socat']) stub(root, tool, 'true');
  return root;
}

function run(script: string, args: string[], options: Options = {}) {
  const root = fixture(options);
  const result = spawnSync('bash', [path.join(root, 'scripts', script), ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...(options.repoPath === undefined ? {} : { DOCTOR_REPO_PATH: options.repoPath }),
      HOME: root,
      PATH: `${root}/bin:/usr/bin:/bin`,
      STUB_LOG: path.join(root, 'log'),
      STUB_STACK: options.stack === true ? 'up' : 'down',
      STUB_FAIL: options.fail ?? '',
      DOCTOR_OS_RELEASE: path.join(root, 'os-release'),
    },
  });
  return { ...result, calls: readFileSync(path.join(root, 'log'), 'utf8').split('\n') };
}

afterEach(() => {
  for (const root of dirs.splice(0)) rmSync(root, { recursive: true, force: true });
});

test('bootstrap and machine check pass without a running app', () => {
  for (const [script, args] of [
    ['doctor.sh', ['--machine']],
    ['bootstrap.sh', []],
  ] satisfies [string, string[]][]) {
    const result = run(script, args);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).not.toContain('not reachable');
    expect(result.calls).not.toContain('timeout');
    expect(result.calls).toContain('docker');
    expect(result.calls).toContain('bwrap');
  }
});

test.each(['node', 'docker', 'bwrap'])('machine check keeps failing on missing prerequisite %s', (fail) => {
  const result = run('doctor.sh', ['--machine'], { fail });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('✗');
});

test('kooi/AC-7: machine check fails when the cage does not shield (ADR 0072)', () => {
  const result = run('doctor.sh', ['--machine'], { fail: '--proef' });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('the cage does not shield');
});

test('missing git hooks stay an installation error', () => {
  const result = run('doctor.sh', ['--machine'], { hooks: false });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('git hooks are missing');
});

test('full doctor still requires all app services', () => {
  const stopped = run('doctor.sh', []);
  expect(stopped.status).toBe(1);
  for (const service of ['Postgres', 'Mailpit', 'API', 'Web'])
    expect(stopped.stdout).toContain(`${service} not reachable`);
  expect(run('doctor.sh', [], { stack: true }).status).toBe(0);
});

test('quick keeps diagnostic exit code zero and starts no machine checks', () => {
  const result = run('doctor.sh', ['--quick']);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('not reachable');
  expect(result.calls).not.toContain('mise');
  expect(result.calls).not.toContain('docker');
});

/** The output of `doctor.sh --quick` with the stack down, one line per service. */
function downRun(): string {
  const result = run('doctor.sh', ['--quick']);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout.split('\n').filter((line) => line.startsWith('✗'))).toHaveLength(4);
  return result.stdout.trim();
}

/** One line that says the stack is down and names the four services. */
function expectStackDown(folded: string): void {
  expect(folded.split('\n'), folded).toHaveLength(1);
  expect(folded).toMatch(/^stack down: Postgres, Mailpit, API, Web\b/);
}

test('english-part-tests-retired/AC-17: a session start folds the doctor run with the stack down into one line', () => {
  expectStackDown(doctorShort(downRun()));
});

test('english-part-tests-retired/AC-18: the Dutch output of an older doctor folds the same way', () => {
  const older = downRun().replaceAll('not reachable', 'niet bereikbaar');

  expect(older).not.toContain('not reachable');
  expectStackDown(doctorShort(older));
});

test('bootstrap stops on a failed installation, without starting doctor', () => {
  const result = run('bootstrap.sh', [], { fail: 'install' });
  expect(result.status).toBe(3);
  expect(result.calls).not.toContain('docker');
  expect(result.calls).not.toContain('bwrap');
});

test.each([{ args: ['--unknown'] }, { args: ['--machine', '--quick'] }])(
  'doctor refuses invalid arguments $args',
  ({ args }) => {
    const result = run('doctor.sh', args);
    expect(result.status).toBe(2);
    expect(result.calls).not.toContain('mise');
  },
);

test.each(['24.04', '26.04'])('machine check accepts Ubuntu %s', (version) => {
  const result = run('doctor.sh', ['--machine'], { osRelease: `ID=ubuntu\nVERSION_ID="${version}"\n` });
  expect(result.status, result.stdout).toBe(0);
  expect(result.stdout).toContain(`✓ Ubuntu ${version}`);
});

test.each([
  { osRelease: 'ID=ubuntu\nVERSION_ID="22.04"\n', label: "'ubuntu 22.04'" },
  { osRelease: 'ID=debian\nVERSION_ID="13"\n', label: "'debian 13'" },
  { osRelease: '', label: "'unknown unknown'" },
])('machine check fails on an unsupported operating system $label', ({ osRelease, label }) => {
  const result = run('doctor.sh', ['--machine'], { osRelease });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain(`✗ operating system ${label} is not supported (Ubuntu 24.04 or 26.04)`);
});

test.each([
  { quoting: 'without quotes', osRelease: 'ID=ubuntu\nVERSION_ID=26.04\n', version: '26.04' },
  { quoting: 'with single quotes', osRelease: "ID='ubuntu'\nVERSION_ID='24.04'\n", version: '24.04' },
  { quoting: 'with double quotes', osRelease: 'ID="ubuntu"\nVERSION_ID="26.04"\n', version: '26.04' },
])('machine check reads os-release values $quoting', ({ osRelease, version }) => {
  const result = run('doctor.sh', ['--machine'], { osRelease });
  expect(result.status, result.stdout).toBe(0);
  expect(result.stdout).toContain(`✓ Ubuntu ${version}`);
});

test.each([
  { osRelease: "ID='debian'\nVERSION_ID='12'\n", label: "'debian 12'" },
  { osRelease: 'VERSION_ID="24.04"\n', label: "'unknown 24.04'" },
  { osRelease: 'ID=ubuntu\n', label: "'ubuntu unknown'" },
])('machine check reports missing or differing fields as $label', ({ osRelease, label }) => {
  const result = run('doctor.sh', ['--machine'], { osRelease });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain(`✗ operating system ${label} is not supported (Ubuntu 24.04 or 26.04)`);
});

test('machine check fails when the os-release file is missing', () => {
  const result = run('doctor.sh', ['--machine'], { osRelease: null });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("✗ operating system 'unknown unknown' is not supported (Ubuntu 24.04 or 26.04)");
});

test('machine check does not execute os-release', () => {
  const result = run('doctor.sh', ['--machine'], {
    osRelease: 'ID=ubuntu\nVERSION_ID="24.04"\nX=$(printf x > executed)\nprintf x > executed\n',
  });
  const root = dirs.at(-1) ?? '';
  expect(result.stdout).toContain('✓ Ubuntu 24.04');
  expect(existsSync(path.join(root, 'executed'))).toBe(false);
});

test('full doctor also checks the operating system', () => {
  const supported = run('doctor.sh', [], { stack: true, osRelease: 'ID=ubuntu\nVERSION_ID="26.04"\n' });
  expect(supported.status, supported.stdout).toBe(0);
  expect(supported.stdout).toContain('✓ Ubuntu 26.04');
  const unsupported = run('doctor.sh', [], { stack: true, osRelease: 'ID=fedora\nVERSION_ID="41"\n' });
  expect(unsupported.status).toBe(1);
  expect(unsupported.stdout).toContain("✗ operating system 'fedora 41' is not supported (Ubuntu 24.04 or 26.04)");
});

test('quick does no operating system check', () => {
  const result = run('doctor.sh', ['--quick'], { osRelease: 'ID=fedora\nVERSION_ID="41"\n' });
  expect(result.status).toBe(0);
  expect(result.stdout).not.toContain('operating system');
  expect(result.stdout).not.toContain('Ubuntu');
});

test.each(['/mnt/c/Users/bmj/code/app', '/mnt/d', '/mnt/c'])(
  'machine check fails on a repo under %s (R-WORK-25)',
  (repoPath) => {
    const result = run('doctor.sh', ['--machine'], { repoPath });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('the repo is on a Windows drive');
  },
);

test.each(['/home/bmj/code/app', '/mnt/wsl/app', '/mnt/cache/app'])(
  'machine check accepts a repo on %s',
  (repoPath) => {
    const result = run('doctor.sh', ['--machine'], { repoPath });
    expect(result.status, result.stdout).toBe(0);
    expect(result.stdout).toContain('the repo is not on a Windows drive');
  },
);
