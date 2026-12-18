import { z } from 'zod';
import { pageSchema } from '#core/shared/cursor.ts';
import { MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH } from '#core/shared/limits.ts';
import { defineListSearch } from '#core/shared/list-search.ts';
import { CustomersId } from '../ids.ts';
import {
  CUSTOMERS_PAGE_SIZE,
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_CUSTOMER_NOTE_LENGTH,
  MAX_EMAIL_LENGTH,
} from '../limits.ts';
import { defineContract } from './kit.ts';

// Resource customers (spec docs/specs/customers.md), made by pnpm new:resource.
// List with search, sort and cursor (spec lijstpagina), create, update and delete. The fields come from the spec: in the item and in the input of
// create and update, with limits from limits.ts.
// Rate limit (spec rate-limit): without `rateLimit` the default per method applies (GET → 'lezen', otherwise 'schrijven');
// a route that sends mail or does something else expensive gets `rateLimit: 'duur'`.
// Search and sort in the search params: one schema for the API (strict) and the web route (validateSearch). Filters per
// resource come from the spec: add them to `filters`, with the columns in the handler.
// cursorKeys (spec lijstpagina, key budget): per sort the maximum length of each key part after the sort, here
// (createdAt, id). A new sort on a text field names the limit from limits.ts; if the cursor does not fit in MAX_CURSOR_LENGTH,
// defineListSearch already throws on load.
// pageSize (spec suite-volgt-contract): the API accepts `limit` from 1 to CUSTOMERS_PAGE_SIZE inclusive, by default that limit; the
// security suite sends `limit: 1` to probe the cursor. The web route has no `limit`.
export const customersSearch = defineListSearch({
  sorts: ['nieuwste'],
  filters: {},
  cursorKeys: { nieuwste: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH] },
  pageSize: CUSTOMERS_PAGE_SIZE,
});

export const customersItem = z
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
  output: pageSchema(customersItem),
  permission: 'customers:read',
});

// Path parameter `:id` (spec resource-generator, AC-1): the column is a uuid. `z.uuid()` checks the shape, so that `abc` or
// `..%2F..%2Fx` gives VALIDATION before the handler and never comes back as 500 from Postgres; the pipe to CustomersId keeps the
// brand in the type. `brandedId` alone checks no shape, only length.
export const customersIdParam = z.uuid().pipe(CustomersId);

const NAME_TOO_LONG = `Hooguit ${String(MAX_CUSTOMER_NAME_LENGTH)} tekens.`;
const NOTE_TOO_LONG = `Hooguit ${String(MAX_CUSTOMER_NOTE_LENGTH)} tekens.`;
const EMAIL_INVALID = 'Vul een geldig e-mailadres in.';

function isValidEmail(value: string): boolean {
  return value === '' || (value.length <= MAX_EMAIL_LENGTH && z.email().safeParse(value).success);
}

// Fields of create and update (spec customers OV-2), shared by contract and form. Input side: strings (form values) or
// null/undefined (JSON); output side: `email` and `note` are string or null, `''` and omitted become null. The note is not
// trimmed.
export const customersFields = {
  name: z.string().trim().min(1, 'Vul een naam in.').max(MAX_CUSTOMER_NAME_LENGTH, NAME_TOO_LONG),
  email: z
    .string()
    .trim()
    .refine(isValidEmail, EMAIL_INVALID)
    .nullish()
    .transform((value) => (value === undefined || value === '' ? null : value)),
  note: z
    .string()
    .max(MAX_CUSTOMER_NOTE_LENGTH, NOTE_TOO_LONG)
    .nullish()
    .transform((value) => (value === undefined || value === '' ? null : value)),
};

export const customersCreateInput = z.object(customersFields).strict();

export const customersCreateContract = defineContract({
  method: 'POST',
  path: '/customers',
  input: customersCreateInput,
  output: z.object({ id: CustomersId }).strict(),
  permission: 'customers:write',
});

export const customersUpdateInput = z.object({ id: customersIdParam, ...customersFields }).strict();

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
