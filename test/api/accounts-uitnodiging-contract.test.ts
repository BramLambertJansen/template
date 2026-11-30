import { expect, test } from 'vitest';
import { accountItem } from '../../src/shared/contracts/accounts.ts';
import { expectNegativeTable } from '../support/negative-table.ts';

// Spec mail-outbox, outbox/AC-29: ongeldige waarden van `uitnodiging` en het weglaten van het veld worden geweigerd. Dit staat in
// test/ en niet naast het contract omdat de helper Node-types nodig heeft, die het web-project van src/shared niet kent.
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
