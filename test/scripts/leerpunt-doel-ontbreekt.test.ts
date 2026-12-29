import { describe, expect, test } from 'vitest';
import { countsAsMissing } from '../../scripts/kit/leerpunt-check.mjs';
import { expectNegativeTable } from '../support/negative-table.ts';

// Spec leerlus-bewijs AC-13: a duplicate target that does not exist gives no error but "does not exist". GitHub gives a
// 404 for an unknown number and a 410 (Gone) for a deleted issue; both count as a missing target, so the job still sets
// the label and still checks the next duplicate comment. Without `magOntbreken` every error stays an error.
describe('leerlus-bewijs/AC-13 a missing or deleted target does not crash the job', () => {
  test.each([404, 410])('leerlus-bewijs/AC-13: target lookup with status %i counts as missing', (status) => {
    expect(countsAsMissing(status, { mayBeMissing: true })).toBe(true);
  });

  // Negative table (rails/negatieve-tabel, lesson #401): the base counts as missing, each row changes one condition.
  test.each([404, 410])(
    'leerlus-bewijs/AC-13: from status %i another status or no mayBeMissing makes it an error again',
    (status) => {
      expectNegativeTable({
        base: { status, options: { mayBeMissing: true } },
        check: ({ status: s, options }) => countsAsMissing(s, options),
        cases: [
          ...[401, 403, 422, 500].map((other) => ({
            name: `status ${String(other)} stays an error`,
            change: (b: { status: number; options: { mayBeMissing?: boolean } }) => ({ ...b, status: other }),
          })),
          { name: 'without mayBeMissing it stays an error', change: (b) => ({ ...b, options: {} }) },
        ],
      });
    },
  );

  test('leerlus-bewijs/AC-13: DELETE of a label that is already gone (404) counts as missing, 410 does not', () => {
    expect(countsAsMissing(404, { method: 'DELETE' })).toBe(true);
    expect(countsAsMissing(410, { method: 'DELETE' })).toBe(false);
  });
});
