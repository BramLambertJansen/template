import { describe, expect, test } from 'vitest';
import { baseRoles } from '../roles.ts';
import { blockContract, createAccountContracts, STATUSSEN, unblockContract } from './contracts.ts';

// Spec lijstpagina: AC-6 (invalid values), AC-7 in part (strict API input), edge cases for q.
const { accountItem, accountsListContract, accountsSearch } = createAccountContracts(baseRoles);
const api = accountsListContract.input;

test('AC-6: web falls back to the default on invalid values, the API rejects them', () => {
  expect(accountsSearch.web.parse({ sort: 'nonsense', rol: 'king' })).toStrictEqual({});
  expect(api.safeParse({ sort: 'nonsense' }).success).toBe(false);
  expect(api.safeParse({ rol: 'king' }).success).toBe(false);
});

test('the API accepts q, filters, sorting and cursor; sort has a default', () => {
  expect(api.parse({ q: ' ada ', rol: 'admin', status: 'actief', sort: 'name-asc', cursor: 'x' })).toStrictEqual({
    q: 'ada',
    rol: 'admin',
    status: 'actief',
    sort: 'name-asc',
    cursor: 'x',
  });
  expect(api.parse({})).toStrictEqual({ sort: 'newest' });
});

test('unknown keys and a too long or empty q: the API rejects, web ignores', () => {
  expect(api.safeParse({ onbekend: '1' }).success).toBe(false);
  expect(api.safeParse({ q: 'x'.repeat(101) }).success).toBe(false);
  expect(api.parse({ q: '   ' })).toStrictEqual({ sort: 'newest' });
  expect(accountsSearch.web.parse({ onbekend: '1', q: '   ' })).toStrictEqual({});
});

// Spec accountbeheer-uitbreiding (ADR 0043): blocking and unblocking.
describe.each([
  ['blockContract', blockContract, '/accounts/:id/block'],
  ['unblockContract', unblockContract, '/accounts/:id/unblock'],
])('%s', (_, contract, path) => {
  test('POST with permission accounts:manage and a path with :id', () => {
    expect([contract.method, contract.path, contract.permission]).toStrictEqual(['POST', path, 'accounts:manage']);
  });

  test('input: only an id of 1 to 200 characters, strict; the response is null', () => {
    expect(contract.input.parse({ id: 'abc' })).toStrictEqual({ id: 'abc' });
    for (const bad of [{}, { id: '' }, { id: 'x'.repeat(201) }, { id: 'a', extra: 1 }, { id: 1 }])
      expect(contract.input.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(contract.output.safeParse(null).success).toBe(true);
    expect(contract.output.safeParse({}).success).toBe(false);
  });
});

test('the status geblokkeerd is a valid status in the list, the filter and the item', () => {
  expect(STATUSSEN).toContain('geblokkeerd');
  expect(api.parse({ status: 'geblokkeerd' })).toStrictEqual({ status: 'geblokkeerd', sort: 'newest' });
  const item = {
    id: 'a',
    naam: 'A',
    email: 'a@x.test',
    rol: 'user',
    status: 'geblokkeerd',
    aangemaakt: '2026-10-12T10:00:00Z',
    laatstIngelogd: null,
    gedeactiveerd: false,
    geblokkeerd: true,
    uitnodiging: null,
  };
  expect(accountItem.safeParse(item).success).toBe(true);
});

// Spec mail-outbox, outbox/AC-29 (reason for the change above: the item gets the mandatory field `uitnodiging`).
describe('accountItem.uitnodiging (outbox/AC-29)', () => {
  const base = {
    id: 'a',
    naam: 'A',
    email: 'a@x.test',
    rol: 'user',
    status: 'uitgenodigd',
    aangemaakt: '2026-10-12T10:00:00Z',
    laatstIngelogd: null,
    gedeactiveerd: false,
    geblokkeerd: false,
  };

  test.each(['wachtrij', 'verstuurd', 'mislukt', null])('%s is a valid value', (uitnodiging) => {
    expect(accountItem.safeParse({ ...base, uitnodiging }).success).toBe(true);
  });

  test('the item stays strict: an extra field is rejected', () => {
    expect(accountItem.safeParse({ ...base, uitnodiging: null, extra: 1 }).success).toBe(false);
  });
});
