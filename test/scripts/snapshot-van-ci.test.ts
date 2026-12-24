import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  GEGENEREERD,
  JOB,
  argumenten,
  haalSnapshot,
  schrijfSnapshot,
  snapshotBlokken,
} from '../../scripts/kit/snapshot-van-ci.mjs';

// Lessons #1079 and #1047: a cloud session has no docker and cannot generate db/schema.snapshot.sql and
// src/api/db/schema.ts. `pnpm db:generate --van-pr <nr>` fetches them from the job log of the red check:snapshot, where
// scripts/check-snapshot.sh prints them between markers with sha256. Here the pure parts with a fake Api and a fixture
// job log; without network.

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SHA = 'a'.repeat(40);
const ANDER = 'b'.repeat(40);
const REPO = 'owner/template';
const SNAPSHOT = [
  '--',
  '-- PostgreSQL database dump',
  '--',
  '',
  '-- Dumped from database version 17.11',
  '',
  'CREATE TABLE app.notes (',
  '    id uuid NOT NULL,',
  "\tcolor text DEFAULT 'red'::text",
  ');',
  '',
].join('\n');
const SCHEMA_TS = "export const notes = pgTable('notes', {\n  id: uuid('id').primaryKey(),\n});\n";
const CORE_TS = "export const roles = pgTable('roles', {\n  name: text('name').primaryKey(),\n});\n";

const BOM = String.fromCharCode(0xfeff);
const sha256 = (tekst: string): string => createHash('sha256').update(tekst).digest('hex');
const stempel = (n: number): string => `2026-11-30T09:12:${String(n % 60).padStart(2, '0')}.1234567Z `;

/** A block as check-snapshot.sh prints it (the content ends with a newline). */
function blok(pad: string, inhoud: string, hash = sha256(inhoud)): string[] {
  return [
    `>>> snapshot-van-ci begin ${pad} sha256=${hash}`,
    ...inhoud.replace(/\n$/, '').split('\n'),
    `<<< snapshot-van-ci eind ${pad}`,
  ];
}

/** A GitHub job log: BOM, a timestamp before every line (empty ones too), noise, both blocks and an `##[error]`. */
function joblog(
  blokken: readonly string[][] = [
    blok(GEGENEREERD[0], SNAPSHOT),
    blok(GEGENEREERD[1], SCHEMA_TS),
    blok(GEGENEREERD[2], CORE_TS),
  ],
): string {
  const regels = [
    '##[group]Run pnpm check:snapshot',
    '--- .runner-output/gen/schema.snapshot.repo.sql',
    '+++ .runner-output/gen/schema.snapshot.stabiel.sql',
    '::stop-commands::snapshot-1234',
    ...blokken.flat(),
    '::snapshot-1234::',
    '✗ check:snapshot: generated files differ from the migrations',
    '##[error]Process completed with exit code 1.',
  ];
  return `${BOM}${regels.map((regel, i) => `${stempel(i)}${regel}`).join('\n')}\n`;
}

interface NepOpties {
  head?: string;
  conclusie?: string | null;
  status?: string;
  log?: string;
  zonderJob?: boolean;
}

/** A fake Api with one PR, one ci.yml run and the check:snapshot job; records every requested endpoint. */
function nepApi({
  head = SHA,
  conclusie = 'failure',
  status = 'completed',
  log = joblog(),
  zonderJob = false,
}: NepOpties = {}) {
  const gevraagd: string[] = [];
  const pr = {
    number: 42,
    merged: false,
    state: 'open',
    base: { ref: 'main', repo: { full_name: REPO } },
    head: { ref: 'feat/x', sha: head, repo: { full_name: REPO } },
  };
  const runs = {
    workflow_runs: [
      { id: 7, name: 'leerpunt', path: '.github/workflows/leerpunt.yml', status: 'completed', conclusion: 'success' },
      { id: 9, name: 'ci', path: '.github/workflows/ci.yml', status: 'completed', conclusion: 'failure' },
    ],
  };
  const jobs = {
    jobs: [
      { id: 100, name: 'gate:fast (unit)', status: 'completed', conclusion: 'success' },
      ...(zonderJob ? [] : [{ id: 101, name: JOB, status, conclusion: conclusie }]),
    ],
  };
  const json: Record<string, unknown> = {
    [`repos/${REPO}/pulls/42`]: pr,
    [`repos/${REPO}/actions/runs?head_sha=${head}&per_page=100`]: runs,
    [`repos/${REPO}/actions/runs/9/jobs?per_page=100`]: jobs,
  };
  return {
    gevraagd,
    api: {
      json: (endpoint: string): unknown => {
        gevraagd.push(endpoint);
        if (!(endpoint in json)) throw new Error(`unexpected endpoint ${endpoint}`);
        return json[endpoint];
      },
      tekst: (endpoint: string): string => {
        gevraagd.push(endpoint);
        if (endpoint !== `repos/${REPO}/actions/jobs/101/logs`) throw new Error(`unexpected endpoint ${endpoint}`);
        return log;
      },
    },
  };
}

