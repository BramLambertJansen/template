import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { expectNegativeTable } from '../support/negative-table.ts';

// spec botgesprekken-sluiten (docs/template/specs/botgesprekken-sluiten.md, ADR 0098): AC-9 and AC-10, the bare
// mutations and the delete route for review comments, closed for every role. The shape follows
// test/hooks/role-gate-pr-merge.test.ts.
// CHANGED (owner decision, 2026-12-22, ADR 0120, R-TEST-02): the tests of AC-7, AC-8 and AC-11 left with the close script;
// `pnpm pr:reply` replaces it (test/hooks/role-gate-github-route-reply.test.ts).
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

// `expectNegativeTable` fails with the rows that are not guarded (since lesson #875 already as an AssertionError); here
// that becomes an assertion on that message, so that a row that is not yet refused fails as an assertion (SubagentStop
// hook) and the message names the rows.
function expectedTable<B>(table: Parameters<typeof expectNegativeTable<B>>[0]): void {
  let message = '';
  try {
    expectNegativeTable(table);
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message, 'every row of the negative table is guarded').toBe('');
}

interface Options {
  agent?: string;
  trusted?: boolean;
  cwd?: string;
}

function verdictOf(command: string, options: Options = {}) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: options.agent ?? '' },
    {
      root: '/repo',
      cwd: options.cwd ?? '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: options.trusted ?? true,
    },
  );
}

function verdict(command: string, options: Options = {}) {
  const decision = verdictOf(command, options);
  if (decision.deny.length > 0) return { result: 'deny', reason: decision.deny.join('; ') };
  if (decision.ask.length > 0) return { result: 'ask', reason: decision.ask.join('; ') };
  return { result: decision.allow === true ? 'allow' : 'context', reason: '' };
}

const SUBAGENTS = ['developer', 'tester', 'architect', 'reviewer'];
const ROLES = ['main-session', ...SUBAGENTS];
const asRole = (role: string): Options => (role === 'main-session' ? {} : { agent: role });
const refusesWith = (command: string, reason: string, role: string) =>
  verdictOf(command, asRole(role)).deny.join('; ').includes(reason);

const REASON_MUTATION = 'gh api: only the owner sets labels, reviews and statuses';
const REASON_WIPE_ROUTE = 'gh api: only the owner changes or deletes a review comment, for every role (ADR 0098)';

// The bare mutations: for the main session and every subagent the same reason as for labels, reviews and statuses
// (AC-9).
const MUTATIONS = [
  'resolveReviewThread',
  'unresolveReviewThread',
  'deletePullRequestReviewComment',
  'updatePullRequestReviewComment',
  'minimizeComment',
  'unminimizeComment',
];
const mutationCommand = (name: string) =>
  `gh api graphql -f query='mutation { ${name}(input: {threadId: "x"}) { thread { id } } }'`;
const READ_QUERY = "gh api graphql -f query='query { viewer { login } }'";

describe('botgesprekken-sluiten/AC-9 bare mutations on review conversations and comments are closed for every role', () => {
  describe.each(ROLES)('%s', (role) => {
    test('botgesprekken-sluiten/AC-9: every mutation gives the existing reason (negative table; the read query is the base)', () => {
      expectedTable({
        base: READ_QUERY,
        check: (command) => !refusesWith(command, REASON_MUTATION, role),
        cases: MUTATIONS.map((name) => ({ name, change: () => mutationCommand(name) })),
      });
    });
  });

  test.each(MUTATIONS)(
    'botgesprekken-sluiten/AC-9: %s: the main session gets a deny with the existing reason',
    (name) => {
      const result = verdict(mutationCommand(name));
      expect(result.result).toBe('deny');
      expect(result.reason).toContain(REASON_MUTATION);
    },
  );
});

