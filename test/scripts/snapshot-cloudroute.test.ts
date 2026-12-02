import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// Leerpunten #1079 en #1047: de shellkant van de cloudroute voor gegenereerde schemabestanden.
// - scripts/check-snapshot.sh drukt in CI (GITHUB_ACTIONS=true) bij een verschil elk gegenereerd bestand volledig af tussen
//   markers met sha256, in precies de vorm die `pnpm db:generate` zou schrijven (de \restrict-regels eruit, de
//   versieregels erin). Lokaal niet: daar draai je gewoon `pnpm db:generate`.
// - scripts/db-generate.sh geeft `--van-pr <nr>` door aan scripts/kit/snapshot-van-ci.mjs en meldt zonder werkende docker
//   die route in plaats van een kale compose-fout.
// Runner, docker en het knipscript zijn nagebootst, in de stijl van check-snapshot-volgorde.test.ts.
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
    '\\restrict sleutel-een',
    '',
    '-- Dumped from database version 17.11',
    '-- Dumped by pg_dump version 17.11',
    '',
    `alter table public.notes alter column kleur set default '${kleur}';`,
    '\tmet een tab',
    '',
    '\\unrestrict sleutel-een',
    '',
  ].join('\n');
}
const ZONDER_RESTRICT = (tekst: string): string =>
  tekst
    .split('\n')
    .filter((regel) => !/^\\(un)?restrict /.test(regel))
    .join('\n');
const TS_REPO = 'export interface Notes { kleur: string }\n';
const TS_GEN = 'export interface Notes { kleur: string; nieuw: number }\n';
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
  write(dir, 'db/schema.snapshot.sql', ZONDER_RESTRICT(dump('rood')));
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

describe('leerpunt #1079/#1047: check-snapshot.sh drukt de gegenereerde bestanden af tussen markers', () => {
  test('in CI, met een verschil: per bestand begin- en eindmarker met de sha256 van wat db:generate zou schrijven', () => {
    const snapshot = dump('blauw');
    const dir = fixture({ snapshot, ts: TS_GEN });

    const result = run(dir, ['scripts/check-snapshot.sh'], true);

    expect(result.status).not.toBe(0);
    const verwacht = ZONDER_RESTRICT(snapshot);
    expect(result.stdout).toContain(
      `>>> snapshot-van-ci begin db/schema.snapshot.sql sha256=${sha256(verwacht)}\n${verwacht}<<< snapshot-van-ci eind db/schema.snapshot.sql\n`,
    );
    expect(result.stdout).toContain(
      `>>> snapshot-van-ci begin src/api/db/schema.ts sha256=${sha256(TS_GEN)}\n${TS_GEN}<<< snapshot-van-ci eind src/api/db/schema.ts\n`,
    );
    expect(result.stderr).toContain('pnpm db:generate --van-pr');
  });

  test('de joblog (met tijdstempels en BOM) levert via snapshotBlokken precies de bestanden van db:generate op', async () => {
    // Eerst een assertie: op de basis bestaat het knipscript niet, en dat moet een assertie zijn, geen laadfout
    // (job leerpunt-bewijs, leerpunt #892).
    expect(existsSync(path.join(root, 'scripts/kit/snapshot-van-ci.mjs'))).toBe(true);
    const { snapshotBlokken } = await import('../../scripts/kit/snapshot-van-ci.mjs');
    const snapshot = dump('blauw');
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

  test('in CI zonder verschil: groen en geen markers', () => {
    const dir = fixture({ snapshot: dump('rood'), ts: TS_REPO });

    const result = run(dir, ['scripts/check-snapshot.sh'], true);

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('snapshot-van-ci');
  });

  test('lokaal (zonder GITHUB_ACTIONS) met een verschil: rood, maar geen markers', () => {
    const dir = fixture({ snapshot: dump('blauw'), ts: TS_GEN });

    const result = run(dir, ['scripts/check-snapshot.sh'], false);

    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toContain('>>> snapshot-van-ci');
  });
});

describe('leerpunt #1079/#1047: db-generate.sh', () => {
  test('--van-pr <nr> gaat naar het knipscript, zonder runner', () => {
    const dir = fixture({ snapshot: dump('rood'), ts: TS_REPO });

    const result = run(dir, ['scripts/db-generate.sh', '--van-pr', '42'], false);

    expect(result.status).toBe(0);
    expect(existsSync(path.join(dir, 'logs/knipscript'))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(dir, 'logs/knipscript'), 'utf8'))).toStrictEqual(['42']);
    expect(() => readFileSync(path.join(dir, 'logs/runner-aanroepen'), 'utf8')).toThrow();
  });

  test('zonder werkende docker: een melding met de cloudroute, zonder runner', () => {
    const dir = fixture({ snapshot: dump('rood'), ts: TS_REPO });

    const result = run(dir, ['scripts/db-generate.sh'], false);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('pnpm db:generate --van-pr <nr>');
    expect(() => readFileSync(path.join(dir, 'logs/runner-aanroepen'), 'utf8')).toThrow();
  });
});
