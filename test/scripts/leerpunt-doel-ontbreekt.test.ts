import { describe, expect, test } from 'vitest';
import { teltAlsOntbrekend } from '../../scripts/kit/leerpunt-check.mjs';
import { expectNegativeTable } from '../support/negative-table.ts';

// Spec leerlus-bewijs AC-13: a duplicate target that does not exist gives no error but "does not exist". GitHub gives a
// 404 for an unknown number and a 410 (Gone) for a deleted issue; both count as a missing target, so the job still sets
// the label and still checks the next duplicate comment. Without `magOntbreken` every error stays an error.
describe('leerlus-bewijs/AC-13 een ontbrekend of verwijderd doel crasht de job niet', () => {
  test.each([404, 410])('leerlus-bewijs/AC-13: doelopvraag met status %i telt als ontbrekend', (status) => {
    expect(teltAlsOntbrekend(status, { magOntbreken: true })).toBe(true);
  });

  // Negative table (rails/negatieve-tabel, lesson #401): the base counts as missing, each row changes one condition.
  test.each([404, 410])(
    'leerlus-bewijs/AC-13: vanaf status %i maakt een andere status of geen magOntbreken het weer een fout',
    (status) => {
      expectNegativeTable({
        base: { status, opties: { magOntbreken: true } },
        check: ({ status: s, opties }) => teltAlsOntbrekend(s, opties),
        cases: [
          ...[401, 403, 422, 500].map((ander) => ({
            name: `status ${String(ander)} blijft een fout`,
            change: (b: { status: number; opties: { magOntbreken?: boolean } }) => ({ ...b, status: ander }),
          })),
          { name: 'zonder magOntbreken blijft het een fout', change: (b) => ({ ...b, opties: {} }) },
        ],
      });
    },
  );

  test('leerlus-bewijs/AC-13: DELETE van een label dat al weg is (404) telt als ontbrekend, 410 niet', () => {
    expect(teltAlsOntbrekend(404, { method: 'DELETE' })).toBe(true);
    expect(teltAlsOntbrekend(410, { method: 'DELETE' })).toBe(false);
  });
});
