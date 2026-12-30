import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { fetchSnapshot, writeSnapshot } from '../../scripts/kit/snapshot-from-ci.mjs';

// Lessons #1079 and #1047: the shell side of the cloud route for generated schema files.
// - scripts/check-snapshot.sh prints in CI (GITHUB_ACTIONS=true), on a difference, every generated file in full between
//   markers with sha256, in exactly the form `pnpm db:generate` would write (the \restrict lines out, the
//   version lines in). Not locally: there you simply run `pnpm db:generate`.
// - scripts/db-generate.sh passes `--from-pr <nr>` on to scripts/kit/snapshot-from-ci.mjs and, without a working docker,
//   reports that route instead of a bare compose error.
// Runner, docker and the cut script are simulated, in the style of check-snapshot-order.test.ts.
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
cp fixture/core-schema.ts .runner-output/gen/core-schema.ts
`;
const HELPER_SCRIPT = '';
const CUT_SCRIPT = `import { writeFileSync } from 'node:fs';
writeFileSync('logs/knipscript', JSON.stringify(process.argv.slice(2)));
`;
const NO_DOCKER =
  '#!/bin/bash\necho "Cannot connect to the Docker daemon at unix:///var/run/docker.sock" >&2\nexit 1\n';

function dump(color: string): string {
  return [
    '--',
    '\\restrict key-one',
    '',
    '-- Dumped from database version 17.11',
    '-- Dumped by pg_dump version 17.11',
    '',
    `alter table public.notes alter column kleur set default '${color}';`,
    '\twith a tab',
    '',
    '\\unrestrict key-one',
    '',
  ].join('\n');
}
const WITHOUT_RESTRICT = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !/^\\(un)?restrict /.test(line))
    .join('\n');
const TS_REPO = 'export interface Notes { color: string }\n';
const TS_GEN = 'export interface Notes { color: string; added: number }\n';
const CORE_REPO = 'export interface Accounts { name: string }\n';
const CORE_GEN = 'export interface Accounts { name: string; added: number }\n';
const BOM = String.fromCharCode(0xfeff);
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

function write(dir: string, name: string, content: string): void {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function writeExec(dir: string, name: string, content: string): void {
  write(dir, name, content);
  chmodSync(path.join(dir, name), 0o755);
}

function fixture(gen: { snapshot: string; ts: string; core?: string }): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'snapshot-cloudroute-'));
  dirs.push(dir);
  for (const name of ['scripts/check-snapshot.sh', 'scripts/db-generate.sh'])
    write(dir, name, readFileSync(path.join(root, name), 'utf8'));
  writeExec(dir, 'scripts/runner.sh', RUNNER);
  write(dir, 'scripts/kit/migration-order.mjs', HELPER_SCRIPT);
  write(dir, 'scripts/kit/snapshot-from-ci.mjs', CUT_SCRIPT);
  writeExec(dir, 'bin/docker', NO_DOCKER);
  write(dir, 'db/schema.snapshot.sql', WITHOUT_RESTRICT(dump('red')));
  write(dir, 'src/api/db/schema.ts', TS_REPO);
  write(dir, 'fixture/schema.snapshot.sql', gen.snapshot);
  write(dir, 'fixture/schema.ts', gen.ts);
  write(dir, 'src/core/api/db/schema.ts', CORE_REPO);
  write(dir, 'fixture/core-schema.ts', gen.core ?? CORE_REPO);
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
    const block = (path: string): { hash: string; content: string } => {
      const lines = result.stdout.split('\n');
      const begin = lines.findIndex((line) => line.startsWith(`>>> snapshot-from-ci begin ${path} sha256=`));
      const end = lines.indexOf(`<<< snapshot-from-ci end ${path}`);
      const chunks = lines.slice(begin + 1, end).map((line) => line.replace(`snapshot-from-ci b64 ${path} `, ''));
      expect(chunks.map((chunk) => Number(chunk.split(' ')[0]))).toStrictEqual(chunks.map((_, index) => index));
      const content = Buffer.from(chunks.map((chunk) => chunk.split(' ')[1]).join(''), 'base64').toString('utf8');
      return { hash: lines[begin]?.split('sha256=')[1] ?? '', content };
    };
    const expected = WITHOUT_RESTRICT(snapshot);
    expect(block('db/schema.snapshot.sql')).toStrictEqual({ hash: sha256(expected), content: expected });
    expect(block('src/api/db/schema.ts')).toStrictEqual({ hash: sha256(TS_GEN), content: TS_GEN });
    expect(result.stderr).toBe('');
    expect(result.stdout.split('<<< snapshot-from-ci end src/api/db/schema.ts').at(1)).toContain(
      'pnpm db:generate --from-pr',
    );
  });

  test('the job log (with timestamps and BOM) yields via snapshotBlocks exactly the files of db:generate', async () => {
    // First an assertion: on the base the cut script does not exist, and that must be an assertion, not a load error
    // (job leerpunt-bewijs, lesson #892).
    expect(existsSync(path.join(root, 'scripts/kit/snapshot-from-ci.mjs'))).toBe(true);
    const { snapshotBlocks } = await import('../../scripts/kit/snapshot-from-ci.mjs');
    const snapshot = dump('blue');
    const dir = fixture({ snapshot, ts: TS_GEN });

    const result = run(dir, ['scripts/check-snapshot.sh'], true);
    const log = `${BOM}${`${result.stdout}${result.stderr}`
      .split('\n')
      .map((line) => `2026-11-30T09:12:00.1234567Z ${line}`)
      .join('\n')}`;

    expect(snapshotBlocks(log)).toStrictEqual({
      'db/schema.snapshot.sql': WITHOUT_RESTRICT(snapshot),
      'src/api/db/schema.ts': TS_GEN,
      'src/core/api/db/schema.ts': CORE_REPO,
    });
  });

  test('in CI without a difference: green and no markers', () => {
    const dir = fixture({ snapshot: dump('red'), ts: TS_REPO });

    const result = run(dir, ['scripts/check-snapshot.sh'], true);

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('snapshot-from-ci');
  });

  test('local (without GITHUB_ACTIONS) with a difference: red, but no markers', () => {
    const dir = fixture({ snapshot: dump('blue'), ts: TS_GEN });

    const result = run(dir, ['scripts/check-snapshot.sh'], false);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('pnpm db:generate --from-pr');
    expect(result.stdout).not.toContain('>>> snapshot-from-ci');
  });
});

describe('lesson #1079/#1047: db-generate.sh', () => {
  test('--from-pr <nr> goes to the cut script, without runner', () => {
    const dir = fixture({ snapshot: dump('red'), ts: TS_REPO });

    const result = run(dir, ['scripts/db-generate.sh', '--from-pr', '42'], false);

    expect(result.status).toBe(0);
    expect(existsSync(path.join(dir, 'logs/knipscript'))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(dir, 'logs/knipscript'), 'utf8'))).toStrictEqual(['42']);
    expect(() => readFileSync(path.join(dir, 'logs/runner-aanroepen'), 'utf8')).toThrow();
  });

  test('without a working docker: a message with the cloud route, without runner', () => {
    const dir = fixture({ snapshot: dump('red'), ts: TS_REPO });

    const result = run(dir, ['scripts/db-generate.sh'], false);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('pnpm db:generate --from-pr <nr>');
    expect(() => readFileSync(path.join(dir, 'logs/runner-aanroepen'), 'utf8')).toThrow();
  });
});

// Spec account-module, PR 1: the cloud route carries three generated files. What `pnpm db:generate --from-pr` does after
// the argument (fetchSnapshot, then writeSnapshot), with a fake GitHub Api and a temporary working tree.
const PATHS = ['db/schema.snapshot.sql', 'src/api/db/schema.ts', 'src/core/api/db/schema.ts'];
const HEAD = 'a'.repeat(40);

function apiWith(log: string) {
  const repo = { full_name: 'owner/template' };
  const pr = {
    number: 42,
    merged: false,
    state: 'open',
    base: { ref: 'main', repo },
    head: { ref: 'feat/x', sha: HEAD, repo },
  };
  const run = { id: 9, path: '.github/workflows/ci.yml', status: 'completed', conclusion: 'failure' };
  const job = { id: 101, name: 'gate:slow (check:snapshot)', status: 'completed', conclusion: 'failure' };
  return {
    json: (endpoint: string): unknown => {
      if (endpoint.endsWith('/pulls/42')) return pr;
      return endpoint.includes('/jobs?') ? { jobs: [job] } : { workflow_runs: [run] };
    },
    text: (): string => log,
  };
}

function oldTree(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'snapshot-target-'));
  dirs.push(dir);
  for (const file of PATHS) write(dir, file, 'old\n');
  return dir;
}

const written = (dir: string): string[] => PATHS.map((file) => readFileSync(path.join(dir, file), 'utf8'));

function fetchInto(dir: string, log: string): void {
  writeSnapshot(dir, fetchSnapshot(apiWith(log), { repository: 'owner/template', number: 42, head: HEAD }));
}

test('account-module/AC-6: the log of a red check:snapshot gives the cloud route both schema files', () => {
  const snapshot = dump('blue');
  const ci = run(fixture({ snapshot, ts: TS_GEN, core: CORE_GEN }), ['scripts/check-snapshot.sh'], true);
  const target = oldTree();

  fetchInto(target, ci.stdout);

  expect(written(target)).toStrictEqual([WITHOUT_RESTRICT(snapshot), TS_GEN, CORE_GEN]);
});

test('account-module/AC-6: an older CI log without the core block is refused with "misses"', () => {
  const block = (file: string, text: string): string =>
    `>>> snapshot-from-ci begin ${file} sha256=${sha256(text)}\n${text}<<< snapshot-from-ci end ${file}\n`;
  const log = block('db/schema.snapshot.sql', 'select 1;\n') + block('src/api/db/schema.ts', TS_GEN);
  const target = oldTree();

  expect(() => {
    fetchInto(target, log);
  }).toThrow(/misses[\s\S]*src\/core\/api\/db\/schema\.ts/);
  expect(written(target)).toStrictEqual(['old\n', 'old\n', 'old\n']);
});
