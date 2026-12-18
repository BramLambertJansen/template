import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '#core/api/errors.ts';
import { containsPattern, decodeListCursor } from '#core/api/route/list-query.ts';
import {
  createCustomerContract,
  customersListContract,
  customersSearch,
  deleteCustomerContract,
  updateCustomerContract,
  type customerItem,
} from '#shared/contracts/customers.ts';
import { CustomerId } from '#shared/ids.ts';
import { customers } from '../db/schema.ts';
import { defineRoute } from '../kit.ts';

// Customers (spec customers). RLS limits every statement to the own rows; a row of someone else is NOT_FOUND, never
// FORBIDDEN (customers/AC-2). Columns the app never writes (id, owner_id, created_at) have no grant.

type CustomerItem = z.input<typeof customerItem>;

// Times as ISO 8601 with microseconds: the same value goes back unchanged into the cursor.
const customerColumns = {
  id: customers.id,
  name: customers.name,
  email: customers.email,
  note: customers.note,
  createdAt: sql<string>`to_json(${customers.createdAt}) #>> '{}'`,
  updatedAt: sql<string>`to_json(${customers.updatedAt}) #>> '{}'`,
};

const customerRow = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

function toItem(row: unknown): CustomerItem {
  return customerRow.parse(row);
}

// Newest first (created_at desc, id desc); q searches in the name (defineListSearch).
export const customersListRoute = defineRoute(customersListContract, async ({ input, actor, tx }) => {
  const from = decodeListCursor(customersSearch, input, [z.iso.datetime({ offset: true }), z.uuid()]);
  const rows = await tx
    .select(customerColumns)
    .from(customers)
    .where(
      and(
        eq(customers.ownerId, actor.userId),
        input.q === undefined ? undefined : sql`${customers.name} ilike ${containsPattern(input.q)}`,
        from === null
          ? undefined
          : sql`(${customers.createdAt}, ${customers.id}) < (${from[0]}::timestamptz, ${from[1]}::uuid)`,
      ),
    )
    .orderBy(desc(customers.createdAt), desc(customers.id))
    .limit(input.limit + 1);
  const page = rows.slice(0, input.limit).map(toItem);
  const last = page.at(-1);
  return {
    items: page,
    nextCursor:
      rows.length > input.limit && last !== undefined
        ? customersSearch.encodeCursor(input.sort, [last.createdAt, last.id])
        : null,
  };
});

// Raw SQL with only the granted columns: the Drizzle insert names every column (id, owner_id, the times) as
// `default`, and the column grants refuse that (42501). The same form as POST /files.
export const createCustomerRoute = defineRoute(createCustomerContract, async ({ input, tx }) => {
  const result = await tx.execute(sql`
    insert into public.customers (name, email, note)
    values (${input.name}, ${input.email}, ${input.note})
    returning id::text as id, name, email, note,
              to_json(created_at) #>> '{}' as "createdAt", to_json(updated_at) #>> '{}' as "updatedAt"`);
  const [row] = result.rows;
  if (row === undefined) throw new AppError('INTERNAL_ERROR');
  return toItem(row);
});

// Full replacement of the three fields; no row (not yours, or gone) is NOT_FOUND.
export const updateCustomerRoute = defineRoute(updateCustomerContract, async ({ input, tx }) => {
  const [row] = await tx
    .update(customers)
    .set({ name: input.name, email: input.email, note: input.note, updatedAt: sql`now()` })
    .where(eq(customers.id, CustomerId.parse(input.id)))
    .returning(customerColumns);
  if (row === undefined) throw new AppError('NOT_FOUND');
  return toItem(row);
});

export const deleteCustomerRoute = defineRoute(deleteCustomerContract, async ({ input, tx }) => {
  const deleted = await tx
    .delete(customers)
    .where(eq(customers.id, CustomerId.parse(input.id)))
    .returning({ id: customers.id });
  if (deleted.length === 0) throw new AppError('NOT_FOUND');
  return null;
});
