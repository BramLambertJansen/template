import { describe, expect, test } from 'vitest';
import { CUSTOMER_LIMITS } from '../limits.ts';
import {
  createCustomerContract,
  createCustomerInput,
  customerItem,
  customersListContract,
  customersSearch,
  deleteCustomerContract,
  updateCustomerContract,
  updateCustomerInput,
} from './customers.ts';

// Spec customers: contract shape and input rules (customers/AC-4). The inputs are strict; all three fields are
// required (null clears an optional field); name, email and note are trimmed before the checks (OV-8).
const UUID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const valid = { name: 'Ada Lovelace', email: 'ada@example.com', note: 'First programmer' };
const accepts = (input: unknown) => createCustomerInput.safeParse(input).success;
// Negative table in the shape of expectNegativeTable (lesson #401): first prove that the base holds, then change exactly
// one condition per row and collect the rows that are wrongly accepted or change nothing. test/support/negative-table.ts
// uses node:util and does not fit in the src tsconfig.
interface NegativeTable {
  readonly base: Record<string, unknown>;
  readonly check: (input: Record<string, unknown>) => boolean;
  readonly cases: readonly {
    readonly name: string;
    readonly change: (base: Record<string, unknown>) => Record<string, unknown>;
  }[];
}
const expectNegativeTable = ({ base, check, cases }: NegativeTable): void => {
  expect(check(base), 'the base must be valid first').toBe(true);
  const failures = cases.flatMap(({ name, change }) => {
    const changed = change(structuredClone(base));
    if (JSON.stringify(changed) === JSON.stringify(base)) return [`${name}: changes nothing about the base`];
    return check(changed) ? [`${name}: still accepted`] : [];
  });
  expect(failures).toStrictEqual([]);
};

const base: Record<string, unknown> = valid;
const withField = (field: string, value: unknown) => ({ ...valid, [field]: value });
const without = (input: Record<string, unknown>, key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(input).filter(([name]) => name !== key));
const refusedField = (field: string, cases: readonly (readonly [string, unknown])[]) => {
  expectNegativeTable({
    base,
    check: (input) => createCustomerInput.safeParse(input).success,
    cases: cases.map(([name, value]) => ({ name, change: (b) => ({ ...b, [field]: value }) })),
  });
};

describe('the contracts of the customers resource', () => {
  test('customers/AC-4: methods, paths and permissions', () => {
    expect([customersListContract.method, customersListContract.path, customersListContract.permission]).toStrictEqual([
      'GET',
      '/customers',
      'customers:read',
    ]);
    expect([
      createCustomerContract.method,
      createCustomerContract.path,
      createCustomerContract.permission,
    ]).toStrictEqual(['POST', '/customers', 'customers:write']);
    expect([
      updateCustomerContract.method,
      updateCustomerContract.path,
      updateCustomerContract.permission,
    ]).toStrictEqual(['PATCH', '/customers/:id', 'customers:write']);
    expect([
      deleteCustomerContract.method,
      deleteCustomerContract.path,
      deleteCustomerContract.permission,
    ]).toStrictEqual(['DELETE', '/customers/:id', 'customers:write']);
  });

  test('customers/AC-4: customerItem has id, name, nullable email and note and the two times, strict', () => {
    const item = {
      id: UUID,
      name: 'Ada',
      email: null,
      note: null,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };
    expect(customerItem.safeParse(item).success).toBe(true);
    expect(customerItem.safeParse({ ...item, email: 'a@b.nl', note: 'x' }).success).toBe(true);
    expect(customerItem.safeParse({ ...item, id: 'nope' }).success).toBe(false);
    expect(customerItem.safeParse({ ...item, ownerId: 'x' }).success).toBe(false);
    expect(customerItem.safeParse({ ...item, email: undefined }).success).toBe(false);
  });

  test('customers/AC-4: DELETE output is null; the other outputs are the item', () => {
    expect(deleteCustomerContract.output.safeParse(null).success).toBe(true);
    expect(deleteCustomerContract.output.safeParse({}).success).toBe(false);
    expect(createCustomerContract.output).toBe(customerItem);
    expect(updateCustomerContract.output).toBe(customerItem);
  });
});

