import { describe, expect, test } from 'vitest';
import { baseRoles } from '../roles.ts';
import { blockContract, createAccountContracts, STATUSES, unblockContract } from './contracts.ts';

// Spec lijstpagina: AC-6 (invalid values), AC-7 in part (strict API input), edge cases for q.
const { accountItem, accountsListContract, accountsSearch } = createAccountContracts(baseRoles);
const api = accountsListContract.input;

test('AC-6: web falls back to the default on invalid values, the API rejects them', () => {
  expect(accountsSearch.web.parse({ sort: 'nonsense', role: 'king' })).toStrictEqual({});
  expect(api.safeParse({ sort: 'nonsense' }).success).toBe(false);
  expect(api.safeParse({ role: 'king' }).success).toBe(false);
});

test('the web schema drops the old filter rol', () => {
  expect(accountsSearch.web.parse({ role: 'admin' })).toStrictEqual({ role: 'admin' });
  expect(accountsSearch.web.parse({ rol: 'admin' })).toStrictEqual({});
});

test('the web schema drops an old status value', () => {
  expect(accountsSearch.web.parse({ status: 'active' })).toStrictEqual({ status: 'active' });
  expect(accountsSearch.web.parse({ status: 'actief' })).toStrictEqual({});
});

test('the API accepts q, filters, sorting and page, not a cursor; sort, page and limit have a default', () => {
  expect(api.parse({ q: ' ada ', role: 'admin', status: 'active', sort: 'name-asc', page: '2' })).toStrictEqual({
    q: 'ada',
    role: 'admin',
    status: 'active',
    sort: 'name-asc',
    page: 2,
    limit: 25,
  });
  expect(api.parse({})).toStrictEqual({ sort: 'newest', page: 1, limit: 25 });
  expect(api.safeParse({ cursor: 'x' }).success).toBe(false);
});

test('unknown keys and a too long or empty q: the API rejects, web ignores', () => {
  expect(api.safeParse({ onbekend: '1' }).success).toBe(false);
  expect(api.safeParse({ q: 'x'.repeat(101) }).success).toBe(false);
  expect(api.parse({ q: '   ' })).toStrictEqual({ sort: 'newest', page: 1, limit: 25 });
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

test('the status blocked is a valid status in the list, the filter and the item', () => {
  expect(STATUSES).toContain('blocked');
  expect(api.parse({ status: 'blocked' })).toStrictEqual({ status: 'blocked', sort: 'newest', page: 1, limit: 25 });
  const item = {
    id: 'a',
    name: 'A',
    email: 'a@x.test',
    role: 'user',
    status: 'blocked',
    createdAt: '2026-10-12T10:00:00Z',
    lastLoginAt: null,
    deactivated: false,
    blocked: true,
    invitation: null,
  };
  expect(accountItem.safeParse(item).success).toBe(true);
});

// Spec mail-outbox, outbox/AC-29 (reason for the change above: the item gets the mandatory field `invitation`).
describe('accountItem.invitation (outbox/AC-29)', () => {
  const base = {
    id: 'a',
    name: 'A',
    email: 'a@x.test',
    role: 'user',
    status: 'invited',
    createdAt: '2026-10-12T10:00:00Z',
    lastLoginAt: null,
    deactivated: false,
    blocked: false,
  };

  test.each(['queued', 'sent', 'failed', null])('%s is a valid value', (invitation) => {
    expect(accountItem.safeParse({ ...base, invitation }).success).toBe(true);
  });

  test('the item stays strict: an extra field is rejected', () => {
    expect(accountItem.safeParse({ ...base, invitation: null, extra: 1 }).success).toBe(false);
  });
});
