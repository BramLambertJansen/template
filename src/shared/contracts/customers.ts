import { z } from 'zod';
import { pageSchema } from '#core/shared/cursor.ts';
import { MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { defineListSearch } from '#core/shared/list-search.ts';
import { CustomerId } from '../ids.ts';
import { CUSTOMER_LIMITS, MAX_EMAIL_LENGTH } from '../limits.ts';
import { defineContract } from './kit.ts';

// Customers (spec customers): list, create, update and delete the own customers. Shape of the resource generator
// (scripts/kit/templates/contract.ts.tmpl), but create and update return the customer and there is one sort.

// Path parameter `:id`: the column is a uuid. z.uuid() checks the shape, so `abc` or `..%2Fx` gives VALIDATION before the
// handler and never a 500 from Postgres; the pipe keeps the brand in the type.
export const customerIdParam = z.uuid().pipe(CustomerId);

export const customerItem = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string().nullable(),
    note: z.string().nullable(),
    // ISO 8601 with time zone and microseconds, the same value as in the cursor; display via format.date.
    createdAt: z.string(),
  })
  .strict();

// The three editable fields; email and note are required keys, null = none. An empty or whitespace-only note is VALIDATION
// (the form sends null instead).
const customerFields = {
  name: z
    .string()
    .trim()
    .min(1, 'Vul een naam in.')
    .max(CUSTOMER_LIMITS.nameMax, `Hooguit ${String(CUSTOMER_LIMITS.nameMax)} tekens.`),
  email: z.email('Vul een geldig e-mailadres in.').max(MAX_EMAIL_LENGTH).nullable(),
  note: z
    .string()
    .trim()
    .min(1)
    .max(CUSTOMER_LIMITS.noteMax, `Hooguit ${String(CUSTOMER_LIMITS.noteMax)} tekens.`)
    .nullable(),
};

// One sort `nieuwste`; q searches in the name. cursorKeys: (created at, id).
export const CUSTOMER_SORTS = ['nieuwste'] as const;
export const customersSearch = defineListSearch({
  sorts: CUSTOMER_SORTS,
  filters: {},
  cursorKeys: { nieuwste: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH] },
  pageSize: CUSTOMER_LIMITS.pageSize,
});

export const customersListContract = defineContract({
  method: 'GET',
  path: '/customers',
  input: customersSearch.api,
  output: pageSchema(customerItem),
  permission: 'customers:read',
});

export const customerCreateInput = z.object(customerFields).strict();

export const customersCreateContract = defineContract({
  method: 'POST',
  path: '/customers',
  input: customerCreateInput,
  output: customerItem,
  permission: 'customers:write',
});

// PATCH replaces all three fields: the edit form always sends the whole customer.
export const customerUpdateInput = z.object({ id: customerIdParam, ...customerFields }).strict();

export const customersUpdateContract = defineContract({
  method: 'PATCH',
  path: '/customers/:id',
  input: customerUpdateInput,
  output: customerItem,
  permission: 'customers:write',
});

export const customersDeleteContract = defineContract({
  method: 'DELETE',
  path: '/customers/:id',
  input: z.object({ id: customerIdParam }).strict(),
  output: z.null(),
  permission: 'customers:write',
});
