import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';

// Lesson #812: after the second build (`gen-volgorde`) scripts/check-snapshot.sh compares only the SQL dump, so the
// runner starts only `gen-snapshot` there; the first build (`gen`) makes SQL and TypeScript. The real runner.sh runs
// in a fixture repo with a simulated docker that records the service per `compose run` (like
// runner-gen-volgorde.test.ts).
const root = path.join(import.meta.dirname, '../..');
const script = readFileSync(path.join(root, 'scripts/runner.sh'), 'utf8');
const dirs: string[] = [];

const DOCKER = `#!/bin/bash
if [[ "$*" == *" run --rm --build "* ]]; then
  printf '%s\\n' "\${@: -1}" >> "$STUB_DIR/diensten"
fi
`;

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(dir: string, name: string, content: string): void {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function fixture(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'runner-gen-diensten-'));
  dirs.push(dir);
  write(dir, 'scripts/runner.sh', script);
  // An added migration that is older than the existing ones: only then does gen-volgorde run (check-snapshot.sh).
  write(
    dir,
    'scripts/kit/migratie-volgorde.mjs',
    "process.stdout.write('20261008000000_vroeg.sql 20261009000001_vroeg.sql\\n');\n",
  );
  write(dir, 'package.json', '{}');
  write(dir, '.gitignore', 'node_modules/\n.runner-output/\nstubs/\n');
  write(dir, 'db/migrations/20261009000000_baseline.sql', '-- baseline\n');
  write(dir, 'db/migrations/20261008000000_vroeg.sql', '-- vroeg\n');
  mkdirSync(path.join(dir, 'node_modules'));
  const git = spawnSync('git', ['init', '-q'], { cwd: dir, encoding: 'utf8' });
  if (git.status !== 0) throw new Error(git.stderr);
  const add = spawnSync('git', ['add', '.'], { cwd: dir, encoding: 'utf8' });
  if (add.status !== 0) throw new Error(add.stderr);
  write(dir, 'stubs/docker', DOCKER);
  chmodSync(path.join(dir, 'stubs/docker'), 0o755);
  return dir;
}

function services(dir: string, target: string): string[] {
  // Only fixture code and a Docker stub: no real runner override or Docker call.
  const result = spawnSync('bash', ['scripts/runner.sh', target, '--sta-wijzigingen-toe'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      HOME: dir,
      TMPDIR: tmpdir(),
      PATH: `${dir}/stubs:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      STUB_DIR: `${dir}/stubs`,
    },
  });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  const file = path.join(dir, 'stubs/diensten');
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
}

test('lesson #812: gen builds the SQL dump and the TypeScript schema', () => {
  expect(services(fixture(), 'gen')).toStrictEqual(['gen-snapshot', 'gen-schema']);
});

test('lesson #812: gen-volgorde builds only the SQL dump that check:snapshot compares', () => {
  expect(services(fixture(), 'gen-volgorde')).toStrictEqual(['gen-snapshot']);
});
