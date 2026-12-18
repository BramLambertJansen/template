import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '#core/api/errors.ts';
import { containsPattern, decodeListCursor } from '#core/api/route/list-query.ts';
import { assert } from '#core/shared/assert.ts';
import {
  customersCreateContract,
  customersDeleteContract,
  customersListContract,
  customersSearch,
  customersUpdateContract,
} from '#shared/contracts/customers.ts';
import { CustomersId } from '#shared/ids.ts';
import { customers } from '../db/schema.ts';
import { defineRoute } from '../kit.ts';

// Resource customers (spec docs/specs/customers.md). RLS limits everything to the own rows; a row of someone else is
// NOT_FOUND, never FORBIDDEN (customers/AC-7). No audit, no quota, no service call (OV-7).
const customerRow = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
});

// ISO 8601 with microseconds: the same value goes back unchanged into the cursor.
const customerColumns = {
  id: customers.id,
  name: customers.name,
  email: customers.email,
  note: customers.note,
  createdAt: sql<string>`to_json(${customers.createdAt}) #>> '{}'`,
};

// Newest first (customers/AC-3); q searches in the name (customers/AC-4).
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
  const page = rows.slice(0, input.limit).map((row) => customerRow.parse(row));
  const last = page.at(-1);
  return {
    items: page.map((row) => ({ ...row, id: CustomersId.parse(row.id) })),
    nextCursor:
      rows.length > input.limit && last !== undefined
        ? customersSearch.encodeCursor(input.sort, [last.createdAt, last.id])
        : null,
  };
});

// Raw insert: the column grant covers only (name, email, note); Drizzle would name every column in the column list.
export const customersCreateRoute = defineRoute(customersCreateContract, async ({ input, tx }) => {
  const result = await tx.execute(sql`
    insert into public.customers (name, email, note)
    values (${input.name}, ${input.email}, ${input.note})
    returning id::text as id`);
  const [inserted] = z.array(z.object({ id: z.uuid() })).parse(result.rows);
  assert(inserted !== undefined, 'insert returned no row');
  return { id: CustomersId.parse(inserted.id) };
});

// One update under RLS; 0 rows means unknown or someone else's row (customers/AC-6, AC-7).
export const customersUpdateRoute = defineRoute(customersUpdateContract, async ({ input, tx }) => {
  const updated = await tx
    .update(customers)
    .set({ name: input.name, email: input.email, note: input.note })
    .where(eq(customers.id, input.id))
    .returning({ id: customers.id });
  if (updated.length === 0) throw new AppError('NOT_FOUND');
  return null;
});

export const customersDeleteRoute = defineRoute(customersDeleteContract, async ({ input, tx }) => {
  const deleted = await tx.delete(customers).where(eq(customers.id, input.id)).returning({ id: customers.id });
  if (deleted.length === 0) throw new AppError('NOT_FOUND');
  return null;
});