// The delete route (AC-10): `gh api` that changes or deletes a review comment, for every role, also the main session.
// The table of the spec.
const READ_REMARK = 'gh api repos/o/r/pulls/comments/1';
const REFUSALS = [
  'gh api -X DELETE repos/o/r/pulls/comments/1',
  'gh api -XDELETE repos/o/r/pulls/comments/1',
  'gh api -iX DELETE repos/o/r/pulls/comments/1',
  'gh api -X=DELETE repos/o/r/pulls/comments/1',
  'gh api --method=delete repos/o/r/pulls/comments/1',
  'gh api -X PUT repos/o/r/pulls/comments/1',
  'gh api --method PATCH repos/o/r/pulls/comments/1 -f body=x',
  'gh api repos/o/r/pulls/comments/1 -f body=x',
  'gh api repos/o/r/pulls/comments/1 --field body=x',
  'gh api repos/o/r/pulls/comments/1 --raw-field body=x',
  'gh api repos/o/r/pulls/comments/1 -F body=@-',
  'gh api repos/o/r/pulls/comments/1 --input f.json',
  'gh api -X DELETE /repos/O/R/Pulls/Comments/1/',
  "gh api -X DELETE 'repos/o/r/pulls/comments/1?x=1'",
  "gh api -X DELETE 'repos/o/r/pulls/comments/1#x'",
  'gh api -X DELETE https://api.github.com/repos/o/r/pulls/comments/1',
  "gh api -X DELETE 'repos/{owner}/{repo}/pulls/comments/1'",
  'gh api -X DELETE repositories/1/pulls/comments/1',
  'gh -R o/r api -X DELETE repos/o/r/pulls/comments/1',
  'gh --repo=o/r api -X DELETE repos/o/r/pulls/comments/1',
  '/usr/bin/gh api -X DELETE repos/o/r/pulls/comments/1',
  'command gh api -X DELETE repos/o/r/pulls/comments/1',
];

describe('botgesprekken-sluiten/AC-10 delete route closed: changing or deleting a review comment via gh api, for every role', () => {
  describe.each(ROLES)('%s', (role) => {
    test('botgesprekken-sluiten/AC-10: every writing form gives the reason of the delete route (negative table; the read form is the base)', () => {
      expectedTable({
        base: READ_REMARK,
        check: (command) => !refusesWith(command, REASON_WIPE_ROUTE, role),
        cases: REFUSALS.map((command) => ({ name: command, change: () => command })),
      });
    });
  });

  // The reviewer may never run `gh api` itself (existing rule, framework §8), so it is not in this list.
  test('botgesprekken-sluiten/AC-10: the main session and the subagent may read a comment: no deny', () => {
    expect(verdictOf(READ_REMARK).deny).toStrictEqual([]);
    for (const agent of ['developer', 'tester', 'architect']) {
      expect(verdictOf(READ_REMARK, { agent }).deny).toStrictEqual([]);
    }
  });

  test('botgesprekken-sluiten/AC-10: -X GET: the main session gets no deny; a subagent keeps the existing deny (only reading options), not the one of the delete route', () => {
    const command = 'gh api -X GET repos/o/r/pulls/comments/1';
    expect(verdictOf(command).deny).toStrictEqual([]);
    for (const agent of SUBAGENTS) {
      expect(verdictOf(command, { agent }).deny.length).toBeGreaterThan(0);
      expect(refusesWith(command, REASON_WIPE_ROUTE, agent)).toBe(false);
    }
  });

  test('botgesprekken-sluiten/AC-10: the reply route of the main session gives no deny; a subagent keeps the existing deny (writing via gh api), not the one of the delete route', () => {
    const commands = [
      'gh api -X POST repos/o/r/pulls/12/comments/1/replies -F body=@antwoord.md',
      'gh api -X POST repos/BramLambertJansen/template/pulls/803/comments/4617193252/replies -F body=@antwoord.md',
    ];
    for (const command of commands) {
      expect(verdictOf(command).deny).toStrictEqual([]);
      for (const agent of SUBAGENTS) {
        expect(verdictOf(command, { agent }).deny.length).toBeGreaterThan(0);
        expect(refusesWith(command, REASON_WIPE_ROUTE, agent)).toBe(false);
      }
    }
  });
});
