import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// Lessons #1079 and #1047: the shell side of the cloud route for generated schema files.
// - scripts/check-snapshot.sh prints in CI (GITHUB_ACTIONS=true), on a difference, every generated file in full between
//   markers with sha256, in exactly the form `pnpm db:generate` would write (the \restrict lines out, the
//   version lines in). Not locally: there you simply run `pnpm db:generate`.
// - scripts/db-generate.sh passes `--van-pr <nr>` on to scripts/kit/snapshot-van-ci.mjs and, without a working docker,
//   reports that route instead of a bare compose error.
// Runner, docker and the cut script are simulated, in the style of check-snapshot-volgorde.test.ts.
const root = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const RUNNER = `#!/bin/bash
set -euo pipefail
mkdir -p .runner-output/gen logs
echo "$1" >> logs/runner-aanroepen
cp fixture/schema.snapshot.sql .runner-output/gen/schema.snapshot.sql
cp fixture/schema.ts .runner-output/gen/schema.ts
`;
const HULPSCRIPT = '';
const KNIPSCRIPT = `import { writeFileSync } from 'node:fs';
writeFileSync('logs/knipscript', JSON.stringify(process.argv.slice(2)));
`;
const GEEN_DOCKER =
  '#!/bin/bash\necho "Cannot connect to the Docker daemon at unix:///var/run/docker.sock" >&2\nexit 1\n';

function dump(kleur: string): string {
  return [
    '--',
    '\\restrict key-one',
    '',
    '-- Dumped from database version 17.11',
    '-- Dumped by pg_dump version 17.11',
    '',
    `alter table public.notes alter column kleur set default '${kleur}';`,
    '\twith a tab',
    '',
    '\\unrestrict key-one',
    '',
  ].join('\n');
}
const ZONDER_RESTRICT = (tekst: string): string =>
  tekst
    .split('\n')
    .filter((regel) => !/^\\(un)?restrict /.test(regel))
    .join('\n');
const TS_REPO = 'export interface Notes { color: string }\n';
const TS_GEN = 'export interface Notes { color: string; added: number }\n';
const BOM = String.fromCharCode(0xfeff);
const sha256 = (tekst: string): string => createHash('sha256').update(tekst).digest('hex');

function write(dir: string, name: string, content: string): void {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function writeExec(dir: string, name: string, content: string): void {
  write(dir, name, content);
  chmodSync(path.join(dir, name), 0o755);
}

function fixture(gen: { snapshot: string; ts: string }): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'snapshot-cloudroute-'));
  dirs.push(dir);
  for (const naam of ['scripts/check-snapshot.sh', 'scripts/db-generate.sh'])
    write(dir, naam, readFileSync(path.join(root, naam), 'utf8'));
  writeExec(dir, 'scripts/runner.sh', RUNNER);
  write(dir, 'scripts/kit/migratie-volgorde.mjs', HULPSCRIPT);
  write(dir, 'scripts/kit/snapshot-van-ci.mjs', KNIPSCRIPT);
  writeExec(dir, 'bin/docker', GEEN_DOCKER);
  write(dir, 'db/schema.snapshot.sql', ZONDER_RESTRICT(dump('red')));
  write(dir, 'src/api/db/schema.ts', TS_REPO);
  write(dir, 'fixture/schema.snapshot.sql', gen.snapshot);
  write(dir, 'fixture/schema.ts', gen.ts);
  mkdirSync(path.join(dir, 'logs'));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

