import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { prsFromGh } from '../../scripts/kit/metrics-trend.mjs';

// The red CI runs of a PR in the trend are those between its opening and its merge, not all runs of its branch name.

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type MergedPr = { number: number; head: { ref: string }; created_at?: string; merged_at: string };

/** Twenty merged PRs, one per day; PR n is on branch `b<n>`, opened at 08:00 and merged at 12:00. */
function twentyPrs(): MergedPr[] {
  return Array.from({ length: 20 }, (_, n) => {
    const day = `2026-12-${String(n + 1).padStart(2, '0')}`;
    return {
      number: n,
      head: { ref: `b${String(n)}` },
      created_at: `${day}T08:00:00Z`,
      merged_at: `${day}T12:00:00Z`,
    };
  });
}

/**
 * A fake gh for `prsFromGh`: answers the PR list with `pulls`, and a runs call with the red runs of that branch (`runs`
 * maps a branch to their creation times), filtered on `created=<from>..<to>` when the call has it, as GitHub does.
 */
function trendFromGh(pulls: MergedPr[], runs: Record<string, string[]>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'meting-trend-gh-'));
  dirs.push(dir);
  const log = path.join(dir, 'log');
  const gh = path.join(dir, 'gh');
  writeFileSync(log, '');
  writeFileSync(
    gh,
    `#!/usr/bin/env node
const args = process.argv.slice(2);
require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
if (args[1].includes('/pulls?')) {
  process.stdout.write(${JSON.stringify(JSON.stringify(pulls))});
} else {
  const query = new URLSearchParams(args[1].split('?')[1]);
  const [from, to] = (query.get('created') ?? '..').split('..');
  const times = (${JSON.stringify(runs)})[query.get('branch')] ?? [];
  const within = times.filter((t) => (from === '' || t >= from) && (to === '' || t <= to));
  process.stdout.write(JSON.stringify(within.map((createdAt) => ({ createdAt, conclusion: 'failure' }))));
}
`,
  );
  chmodSync(gh, 0o755);
  const prs = prsFromGh({ gh, timeout: 10_000 }, () => 0);
  const calls = readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => unsafeCast<string[]>(JSON.parse(line), 'argument list written by the fake gh'));
  const runCalls = calls
    .filter((args) => args[1]?.includes('/actions/runs?'))
    .map((args) => new URLSearchParams(args[1]?.split('?')[1]));
  return { prs, calls, runCalls };
}

describe('red CI runs per PR in the trend', () => {
  test('an older PR on the same branch name adds no red runs to a newer PR', () => {
    const pulls = twentyPrs().map((pr) => ([3, 19].includes(pr.number) ? { ...pr, head: { ref: 'reused' } } : pr));

    const { prs } = trendFromGh(pulls, {
      reused: ['2026-12-04T09:00:00Z', '2026-12-04T10:00:00Z', '2026-12-20T09:00:00Z'],
    });

    expect(prs?.find((p) => p.number === 19)?.ciRed).toBe(1);
    expect(prs?.find((p) => p.number === 3)?.ciRed).toBe(2);
  });

  test('the runs of a PR are asked from its opening to its merge', () => {
    const { runCalls } = trendFromGh(twentyPrs(), {});

    expect(runCalls.find((query) => query.get('branch') === 'b19')?.get('created')).toBe(
      '2026-12-20T08:00:00Z..2026-12-20T12:00:00Z',
    );
  });

  test('the PR list asks GitHub for the opening time of each PR', () => {
    const { calls } = trendFromGh(twentyPrs(), {});

    expect(calls[0]?.slice(2)).toEqual(['--jq', '[.[] | {number, head: {ref: .head.ref}, created_at, merged_at}]']);
  });

  test('a PR without an opening time gives unknown and asks for no runs', () => {
    const pulls = twentyPrs();
    delete pulls[19]?.created_at;

    const { prs, runCalls } = trendFromGh(pulls, { b19: ['2026-12-20T09:00:00Z'] });

    expect(prs?.find((p) => p.number === 19)?.ciRed).toBe('onbekend');
    expect(runCalls.map((query) => query.get('branch'))).not.toContain('b19');
    expect(runCalls).toHaveLength(19);
  });
});