describe('lesson #1079/#1047: argumenten', () => {
  test.each([[[]], [['0']], [['12', 'x']], [['abc']]])('%j gives the usage line', (args) => {
    expect(() => argumenten(args)).toThrow('Usage: pnpm db:generate --van-pr <nummer>');
  });

  test('one positive number', () => {
    expect(argumenten(['42'])).toBe(42);
  });
});

describe('lesson #1079/#1047: snapshotBlokken from a job log with timestamps', () => {
  test('returns exactly both files byte-equal, also empty lines and tabs', () => {
    expect(snapshotBlokken(joblog())).toStrictEqual({
      [GEGENEREERD[0]]: SNAPSHOT,
      [GEGENEREERD[1]]: SCHEMA_TS,
      [GEGENEREERD[2]]: CORE_TS,
    });
  });

  test('a log without blocks gives an empty result', () => {
    expect(snapshotBlokken(joblog([]))).toStrictEqual({});
  });

  test('a changed content (sha256 does not match) is refused', () => {
    const log = joblog([blok(GEGENEREERD[0], SNAPSHOT, sha256('something else'))]);
    expect(() => snapshotBlokken(log)).toThrow(/sha256.*db\/schema\.snapshot\.sql/);
  });

  test('a block without end marker is refused', () => {
    const log = joblog([blok(GEGENEREERD[0], SNAPSHOT).slice(0, -1)]);
    expect(() => snapshotBlokken(log)).toThrow(/end marker/);
  });

  test('a block for a path other than the two generated files is refused', () => {
    const log = joblog([blok('.github/workflows/ci.yml', 'on: push\n')]);
    expect(() => snapshotBlokken(log)).toThrow(/\.github\/workflows\/ci\.yml/);
  });
});

describe('lesson #1079/#1047: haalSnapshot', () => {
  test('red check:snapshot on the local HEAD: both files, read via PR → runs → jobs → log', () => {
    const { api, gevraagd } = nepApi();
    expect(haalSnapshot(api, { repository: REPO, nummer: 42, head: SHA })).toStrictEqual({
      [GEGENEREERD[0]]: SNAPSHOT,
      [GEGENEREERD[1]]: SCHEMA_TS,
      [GEGENEREERD[2]]: CORE_TS,
    });
    expect(gevraagd.at(-1)).toBe(`repos/${REPO}/actions/jobs/101/logs`);
  });

  test('a PR head that is not the local HEAD is refused, without reading the log', () => {
    const { api, gevraagd } = nepApi({ head: ANDER });
    expect(() => haalSnapshot(api, { repository: REPO, nummer: 42, head: SHA })).toThrow(/HEAD/);
    expect(gevraagd.some((endpoint) => endpoint.endsWith('/logs'))).toBe(false);
  });

  test.each([
    { geval: 'green', opties: { conclusie: 'success' }, reden: /green/ },
    { geval: 'still running', opties: { conclusie: null, status: 'in_progress' }, reden: /running/ },
    { geval: 'absent', opties: { zonderJob: true }, reden: /gate:slow \(check:snapshot\)/ },
  ])('a check:snapshot job that is $geval is refused', ({ opties, reden }) => {
    const { api } = nepApi(opties);
    expect(() => haalSnapshot(api, { repository: REPO, nummer: 42, head: SHA })).toThrow(reden);
  });

  test('a red job without blocks (e.g. the second build) is refused with a pointer to the log', () => {
    const { api } = nepApi({ log: joblog([]) });
    expect(() => haalSnapshot(api, { repository: REPO, nummer: 42, head: SHA })).toThrow(/no snapshot blocks/);
  });

  test('a log with only one of the two files is refused', () => {
    const { api } = nepApi({ log: joblog([blok(GEGENEREERD[0], SNAPSHOT)]) });
    expect(() => haalSnapshot(api, { repository: REPO, nummer: 42, head: SHA })).toThrow(/src\/api\/db\/schema\.ts/);
  });
});

describe('lesson #1079/#1047: schrijfSnapshot', () => {
  test('writes exactly the two generated paths', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'snapshot-van-ci-'));
    dirs.push(dir);
    schrijfSnapshot(dir, { [GEGENEREERD[0]]: SNAPSHOT, [GEGENEREERD[1]]: SCHEMA_TS, [GEGENEREERD[2]]: CORE_TS });
    expect(readFileSync(path.join(dir, GEGENEREERD[0]), 'utf8')).toBe(SNAPSHOT);
    expect(readFileSync(path.join(dir, GEGENEREERD[1]), 'utf8')).toBe(SCHEMA_TS);
    expect(readFileSync(path.join(dir, GEGENEREERD[2]), 'utf8')).toBe(CORE_TS);
  });
});
