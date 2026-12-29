// The attack corpus of the role gate does not shrink, get softer or gain an accepted gap unseen (spec
// english-part-tests-retired, AC-23). The numbers are exact: with a minimum, each added row would leave room to drop or
// soften another one. A deliberate change of the corpus edits the number here in the same PR. The verdict per row stays
// with test/hooks/role-gate-attack-corpus.test.ts, a dropped command with test/hooks/dropped-rows.test.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { ACCEPTED, BASES, PERMITTED, STATE_SETTERS, FORMS, type Role } from '../hooks/role-gate-attack-corpus.ts';

const baseOutcomes = BASES.flatMap((base) => base.roles.map(({ outcome }) => outcome));

const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));

/** The number of deny reasons of the role gate for a Bash command of a role; '' is the main session. */
function denies(command: string, role: Role): number {
  const input = { tool_name: 'Bash', tool_input: { command }, ...(role === '' ? {} : { agent_type: role }) };
  const world = { read: () => null, committed: () => false, isDir: () => false, branch: 'feat/x' };
  return decide(input, { root: '/repo', cwd: '/repo', config, ...world }).deny.length;
}

describe('english-part-tests-retired/AC-23: the size of the attack corpus', () => {
  test('english-part-tests-retired/AC-23: 48 forms and 15 state setters', () => {
    expect(FORMS).toHaveLength(48);
    expect(STATE_SETTERS).toHaveLength(15);
  });

  test('english-part-tests-retired/AC-23: 50 pairs of a base row and a role give deny and 2 give ask', () => {
    expect(baseOutcomes.filter((outcome) => outcome === 'deny')).toHaveLength(50);
    expect(baseOutcomes.filter((outcome) => outcome === 'ask')).toHaveLength(2);
    expect(baseOutcomes).toHaveLength(52);
  });

  test('english-part-tests-retired/AC-23: 13 pairs of an allowed row and a role', () => {
    expect(PERMITTED.flatMap((row) => row.roles)).toHaveLength(13);
  });

  // The corpus test asks of a state setter only that the command does not go through, so an `ask` would pass there.
  test('english-part-tests-retired/AC-23: every state setter before an allowed row gives deny, never ask', () => {
    const softer = STATE_SETTERS.flatMap(({ before }) =>
      PERMITTED.flatMap(({ command, roles }) =>
        roles.filter((role) => denies(before + command, role) === 0).map((role) => `${role}: ${before}${command}`),
      ),
    );
    expect(softer).toEqual([]);
  });

  test('english-part-tests-retired/AC-23: no accepted gap', () => {
    expect(ACCEPTED).toEqual([]);
  });
});