function run(dir: string, [script, ...args]: readonly string[], ci: boolean) {
  return spawnSync('bash', [script ?? '', ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 20_000,
    env: {
      HOME: dir,
      TMPDIR: tmpdir(),
      PATH: `${path.join(dir, 'bin')}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      ...(ci ? { GITHUB_ACTIONS: 'true' } : {}),
    },
  });
}

describe('lesson #1079/#1047: check-snapshot.sh prints the generated files between markers', () => {
  test('in CI, with a difference: per file a begin and end marker with the sha256 of what db:generate would write', () => {
    const snapshot = dump('blue');
    const dir = fixture({ snapshot, ts: TS_GEN });

    const result = run(dir, ['scripts/check-snapshot.sh'], true);

    expect(result.status).not.toBe(0);
    const blok = (pad: string): { hash: string; inhoud: string } => {
      const regels = result.stdout.split('\n');
      const begin = regels.findIndex((regel) => regel.startsWith(`>>> snapshot-van-ci begin ${pad} sha256=`));
      const eind = regels.indexOf(`<<< snapshot-van-ci eind ${pad}`);
      const chunks = regels.slice(begin + 1, eind).map((regel) => regel.replace(`snapshot-van-ci b64 ${pad} `, ''));
      expect(chunks.map((chunk) => Number(chunk.split(' ')[0]))).toStrictEqual(chunks.map((_, index) => index));
      const inhoud = Buffer.from(chunks.map((chunk) => chunk.split(' ')[1]).join(''), 'base64').toString('utf8');
      return { hash: regels[begin]?.split('sha256=')[1] ?? '', inhoud };
    };
    const verwacht = ZONDER_RESTRICT(snapshot);
    expect(blok('db/schema.snapshot.sql')).toStrictEqual({ hash: sha256(verwacht), inhoud: verwacht });
    expect(blok('src/api/db/schema.ts')).toStrictEqual({ hash: sha256(TS_GEN), inhoud: TS_GEN });
    expect(result.stderr).toBe('');
    expect(result.stdout.split('<<< snapshot-van-ci eind src/api/db/schema.ts').at(1)).toContain(
      'pnpm db:generate --van-pr',
    );
  });

  test('the job log (with timestamps and BOM) yields via snapshotBlokken exactly the files of db:generate', async () => {
    // First an assertion: on the base the cut script does not exist, and that must be an assertion, not a load error
    // (job leerpunt-bewijs, lesson #892).
    expect(existsSync(path.join(root, 'scripts/kit/snapshot-van-ci.mjs'))).toBe(true);
    const { snapshotBlokken } = await import('../../scripts/kit/snapshot-van-ci.mjs');
    const snapshot = dump('blue');
    const dir = fixture({ snapshot, ts: TS_GEN });

    const result = run(dir, ['scripts/check-snapshot.sh'], true);
    const log = `${BOM}${`${result.stdout}${result.stderr}`
      .split('\n')
      .map((regel) => `2026-11-30T09:12:00.1234567Z ${regel}`)
      .join('\n')}`;

    expect(snapshotBlokken(log)).toStrictEqual({
      'db/schema.snapshot.sql': ZONDER_RESTRICT(snapshot),
      'src/api/db/schema.ts': TS_GEN,
    });
  });

  test('in CI without a difference: green and no markers', () => {
    const dir = fixture({ snapshot: dump('red'), ts: TS_REPO });

    const result = run(dir, ['scripts/check-snapshot.sh'], true);

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('snapshot-van-ci');
  });

  test('local (without GITHUB_ACTIONS) with a difference: red, but no markers', () => {
    const dir = fixture({ snapshot: dump('blue'), ts: TS_GEN });

    const result = run(dir, ['scripts/check-snapshot.sh'], false);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('pnpm db:generate --van-pr');
    expect(result.stdout).not.toContain('>>> snapshot-van-ci');
  });
});

describe('lesson #1079/#1047: db-generate.sh', () => {
  test('--van-pr <nr> goes to the cut script, without runner', () => {
    const dir = fixture({ snapshot: dump('red'), ts: TS_REPO });

    const result = run(dir, ['scripts/db-generate.sh', '--van-pr', '42'], false);

    expect(result.status).toBe(0);
    expect(existsSync(path.join(dir, 'logs/knipscript'))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(dir, 'logs/knipscript'), 'utf8'))).toStrictEqual(['42']);
    expect(() => readFileSync(path.join(dir, 'logs/runner-aanroepen'), 'utf8')).toThrow();
  });

  test('without a working docker: a message with the cloud route, without runner', () => {
    const dir = fixture({ snapshot: dump('red'), ts: TS_REPO });

    const result = run(dir, ['scripts/db-generate.sh'], false);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('pnpm db:generate --van-pr <nr>');
    expect(() => readFileSync(path.join(dir, 'logs/runner-aanroepen'), 'utf8')).toThrow();
  });
});
