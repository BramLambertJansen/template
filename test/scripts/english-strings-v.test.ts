// Part test of part V (config, CI and shell) of the English conversion of strings and test names (spec
// english-conversion-strings, AC-28, D5, D10, D17, Check rule 7). The fixture `strings/v.json` fixes the file list at
// the part's base: the tracked files of the area with a Dutch `string` or `testName` unit or a recall hit, read with the
// `#`-file units of rule 6, exactly as check d of the shared helper computes it, in byte order. The area is mostly root
// files, which no path prefix expresses, so the fixture's area is `.` (the repository root) and `inArea` below decides:
// every root file except `.env.example`, `scripts/*.sh` and `scripts/*.mjs` directly under `scripts/`, everything under
// `scripts/db/`, `db/init/` and `.github/workflows/`, and the single file `.claude/gates.json` (its `$comment` is
// translated in part V, plan line of docs/english-conversion.md, phase 6, owner 2026-12-08).
// `.env.example` is left out of this part entirely: it is protected (R-SEC-05), the owner's file, which the main session
// may not edit; phase 5 deferred it the same way (plan line "Part V2").
// The shared helper (test/scripts/helpers/english-part.ts) registers the standard checks: the fixture shape, the AC ids
// of each listed file against the base, and one test per check of rule 7: a unkept (no Dutch unit outside the kept list
// at the head), b stale (kept entries that must stay are present), c lost (every AC id of the base still named as a
// whole word), d coverage (the base area gives exactly the listed and deferred files), e recall (no unit at the head
// with a word of the kit list that isDutch misses), f deferred (each entry has a reason and an unticked plan line).
// Template gate: the head checks hold only in the template. `pnpm app:init` rewrites root files of this area:
// `package.json` (name), `README.md` (renamed), `CHANGELOG.md` (replaced by the app changelog, so the AC ids it named at
// the base are gone) and `.claude/gates.json` (the maintenance key removed, approvers set), and an app goes on to own
// its root config and workflows. In an app (and in the copy check:new-resource makes after app:init) the checks read
// nothing and report nothing; no test is skipped.
// The AC-28 extra (K1): `doctorKort` of rails/hooks/lib/werkstraat.mjs, the session-start fold of a doctor run, must
// fold a run with the stack down into one `stack down: …` line (a) for the English line part V makes doctor.sh write,
// (b) still for the Dutch line of the base (fixture strings/v-doctor.json, D14), and (c) for a real
// `scripts/doctor.sh --quick` run in a temporary copy whose `.env.local` points all four ports at closed ports.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { doctorKort } from '../../rails/hooks/lib/werkstraat.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { ROOT, STRINGS_FIXTURES, registerStringsPart } from './helpers/english-part.ts';

const SCRIPTS_TOP = /^scripts\/[^/]+\.(?:sh|mjs)$/;
const DIRECTORIES: readonly string[] = ['scripts/db/', 'db/init/', '.github/workflows/'];

/** The area of part V; `.env.example` is protected (R-SEC-05) and not in this part. */
const inArea = (file: string): boolean =>
  file === '.claude/gates.json' ||
  (!file.includes('/') && file !== '.env.example') ||
  SCRIPTS_TOP.test(file) ||
  DIRECTORIES.some((dir) => file.startsWith(dir));

registerStringsPart({
  letter: 'v',
  ac: 'english-conversion-strings/AC-28',
  kinds: ['string', 'testName'],
  inArea,
  templateGate: true,
});

// --- AC-28 extra: the doctor fold reads both languages (K1) -------------------------------------------------------------

const fold = unsafeCast<(output: string) => string>(doctorKort, 'JS module without types');
const doctorFixture = unsafeCast<{ foldPrefix: string; names: string[]; dutchRun: string[] }>(
  JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'v-doctor.json'), 'utf8')),
  'fixture shape',
);
const NAMES: readonly string[] = doctorFixture.names;
const PORTS: Readonly<Record<string, number>> = { Postgres: 54322, Mailpit: 54324, API: 8787, Web: 5173 };
const HINT = '  → the owner starts the stack with `pnpm dev`';

/** The English `--quick` output with the stack down, as part V makes scripts/doctor.sh write it. */
const englishRun = (): string =>
  NAMES.flatMap((name) => [`✗ ${name} not reachable on 127.0.0.1:${String(PORTS[name] ?? 0)}`, HINT]).join('\n');

/** The folded output is exactly one line with the fold prefix of the fixture, naming the four services in order, without a ✗ or → line. */
function expectOneLine(folded: string): void {
  const lines = folded.split('\n').filter((line) => line !== '');
  expect(lines, folded).toHaveLength(1);
  expect(lines[0], folded).toMatch(new RegExp(`^${doctorFixture.foldPrefix} ${NAMES.join(', ')}\\b`));
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A port that was free a moment ago: bound by the system, then closed again. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return port;
}

/** `scripts/doctor.sh --quick` in a temporary copy whose `.env.local` points the four ports at closed ports. */
async function quickRunWithStackDown(): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const root = mkdtempSync(path.join(tmpdir(), 'english-strings-v-'));
  dirs.push(root);
  mkdirSync(path.join(root, 'scripts'));
  copyFileSync(path.join(ROOT, 'scripts/doctor.sh'), path.join(root, 'scripts/doctor.sh'));
  const keys = ['PG_PORT', 'MAIL_UI_PORT', 'API_PORT', 'WEB_PORT'];
  const ports = new Set<number>();
  while (ports.size < keys.length) ports.add(await closedPort());
  const env = [...ports].map((port, i) => `${keys[i] ?? ''}=${String(port)}`).join('\n');
  writeFileSync(path.join(root, '.env.local'), `${env}\n`);
  const result = spawnSync('bash', [path.join(root, 'scripts/doctor.sh'), '--quick'], { cwd: root, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('english-conversion-strings/AC-28: the session-start fold of a doctor run with the stack down', () => {
  test('english-conversion-strings/AC-28: (a) the English "not reachable" lines with their hints fold into one stack line naming all four', () => {
    expectOneLine(fold(englishRun()));
  });

  test('english-conversion-strings/AC-28: (b) the Dutch "niet bereikbaar" lines of the base still fold into one stack line naming all four', () => {
    expect(doctorFixture.dutchRun.filter((line) => line.startsWith('✗'))).toHaveLength(NAMES.length);
    expectOneLine(fold(doctorFixture.dutchRun.join('\n')));
  });

  test('english-conversion-strings/AC-28: (c) a real doctor.sh --quick run with all four ports closed folds into one stack line naming all four', async () => {
    const run = await quickRunWithStackDown();
    expect(run.status, run.stderr).toBe(0);
    expect(
      run.stdout.split('\n').filter((line) => line.startsWith('✗')),
      run.stdout,
    ).toHaveLength(NAMES.length);
    expectOneLine(fold(run.stdout.trim()));
  });
});
