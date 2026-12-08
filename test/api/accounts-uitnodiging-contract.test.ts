import { expect, test } from 'vitest';
import { accountItem } from '../../src/shared/contracts/accounts.ts';
import { expectNegativeTable } from '../support/negative-table.ts';

// Spec mail-outbox, outbox/AC-29: invalid values of `uitnodiging` and omitting the field are refused. This is in test/
// and not next to the contract because the helper needs Node types, which the web project of src/shared does not know.
const base: Record<string, unknown> = {
  id: 'a',
  naam: 'A',
  email: 'a@x.test',
  rol: 'user',
  status: 'uitgenodigd',
  aangemaakt: '2026-10-12T10:00:00Z',
  laatstIngelogd: null,
  gedeactiveerd: false,
  geblokkeerd: false,
  uitnodiging: 'wachtrij',
};

test('outbox/AC-29: ongeldige waarden en weglaten worden geweigerd; elke rij wijzigt één voorwaarde', () => {
  expectNegativeTable({
    base,
    check: (input) => accountItem.safeParse(input).success,
    cases: [
      { name: 'Engelse waarde queued', change: (b) => ({ ...b, uitnodiging: 'queued' }) },
      { name: 'Engelse waarde sent', change: (b) => ({ ...b, uitnodiging: 'sent' }) },
      { name: 'Engelse waarde failed', change: (b) => ({ ...b, uitnodiging: 'failed' }) },
      { name: 'lege tekst', change: (b) => ({ ...b, uitnodiging: '' }) },
      { name: 'getal', change: (b) => ({ ...b, uitnodiging: 1 }) },
      {
        name: 'veld weggelaten',
        change: (b) => Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'uitnodiging')),
      },
    ],
  });
  expect(accountItem.safeParse(base).success).toBe(true);
});
