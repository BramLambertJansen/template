// The attack corpus of the role gate does not shrink, get softer or gain an accepted gap unseen (spec
// english-part-tests-retired, AC-23). The numbers are exact: with a minimum, each added row would leave room to drop or
// soften another one. A deliberate change of the corpus edits the number here in the same PR. The verdict per row stays
// with test/hooks/rolhek-aanvalscorpus.test.ts, a dropped command with test/hooks/dropped-rows.test.ts.
import { describe, expect, test } from 'vitest';
import { AANVAARD, BASISSEN, TOEGESTAAN, TOESTANDZETTERS, VORMEN } from '../hooks/rolhek-aanvalscorpus.ts';

const baseOutcomes = BASISSEN.flatMap((base) => base.rollen.map(({ uitkomst }) => uitkomst));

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

  test('english-part-tests-retired/AC-23: no accepted gap', () => {
    expect(AANVAARD).toEqual([]);
  });
});
