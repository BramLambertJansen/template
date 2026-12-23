import { describe, expect, test } from 'vitest';
import { prStatus, sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

// SessionStart shows the branch's open PR with CI and review status (developer convenience 1). `prStatus` turns the output
// of the reads into one line; sessionStart asks gh only outside main/HEAD and is silent when gh fails (fail-open).
// CHANGED (github-route/AC-20): the reads are `gh api` REST (the PR, its check runs, its statuses), not `gh pr view`.

function pr(velden: Record<string, unknown>): string {
  return JSON.stringify({ number: 12, state: 'OPEN', isDraft: false, reviewDecision: '', ...velden });
}

const run = (name: string, status: string, conclusion: string | null) => ({ name, status, conclusion });
const context = (naam: string, state: string) => ({ context: naam, state });

describe('prStatus', () => {
  test.each([
    'broken',
    '',
    'null',
    '[]',
    '"PR"',
    JSON.stringify({ number: '12', state: 'OPEN' }),
    JSON.stringify({ state: 'OPEN' }),
  ])('unreadable or without a numeric number: empty text (%s)', (uitvoer) => {
    expect(prStatus(uitvoer)).toBe('');
  });

  test('open PR without checks and without a review decision', () => {
    expect(prStatus(pr({ statusCheckRollup: [] }))).toBe('PR #12 (open): no checks');
  });

  test('a missing check list counts as no checks', () => {
    expect(prStatus(JSON.stringify({ number: 5, state: 'OPEN', isDraft: false, reviewDecision: null }))).toBe(
      'PR #5 (open): no checks',
    );
  });

  test('draft with green, red and running checks (CheckRun and StatusContext) and requested changes', () => {
    const uitvoer = pr({
      number: 7,
      isDraft: true,
      reviewDecision: 'CHANGES_REQUESTED',
      statusCheckRollup: [
        run('build', 'COMPLETED', 'SUCCESS'),
        run('lint', 'COMPLETED', 'FAILURE'),
        run('e2e', 'IN_PROGRESS', null),
        run('docs', 'COMPLETED', 'NEUTRAL'),
        run('optional', 'COMPLETED', 'SKIPPED'),
        context('ci/external', 'ERROR'),
        context('ci/waiting', 'PENDING'),
        context('ci/ok', 'SUCCESS'),
      ],
    });

    expect(prStatus(uitvoer)).toBe(
      'PR #7 (open, draft): checks 4 green, 2 red (lint, ci/external), 2 running; review: changes requested',
    );
  });

  test.each(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'])(
    'conclusion %s counts as red',
    (conclusion) => {
      expect(prStatus(pr({ statusCheckRollup: [run('x', 'COMPLETED', conclusion)] }))).toBe(
        'PR #12 (open): checks 0 green, 1 red (x), 0 running',
      );
    },
  );

  test.each(['FAILURE', 'ERROR'])('status context %s counts as red', (state) => {
    expect(prStatus(pr({ statusCheckRollup: [context('ci/y', state)] }))).toBe(
      'PR #12 (open): checks 0 green, 1 red (ci/y), 0 running',
    );
  });

  test('queued, in progress and EXPECTED count as running; without red ones it shows 0 red', () => {
    const uitvoer = pr({
      statusCheckRollup: [
        run('a', 'QUEUED', null),
        run('b', 'IN_PROGRESS', null),
        context('c', 'EXPECTED'),
        run('d', 'COMPLETED', 'SUCCESS'),
      ],
    });

    expect(prStatus(uitvoer)).toBe('PR #12 (open): checks 1 green, 0 red, 3 running');
  });

  test('merged and approved: with the hint to start new work from a fresh origin/main', () => {
    const uitvoer = pr({
      number: 3,
      state: 'MERGED',
      reviewDecision: 'APPROVED',
      statusCheckRollup: [run('build', 'COMPLETED', 'SUCCESS')],
    });

    expect(prStatus(uitvoer)).toBe(
      'PR #3 (merged): checks 1 green, 0 red, 0 running; review: approved — merged: start new work from a fresh origin/main',
    );
  });

  test('closed with review required', () => {
    expect(prStatus(pr({ number: 4, state: 'CLOSED', reviewDecision: 'REVIEW_REQUIRED', statusCheckRollup: [] }))).toBe(
      'PR #4 (closed): no checks; review: review required',
    );
  });
});

interface RunOptions {
  readonly timeout?: number;
  readonly env?: Record<string, string>;
}

function prDeps(opties: { branch: string; ghCode?: number; ghOutput?: string }) {
  const calls: string[] = [];
  const ghOptions: RunOptions[] = [];
  return {
    calls,
    ghOptions,
    deps: {
      run: (command: string, args: readonly string[], runOptions: RunOptions = {}) => {
        const line = [command, ...args].join(' ');
        calls.push(line);
        if (command === 'gh') {
          ghOptions.push(runOptions);
          const checks = /\/commits\/abc\/(?:check-runs|status)\?/.test(line);
          return { code: opties.ghCode ?? 0, output: checks ? '[]' : (opties.ghOutput ?? '') };
        }
        if (line.startsWith('git rev-parse')) return { code: 0, output: `${opties.branch}\n` };
        if (line.startsWith('git rev-list')) return { code: 0, output: '0\t0' };
        return { code: 0, output: 'x' };
      },
      changed: () => [],
      read: () => null,
    },
  };
}

describe('session-start: open PR', () => {
  test('feature branch: asks gh without a prompt and with a hard timeout, and shows the PR line', () => {
    const list = JSON.stringify([{ number: 12, state: 'open', draft: false, merged_at: null, sha: 'abc' }]);
    const fake = prDeps({ branch: 'feat/x', ghOutput: list });
    const text = sessionStart(fake.deps).stdout ?? '';

    const calls = fake.calls.filter((call) => call.startsWith('gh '));
    expect(calls.map((call) => call.replace(/\?.*/, ''))).toStrictEqual([
      'gh api repos/{owner}/{repo}/pulls',
      'gh api repos/{owner}/{repo}/commits/abc/check-runs',
      'gh api repos/{owner}/{repo}/commits/abc/status',
    ]);
    expect(calls[0]).toContain('?head={owner}:feat%2Fx&state=all');
    expect(fake.ghOptions).toHaveLength(3);
    for (const { timeout = Infinity, env } of fake.ghOptions) {
      expect(timeout).toBeGreaterThan(0);
      expect(timeout).toBeLessThanOrEqual(5000);
      expect(env).toStrictEqual({ GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' });
    }
    expect(text.split('\n')).toContain('PR #12 (open): no checks');
    expect(text).toContain('Branch: feat/x');
  });

  test('gh fails (no PR, no network): no PR line, the hook continues', () => {
    const fake = prDeps({ branch: 'feat/x', ghCode: 1, ghOutput: 'no pull requests found for branch "feat/x"' });
    const text = sessionStart(fake.deps).stdout ?? '';

    expect(fake.ghOptions).toHaveLength(1);
    expect(text).not.toContain('PR #');
    expect(text).not.toContain('no pull requests');
    expect(text).toContain('Branch: feat/x');
  });

  test('unreadable gh output: no empty line in the context', () => {
    const text = sessionStart(prDeps({ branch: 'feat/x', ghOutput: 'broken' }).deps).stdout ?? '';

    expect(text).not.toContain('PR #');
    expect(text.split('\n')).not.toContain('');
  });

  test.each(['main', 'HEAD'])('on %s gh does not run', (branch) => {
    const fake = prDeps({ branch, ghOutput: pr({ statusCheckRollup: [] }) });
    const text = sessionStart(fake.deps).stdout ?? '';

    expect(fake.calls.filter((call) => call.startsWith('gh '))).toStrictEqual([]);
    expect(text).not.toContain('PR #');
  });
});
