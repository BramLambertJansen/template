import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#core/api/db/types.ts';
import { AppError } from '#core/api/errors.ts';
import { containsPattern, decodeListCursor } from '#core/api/route/list-query.ts';
import {
  customersCreateContract,
  customersDeleteContract,
  customersListContract,
  customersSearch,
  customersUpdateContract,
} from '#shared/contracts/customers.ts';
import { CustomersId } from '#shared/ids.ts';
import { defineRoute } from '../kit.ts';

// Resource customers (spec docs/template/specs/customers.md). RLS limits everything to the own rows: a row of someone
// else is NOT_FOUND, never FORBIDDEN (customers/AC-6). The table is read with raw SQL because src/api/db/schema.ts is
// generated and does not know public.customers yet (R-REPO-03); every result is parsed with zod.
const customerRow = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  note: z.string().nullable(),
  // ISO 8601 with microseconds: the same value goes back unchanged into the cursor.
  createdAt: z.string(),
});
type CustomerRow = z.infer<typeof customerRow>;

const idRows = z.array(z.object({ id: z.uuid() }));

function toItem(row: CustomerRow) {
  return { ...row, id: CustomersId.parse(row.id) };
}

// Newest first; q searches in the name; the cursor is the (created_at, id) of the last row of the previous page.
export const customersListRoute = defineRoute(customersListContract, async ({ input, tx }) => {
  const from = decodeListCursor(customersSearch, input, [z.iso.datetime({ offset: true }), z.uuid()]);
  const conditions: SQL[] = [];
  if (input.q !== undefined) conditions.push(sql`name ilike ${containsPattern(input.q)}`);
  if (from !== null) conditions.push(sql`(created_at, id) < (${from[0]}::timestamptz, ${from[1]}::uuid)`);
  const result = await tx.execute(sql`
    select id::text as id, name, email, note, to_json(created_at) #>> '{}' as "createdAt"
    from public.customers
    ${conditions.length === 0 ? sql`` : sql`where ${sql.join(conditions, sql` and `)}`}
    order by created_at desc, id desc
    limit ${input.limit + 1}`);
  const rows = z.array(customerRow).parse(result.rows);
  const page = rows.slice(0, input.limit);
  const last = page.at(-1);
  return {
    items: page.map(toItem),
    nextCursor:
      rows.length > input.limit && last !== undefined
        ? customersSearch.encodeCursor(input.sort, [last.createdAt, last.id])
        : null,
  };
});

// owner_id comes from the column default (app.current_user_id()); absent or null email and note store null.
export const customersCreateRoute = defineRoute(customersCreateContract, async ({ input, tx }) => {
  const result = await tx.execute(sql`
    insert into public.customers (name, email, note)
    values (${input.name}, ${input.email ?? null}, ${input.note ?? null})
    returning id::text as id`);
  const [inserted] = idRows.parse(result.rows);
  if (inserted === undefined) throw new AppError('INTERNAL_ERROR');
  return { id: CustomersId.parse(inserted.id) };
});

// An absent field stays; null clears email or note. The contract guarantees at least one field.
function assignments(input: {
  name?: string | undefined;
  email?: string | null | undefined;
  note?: string | null | undefined;
}): SQL {
  const parts: SQL[] = [];
  if (input.name !== undefined) parts.push(sql`name = ${input.name}`);
  if (input.email !== undefined) parts.push(sql`email = ${input.email}`);
  if (input.note !== undefined) parts.push(sql`note = ${input.note}`);
  return sql.join(parts, sql`, `);
}

// One update under RLS with returning: 0 rows means the row does not exist or belongs to someone else.
export const customersUpdateRoute = defineRoute(customersUpdateContract, async ({ input, tx }) => {
  const result = await tx.execute(
    sql`update public.customers set ${assignments(input)} where id = ${input.id}::uuid returning id::text as id`,
  );
  if (idRows.parse(result.rows).length === 0) throw new AppError('NOT_FOUND');
  return null;
});

async function deleteOwn(tx: Tx, id: string): Promise<number> {
  const result = await tx.execute(sql`delete from public.customers where id = ${id}::uuid returning id::text as id`);
  return idRows.parse(result.rows).length;
}

export const customersDeleteRoute = defineRoute(customersDeleteContract, async ({ input, tx }) => {
  if ((await deleteOwn(tx, input.id)) === 0) throw new AppError('NOT_FOUND');
  return null;
});
