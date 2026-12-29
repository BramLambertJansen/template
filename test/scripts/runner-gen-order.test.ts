import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';

// template-update PR 2, AC-7: the target `gen-volgorde` of scripts/runner.sh renames the migrations the helper script
// names in the temporary input directory, never in the worktree, and does not trust the lines of the helper script.
// The real runner.sh runs in a fixture repo with a simulated docker (like test/scripts/runner-inputs.test.ts) and a
// simulated helper script that prints fixed lines (fixture/regels.txt) or fails. The real build with dbmate does not
// run here: the docker stub only records which migrations the container would see.
const root = path.join(import.meta.dirname, '../..');
const script = readFileSync(path.join(root, 'scripts/runner.sh'), 'utf8');
const dirs: string[] = [];

const BASE = '20261009000000_baseline.sql';
const EARLY = '20261008000000_vroeg.sql';
const RENAMED = '20261009000001_vroeg.sql';

const DOCKER = `#!/bin/bash
if [[ "$*" == *" run --rm --build "* ]]; then
  test -n "$RUNNER_INPUT_DIR" || exit 91
  ls "$RUNNER_INPUT_DIR/db/migrations" > "$STUB_DIR/migrations"
fi
`;

const HELPER_SCRIPT = `import { existsSync, readFileSync } from 'node:fs';

if (process.env.NODE_OPTIONS !== undefined) process.stdout.write('NODE_OPTIONS reaches the helper script\\n');
if (existsSync('fixture/faalt')) process.exit(3);
if (existsSync('fixture/regels.txt')) process.stdout.write(readFileSync('fixture/regels.txt', 'utf8'));
`;

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(dir: string, name: string, content: string): void {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function fixture(lines?: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'runner-gen-volgorde-'));
  dirs.push(dir);
  write(dir, 'scripts/runner.sh', script);
  write(dir, 'scripts/kit/migratie-volgorde.mjs', HELPER_SCRIPT);
  write(dir, 'package.json', '{}');
  write(dir, '.gitignore', 'node_modules/\n.runner-output/\nstubs/\nfixture/\n');
  write(dir, `db/migrations/${BASE}`, '-- baseline\n');
  write(dir, `db/migrations/${EARLY}`, '-- vroeg\n');
  mkdirSync(path.join(dir, 'node_modules'));
  if (lines !== undefined) write(dir, 'fixture/regels.txt', lines);
  const git = spawnSync('git', ['init', '-q'], { cwd: dir, encoding: 'utf8' });
  if (git.status !== 0) throw new Error(git.stderr);
  const add = spawnSync('git', ['add', '.'], { cwd: dir, encoding: 'utf8' });
  if (add.status !== 0) throw new Error(add.stderr);
  write(dir, 'stubs/docker', DOCKER);
  chmodSync(path.join(dir, 'stubs/docker'), 0o755);
  return dir;
}

function run(dir: string, target: string, extra: Readonly<Record<string, string>> = {}) {
  // Only fixture code and a Docker stub: no real runner override or Docker call.
  return spawnSync('bash', ['scripts/runner.sh', target, '--sta-wijzigingen-toe'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      HOME: dir,
      TMPDIR: tmpdir(),
      PATH: `${dir}/stubs:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      STUB_DIR: `${dir}/stubs`,
      ...extra,
    },
  });
}

// What the container would see in db/migrations; undefined when the runner did not start the container.
function inContainer(dir: string): string[] | undefined {
  const file = path.join(dir, 'stubs/migrations');
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').toSorted() : undefined;
}

function inWorktree(dir: string): string[] {
  return readdirSync(path.join(dir, 'db/migrations')).toSorted();
}

test('template-update/AC-7: gen-volgorde renames the named migration in the input directory and leaves the worktree alone', () => {
  const dir = fixture(`${EARLY} ${RENAMED}\n`);

  const result = run(dir, 'gen-volgorde');

  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(inContainer(dir)).toStrictEqual([BASE, RENAMED]);
  expect(inWorktree(dir)).toStrictEqual([EARLY, BASE]);
  // The worktree does not differ from the index: the rename happened only in the copy.
  expect(spawnSync('git', ['diff', '--name-only', '--', 'db'], { cwd: dir, encoding: 'utf8' }).stdout).toBe('');
});

test('template-update/AC-7: gen renames nothing, even if the helper script would give lines', () => {
  const dir = fixture(`${EARLY} ${RENAMED}\n`);

  const result = run(dir, 'gen');

  expect(result.status).toBe(0);
  expect(inContainer(dir)).toStrictEqual([EARLY, BASE]);
});

test('template-update/AC-7: gen-volgorde does not pass the environment of the caller to the helper script', () => {
  const dir = fixture(`${EARLY} ${RENAMED}\n`);

  const result = run(dir, 'gen-volgorde', { NODE_OPTIONS: '--no-warnings' });

  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(inContainer(dir)).toStrictEqual([BASE, RENAMED]);
});

test.each([
  { testCase: 'a path as source', lines: `../${EARLY} ${RENAMED}\n` },
  { testCase: 'a path as target', lines: `${EARLY} ../${RENAMED}\n` },
  { testCase: 'an absolute path as target', lines: `${EARLY} /tmp/${RENAMED}\n` },
  { testCase: 'a third word', lines: `${EARLY} ${RENAMED} extra\n` },
  { testCase: 'an option as source', lines: `--help ${RENAMED}\n` },
  { testCase: 'another extension', lines: `${EARLY} 20261009000001_vroeg.sh\n` },
  { testCase: 'an empty line between valid lines', lines: `\n${EARLY} ${RENAMED}\n` },
  { testCase: 'a source that is not in the input directory', lines: `20261007000000_weg.sql ${RENAMED}\n` },
  { testCase: 'a target that already exists', lines: `${EARLY} ${BASE}\n` },
  { testCase: 'the same source twice', lines: `${EARLY} ${RENAMED}\n${EARLY} 20261009000002_vroeg.sql\n` },
  { testCase: 'no lines', lines: '' },
])('template-update/AC-7: gen-volgorde stops at $testCase, before the container', ({ lines }) => {
  const dir = fixture(lines);

  const result = run(dir, 'gen-volgorde');

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('gen-volgorde');
  expect(inContainer(dir)).toBeUndefined();
  expect(inWorktree(dir)).toStrictEqual([EARLY, BASE]);
});

test('template-update/AC-7: gen-volgorde stops when the helper script fails, before the container', () => {
  const dir = fixture(`${EARLY} ${RENAMED}\n`);
  write(dir, 'fixture/faalt', '');

  const result = run(dir, 'gen-volgorde');

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('scripts/kit/migratie-volgorde.mjs failed');
  expect(inContainer(dir)).toBeUndefined();
});
