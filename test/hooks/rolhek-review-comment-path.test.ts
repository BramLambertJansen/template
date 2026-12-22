import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { expectNegativeTable } from '../support/negative-table.ts';

const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const reason = 'gh api: only the owner changes or deletes a review comment, for every role (ADR 0098)';

function denials(command: string, agent = '') {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  ).deny;
}

const paths = [
  'pulls/comments/1',
  'pulls/comments/..',
  'pulls/./comments/1',
  'pulls/7/../comments/1',
  'pulls/%2e/comments/1',
  'pulls//7//.%2E///comments//1/',
  'pulls/7/%2E%2e/comments/1',
  'pulls/comments/1/extra/..?query=/../../elsewhere',
  'pulls/comments/1/.#fragment/../../elsewhere',
];

test.each(['', 'developer', 'tester', 'architect', 'reviewer', 'docs'])(
  'botgesprekken-sluiten/AC-10: original and normalized comment writes are owner-only for role "%s"',
  (role) => {
    expectNegativeTable({
      base: 'gh api repos/o/r/pulls/comments/1',
      check: (command) => !denials(command, role).includes(reason),
      cases: paths.map((path) => ({ name: path, change: () => `gh api -X PATCH 'repos/o/r/${path}' -f body=x` })),
    });
  },
);

test('botgesprekken-sluiten/AC-10: comment reads and replies keep their existing permissions', () => {
  const read = 'gh api repos/o/r/pulls/./comments/1';
  const reply = "gh api -X POST 'repos/o/r/pulls/7/./comments/1/replies?next=/../elsewhere' -f body=x";
  expect(denials(read)).toStrictEqual([]);
  expect(denials(read, 'developer')).toStrictEqual([]);
  expect(denials(reply)).toStrictEqual([]);
  const denied = denials(reply, 'developer');
  expect(denied.length).toBeGreaterThan(0);
  expect(denied.includes(reason)).toBe(false);
});
