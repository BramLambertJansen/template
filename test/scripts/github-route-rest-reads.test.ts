import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { sessionStart } from '../../rails/hooks/lib/workflow.mjs';
import { prsFromGh } from '../../scripts/kit/metrics-trend.mjs';
import { ghRuns } from '../../scripts/kit/metrics.mjs';

// spec github-route/AC-20 (code part): no kit script or hook library starts a `gh` argument list with 'pr' or 'run'; CI runs
// and the PR of the branch come from `gh api` REST, which also works in a cloud session (GraphQL is refused there).

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A fake gh that logs its arguments as one JSON line per call and runs `body` (with `args`) to answer. */
function fakeGh(body: string): { gh: string; calls: () => string[][] } {
  const dir = mkdtempSync(path.join(tmpdir(), 'github-route-gh-'));
  dirs.push(dir);
  const log = path.join(dir, 'log');
  const gh = path.join(dir, 'gh');
  writeFileSync(log, '');
  writeFileSync(
    gh,
    `#!/usr/bin/env node\nconst args = process.argv.slice(2);\nrequire('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');\n${body}\n`,
  );
  chmodSync(gh, 0o755);
  const calls = () =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => unsafeCast<string[]>(JSON.parse(line), 'argument list written by the fake gh'));
  return { gh, calls };
}

const RUN = '{ createdAt: "2026-12-20T10:00:00Z", headSha: "s" + n, conclusion: "failure" }';

describe('github-route/AC-20 CI runs', () => {
  test('github-route/AC-20: meting reads the runs of a branch through gh api REST, branch percent-encoded', () => {
    const fake = fakeGh(`const n = 1; process.stdout.write(JSON.stringify([${RUN}]));`);
    const runs = ghRuns({ METRICS_GH: fake.gh })('feat/a&b');

    expect(runs).toEqual([{ t: Date.parse('2026-12-20T10:00:00Z'), conclusion: 'failure', sha: 's1' }]);
    // CHANGED (spec retro, AC-9, R-TEST-02): the runs read also takes `run_attempt`.
    expect(fake.calls()).toEqual([
      [
        'api',
        'repos/{owner}/{repo}/actions/runs?branch=feat%2Fa%26b&per_page=100&page=1',
        '--jq',
        '[.workflow_runs[] | {createdAt: .created_at, headSha: .head_sha, conclusion, runAttempt: .run_attempt}]',
      ],
    ]);
  });

  test('github-route/AC-20: a full first page asks for the second, so the limit stays 200 runs', () => {
    const fake = fakeGh(`process.stdout.write(JSON.stringify(Array.from({ length: 100 }, (_, n) => (${RUN}))));`);

    expect(ghRuns({ METRICS_GH: fake.gh })('b')).toHaveLength(200);
    expect(fake.calls().map((args) => args[1]?.split('&page=')[1])).toEqual(['1', '2']);
  });

  test('github-route/AC-20: a failing second page gives unknown, not half a count', () => {
    const fake = fakeGh(
      `if (args[1].endsWith('page=2')) process.exit(1);\nprocess.stdout.write(JSON.stringify(Array.from({ length: 100 }, (_, n) => (${RUN}))));`,
    );

    expect(ghRuns({ METRICS_GH: fake.gh })('b')).toBeNull();
  });

  test('github-route/AC-20: the trend counts red runs through gh api REST', () => {
    const merged = Array.from({ length: 20 }, (_, i) => ({
      number: i,
      head: { ref: `b${String(i)}` },
      // CHANGED (leesbudget/AC-7, R-TEST-02): the trend counts per period of the PR, so the list also has `created_at`.
      created_at: '2026-11-30T00:00:00Z',
      merged_at: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
    }));
    const fake = fakeGh(
      `const n = 1; process.stdout.write(args[1].includes('/pulls?') ? ${JSON.stringify(JSON.stringify(merged))} : JSON.stringify([${RUN}]));`,
    );

    const prs = prsFromGh({ gh: fake.gh, timeout: 10_000 }, () => 0);

    expect(prs?.map((p) => p.ciRed)).toEqual(Array.from({ length: 20 }, () => 1));
    expect(fake.calls()[1]?.slice(0, 2)).toEqual([
      'api',
      'repos/{owner}/{repo}/actions/runs?branch=b19&per_page=100&page=1&created=2026-11-30T00%3A00%3A00Z..2026-12-20T00%3A00%3A00Z',
    ]);
  });
});

