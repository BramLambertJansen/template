import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '#core/api/errors.ts';
import { containsPattern, decodeListCursor } from '#core/api/route/list-query.ts';
import {
  customersCreateContract,
  customersDeleteContract,
  customersListContract,
  customersSearch,
  customersUpdateContract,
  type customerItem,
} from '#shared/contracts/customers.ts';
import { defineRoute } from '../kit.ts';

// Customers (spec customers): the own customers of a user. RLS limits everything to the own rows (customers_*_own); a row
// of someone else is NOT_FOUND, never FORBIDDEN (customers/AC-6). Plain SQL through tx.execute, parsed with zod.

type Customer = z.input<typeof customerItem>;

const customerRow = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
});
const customerRows = z.array(customerRow);

// ISO 8601 with microseconds: the same value goes back unchanged into the cursor.
const columns = sql`id::text as id, name, email, note, to_json(created_at) #>> '{}' as "createdAt"`;

export const customersListRoute = defineRoute(customersListContract, async ({ input, actor, tx }) => {
  const from = decodeListCursor(customersSearch, input, [z.iso.datetime({ offset: true }), z.uuid()]);
  const search = input.q === undefined ? sql`` : sql` and name ilike ${containsPattern(input.q)}`;
  const after = from === null ? sql`` : sql` and (created_at, id) < (${from[0]}::timestamptz, ${from[1]}::uuid)`;
  const result = await tx.execute(sql`
    select ${columns} from public.customers
    where owner_id = ${actor.userId}${search}${after}
    order by created_at desc, id desc
    limit ${input.limit + 1}`);
  const rows = customerRows.parse(result.rows);
  const page: Customer[] = rows.slice(0, input.limit);
  const last = page.at(-1);
  return {
    items: page,
    nextCursor:
      rows.length > input.limit && last !== undefined
        ? customersSearch.encodeCursor(input.sort, [last.createdAt, last.id])
        : null,
  };
});

export const customersCreateRoute = defineRoute(customersCreateContract, async ({ input, tx }) => {
  const result = await tx.execute(sql`
    insert into public.customers (name, email, note) values (${input.name}, ${input.email}, ${input.note})
    returning ${columns}`);
  const [created] = customerRows.parse(result.rows);
  if (created === undefined) throw new AppError('INTERNAL_ERROR');
  return created;
});

export const customersUpdateRoute = defineRoute(customersUpdateContract, async ({ input, tx }) => {
  const result = await tx.execute(sql`
    update public.customers set name = ${input.name}, email = ${input.email}, note = ${input.note}
    where id = ${input.id}::uuid
    returning ${columns}`);
  const [updated] = customerRows.parse(result.rows);
  if (updated === undefined) throw new AppError('NOT_FOUND');
  return updated;
});

export const customersDeleteRoute = defineRoute(customersDeleteContract, async ({ input, tx }) => {
  const result = await tx.execute(
    sql`delete from public.customers where id = ${input.id}::uuid returning id::text as id`,
  );
  if (result.rows.length === 0) throw new AppError('NOT_FOUND');
  return null;
});
