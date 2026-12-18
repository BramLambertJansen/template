import { z } from 'zod';
import { pageSchema } from '#core/shared/cursor.ts';
import { MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { defineListSearch } from '#core/shared/list-search.ts';
import { CUSTOMER_LIMITS, MAX_EMAIL_LENGTH } from '../limits.ts';
import { defineContract } from './kit.ts';

// Customers (spec customers): list, create, edit and delete own customers. All three fields are required in every
// input (null clears an optional field); name, email and note are trimmed before the checks (OV-8). The path id is
// always a uuid: another value gives VALIDATION before the handler touches the database (customers/AC-8).

// No control characters (C0, DEL and C1); the same rule is a CHECK on public.customers.name.
function hasControlCharacter(name: string): boolean {
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

export const customerItem = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string().nullable(),
    note: z.string().nullable(),
    // ISO 8601 with time zone; display via format.date.
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();

// Shared by create and edit (and reused by the form schema in the feature).
export const customerFields = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(CUSTOMER_LIMITS.maxNameLength)
    .refine((name) => !hasControlCharacter(name)),
  email: z.string().trim().pipe(z.email().max(MAX_EMAIL_LENGTH)).nullable(),
  note: z.string().trim().min(1).max(CUSTOMER_LIMITS.maxNoteLength).nullable(),
});

export const createCustomerInput = customerFields.strict();
export const updateCustomerInput = customerFields.extend({ id: z.uuid() }).strict();

export const createCustomerContract = defineContract({
  method: 'POST',
  path: '/customers',
  input: createCustomerInput,
  output: customerItem,
  permission: 'customers:write',
});

export const updateCustomerContract = defineContract({
  method: 'PATCH',
  path: '/customers/:id',
  input: updateCustomerInput,
  output: customerItem,
  permission: 'customers:write',
});

export const deleteCustomerContract = defineContract({
  method: 'DELETE',
  path: '/customers/:id',
  input: z.object({ id: z.uuid() }).strict(),
  output: z.null(),
  permission: 'customers:write',
});

// Newest first; the cursor is [sort, createdAt, id] of the last row; q searches in the name.
export const CUSTOMER_SORTS = ['newest'] as const;
export const customersSearch = defineListSearch({
  sorts: CUSTOMER_SORTS,
  filters: {},
  cursorKeys: { newest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH] },
  pageSize: CUSTOMER_LIMITS.pageSize,
});

export const customersListContract = defineContract({
  method: 'GET',
  path: '/customers',
  input: customersSearch.api,
  output: pageSchema(customerItem),
  permission: 'customers:read',
});
