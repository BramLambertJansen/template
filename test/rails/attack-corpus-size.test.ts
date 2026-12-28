// The attack corpus of the role gate does not shrink, get softer or gain an accepted gap unseen (spec
// english-part-tests-retired, AC-23). The numbers are exact: with a minimum, each added row would leave room to drop or
// soften another one. A deliberate change of the corpus edits the number here in the same PR. The verdict per row stays
// with test/hooks/rolhek-aanvalscorpus.test.ts, a dropped command with test/hooks/dropped-rows.test.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { AANVAARD, BASISSEN, TOEGESTAAN, TOESTANDZETTERS, VORMEN, type Rol } from '../hooks/rolhek-aanvalscorpus.ts';

const baseOutcomes = BASISSEN.flatMap((base) => base.rollen.map(({ uitkomst }) => uitkomst));

const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));

/** The number of deny reasons of the role gate for a Bash command of a role; '' is the main session. */
function denies(command: string, rol: Rol): number {
  const input = { tool_name: 'Bash', tool_input: { command }, ...(rol === '' ? {} : { agent_type: rol }) };
  const world = { read: () => null, committed: () => false, isDir: () => false, branch: 'feat/x' };
  return decide(input, { root: '/repo', cwd: '/repo', config, ...world }).deny.length;
}

describe('english-part-tests-retired/AC-23: the size of the attack corpus', () => {
  test('english-part-tests-retired/AC-23: 48 forms and 15 state setters', () => {
    expect(VORMEN).toHaveLength(48);
    expect(TOESTANDZETTERS).toHaveLength(15);
  });

  test('english-part-tests-retired/AC-23: 50 pairs of a base row and a role give deny and 2 give ask', () => {
    expect(baseOutcomes.filter((outcome) => outcome === 'deny')).toHaveLength(50);
    expect(baseOutcomes.filter((outcome) => outcome === 'ask')).toHaveLength(2);
    expect(baseOutcomes).toHaveLength(52);
  });

  test('english-part-tests-retired/AC-23: 13 pairs of an allowed row and a role', () => {
    expect(TOEGESTAAN.flatMap((row) => row.rollen)).toHaveLength(13);
  });

  // The corpus test asks of a state setter only that the command does not go through, so an `ask` would pass there.
  test('english-part-tests-retired/AC-23: every state setter before an allowed row gives deny, never ask', () => {
    const softer = TOESTANDZETTERS.flatMap(({ voor }) =>
      TOEGESTAAN.flatMap(({ commando, rollen }) =>
        rollen.filter((rol) => denies(voor + commando, rol) === 0).map((rol) => `${rol}: ${voor}${commando}`),
      ),
    );
    expect(softer).toEqual([]);
  });

  test('english-part-tests-retired/AC-23: no accepted gap', () => {
    expect(AANVAARD).toEqual([]);
  });
});
