import { pgTable, text } from 'drizzle-orm/pg-core';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineAuditActions } from '../../shared/audit.ts';
import { definePermissions } from '../../shared/can.ts';
import { createContracts } from '../../shared/contract.ts';
import { baseRoles } from '../../shared/roles.ts';
import { defineTableSearch, tablePageSchema } from '../../shared/table-search.ts';
import { createRouteKit } from '../route/kit.ts';
import { tablePage, type TablePage } from './table-page.ts';
import type { Tx } from './types.ts';

// Spec table-pages, AC-5 is proven by `pnpm typecheck`: these functions are never called. A directive that is no longer
// needed is an error there.
const permissions = definePermissions(baseRoles, {});
const { defineContract } = createContracts(permissions);
const { defineRoute } = createRouteKit({ permissions, audit: defineAuditActions({}) });

const note = z.object({ id: z.string() }).strict();
type Note = z.infer<typeof note>;
const search = defineTableSearch({ sorts: ['name', 'newest'], filters: {}, pageSize: 25 });
const contract = defineContract({
  method: 'GET',
  path: '/notes',
  input: search.api,
  output: tablePageSchema(note),
  permission: 'app.use',
});
type Answer = z.input<typeof contract.output>;
type Input = z.output<typeof contract.input>;

const notes = pgTable('notes', { id: text('id').primaryKey(), name: text('name').notNull() });
const byName = [{ by: notes.name, direction: 'asc' }] as const;

const helper = (tx: Tx, input: Input) =>
  tablePage(tx, {
    input,
    from: notes,
    select: { id: notes.id },
    where: [],
    orderBy: { name: byName, newest: byName },
    key: notes.id,
    item: (row): Note => row,
  });

const unchangedRoute = defineRoute(contract, ({ tx, input }) => helper(tx, input));
const unchanged = (page: TablePage<Note>): Answer => page;

const totalAsNumber = (page: TablePage<Note>): Answer => ({
  ...page,
  // @ts-expect-error -- table-pages/AC-5: a number is no total
  total: 5,
});

const totalByHand = (page: TablePage<Note>): Answer => ({
  ...page,
  // @ts-expect-error -- table-pages/AC-5: a total of one's own is no total of tablePage
  total: { count: 1, more: false },
});

const itemsFiltered = (page: TablePage<Note>): Answer => ({
  ...page,
  // @ts-expect-error -- table-pages/AC-5: items after filter are not those of tablePage
  items: page.items.filter((item) => item.id !== ''),
});

const itemsMapped = (page: TablePage<Note>): Answer => ({
  ...page,
  // @ts-expect-error -- table-pages/AC-5: items after map are not those of tablePage
  items: page.items.map((item) => item),
});

const itemsAsNewList = (page: TablePage<Note>): Answer => ({
  ...page,
  // @ts-expect-error -- table-pages/AC-5: a new list is not the list of tablePage
  items: [...page.items],
});

const sortWithoutOrder = (tx: Tx, input: Input) =>
  tablePage(tx, {
    input,
    from: notes,
    select: { id: notes.id },
    where: [],
    // @ts-expect-error -- table-pages/AC-5: the sort order 'newest' of the contract has no order here
    orderBy: { name: byName },
    key: notes.id,
    item: (row): Note => row,
  });

describe('table-pages/AC-5: what a handler may put into the answer of a table (proof: pnpm typecheck)', () => {
  test('table-pages/AC-5: the result of tablePage unchanged is the answer of the route', () => {
    expect(unchangedRoute.contract).toBe(contract);
    expect([unchanged, helper]).toHaveLength(2);
  });

  test('table-pages/AC-5: an own total, items made anew and a sort order without an order do not compile', () => {
    const refused = [totalAsNumber, totalByHand, itemsFiltered, itemsMapped, itemsAsNewList, sortWithoutOrder];

    expect(refused).toHaveLength(6);
  });
});
