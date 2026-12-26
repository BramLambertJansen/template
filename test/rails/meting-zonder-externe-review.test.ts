import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import * as trendModule from '../../scripts/kit/meting-trend.mjs';
import { expectAbsent } from '../support/absence.ts';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)
import { branch, cli, fixture, veld, type Fixture } from './meting-semantiek-kit';

// agent-samenvoegen/AC-11: the metrics no longer count findings of an external review service, not in `--pr-tabel`
// and not in `--trend`; the other measures stay. The search word is composed, so that this file itself is no hit
// for test/docs/geen-externe-review-docs.test.ts.
const NAAM = ['co', 'dex'].join('');
const WOORD = new RegExp(NAAM, 'i');
// The forms in which the word appeared in the output or the source: the table row, the JSON field, the key and the
// constant.
const VORMEN = {
  recognizes: [`${NAAM}-bevindingen`, `${NAAM}Bevindingen`, `"${NAAM}":`, `${NAAM.toUpperCase()}_LOGIN`],
} as const;
const BRANCH = 'feat/core';
const root = process.cwd();
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tijdelijk(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** Fake gh that on every call writes `uitvoer` (a JavaScript expression over `a`, the arguments, and `d`, the data) and logs the call. */
function nepGh(uitvoer: string, data: unknown = null): { gh: string; log: string } {
  const dir = tijdelijk('metrics-without-gh-');
  const log = path.join(dir, 'log');
  const gh = path.join(dir, 'gh');
  writeFileSync(path.join(dir, 'data.json'), JSON.stringify(data));
  const body = `const a = process.argv.slice(2); const d = require('./data.json'); require('node:fs').appendFileSync(${JSON.stringify(log)}, a.join(' ') + '\\n');
process.stdout.write(${uitvoer});`;
  writeFileSync(gh, `#!/usr/bin/env node\n${body}\n`);
  chmodSync(gh, 0o755);
  return { gh, log };
}

const events = [
  { e: 'PreToolUse', t: '2026-10-15T10:00:00.000Z', tool: 'Bash', id: 'a', k: 'pnpm lint' },
  { e: 'PostToolUse', t: '2026-10-15T10:00:01.000Z', tool: 'Bash', id: 'a', k: 'pnpm lint' },
  { e: 'PreToolUse', t: '2026-10-15T10:10:00.000Z', tool: 'Agent', id: 'r1', k: 'agent reviewer' },
  { e: 'PreToolUse', t: '2026-10-15T10:20:00.000Z', tool: 'Agent', id: 'r2', k: 'agent reviewer' },
  { e: 'PreToolUse', t: '2026-10-15T10:25:30.000Z', tool: 'Bash', id: 'w', k: 'git' },
  { e: 'PermissionDenied', t: '2026-10-15T10:25:30.000Z', tool: 'Bash', id: 'w', k: 'git' },
];

function prTabel(extra: string[]) {
  const runs = [{ databaseId: 1, createdAt: '2026-10-15T10:05:00.000Z', conclusion: 'failure' }];
  const f: Fixture = { ...fixture(), gh: nepGh(JSON.stringify(JSON.stringify(runs))).gh };
  const lijnen = events.map((r) => JSON.stringify({ s: 'sessie', b: BRANCH, a: 'hoofdsessie', ...r }));
  writeFileSync(path.join(f.opslag, 'sessie.jsonl'), lijnen.join('\n') + '\n');
  branch(f, BRANCH);
  const result = cli(f, ['--pr-tabel', ...extra, '--branch', BRANCH]);
  expect(result.status).toBe(0);
  return result.stdout;
}

describe('meting without external review: --pr-tabel', () => {
  // CHANGED (spec agents-leveren, PR-1): the table got the rows per role (AC-4); hence seven instead of five.
  test('the table has exactly the seven other key metrics and no row for the external review service', () => {
    const uit = prTabel([]);
    expectAbsent(uit, WOORD, VORMEN);
    expect(uit).toBe(
      [
        '| Kerncijfer | Waarde |',
        '|---|---|',
        '| Leespad (bytes) | see pnpm leespad |',
        '| Doorlooptijd | 25:30 |',
        '| Reviewrondes | 2 |',
        '| CI-rood | 1 |',
        '| Weigeringen (bovengrens) | 1 |',
        '| Weigeringen per rol | hoofdsessie 1 |',
        '| Subagents per rol | 0 |',
        '',
      ].join('\n'),
    );
  });

  test('--json has exactly the seven other fields under prTabel', () => {
    const data: unknown = JSON.parse(prTabel(['--json']));
    expect(veld(data, 'prTabel')).toStrictEqual({
      leespad: 'see pnpm leespad',
      doorlooptijd: 1530,
      reviewrondes: 2,
      ciRood: 1,
      weigeringen: 1,
      weigeringenPerRol: { hoofdsessie: 1 },
      subagentsPerRol: {},
    });
  });

  test('--help does not name the external review service but still names the other measures', () => {
    const result = cli(fixture(), ['--help']);
    expect(result.status).toBe(0);
    expectAbsent(result.stdout, WOORD, VORMEN);
    for (const maat of ['lead time', 'review rounds', 'CI red', 'refusals', 'owner messages', '--trend'])
      expect(result.stdout, maat).toContain(maat);
  });
});

/** Twenty PRs, newest first; the newest ten with two red runs and three review rounds, the rest with zero and one. */
const prs = Array.from({ length: 20 }, (_x, i) => ({
  nummer: 500 - i,
  ciRood: i < 10 ? 2 : 0,
  reviewrondes: i < 10 ? 3 : 1,
}));

describe('meting without external review: the trend as a function', () => {
  test('meting-trend.mjs no longer exports anything for the external review service', () => {
    expect(Object.keys(trendModule).filter((naam) => WOORD.test(naam))).toStrictEqual([]);
    expect(Object.keys(trendModule).sort()).toStrictEqual(['echteStap', 'prsUitGh', 'trend', 'trendTekst']);
  });

  test('trend() gives exactly the measures ciRood and reviewrondes, each with its own notice', () => {
    const uit = trendModule.trend(prs);
    expect(uit.maten).toStrictEqual({
      ciRood: { laatste: 2, vorige: 0, steeg: true },
      reviewrondes: { laatste: 3, vorige: 1, steeg: true },
    });
    expect(uit.meldingen).toHaveLength(2);
    expect(uit.meldingen[0]).toMatch(/^let op: CI-rood rose/);
    expect(uit.meldingen[1]).toMatch(/^let op: reviewrondes rose/);
  });

  test('trendTekst() has a line per other measure and no line for the external review service', () => {
    const tekst = trendModule.trendTekst(trendModule.trend(prs));
    expectAbsent(tekst, WOORD, VORMEN);
    expect(tekst.split('\n').slice(0, 3)).toStrictEqual([
      'Trend over 20 merged PRs (average per PR):',
      'CI-rood: last ten 2, ten before 0',
      'reviewrondes: last ten 3, ten before 1',
    ]);
  });
});

describe('meting without external review: pnpm meting --trend as a process', { timeout: 60_000 }, () => {
  function trendCli(extra: string[]) {
    const lijst = Array.from({ length: 20 }, (_x, i) => ({
      number: 500 - i,
      head: { ref: `b${String(500 - i)}` },
      // CHANGED (leesbudget/AC-7, R-TEST-02): the trend counts per period of the PR, so the list also has `created_at`.
      created_at: '2026-10-20T08:00:00Z',
      merged_at: '2026-10-20T10:00:00Z',
    }));
    const { gh, log } = nepGh(
      "JSON.stringify(a[0] === 'api' && a[1].includes('/pulls?') ? d.pulls : a[0] === 'api' && d.recent.some((q) => a[1].includes(q)) ? d.failed : [])",
      {
        pulls: lijst,
        recent: lijst.slice(0, 10).map((p) => `branch=${p.head.ref}&`),
        failed: [{ conclusion: 'failure' }, { conclusion: 'failure' }],
      },
    );
    const r = spawnSync(process.execPath, [path.join(root, 'scripts/kit/meting.mjs'), '--trend', ...extra], {
      cwd: root,
      env: envWith(process.env, {
        METING_GH: gh,
        METING_DIR: tijdelijk('metrics-without-dir-'),
        METING_GH_TIMEOUT_MS: undefined,
      }), // GEWIJZIGD (english-conversion-expand/AC-44)
      encoding: 'utf8',
    });
    expect(r.status).toBe(0);
    return {
      stdout: r.stdout,
      aanroepen: existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [],
    };
  }

  test('the output names CI-rood and reviewrondes, not the external review service', () => {
    const { stdout } = trendCli([]);
    expectAbsent(stdout, WOORD, VORMEN);
    expect(stdout).toMatch(/^CI-rood: last ten 2, ten before 0$/m);
    expect(stdout).toMatch(/^reviewrondes: last ten onbekend, ten before onbekend$/m);
    expect(stdout).toMatch(/^let op: CI-rood rose/m);
  });

  test('--json has exactly ciRood and reviewrondes under trend.maten', () => {
    const data: unknown = JSON.parse(trendCli(['--json']).stdout);
    const maten = veld(data, 'trend', 'maten');
    expect(typeof maten === 'object' && maten !== null ? Object.keys(maten) : []).toStrictEqual([
      'ciRood',
      'reviewrondes',
    ]);
  });

  test('gh is no longer asked for review comments: one PR list and a run list per PR', () => {
    const { aanroepen } = trendCli([]);
    expect(aanroepen.filter((a) => a.includes('/comments'))).toStrictEqual([]);
    // CHANGED (github-route/AC-20): the runs per PR come through `gh api` REST, not `gh run list`.
    expect(aanroepen).toHaveLength(21);
    expect(aanroepen.filter((a) => a.startsWith('api ') && a.includes('/pulls?'))).toHaveLength(1);
    expect(aanroepen.filter((a) => a.startsWith('api ') && a.includes('/actions/runs?'))).toHaveLength(20);
  });
});
