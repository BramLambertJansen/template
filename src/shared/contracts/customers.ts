import { z } from 'zod';
import { pageSchema } from '#core/shared/cursor.ts';
import { MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { defineListSearch } from '#core/shared/list-search.ts';
import { CustomersId } from '../ids.ts';
import {
  CUSTOMER_NAME_MAX_LENGTH,
  CUSTOMER_NOTE_MAX_LENGTH,
  CUSTOMERS_PAGE_SIZE,
  MAX_EMAIL_LENGTH,
} from '../limits.ts';
import { defineContract } from './kit.ts';

// Resource customers (spec docs/template/specs/customers.md): list with cursor, create, partial update and delete.
// Rate limit: without rateLimit the default per method applies (GET lezen, otherwise schrijven).
// The list: one sort, nieuwste (created_at desc, id desc); cursor keys (created_at, id).
export const customersSearch = defineListSearch({
  sorts: ['nieuwste'],
  filters: {},
  cursorKeys: { nieuwste: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH] },
  pageSize: CUSTOMERS_PAGE_SIZE,
});

export const customerItem = z
  .object({
    id: CustomersId,
    name: z.string(),
    email: z.string().nullable(),
    note: z.string().nullable(),
    // ISO 8601 with time zone; display via format.date.
    createdAt: z.string(),
  })
  .strict();

export const customersListContract = defineContract({
  method: 'GET',
  path: '/customers',
  input: customersSearch.api,
  output: pageSchema(customerItem),
  permission: 'customers:read',
});

// Path parameter :id: z.uuid() checks the shape, so abc gives VALIDATION before the handler; the pipe keeps the brand.
export const customersIdParam = z.uuid().pipe(CustomersId);

// Field rules shared by create and update; only constants from limits.ts (R-CODE-07).
const nameField = z.string().trim().min(1).max(CUSTOMER_NAME_MAX_LENGTH);
const emailField = z.email().max(MAX_EMAIL_LENGTH).nullable().optional();
const noteField = z.string().max(CUSTOMER_NOTE_MAX_LENGTH).nullable().optional();

export const customersCreateInput = z.object({ name: nameField, email: emailField, note: noteField }).strict();

export const customersCreateContract = defineContract({
  method: 'POST',
  path: '/customers',
  input: customersCreateInput,
  output: z.object({ id: CustomersId }).strict(),
  permission: 'customers:write',
});

// Partial update: an absent field stays, null clears email or note; a body without any of the three is VALIDATION.
export const customersUpdateInput = z
  .object({ id: customersIdParam, name: nameField.optional(), email: emailField, note: noteField })
  .strict()
  .refine((input) => input.name !== undefined || input.email !== undefined || input.note !== undefined);

export const customersUpdateContract = defineContract({
  method: 'PATCH',
  path: '/customers/:id',
  input: customersUpdateInput,
  output: z.null(),
  permission: 'customers:write',
});

export const customersDeleteContract = defineContract({
  method: 'DELETE',
  path: '/customers/:id',
  input: z.object({ id: customersIdParam }).strict(),
  output: z.null(),
  permission: 'customers:write',
});
