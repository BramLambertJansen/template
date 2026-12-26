import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Spec kit-schema-from-ci: a fixture app as the starter has it, with the real shell scripts of the starter and a
// simulated runner. `scripts/runner.sh <target>` copies fixture/<target>/ to .runner-output/gen.
export const ROOT = path.join(import.meta.dirname, '../..');
export const SNAPSHOT = 'db/schema.snapshot.sql';
export const SCHEMA = 'src/api/db/schema.ts';
export const CORE = 'src/core/api/db/schema.ts';
export const GENERATED = [SNAPSHOT, SCHEMA, CORE] as const;
const INPUTS = ['db/migrations', 'db/ids.json', 'db/init', 'scripts/db', 'scripts/db-introspect.mjs'];

export function write(root: string, name: string, content: string): void {
  const file = path.join(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

export function writeExec(root: string, name: string, content: string): void {
  write(root, name, content);
  chmodSync(path.join(root, name), 0o755);
}

export function tempDir(prefix: string): string {
  return realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
}

export function git(repo: string, ...args: string[]): string {
  const config = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false'];
  return execFileSync('git', [...config, ...args], {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { HOME: repo, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' },
  });
}

export function commitAll(repo: string): void {
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'fixture');
}

export const headOf = (repo: string): string => git(repo, 'rev-parse', 'HEAD').trim();
export const inputIds = (repo: string): string[] =>
  git(repo, 'rev-parse', ...INPUTS.map((name) => `HEAD:${name}`))
    .trim()
    .split('\n');

// The dump of pg_dump, with what may not get lost on the way: a tab, trailing spaces, a line that looks like a
// workflow command, a line with the prefix of the blocks and text outside ASCII.
export function dump(colour: string): string {
  return [
    '--',
    '\\restrict key-one',
    '',
    '-- Dumped from database version 17.11',
    '-- Dumped by pg_dump version 17.11',
    '',
    `alter table public.notes alter column kleur set default '${colour}';`,
    `comment on table public.notes is 'café, a table with a long comment so that the block has several lines';`,
    '\twith a tab and trailing spaces   ',
    '::error::not a command',
    'schema-from-ci b64 db/schema.snapshot.sql 0 AAAA',
    '',
    '\\unrestrict key-one',
    '',
  ].join('\n');
}

/** What db:generate writes from a dump: without the \restrict lines, with the version lines. */
export const withoutRestrict = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !/^\\(un)?restrict /.test(line))
    .join('\n');

export const OLD = {
  [SNAPSHOT]: withoutRestrict(dump('red')),
  [SCHEMA]: 'export interface Notes { colour: string }\n',
  [CORE]: `export interface Accounts { name: string }\n// ${'the core schema of the kit '.repeat(5)}\n`,
};
// schema.ts without a final newline: the bytes count, not the lines.
export const NEW = {
  [SNAPSHOT]: withoutRestrict(dump('blue')),
  [SCHEMA]: `export interface Notes { colour: string; added: number }\n// ${'é and more '.repeat(12)}`,
  [CORE]: OLD[CORE],
};

const RUNNER = `#!/bin/bash
set -euo pipefail
target="$1"
mkdir -p logs
echo "$target" >> logs/runner-calls
if [[ "\${STUB_FAILS:-}" == "$target" ]]; then
  echo "runner: $target fails (simulated)" >&2
  exit 1
fi
mkdir -p .runner-output/gen
cp "fixture/$target/schema.snapshot.sql" .runner-output/gen/schema.snapshot.sql
cp "fixture/$target/schema.ts" .runner-output/gen/schema.ts
cp "fixture/$target/core-schema.ts" .runner-output/gen/core-schema.ts
`;

const ARRIVAL = `import { existsSync, readFileSync } from 'node:fs';
if (existsSync('fixture/renames.txt')) process.stdout.write(readFileSync('fixture/renames.txt', 'utf8'));
`;

export interface Generated {
  snapshot: string;
  schema: string;
  core: string;
}

export const GENERATED_NEW: Generated = { snapshot: dump('blue'), schema: NEW[SCHEMA], core: NEW[CORE] };

export function setRunnerOutput(repo: string, target: string, output: Generated): void {
  write(repo, `fixture/${target}/schema.snapshot.sql`, output.snapshot);
  write(repo, `fixture/${target}/schema.ts`, output.schema);
  write(repo, `fixture/${target}/core-schema.ts`, output.core);
}

/** A committed app in `repo`: the old generated files, inputs, the starter scripts and the simulated runner. */
export function createApp(repo: string): void {
  for (const name of ['scripts/check-snapshot.sh', 'scripts/db-generate.sh', 'scripts/kit/schema-from-ci.mjs'])
    write(repo, name, readFileSync(path.join(ROOT, 'starter', name), 'utf8'));
  writeExec(repo, 'scripts/runner.sh', RUNNER);
  write(repo, 'scripts/kit/migratie-volgorde.mjs', ARRIVAL);
  write(repo, 'db/migrations/20260101000000_init.sql', 'create table public.notes (kleur text);\n');
  write(repo, 'db/ids.json', '{ "notes": "NoteId" }\n');
  write(repo, 'db/init/roles.sql', 'create role app_user;\n');
  write(repo, 'scripts/db/gen.sh', 'echo gen\n');
  write(repo, 'scripts/db-introspect.mjs', 'export {};\n');
  for (const file of GENERATED) write(repo, file, OLD[file]);
  setRunnerOutput(repo, 'gen', GENERATED_NEW);
  setRunnerOutput(repo, 'gen-volgorde', GENERATED_NEW);
  git(repo, 'init', '-q', '-b', 'main');
  commitAll(repo);
}

export interface ScriptRun {
  repo: string;
  script: 'scripts/check-snapshot.sh' | 'scripts/db-generate.sh';
  env?: Record<string, string>;
  bin?: string;
}

export function runShell({ repo, script, env = {}, bin }: ScriptRun) {
  const system = `${path.dirname(process.execPath)}:/usr/bin:/bin`;
  return spawnSync('bash', [script], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 20_000,
    env: {
      HOME: repo,
      TMPDIR: tmpdir(),
      GIT_CONFIG_NOSYSTEM: '1',
      PATH: bin === undefined ? system : `${bin}:${system}`,
      ...env,
    },
  });
}
