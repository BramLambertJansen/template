import { AppError } from '#core/api/errors.ts';
import {
  customersCreateContract,
  customersDeleteContract,
  customersListContract,
  customersUpdateContract,
} from '#shared/contracts/customers.ts';
import { defineRoute } from '../kit.ts';

// Resource customers (spec docs/template/specs/customers.md), made by pnpm new:resource.
// Workflow step 2 (framework §8): every route returns 501 until the developer builds it; the tester writes the tests first.
// The table public.customers appears in src/api/db/schema.ts after pnpm db:generate. The list returns `input.limit` rows (fetch
// one more to see whether there is a next page), not the constant itself: the contract caps `limit` at
// CUSTOMERS_PAGE_SIZE (limits.ts) and fills in that value when the client sends nothing.
// The list (spec lijstpagina): sort on (aangemaakt, id) and keep the cursor per sort. Decode the cursor with
// `decodeListCursor` and make `q` fit for ilike with `containsPattern`, both from '#core/api/route/list-query.ts' (an
// own copy is refused by the rail lijstquery). Make the cursor with `customersSearch.encodeCursor(sort, [aangemaakt, id])`,
// not with the separate `encodeCursor`: that one follows `cursorKeys` from the contract.
function notImplemented(): never {
  throw new AppError('NOT_IMPLEMENTED');
}

export const customersListRoute = defineRoute(customersListContract, notImplemented);
export const customersCreateRoute = defineRoute(customersCreateContract, notImplemented);
// Deleting the own row (shape: `src/api/routes/files.ts`), and updating by analogy: one delete or update under RLS
// with `.returning()`; 0 rows means the row does not exist or belongs to someone else, so `NOT_FOUND`, no select beforehand and
// no FORBIDDEN.
export const customersUpdateRoute = defineRoute(customersUpdateContract, notImplemented);
export const customersDeleteRoute = defineRoute(customersDeleteContract, notImplemented);
