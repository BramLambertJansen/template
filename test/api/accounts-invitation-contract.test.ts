import { expect, test } from 'vitest';
import { accountContracts } from '../../src/shared/account.ts';
import { expectNegativeTable } from '../support/negative-table.ts';

const { accountItem } = accountContracts;

// Spec mail-outbox, outbox/AC-29: invalid values of `invitation` and omitting the field are refused. This is in test/
// and not next to the contract because the helper needs Node types, which the web project of src/shared does not know.
const base: Record<string, unknown> = {
  id: 'a',
  name: 'A',
  email: 'a@x.test',
  role: 'user',
  status: 'invited',
  createdAt: '2026-10-12T10:00:00Z',
  lastLoginAt: null,
  deactivated: false,
  blocked: false,
  invitation: 'queued',
};

test('outbox/AC-29: invalid values and omitting the field are refused; each row changes one condition', () => {
  expectNegativeTable({
    base,
    check: (input) => accountItem.safeParse(input).success,
    cases: [
      { name: 'old value wachtrij', change: (b) => ({ ...b, invitation: 'wachtrij' }) },
      { name: 'old value verstuurd', change: (b) => ({ ...b, invitation: 'verstuurd' }) },
      { name: 'old value mislukt', change: (b) => ({ ...b, invitation: 'mislukt' }) },
      { name: 'empty text', change: (b) => ({ ...b, invitation: '' }) },
      { name: 'number', change: (b) => ({ ...b, invitation: 1 }) },
      {
        name: 'field omitted',
        change: (b) => Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'invitation')),
      },
    ],
  });
  expect(accountItem.safeParse(base).success).toBe(true);
});
