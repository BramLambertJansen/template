import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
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
const starterScript = readFileSync(path.join(root, 'starter/scripts/check-snapshot.sh'), 'utf8');
const dirs: string[] = [];

const VROEG = '20261008000000_vroeg.sql';
const TUSSEN = '20261009120000_tussen.sql';
const HERNOEMD_VROEG = '20261012000001_vroeg.sql';
const HERNOEMD_TUSSEN = '20261012000002_tussen.sql';
const REGELS = [`${VROEG} ${HERNOEMD_VROEG}`, `${TUSSEN} ${HERNOEMD_TUSSEN}`];
const TS_BESTAND = 'export interface Notes { kleur: string }\n';
const CORE_BESTAND = 'export interface Accounts { name: string }\n';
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
  // The check-snapshot.sh under test; default the one of the template.
  source?: string;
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
  const {
    repo = dump(),
    gen = dump(),
    volgorde = dump(),
    hernoemingen = [],
    coreGen = CORE_BESTAND,
    source = script,
  } = opzet;
  const dir = mkdtempSync(path.join(tmpdir(), 'check-snapshot-volgorde-'));
  dirs.push(dir);
  write(dir, 'scripts/check-snapshot.sh', source);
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

test('account-module/AC-5: if only the core schema differs from the migrations, the check is red', () => {
  const dir = fixture({ coreGen: 'export interface Accounts { name: string; extra: number }\n' });

  const result = run(dir);

  expect(result.status).toBe(1);
  expect(result.stdout).toContain('src/core/api/db/schema.ts');
  expect(result.stdout).toContain('+export interface Accounts { name: string; extra: number }');
  expect(result.stderr).toContain(BESTAANDE_MELDING);
  expect(result.stdout).not.toContain('✓ check:snapshot');
});

// Spec kit-migrations (docs/template/specs/kit-migrations.md), AC-26 to AC-31: the messages of a failing build, in the
// script of the template and in that of the starter. Each message is written here by hand from the spec.
const TEMPLATE_CASE =
  'if it comes from a template release, hold the update back (leave the PR open) until that cause has a fix that can be carried out (docs/nieuwe-app.md, error table)';
const STARTER_CASE =
  'if this PR brings a migration of the kit, also when the one that fails is your own and already on main, the update waits for the kit: leave the PR open and report it as a kit lesson. Nobody edits a migration of the kit or gives it a new timestamp';
const versionOrderMessage = (kitCase: string): string =>
  `✗ check:snapshot: the build in version order fails, so nothing is compared. The first error in the runner output above is the starting point; dbmate does not reach a later migration. If a migration fails that is your own and not on main yet, repair it; ${kitCase}.`;
const arrivalMessage = (kitCase: string): string =>
  `✗ check:snapshot: the build in order of arrival fails (first the existing migrations, then ${VROEG}, ${TUSSEN}) → in production, where the existing migrations are already applied, one of these migrations fails. The first error in the runner output above is the starting point; dbmate does not reach a later migration. If the failing migration is your own and not on main yet, give it a newer timestamp; ${kitCase}.`;

test('kit-migrations/AC-26: if the build in version order fails, the script says so and stops', () => {
  const dir = fixture({ hernoemingen: REGELS });

  const result = run(dir, 'gen');

  expect({ status: result.status, stderr: result.stderr }).toStrictEqual({
    status: 1,
    stderr: `runner: gen fails (simulated)\n${versionOrderMessage(TEMPLATE_CASE)}\n`,
  });
  expect(result.stdout).not.toContain('✓ check:snapshot');
  expect(aanroepen(dir)).toStrictEqual(['gen']);
});

test('kit-migrations/AC-27: if the build in version order leaves no dump, the outcome is that of a failed build', () => {
  const dir = fixture({ hernoemingen: REGELS });
  // A runner that logs the target, ends well and writes nothing.
  write(dir, 'scripts/runner.sh', '#!/bin/bash\nmkdir -p logs\necho "$1" >> logs/runner-aanroepen\n');

  const result = run(dir);

  expect({ status: result.status, stderr: result.stderr }).toStrictEqual({
    status: 1,
    stderr: `${versionOrderMessage(TEMPLATE_CASE)}\n`,
  });
  expect(result.stdout).not.toContain('✓ check:snapshot');
  expect(aanroepen(dir)).toStrictEqual(['gen']);
});

test('kit-migrations/AC-27: if the build in version order leaves an empty dump, the outcome is that of a failed build', () => {
  const dir = fixture({ hernoemingen: REGELS, gen: '' });

  const result = run(dir);

  expect({ status: result.status, stderr: result.stderr }).toStrictEqual({
    status: 1,
    stderr: `${versionOrderMessage(TEMPLATE_CASE)}\n`,
  });
  expect(result.stdout).not.toContain('✓ check:snapshot');
  expect(aanroepen(dir)).toStrictEqual(['gen']);
});

test('kit-migrations/AC-27: an old dump of an earlier run does not count as the dump of this build', () => {
  const dir = fixture();
  expect(run(dir).status).toBe(0);
  expect(readFileSync(path.join(dir, '.runner-output/gen/schema.snapshot.sql'), 'utf8')).toBe(dump());
  // From here on the runner ends well and writes nothing.
  write(dir, 'scripts/runner.sh', '#!/bin/bash\nexit 0\n');

  const result = run(dir);

  expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toStrictEqual({
    status: 1,
    stdout: '',
    stderr: `${versionOrderMessage(TEMPLATE_CASE)}\n`,
  });
});