describe('customers/AC-4: the create input', () => {
  test('customers/AC-4: a valid input passes and the strings come out trimmed', () => {
    expect(createCustomerInput.parse(valid)).toStrictEqual(valid);
    expect(
      createCustomerInput.parse({ name: '  Ada  ', email: '  ada@example.com ', note: '  a note  ' }),
    ).toStrictEqual({ name: 'Ada', email: 'ada@example.com', note: 'a note' });
  });

  test('customers/AC-4: email and note may be null (null clears an optional field)', () => {
    expect(createCustomerInput.parse({ name: 'Ada', email: null, note: null })).toStrictEqual({
      name: 'Ada',
      email: null,
      note: null,
    });
  });

  test('customers/AC-4: a bad name is refused; each row changes only the name', () => {
    refusedField('name', [
      ['an empty name', ''],
      ['a blank name', '   '],
      ['a name of 201 characters', 'a'.repeat(CUSTOMER_LIMITS.maxNameLength + 1)],
      ['a name with a line break (C0)', 'a\nb'],
      ['a name with a tab (C0)', 'a\tb'],
      ['a name with a NUL (C0)', 'a\u0000b'],
      ['a name with DEL', 'a\u007fb'],
      ['a name with a C1 control character', 'a\u0085b'],
      ['a name that is not a string', 5],
      ['a null name', null],
    ]);
  });

  test('customers/AC-4: a name of exactly 200 characters passes, also with letters outside ASCII', () => {
    expect(accepts(withField('name', 'a'.repeat(CUSTOMER_LIMITS.maxNameLength)))).toBe(true);
    expect(accepts(withField('name', 'Zoë Müller-Łukasz'))).toBe(true);
  });

  test('customers/AC-4: a name of 200 characters plus surrounding spaces passes (trim first, then the length)', () => {
    expect(accepts(withField('name', ` ${'a'.repeat(CUSTOMER_LIMITS.maxNameLength)} `))).toBe(true);
  });

  test('customers/AC-4: a bad email is refused; each row changes only the email', () => {
    refusedField('email', [
      ['an invalid address', 'not-an-email'],
      ['an address without a domain', 'ada@'],
      ['an empty string', ''],
      ['a blank string', '   '],
      ['an address above MAX_EMAIL_LENGTH', `${'a'.repeat(250)}@example.com`],
      ['a number', 5],
    ]);
  });

  test('customers/AC-4: a bad note is refused; each row changes only the note', () => {
    refusedField('note', [
      ['an empty string', ''],
      ['a blank string', '   \n  '],
      ['a note of 2001 characters', 'a'.repeat(CUSTOMER_LIMITS.maxNoteLength + 1)],
      ['a number', 5],
    ]);
  });

  test('customers/AC-4: a note of exactly 2000 characters passes, also with line breaks (multi-line text)', () => {
    expect(accepts(withField('note', 'a'.repeat(CUSTOMER_LIMITS.maxNoteLength)))).toBe(true);
    expect(accepts(withField('note', 'line one\nline two'))).toBe(true);
  });

  test('customers/AC-4: the email is stored as sent apart from trimming (no case normalisation)', () => {
    expect(createCustomerInput.parse(withField('email', 'Ada@Example.COM')).email).toBe('Ada@Example.COM');
  });

  test('customers/AC-4: a missing key is refused; each row omits one key', () => {
    expectNegativeTable({
      base,
      check: (input) => createCustomerInput.safeParse(input).success,
      cases: ['name', 'email', 'note'].map((key) => ({ name: `missing ${key}`, change: (b) => without(b, key) })),
    });
  });

  test('customers/AC-4: an unknown key is refused (strict); each row adds one key', () => {
    expectNegativeTable({
      base,
      check: (input) => createCustomerInput.safeParse(input).success,
      cases: [
        ['ownerId', 'x'],
        ['owner_id', 'x'],
        ['id', UUID],
        ['createdAt', '2026-01-01T00:00:00.000Z'],
        ['extra', 1],
      ].map(([key, value]) => ({
        name: `unknown key ${String(key)}`,
        change: (b) => ({ ...b, [String(key)]: value }),
      })),
    });
  });

  test('customers/AC-4: the POST contract uses this input', () => {
    expect(createCustomerContract.input.safeParse(valid).success).toBe(true);
    expect(createCustomerContract.input.safeParse({ ...valid, name: '' }).success).toBe(false);
  });
});

