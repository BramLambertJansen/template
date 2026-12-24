import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// template-update PR 2, AC-7, level 2 (docs/template/specs/template-update.md): scripts/check-snapshot.sh runs the second
// build (`runner.sh gen-volgorde`) only when the helper script names migrations that are older than an existing one, and
// then compares the two schema dumps. The real dbmate build runs only in the runner; here runner and helper script are
// simulated.
//
// Choice of simulated helper script: `scripts/kit/migratie-volgorde.mjs` in the fixture prints fixed lines
// `<naam> <nieuwe naam>` (from fixture/hernoemingen.txt). The real helper script would demand a git history with
// origin/main and a second copy of check-migrations.mjs and check-core.mjs, and is already tested in
// test/rails/migratie-volgorde.test.ts (selection, new names, output form). This file tests what only the shell script
// does: when the second build runs, how the dumps are compared, and what the message says.
//
// Choice of simulated runner: `scripts/runner.sh <doel>` writes the fixed `schema.snapshot.sql` and `schema.ts` of
// fixture/<doel>/ to `.runner-output/gen/` (for `gen` and `gen-volgorde` both the same directory, as the real runner does
// for `gen`) and writes the target to logs/runner-aanroepen. The script must therefore secure the first dump before it
// starts the second build; a script that forgets that compares the second dump with itself and turns red in 'both dumps
// differ'.
// With STUB_FAALT=<doel> the runner ends for that target with exit code 1 and writes nothing.
const root = path.join(import.meta.dirname, '../..');
const script = readFileSync(path.join(root, 'scripts/check-snapshot.sh'), 'utf8');
const dirs: string[] = [];

const VROEG = '20261008000000_vroeg.sql';
const TUSSEN = '20261009120000_tussen.sql';
const HERNOEMD_VROEG = '20261012000001_vroeg.sql';
const HERNOEMD_TUSSEN = '20261012000002_tussen.sql';
const REGELS = [`${VROEG} ${HERNOEMD_VROEG}`, `${TUSSEN} ${HERNOEMD_TUSSEN}`];
const TS_BESTAND = 'export interface Notes { kleur: string }\n';
const CORE_BESTAND = 'export interface Accounts { naam: string }\n';
const BESTAANDE_MELDING = 'generated files differ from the migrations';

const RUNNER = `#!/bin/bash
set -euo pipefail
doel="$1"
mkdir -p logs
echo "$doel" >> logs/runner-aanroepen
if [[ "\${STUB_FAALT:-}" == "$doel" ]]; then
  echo "runner: $doel fails (simulated)" >&2
  exit 1
fi
mkdir -p .runner-output/gen
cp "fixture/$doel/schema.snapshot.sql" .runner-output/gen/schema.snapshot.sql
cp "fixture/$doel/schema.ts" .runner-output/gen/schema.ts
cp "fixture/$doel/core-schema.ts" .runner-output/gen/core-schema.ts
`;

const HULPSCRIPT = `import { existsSync, readFileSync } from 'node:fs';

if (existsSync('fixture/hernoemingen.txt')) process.stdout.write(readFileSync('fixture/hernoemingen.txt', 'utf8'));
`;

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface DumpOpties {
  sleutel?: string;
  versie?: string;
  kleur?: string;
}

// A schema dump in the form of pg_dump 17: the unstable lines (\restrict, \unrestrict, the two version lines) and one real
// line.
function dump({ sleutel = 'key-one', versie = '17.11', kleur = 'rood' }: DumpOpties = {}): string {
  return [
    '--',
    '-- PostgreSQL database dump',
    '--',
    '',
    `\\restrict ${sleutel}`,
    '',
    `-- Dumped from database version ${versie}`,
    `-- Dumped by pg_dump version ${versie}`,
    '',
    `alter table public.notes alter column kleur set default '${kleur}';`,
    '',
    `\\unrestrict ${sleutel}`,
    '',
  ].join('\n');
}

interface Opzet {
  repo?: string;
  gen?: string;
  volgorde?: string;
  hernoemingen?: readonly string[];
  // The core schema that the runner generates; default equal to the committed one.
  coreGen?: string;
}

function write(dir: string, name: string, content: string): void {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function git(dir: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: dir,
    stdio: 'ignore',
  });
}

// A git repo with the real check-snapshot.sh, the fixed dumps per target and the simulated runner and helper script.
function fixture(opzet: Opzet = {}): string {
  const { repo = dump(), gen = dump(), volgorde = dump(), hernoemingen = [], coreGen = CORE_BESTAND } = opzet;
  const dir = mkdtempSync(path.join(tmpdir(), 'check-snapshot-volgorde-'));
  dirs.push(dir);
  write(dir, 'scripts/check-snapshot.sh', script);
  write(dir, 'scripts/runner.sh', RUNNER);
  chmodSync(path.join(dir, 'scripts/runner.sh'), 0o755);
  write(dir, 'scripts/kit/migratie-volgorde.mjs', HULPSCRIPT);
  write(dir, 'db/schema.snapshot.sql', repo);
  write(dir, 'src/api/db/schema.ts', TS_BESTAND);
  write(dir, 'src/core/api/db/schema.ts', CORE_BESTAND);
  write(dir, 'fixture/gen/core-schema.ts', coreGen);
  write(dir, 'fixture/gen-volgorde/core-schema.ts', coreGen);
  write(dir, 'fixture/gen/schema.snapshot.sql', gen);
  write(dir, 'fixture/gen/schema.ts', TS_BESTAND);
  write(dir, 'fixture/gen-volgorde/schema.snapshot.sql', volgorde);
  write(dir, 'fixture/gen-volgorde/schema.ts', TS_BESTAND);
  if (hernoemingen.length > 0) write(dir, 'fixture/hernoemingen.txt', `${hernoemingen.join('\n')}\n`);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'fixture');
  return dir;
}

