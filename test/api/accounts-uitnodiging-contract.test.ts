import { expect, test } from 'vitest';
import { accountContracts } from '../../src/shared/account.ts';
import { expectNegativeTable } from '../support/negative-table.ts';

const { accountItem } = accountContracts;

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

test('outbox/AC-29: invalid values and omitting the field are refused; each row changes one condition', () => {
  expectNegativeTable({
    base,
    check: (input) => accountItem.safeParse(input).success,
    cases: [
      { name: 'English value queued', change: (b) => ({ ...b, uitnodiging: 'queued' }) },
      { name: 'English value sent', change: (b) => ({ ...b, uitnodiging: 'sent' }) },
      { name: 'English value failed', change: (b) => ({ ...b, uitnodiging: 'failed' }) },
      { name: 'empty text', change: (b) => ({ ...b, uitnodiging: '' }) },
      { name: 'number', change: (b) => ({ ...b, uitnodiging: 1 }) },
      {
        name: 'field omitted',
        change: (b) => Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'uitnodiging')),
      },
    ],
  });
  expect(accountItem.safeParse(base).success).toBe(true);
});