describe('customers/AC-4: the update input', () => {
  const update = { id: UUID, ...valid };
  const updateBase: Record<string, unknown> = update;

  test('customers/AC-4: the fields plus a uuid id pass; null clears email and note', () => {
    expect(updateCustomerInput.safeParse(update).success).toBe(true);
    expect(updateCustomerInput.safeParse({ ...update, email: null, note: null }).success).toBe(true);
    expect(updateCustomerContract.input.safeParse(update).success).toBe(true);
  });

  test('customers/AC-4: an id that is not a uuid is refused; each row changes only the id', () => {
    expectNegativeTable({
      base: updateBase,
      check: (input) => updateCustomerInput.safeParse(input).success,
      cases: ['abc', '', '..%2Fx', `${UUID}x`, 5].map((id) => ({
        name: `id ${String(id)}`,
        change: (b) => ({ ...b, id }),
      })),
    });
  });

  test('customers/AC-4: a missing key is refused (full replacement); each row omits one key', () => {
    expectNegativeTable({
      base: updateBase,
      check: (input) => updateCustomerInput.safeParse(input).success,
      cases: ['id', 'name', 'email', 'note'].map((key) => ({
        name: `missing ${key}`,
        change: (b) => without(b, key),
      })),
    });
  });

  test('customers/AC-4: the same field rules hold on edit, and an unknown key is refused', () => {
    expect(updateCustomerInput.safeParse({ ...update, name: ' ' }).success).toBe(false);
    expect(updateCustomerInput.safeParse({ ...update, name: 'a'.repeat(201) }).success).toBe(false);
    expect(updateCustomerInput.safeParse({ ...update, email: '' }).success).toBe(false);
    expect(updateCustomerInput.safeParse({ ...update, note: 'a'.repeat(2001) }).success).toBe(false);
    expect(updateCustomerInput.safeParse({ ...update, ownerId: 'x' }).success).toBe(false);
  });

  test('customers/AC-4: DELETE takes only a uuid id, strict', () => {
    expect(deleteCustomerContract.input.safeParse({ id: UUID }).success).toBe(true);
    expect(deleteCustomerContract.input.safeParse({ id: 'abc' }).success).toBe(false);
    expect(deleteCustomerContract.input.safeParse({ id: UUID, extra: 1 }).success).toBe(false);
    expect(deleteCustomerContract.input.safeParse({}).success).toBe(false);
  });
});

describe('customers/AC-4: the list query', () => {
  const api = customersListContract.input;

  test('customers/AC-4: sort newest is the only sort and the default; limit defaults to the page size', () => {
    expect(api.parse({})).toStrictEqual({ sort: 'newest', limit: CUSTOMER_LIMITS.pageSize });
    expect(api.safeParse({ sort: 'newest' }).success).toBe(true);
    expect(api.safeParse({ sort: 'nieuwste' }).success).toBe(false);
    expect(customersSearch.pageSize).toBe(CUSTOMER_LIMITS.pageSize);
  });

  test('customers/AC-4: limit runs from 1 to the page size; q and cursor are accepted; unknown keys are refused', () => {
    expect(api.safeParse({ limit: 1 }).success).toBe(true);
    expect(api.safeParse({ limit: CUSTOMER_LIMITS.pageSize }).success).toBe(true);
    expect(api.safeParse({ limit: 0 }).success).toBe(false);
    expect(api.safeParse({ limit: CUSTOMER_LIMITS.pageSize + 1 }).success).toBe(false);
    expect(api.safeParse({ q: 'ada', cursor: 'x' }).success).toBe(true);
    expect(api.safeParse({ ownerId: 'x' }).success).toBe(false);
    expect(api.safeParse({ email: 'a@b.nl' }).success).toBe(false);
  });
});
