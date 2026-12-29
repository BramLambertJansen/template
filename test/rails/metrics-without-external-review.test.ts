import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import * as trendModule from '../../scripts/kit/metrics-trend.mjs';
import { expectAbsent } from '../support/absence.ts';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)
import { branch, cli, fixture, field, type Fixture } from './metrics-semantics-kit.ts';

// agent-samenvoegen/AC-11: the metrics no longer count findings of an external review service, not in `--pr-tabel`
// and not in `--trend`; the other measures stay. The search word is composed, so that a search for the
// word does not find this file.
const NAME = ['co', 'dex'].join('');
const WORD = new RegExp(NAME, 'i');
// The forms in which the word appeared in the output or the source: the table row, the JSON field, the key and the
// constant.
const FORMS = {
  recognizes: [`${NAME}-bevindingen`, `${NAME}Bevindingen`, `"${NAME}":`, `${NAME.toUpperCase()}_LOGIN`],
} as const;
const BRANCH = 'feat/core';
const root = process.cwd();
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function temporary(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** Fake gh that on every call writes `output` (a JavaScript expression over `a`, the arguments, and `d`, the data) and logs the call. */
function fakeGh(output: string, data: unknown = null): { gh: string; log: string } {
  const dir = temporary('metrics-without-gh-');
  const log = path.join(dir, 'log');
  const gh = path.join(dir, 'gh');
  writeFileSync(path.join(dir, 'data.json'), JSON.stringify(data));
  const body = `const a = process.argv.slice(2); const d = require('./data.json'); require('node:fs').appendFileSync(${JSON.stringify(log)}, a.join(' ') + '\\n');
process.stdout.write(${output});`;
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

function prTable(extra: string[]) {
  const runs = [{ databaseId: 1, createdAt: '2026-10-15T10:05:00.000Z', conclusion: 'failure' }];
  const f: Fixture = { ...fixture(), gh: fakeGh(JSON.stringify(JSON.stringify(runs))).gh };
  const lines = events.map((r) => JSON.stringify({ s: 'sessie', b: BRANCH, a: 'hoofdsessie', ...r }));
  writeFileSync(path.join(f.storage, 'sessie.jsonl'), lines.join('\n') + '\n');
  branch(f, BRANCH);
  const result = cli(f, ['--pr-tabel', ...extra, '--branch', BRANCH]);
  expect(result.status).toBe(0);
  return result.stdout;
}

describe('meting without external review: --pr-tabel', () => {
  // CHANGED (spec agents-leveren, PR-1): the table got the rows per role (AC-4); hence seven instead of five.
  test('the table has exactly the seven other key metrics and no row for the external review service', () => {
    const out = prTable([]);
    expectAbsent(out, WORD, FORMS);
    expect(out).toBe(
      [
        '| Kerncijfer | Waarde |',
        '|---|---|',
        '| Leespad (bytes) | see pnpm reading-path |',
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

  test('--json has exactly the seven other fields under prTable', () => {
    const data: unknown = JSON.parse(prTable(['--json']));
    expect(field(data, 'prTable')).toStrictEqual({
      readPath: 'see pnpm reading-path',
      leadTime: 1530,
      reviewRounds: 2,
      ciRed: 1,
      refusals: 1,
      refusalsPerRole: { hoofdsessie: 1 },
      subagentsPerRole: {},
    });
  });

  test('--help does not name the external review service but still names the other measures', () => {
    const result = cli(fixture(), ['--help']);
    expect(result.status).toBe(0);
    expectAbsent(result.stdout, WORD, FORMS);
    for (const size of ['lead time', 'review rounds', 'CI red', 'refusals', 'owner messages', '--trend'])
      expect(result.stdout, size).toContain(size);
  });
});

/** Twenty PRs, newest first; the newest ten with two red runs and three review rounds, the rest with zero and one. */
const prs = Array.from({ length: 20 }, (_x, i) => ({
  number: 500 - i,
  ciRed: i < 10 ? 2 : 0,
  reviewRounds: i < 10 ? 3 : 1,
}));

describe('meting without external review: the trend as a function', () => {
  test('metrics-trend.mjs no longer exports anything for the external review service', () => {
    expect(Object.keys(trendModule).filter((name) => WORD.test(name))).toStrictEqual([]);
    expect(Object.keys(trendModule).sort()).toStrictEqual(['prsFromGh', 'realStep', 'trend', 'trendText']);
  });

  test('trend() gives exactly the measures ciRed and reviewRounds, each with its own notice', () => {
    const out = trendModule.trend(prs);
    expect(out.sizes).toStrictEqual({
      ciRed: { last: 2, previous: 0, rose: true },
      reviewRounds: { last: 3, previous: 1, rose: true },
    });
    expect(out.messages).toHaveLength(2);
    expect(out.messages[0]).toMatch(/^let op: CI-rood rose/);
    expect(out.messages[1]).toMatch(/^let op: reviewrondes rose/);
  });

  test('trendText() has a line per other measure and no line for the external review service', () => {
    const text = trendModule.trendText(trendModule.trend(prs));
    expectAbsent(text, WORD, FORMS);
    expect(text.split('\n').slice(0, 3)).toStrictEqual([
      'Trend over 20 merged PRs (average per PR):',
      'CI-rood: last ten 2, ten before 0',
      'reviewrondes: last ten 3, ten before 1',
    ]);
  });
});

describe('meting without external review: pnpm metrics --trend as a process', { timeout: 60_000 }, () => {
  function trendCli(extra: string[]) {
    const list = Array.from({ length: 20 }, (_x, i) => ({
      number: 500 - i,
      head: { ref: `b${String(500 - i)}` },
      // CHANGED (leesbudget/AC-7, R-TEST-02): the trend counts per period of the PR, so the list also has `created_at`.
      created_at: '2026-10-20T08:00:00Z',
      merged_at: '2026-10-20T10:00:00Z',
    }));
    const { gh, log } = fakeGh(
      "JSON.stringify(a[0] === 'api' && a[1].includes('/pulls?') ? d.pulls : a[0] === 'api' && d.recent.some((q) => a[1].includes(q)) ? d.failed : [])",
      {
        pulls: list,
        recent: list.slice(0, 10).map((p) => `branch=${p.head.ref}&`),
        failed: [{ conclusion: 'failure' }, { conclusion: 'failure' }],
      },
    );
    const r = spawnSync(process.execPath, [path.join(root, 'scripts/kit/metrics.mjs'), '--trend', ...extra], {
      cwd: root,
      env: envWith(process.env, {
        METING_GH: gh,
        METING_DIR: temporary('metrics-without-dir-'),
        METING_GH_TIMEOUT_MS: undefined,
      }), // GEWIJZIGD (english-conversion-expand/AC-44)
      encoding: 'utf8',
    });
    expect(r.status).toBe(0);
    return {
      stdout: r.stdout,
      calls: existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [],
    };
  }

  test('the output names CI-rood and reviewrondes, not the external review service', () => {
    const { stdout } = trendCli([]);
    expectAbsent(stdout, WORD, FORMS);
    expect(stdout).toMatch(/^CI-rood: last ten 2, ten before 0$/m);
    expect(stdout).toMatch(/^reviewrondes: last ten onbekend, ten before onbekend$/m);
    expect(stdout).toMatch(/^let op: CI-rood rose/m);
  });

  test('--json has exactly ciRed and reviewRounds under trend.sizes', () => {
    const data: unknown = JSON.parse(trendCli(['--json']).stdout);
    const sizes = field(data, 'trend', 'sizes');
    expect(typeof sizes === 'object' && sizes !== null ? Object.keys(sizes) : []).toStrictEqual([
      'ciRed',
      'reviewRounds',
    ]);
  });

  test('gh is no longer asked for review comments: one PR list and a run list per PR', () => {
    const { calls } = trendCli([]);
    expect(calls.filter((a) => a.includes('/comments'))).toStrictEqual([]);
    // CHANGED (github-route/AC-20): the runs per PR come through `gh api` REST, not `gh run list`.
    expect(calls).toHaveLength(21);
    expect(calls.filter((a) => a.startsWith('api ') && a.includes('/pulls?'))).toHaveLength(1);
    expect(calls.filter((a) => a.startsWith('api ') && a.includes('/actions/runs?'))).toHaveLength(20);
  });
});