type Answers = { pulls?: unknown; checks?: unknown; statuses?: unknown; fail?: string };

function start(answers: Answers, branch = 'feat/x') {
  const calls: { args: readonly string[]; timeout: number | undefined }[] = [];
  const deps = {
    run: (command: string, args: readonly string[], options: { timeout?: number } = {}) => {
      if (command === 'git' && args[0] === 'rev-parse') return { code: 0, output: `${branch}\n` };
      if (command === 'git' && args[0] === 'rev-list') return { code: 0, output: '0\t0' };
      if (command !== 'gh') return { code: 0, output: 'x' };
      calls.push({ args, timeout: options.timeout });
      const endpoint = args[1] ?? '';
      if (answers.fail !== undefined && endpoint.includes(answers.fail)) return { code: 1, output: 'error' };
      const answer = endpoint.includes('/pulls?')
        ? answers.pulls
        : endpoint.includes('/check-runs')
          ? answers.checks
          : answers.statuses;
      return { code: 0, output: JSON.stringify(answer ?? []) };
    },
    changed: () => [],
    read: () => null,
  };
  return { calls, lines: (sessionStart(deps).stdout ?? '').split('\n') };
}

const open = { number: 9, state: 'open', draft: false, merged_at: null, sha: 'abc' };

describe('github-route/AC-20 PR line at session start', () => {
  test('github-route/AC-20: the PR of the branch and the checks of its head come from gh api', () => {
    const { calls, lines } = start({
      pulls: [{ ...open, number: 8, state: 'closed', sha: 'old' }, open],
      checks: [
        { name: 'build', status: 'completed', conclusion: 'success' },
        { name: 'lint', status: 'completed', conclusion: 'failure' },
        { name: 'e2e', status: 'in_progress', conclusion: null },
      ],
      statuses: [{ context: 'ci/ok', state: 'success' }],
    });

    expect(lines).toContain('PR #9 (open): checks 2 green, 1 red (lint), 1 running');
    expect(calls.map((c) => c.args[1])).toEqual([
      'repos/{owner}/{repo}/pulls?head={owner}:feat%2Fx&state=all&per_page=100',
      'repos/{owner}/{repo}/commits/abc/check-runs?per_page=100',
      'repos/{owner}/{repo}/commits/abc/status?per_page=100',
    ]);
    expect(calls.every((c) => c.args[0] === 'api' && c.args[2] === '--jq')).toBe(true);
    expect(calls.every((c) => c.timeout !== undefined && c.timeout > 0 && c.timeout <= 5000)).toBe(true);
  });

  test('github-route/AC-20: a merged draft keeps the merged hint', () => {
    const { lines } = start({ pulls: [{ ...open, state: 'closed', draft: true, merged_at: '2026-12-20T00:00:00Z' }] });

    expect(lines).toContain('PR #9 (merged, draft): no checks — merged: start new work from a fresh origin/main');
  });

  test('github-route/AC-20: a failing PR read gives no PR line', () => {
    const { lines } = start({ pulls: [open], fail: '/pulls?' });

    expect(lines.filter((line) => line.startsWith('PR #'))).toEqual([]);
  });

  test.each(['/check-runs', '/status?'])(
    'github-route/AC-20: a failing %s call gives the line without a checks claim',
    (fail) => {
      const merged = { ...open, state: 'closed', merged_at: '2026-12-20T00:00:00Z' };

      expect(start({ pulls: [open], fail }).lines).toContain('PR #9 (open): checks unknown');
      expect(start({ pulls: [merged], fail }).lines).toContain(
        'PR #9 (merged): checks unknown — merged: start new work from a fresh origin/main',
      );
    },
  );

  test('github-route/AC-20: no PR for the branch: one call and no line', () => {
    const { calls, lines } = start({ pulls: [] });

    expect(calls).toHaveLength(1);
    expect(lines.filter((line) => line.startsWith('PR #'))).toEqual([]);
  });
});

test('github-route/AC-20: no gh argument list in the kit scripts or hook libraries starts with pr or run', () => {
  const found = ['scripts/kit', 'rails/hooks/lib'].flatMap((dir) =>
    readdirSync(dir)
      .filter((name) => name.endsWith('.mjs'))
      .flatMap((name) =>
        /\[\s*'(?:pr|run)'\s*,\s*'/.test(readFileSync(path.join(dir, name), 'utf8')) ? [`${dir}/${name}`] : [],
      ),
  );

  expect(found).toEqual([]);
});