test.each([
  { dump: 'an empty dump', leave: ': > .runner-output/gen/schema.snapshot.sql' },
  { dump: 'no dump', leave: ':' },
])(
  'kit-migrations/AC-28: if the build in order of arrival leaves $dump, the message is that of a failed build',
  ({ leave }) => {
    const dir = fixture({ hernoemingen: REGELS });
    const second = `if [[ "$1" == gen-volgorde ]]; then ${leave}; exit 0; fi\n`;
    write(
      dir,
      'scripts/runner.sh',
      RUNNER.replace(/^cp /m, () => `${second}cp `),
    );

    const result = run(dir);

    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({
      status: 1,
      stderr: `${arrivalMessage(TEMPLATE_CASE)}\n`,
    });
    expect(result.stdout).not.toContain('✓ check:snapshot');
  },
);

test('kit-migrations/AC-28: a newer timestamp is advised only for a failing migration that is your own and not on main yet', () => {
  const dir = fixture({ hernoemingen: REGELS });

  const result = run(dir, 'gen-volgorde');

  expect(result.status).toBe(1);
  expect(result.stderr).toBe(`runner: gen-volgorde fails (simulated)\n${arrivalMessage(TEMPLATE_CASE)}\n`);
});

test('kit-migrations/AC-29: in the starter a failing build in version order waits for the kit', () => {
  const dir = fixture({ source: starterScript });

  const result = run(dir, 'gen');

  expect({ status: result.status, stderr: result.stderr }).toStrictEqual({
    status: 1,
    stderr: `runner: gen fails (simulated)\n${versionOrderMessage(STARTER_CASE)}\n`,
  });
});

test('kit-migrations/AC-30: in the starter a failing build in order of arrival names the migrations and waits for the kit', () => {
  const dir = fixture({ source: starterScript, hernoemingen: REGELS });

  const result = run(dir, 'gen-volgorde');

  expect(result.status).toBe(1);
  expect(result.stderr).toBe(`runner: gen-volgorde fails (simulated)\n${arrivalMessage(STARTER_CASE)}\n`);
});

test('kit-migrations/AC-31: in the starter two different schemas give the starter text and no advice of a new migration', () => {
  const dir = fixture({ source: starterScript, hernoemingen: REGELS, volgorde: dump({ kleur: 'blauw' }) });

  const result = run(dir);

  expect(result.status).toBe(1);
  expect(result.stderr).toBe(
    `✗ check:snapshot: in order of arrival (first the existing migrations, then ${VROEG}, ${TUSSEN}) the schema differs from the one in version order → one of these migrations and an existing, newer migration touch the same object; give an older migration of your own, not on main yet, a newer timestamp; ${STARTER_CASE}.\n`,
  );
});

const SCHEMA_ERROR_FILE = '.runner-output/gen/schema-error.txt';
const SCHEMA_ERROR_HEADER =
  '✗ check:snapshot: every migration applied, but the schema files could not be generated, so nothing is compared.';
const SCHEMA_ERROR = 'Columns without a branded ID: public.notes.id';

function installFailingGenerator(dir: string, message: string): void {
  write(dir, 'fixture/schema-error.txt', message);
  write(
    dir,
    'scripts/runner.sh',
    `#!/bin/bash
set -euo pipefail
mkdir -p logs .runner-output/gen
echo "$1" >> logs/runner-aanroepen
cp fixture/gen/schema.snapshot.sql .runner-output/gen/schema.snapshot.sql
cp fixture/schema-error.txt .runner-output/gen/schema-error.txt
exit 1
`,
  );
}

describe.each([
  { name: 'template', source: script, kitCase: TEMPLATE_CASE },
  { name: 'starter', source: starterScript, kitCase: STARTER_CASE },
])('schema generation errors in the $name', ({ source, kitCase }) => {
  test('when the schema generator fails, check:snapshot says that every migration applied and repeats the error of the generator', () => {
    const dir = fixture({ source, hernoemingen: REGELS });
    installFailingGenerator(dir, SCHEMA_ERROR);

    const result = run(dir);

    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      `${SCHEMA_ERROR_HEADER}\n  | ${SCHEMA_ERROR}\nFix the cause above and commit the fix.\n`,
    );
    expect(aanroepen(dir)).toStrictEqual(['gen']);
  });

  test('every line of the repeated error has a prefix, so none of them is a workflow command', () => {
    const dir = fixture({ source });
    installFailingGenerator(dir, 'first line\r\n\n::warning::test\rsecond line ##[warning]test');

    const result = run(dir);

    expect(result.status).toBe(1);
    expect(result.stderr.split('\n').slice(1, -2)).toStrictEqual([
      '  | first line',
      '  | ',
      '  | ::warning::test',
      '  | second line # #[warning]test',
    ]);
  });

  test('when the runner fails without an error file of the generator, the message about the build in version order stays the same', () => {
    const dir = fixture({ source });

    const result = run(dir, 'gen');

    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`runner: gen fails (simulated)\n${versionOrderMessage(kitCase)}\n`);

    installFailingGenerator(dir, '');
    const emptyFile = run(dir);

    expect(emptyFile.status).toBe(1);
    expect(emptyFile.stderr).toBe(`${versionOrderMessage(kitCase)}\n`);
  });

  test('an error file of an earlier run does not count', () => {
    const dir = fixture({ source });
    installFailingGenerator(dir, SCHEMA_ERROR);
    expect(run(dir).status).toBe(1);
    expect(readFileSync(path.join(dir, SCHEMA_ERROR_FILE), 'utf8')).toBe(SCHEMA_ERROR);
    write(dir, 'scripts/runner.sh', RUNNER);

    const result = run(dir, 'gen');

    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`runner: gen fails (simulated)\n${versionOrderMessage(kitCase)}\n`);
    expect(() => readFileSync(path.join(dir, SCHEMA_ERROR_FILE), 'utf8')).toThrow(/ENOENT/);
  });
});