function run(dir: string, faalt?: string) {
  return spawnSync('bash', ['scripts/check-snapshot.sh'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 20_000,
    env: {
      HOME: dir,
      TMPDIR: tmpdir(),
      PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
      STUB_FAALT: faalt ?? '',
    },
  });
}

function aanroepen(dir: string): string[] {
  try {
    return readFileSync(path.join(dir, 'logs/runner-aanroepen'), 'utf8').trim().split('\n');
  } catch {
    return [];
  }
}

test('template-update/AC-7: without an older added migration only the normal build runs and the check is green', () => {
  const dir = fixture();

  const result = run(dir);

  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(result.stdout).toContain('✓ check:snapshot');
  expect(aanroepen(dir)).toStrictEqual(['gen']);
});

test('template-update/AC-7: with an older added migration gen and then gen-volgorde run; equal dumps are green', () => {
  const dir = fixture({ hernoemingen: REGELS });

  const result = run(dir);

  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(result.stdout).toContain('✓ check:snapshot');
  expect(aanroepen(dir)).toStrictEqual(['gen', 'gen-volgorde']);
});

test('template-update/AC-7: if the dumps differ, the check is red with the names and the order of arrival', () => {
  const dir = fixture({ hernoemingen: REGELS, volgorde: dump({ kleur: 'blauw' }) });

  const result = run(dir);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(VROEG);
  expect(result.stderr).toContain(TUSSEN);
  expect(result.stderr).toMatch(/order of arrival/);
  expect(result.stderr).toMatch(/schema differs/);
  expect(aanroepen(dir)).toStrictEqual(['gen', 'gen-volgorde']);
});

// Design choice: the \restrict key and the version lines of Postgres and pg_dump are unstable and do not count in the
// comparison of the two dumps either (as in the comparison with db/schema.snapshot.sql).
test('template-update/AC-7: dumps that differ only in the unstable lines are green', () => {
  const dir = fixture({ hernoemingen: REGELS, volgorde: dump({ sleutel: 'key-two', versie: '17.12' }) });

  const result = run(dir);

  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(aanroepen(dir)).toStrictEqual(['gen', 'gen-volgorde']);
});

test('template-update/AC-7: if gen-volgorde fails, the check is red with the names of the migrations', () => {
  const dir = fixture({ hernoemingen: REGELS });

  const result = run(dir, 'gen-volgorde');

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(VROEG);
  expect(result.stderr).toContain(TUSSEN);
  expect(result.stderr).toMatch(/order of arrival/);
  expect(result.stdout).not.toContain('✓ check:snapshot');
  expect(aanroepen(dir)).toStrictEqual(['gen', 'gen-volgorde']);
});

// Design choice: the existing comparison of the first dump with db/schema.snapshot.sql stays, with the same message, also
// when there is an older migration and the two dumps are equal.
test.each([
  { geval: 'without an older added migration', hernoemingen: [] },
  { geval: 'with an older added migration', hernoemingen: REGELS },
])(
  'template-update/AC-7: if the first dump differs from db/schema.snapshot.sql, the check is red $geval',
  ({ hernoemingen }) => {
    const afwijkend = dump({ kleur: 'green' });
    const dir = fixture({ hernoemingen, gen: afwijkend, volgorde: afwijkend });

    const result = run(dir);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(BESTAANDE_MELDING);
    expect(result.stdout).not.toContain('✓ check:snapshot');
  },
);

// Lesson #810: if the build fails in order of arrival, dbmate reaches no later migration; the advice "nieuwe migratie"
// does not help then. With two complete, different schemas that advice does stay.
test('lesson #810: if the build fails, the message points to the first error and holds the update back', () => {
  const dir = fixture({ hernoemingen: REGELS });

  const result = run(dir, 'gen-volgorde');

  expect(result.status).not.toBe(0);
  expect(result.stderr).toMatch(/first error/);
  expect(result.stderr).toMatch(/hold the update back/);
  expect(result.stderr).toMatch(/newer timestamp/);
});

test('lesson #810: if the build fails, the message advises no new migration at the end', () => {
  const dir = fixture({ hernoemingen: REGELS });

  const result = run(dir, 'gen-volgorde');

  expect(result.status).not.toBe(0);
  expectAbsent(result.stderr, /new migration/i, {
    recognizes: ['record it in a new migration', 'A New Migration'],
    allows: ['the first error in the runner output', 'hold the update back', 'dbmate does not reach a later migration'],
  });
});

test('lesson #810: if the schemas differ, the advice of a new migration stays', () => {
  const dir = fixture({ hernoemingen: REGELS, volgorde: dump({ kleur: 'blauw' }) });

  const result = run(dir);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toMatch(/schema differs/);
  expect(result.stderr).toMatch(/new migration/);
});

test.each([
  { geval: 'without an older added migration', hernoemingen: [] },
  { geval: 'with an older added migration', hernoemingen: REGELS },
])('account-module/AC-5: if only the core schema differs from the migrations, the check is red $geval', (rij) => {
  const coreGen = 'export interface Accounts { naam: string; extra: number }\n';
  const dir = fixture({ hernoemingen: rij.hernoemingen, coreGen });

  const result = run(dir);

  expect(result.status).toBe(1);
  expect(result.stdout).toContain('src/core/api/db/schema.ts');
  expect(result.stdout).toContain('+export interface Accounts { naam: string; extra: number }');
  expect(result.stderr).toContain(BESTAANDE_MELDING);
  expect(result.stdout).not.toContain('✓ check:snapshot');
});
