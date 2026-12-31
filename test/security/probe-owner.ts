import { ilike, sql, type SQL } from 'drizzle-orm';
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { defineRoute } from '../../src/api/kit.ts';
import type { AppServices } from '../../src/api/services.ts';
import { tablePage, type TablePage } from '../../src/core/api/db/table-page.ts';
import type { TestDb, TestUser } from '../../src/core/api/db/testing.ts';
import type { Tx } from '../../src/core/api/db/types.ts';
import { AppError } from '../../src/core/api/errors.ts';
import { createApp, type App, type AppConfig } from '../../src/core/api/http/create-app.ts';
import { createFileService } from '../../src/core/api/storage/index.ts';
import { containsPattern, decodeListCursor } from '../../src/core/api/route/list-query.ts';
import { decodeCursor, encodeCursor, listCursorTimestamp, pageSchema } from '../../src/core/shared/cursor.ts';
import {
  DEFAULT_PAGE_SIZE,
  MAX_CURSOR_LENGTH,
  MAX_ID_LENGTH,
  MAX_PAGE_SIZE,
  MAX_SEARCH_LENGTH,
  MAX_TIMESTAMP_LENGTH,
} from '../../src/core/shared/limits.ts';
import { defineListSearch } from '../../src/core/shared/list-search.ts';
import { defineTableSearch, tablePageSchema } from '../../src/core/shared/table-search.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import { errors } from '../../src/shared/errors.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { classificationProblems, type Call, type OwnerSetup, type Players, type Who, type Sender } from './checks.ts';
import { hasBody, readAnswer, openProbe, openProbeDb, templateStatements, type Probe } from './fixtures.ts';
import { rowsOf } from './helpers.ts';
import {
  generatorProbeResources,
  generatorProbeRouteClassification,
  probeRouteClassification,
  resources,
} from './resources.ts';

// The owner routes of the probe resource (public.security_probes, fixtures.ts) in the shape an app would write for a
// resource: create, list with cursor and q, read, update and delete, all under RLS. Test fixtures, not app code.
// The session comes from the test gateway of asUser (the table exists only inside the test transaction, see fixtures.ts).

const rowSchema = z.object({ id: z.string(), label: z.string() }).strict();
const labelField = { label: z.string().min(1).max(MAX_SEARCH_LENGTH) };
const idField = { id: z.uuid() };
const cursorKey = z.object({ id: z.uuid() }).strict();

const SELECT = sql`select p.id::text as id, p.label from public.security_probes p`;

async function readRow(tx: Tx, id: string): Promise<z.infer<typeof rowSchema>> {
  const rows = await rowsOf(tx, sql`${SELECT} where p.id = ${id}::uuid`);
  if (rows[0] === undefined) throw new AppError('NOT_FOUND');
  return rowSchema.parse(rows[0]);
}

async function make({ tx, input }: { tx: Tx; input: { label: string } }) {
  const rows = await rowsOf(
    tx,
    sql`insert into public.security_probes (label) values (${input.label}) returning id::text as id, label`,
  );
  return rowSchema.parse(rows[0]);
}

const create = defineRoute(
  defineContract({
    method: 'POST',
    path: '/probes',
    input: z.object(labelField).strict(),
    output: rowSchema,
    permission: 'app.use',
  }),
  make,
);

// Deliberately broken: the same route without .strict() (defineContract refuses that, defineRoute itself does not). Only
// for the self-test (AC-13).
const createLoose = defineRoute(
  { method: 'POST', path: '/probes', input: z.object(labelField), output: rowSchema, permission: 'app.use' },
  make,
);

function cursorId(cursor: string): string {
  try {
    return decodeCursor(cursor, cursorKey).id;
  } catch {
    throw new AppError('VALIDATION');
  }
}

const listContract = defineContract({
  method: 'GET',
  path: '/probes',
  input: z
    .object({
      q: z.string().trim().max(MAX_SEARCH_LENGTH).optional(),
      cursor: z.string().max(MAX_CURSOR_LENGTH).optional(),
      limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    })
    .strict(),
  output: pageSchema(rowSchema),
  permission: 'app.use',
});

const list = defineRoute(listContract, async ({ tx, input }) => {
  const after = input.cursor === undefined ? sql`` : sql`and p.id > ${cursorId(input.cursor)}::uuid`;
  const search = input.q === undefined ? sql`` : sql`and position(lower(${input.q}) in lower(p.label)) > 0`;
  const rows = await rowsOf(tx, sql`${SELECT} where true ${after} ${search} order by p.id limit ${input.limit + 1}`);
  const items = rows.slice(0, input.limit).map((row) => rowSchema.parse(row));
  const last = items.at(-1);
  const nextCursor = rows.length > input.limit && last !== undefined ? encodeCursor({ id: last.id }) : null;
  return { items, nextCursor };
});

// Deliberately broken: the list gives every page the same cursor, so the pagination never ends (only for the self-test,
// AC-13).
const listEndless = defineRoute(listContract, () => ({
  items: [],
  nextCursor: encodeCursor({ id: '00000000-0000-4000-8000-000000000000' }),
}));

const read = defineRoute(
  defineContract({
    method: 'GET',
    path: '/probes/:id',
    input: z.object(idField).strict(),
    output: rowSchema,
    permission: 'app.use',
  }),
  ({ tx, input }) => readRow(tx, input.id),
);

// RLS filters out the rows of someone else: 0 rows is "does not exist", the same NOT_FOUND as for an unknown id.
const update = defineRoute(
  defineContract({
    method: 'PATCH',
    path: '/probes/:id',
    input: z.object({ ...idField, ...labelField }).strict(),
    output: rowSchema,
    permission: 'app.use',
  }),
  async ({ tx, input }) => {
    const rows = await rowsOf(
      tx,
      sql`update public.security_probes set label = ${input.label} where id = ${input.id}::uuid returning id::text as id, label`,
    );
    if (rows[0] === undefined) throw new AppError('NOT_FOUND');
    return rowSchema.parse(rows[0]);
  },
);

const remove = defineRoute(
  defineContract({
    method: 'DELETE',
    path: '/probes/:id',
    input: z.object(idField).strict(),
    output: z.null(),
    permission: 'app.use',
  }),
  async ({ tx, input }) => {
    const rows = await rowsOf(tx, sql`delete from public.security_probes where id = ${input.id}::uuid returning id`);
    if (rows[0] === undefined) throw new AppError('NOT_FOUND');
    return null;
  },
);

export const OWNER_ROUTES = [create, list, read, update, remove] as const;
export const OWNER_ROUTES_ENDLESS = [create, listEndless, read, update, remove] as const;
export const OWNER_ROUTES_LOOSE = [createLoose, list, read, update, remove] as const;

// ---------------------------------------------------------------------------------------------------------------------
// The same resource with a table in place of the cursor list (spec table-pages): defineTableSearch and tablePage as an app
// writes them, on the existing table, and beside it the planted faults. Every fault has the contract of the kit.
// ---------------------------------------------------------------------------------------------------------------------
const probes = pgTable('security_probes', {
  id: uuid('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  label: text('label').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
});

const tableSearch = defineTableSearch({
  sorts: ['label', 'newest'],
  filters: { series: ['a', 'b'] },
  pageSize: DEFAULT_PAGE_SIZE,
});

const tableContract = defineContract({
  method: 'GET',
  path: '/probes',
  input: tableSearch.api,
  output: tablePageSchema(rowSchema),
  permission: 'app.use',
});

type TableInput = z.output<typeof tableSearch.api>;
type Row = z.infer<typeof rowSchema>;

const searchOf = ({ q }: TableInput): SQL | undefined =>
  q === undefined ? undefined : ilike(probes.label, containsPattern(q));
// The samples of the resource are securitytest-a and securitytest-b%_ (resources.ts).
const seriesOf = ({ series }: TableInput): SQL | undefined =>
  series === undefined ? undefined : ilike(probes.label, `securitytest-${series}%`);
const own = sql`${probes.ownerId} = (select app.current_user_id())`;

function probePage(tx: Tx, input: TableInput, where: readonly (SQL | undefined)[]): Promise<TablePage<Row>> {
  return tablePage(tx, {
    input,
    from: probes,
    select: { id: probes.id, label: probes.label },
    where,
    orderBy: {
      label: [{ by: probes.label, direction: 'asc' }],
      newest: [{ by: probes.createdAt, direction: 'desc' }],
    },
    key: probes.id,
    item: (row) => rowSchema.parse(row),
  });
}

// A planted fault goes past the type, as a leak would.
const PAST_TYPE = 'planted fault of the suite: past the type';

const tableRoutes = (handler: (tx: Tx, input: TableInput) => Promise<TablePage<Row>>) =>
  [create, defineRoute(tableContract, ({ tx, input }) => handler(tx, input)), read, update, remove] as const;

export const TABLE_ROUTES = tableRoutes((tx, input) => probePage(tx, input, [searchOf(input), seriesOf(input)]));

// Correct, with the owner condition of its own: what the faults below look like under a policy that lets every row through.
export const TABLE_ROUTES_OWN = tableRoutes((tx, input) =>
  probePage(tx, input, [own, searchOf(input), seriesOf(input)]),
);

// AC-15: the rows are the own ones, the total comes from a count of its own without the owner condition.
export const TABLE_FAULT_COUNT_ALL = tableRoutes(async (tx, input) => {
  const page = await probePage(tx, input, [own, searchOf(input), seriesOf(input)]);
  const conditions = [searchOf(input), seriesOf(input)].filter((part) => part !== undefined);
  const where = conditions.length === 0 ? sql`` : sql`where ${sql.join(conditions, sql` and `)}`;
  const [row] = await rowsOf(tx, sql`select count(*)::int as count from ${probes} ${where}`);
  const { count } = z.object({ count: z.number() }).parse(row);
  return { ...page, total: unsafeCast<TablePage<Row>['total']>({ count, more: false }, PAST_TYPE) };
});

// AC-23: the rows of someone else are dropped after the helper; the total still counts them.
export const TABLE_FAULT_DROP_AFTER = tableRoutes(async (tx, input) => {
  const page = await probePage(tx, input, [searchOf(input), seriesOf(input)]);
  const mine = await rowsOf(tx, sql`select ${probes.id}::text as id from ${probes} where ${own}`);
  const ids = new Set(mine.map((row) => row.id));
  return {
    ...page,
    items: unsafeCast<TablePage<Row>['items']>(
      page.items.filter((item) => ids.has(item.id)),
      PAST_TYPE,
    ),
  };
});

// AC-16 and AC-17: the total of a second call that leaves out the search, or the filter.
export const TABLE_FAULT_COUNT_NO_SEARCH = tableRoutes(async (tx, input) => {
  const page = await probePage(tx, input, [searchOf(input), seriesOf(input)]);
  return { ...page, total: (await probePage(tx, input, [seriesOf(input)])).total };
});
export const TABLE_FAULT_COUNT_NO_FILTER = tableRoutes(async (tx, input) => {
  const page = await probePage(tx, input, [searchOf(input), seriesOf(input)]);
  return { ...page, total: (await probePage(tx, input, [searchOf(input)])).total };
});

// AC-24: the filter of the contract does nothing.
export const TABLE_FAULT_FILTER_IGNORED = tableRoutes((tx, input) => probePage(tx, input, [searchOf(input)]));

// AC-18: from page 2 on the row is one of someone else, with the own total.
export const TABLE_FAULT_LATER_PAGE = tableRoutes(async (tx, input) => {
  const page = await probePage(tx, input, [own, searchOf(input), seriesOf(input)]);
  if (page.page === 1) return page;
  const [other] = await rowsOf(
    tx,
    sql`select ${probes.id}::text as id, ${probes.label} as label from ${probes} where not (${own}) order by ${probes.id} limit 1`,
  );
  return { ...page, items: unsafeCast<TablePage<Row>['items']>([rowSchema.parse(other)], PAST_TYPE) };
});

// A page after the last one gives the last page number with the rows of page 1.
export const TABLE_FAULT_OTHER_AFTER_LAST = tableRoutes(async (tx, input) => {
  const where = [searchOf(input), seriesOf(input)];
  const page = await probePage(tx, input, where);
  if (page.page === input.page) return page;
  return { ...page, items: (await probePage(tx, { ...input, page: 1 }, where)).items };
});

// AC-24: the filter finds nothing, whatever its value.
export const TABLE_FAULT_FILTER_EMPTY = tableRoutes((tx, input) =>
  probePage(tx, input, [searchOf(input), input.series === undefined ? undefined : sql`false`]),
);

// AC-25: always the rows of page 1, with the page that was asked for.
export const TABLE_FAULT_FIRST_PAGE = tableRoutes(async (tx, input) => {
  const where = [searchOf(input), seriesOf(input)];
  const first = await probePage(tx, { ...input, page: 1 }, where);
  return { ...first, page: input.page };
});

// AC-19: a page after the last one gives no rows instead of the last page.
export const TABLE_FAULT_EMPTY_AFTER_LAST = tableRoutes(async (tx, input) => {
  const page = await probePage(tx, input, [searchOf(input), seriesOf(input)]);
  if (page.page === input.page) return page;
  return { ...page, page: input.page, items: unsafeCast<TablePage<Row>['items']>([], PAST_TYPE) };
});

// ---------------------------------------------------------------------------------------------------------------------
// The probe in the earlier generator shape (spec suite-volgt-contract, design 6): what `pnpm new:resource` made before
// tables got page numbers (spec page-buttons), and what apps still have. The list has the contract from defineListSearch
// with pageSize and a handler with decodeListCursor, containsPattern and input.limit; no PATCH and no GET /:id. That way
// that shape keeps going through the same checks; the shape of now is the table probe above.
// ---------------------------------------------------------------------------------------------------------------------
const GEN_PATH = '/probes-gen';

const genSearch = defineListSearch({
  sorts: ['newest', 'oldest'],
  filters: {},
  cursorKeys: { newest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH], oldest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH] },
  pageSize: DEFAULT_PAGE_SIZE,
});

const genRow = z.object({ id: z.string(), label: z.string(), createdAt: z.string() }).strict();
const genId = z.object({ id: z.string() }).strict();
// ISO 8601 with microseconds: the same value goes back unchanged into the cursor (like src/core/api/account/accounts.ts).
const GEN_SELECT = sql`select p.id::text as id, p.label, to_json(p.created_at) #>> '{}' as "createdAt"
  from public.security_probes_gen p`;

const genCreate = defineRoute(
  defineContract({
    method: 'POST',
    path: GEN_PATH,
    input: z.object(labelField).strict(),
    output: genId,
    permission: 'app.use',
  }),
  async ({ tx, input }) => {
    const rows = await rowsOf(
      tx,
      sql`insert into public.security_probes_gen (label) values (${input.label}) returning id::text as id`,
    );
    return genId.parse(rows[0]);
  },
);

const genList = defineRoute(
  defineContract({
    method: 'GET',
    path: GEN_PATH,
    input: genSearch.api,
    output: pageSchema(genRow),
    permission: 'app.use',
  }),
  async ({ tx, input }) => {
    const { sort, q, limit } = input;
    const from = decodeListCursor(genSearch, input, [listCursorTimestamp, z.uuid()]);
    const descending = sort === 'newest';
    const operator = descending ? sql`<` : sql`>`;
    const after =
      from === null ? sql`` : sql`and (p.created_at, p.id) ${operator} (${from[0]}::timestamptz, ${from[1]}::uuid)`;
    const search = q === undefined ? sql`` : sql`and p.label ilike ${containsPattern(q)}`;
    const order = descending ? sql`p.created_at desc, p.id desc` : sql`p.created_at asc, p.id asc`;
    const rows = await rowsOf(
      tx,
      sql`${GEN_SELECT} where true ${after} ${search} order by ${order} limit ${limit + 1}`,
    );
    const items = rows.slice(0, limit).map((row) => genRow.parse(row));
    const last = items.at(-1);
    const more = rows.length > limit && last !== undefined;
    return { items, nextCursor: more ? genSearch.encodeCursor(sort, [last.createdAt, last.id]) : null };
  },
);

const genDelete = defineRoute(
  defineContract({
    method: 'DELETE',
    path: `${GEN_PATH}/:id`,
    input: z.object(idField).strict(),
    output: z.null(),
    permission: 'app.use',
  }),
  async ({ tx, input }) => {
    const rows = await rowsOf(
      tx,
      sql`delete from public.security_probes_gen where id = ${input.id}::uuid returning id`,
    );
    if (rows[0] === undefined) throw new AppError('NOT_FOUND');
    return null;
  },
);

export const GENERATOR_ROUTES = [genCreate, genList, genDelete] as const;

export const labelsOf = (
  listWithRoutes: readonly { readonly contract: { method: string; path: string } }[],
): string[] => listWithRoutes.map(({ contract }) => `${contract.method} ${contract.path}`);

const notUsed = () => Promise.reject(new Error('not used in the probe app'));
const unusedServices: AppServices = {
  invitations: { invite: notUsed, reinvite: notUsed, revoke: notUsed, sendResetLink: notUsed },
  profile: { rename: notUsed, confirmEmail: notUsed },
  sessions: { list: notUsed, revoke: notUsed, revokeOthers: notUsed, revokeAll: notUsed },
  // Spec bestandsopslag: ctx.services.files; as a spread of a literal, so this compiles before and after AppServices.files.
  ...{ files: createFileService(undefined) },
};

function request(call: Call): Request {
  const path = call.path.replace(/:([A-Za-z0-9_]+)/g, (_, name: string) => encodeURIComponent(call.params[name] ?? ''));
  const body = hasBody(call.method);
  const query = body
    ? ''
    : `?${new URLSearchParams(Object.entries(call.input).map(([name, value]) => [name, String(value)])).toString()}`;
  return new Request(`${APP_ORIGIN}/api${path}${query}`, {
    method: call.method,
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', origin: APP_ORIGIN },
    ...(body ? { body: JSON.stringify(call.input) } : {}),
  });
}

type Routes = NonNullable<AppConfig<AppServices>['routes']>;

export interface OwnerProbe {
  readonly probe: Probe;
  readonly players: Players;
  // The setup for AC-9/AC-10 via the API: A and B call the same app (each with their own fixed session).
  readonly setup: (routes?: Routes) => OwnerSetup;
  // The raw app of one user, for a probe-specific request.
  readonly appFor: (who: Who, routes?: Routes) => App;
  // Runs DDL as owner of the schema (app_migrator, like a migration); everything is rolled back.
  readonly asOwner: (statements: readonly string[]) => Promise<void>;
  readonly close: () => Promise<void>;
}

interface Source {
  readonly db: TestDb;
  readonly users: Readonly<Record<Who, TestUser>>;
}

type Declaration = Pick<OwnerSetup, 'classification' | 'resources'>;

function appOf(source: Source, who: Who, routes: Routes): App {
  return createApp<AppServices>({
    appOrigin: APP_ORIGIN,
    auth: source.users[who].auth,
    withUser: source.db.withUser,
    services: unusedServices,
    routes,
    errors,
  });
}

// A and B call the same routes, each with their own fixed session; `routes` goes along, so the suite can read the list
// contract.
function setupOf(source: Source, routes: Routes, declaration: Declaration): OwnerSetup & { readonly routes: Routes } {
  const apps = { A: appOf(source, 'A', routes), B: appOf(source, 'B', routes) };
  const send: Sender = async (who, call) => readAnswer(await apps[who].fetch(request(call)));
  const { A, B } = source.users;
  return { send, ...declaration, routes, users: { A: A.actor.userId, B: B.actor.userId } };
}

// Opens the probe resource (fixtures.openProbe) with two plain users A and B.
export async function openOwnerProbe(): Promise<OwnerProbe> {
  const probe = await openProbe();
  const users = { A: await probe.db.asUser('user'), B: await probe.db.asUser('user') };
  const source: Source = { db: probe.db, users };
  const declaration = { classification: probeRouteClassification, resources };
  return {
    probe,
    players: { db: probe.db, A: users.A, B: users.B },
    setup: (routes = OWNER_ROUTES) => setupOf(source, routes, declaration),
    appFor: (who, routes = OWNER_ROUTES) => appOf(source, who, routes),
    asOwner: (statements) => asOwner(probe.db, statements),
    close: () => probe.close(),
  };
}

export interface GeneratorProbe {
  readonly players: Players;
  readonly setup: () => OwnerSetup & { readonly routes: Routes };
  readonly close: () => Promise<void>;
}

const GEN_TABLE = 'security_probes_gen';

// Opens, in its own transaction that is rolled back, the probe in generator shape: the template table with the field
// label and only `grant insert (label)` (the template gives select and delete; there is no update grant), with two plain
// users A and B.
export async function openGeneratorProbe(): Promise<GeneratorProbe> {
  const { db, close } = await openProbeDb([
    ...templateStatements(GEN_TABLE),
    `alter table public.${GEN_TABLE} add column label text not null`,
    `grant insert (label) on public.${GEN_TABLE} to app_authenticated`,
  ]);
  const users = { A: await db.asUser('user'), B: await db.asUser('user') };
  const declaration = { classification: generatorProbeRouteClassification, resources: generatorProbeResources };
  return {
    players: { db, A: users.A, B: users.B },
    setup: () => setupOf({ db, users }, GENERATOR_ROUTES, declaration),
    close,
  };
}

async function asOwner(db: TestDb, statements: readonly string[]): Promise<void> {
  const admin = await db.asUser('admin');
  await db.withUser(admin.actor, async (tx) => {
    // Back to the session user (app_migrator): DDL cannot run as app_authenticated. Everything is rolled back (see
    // fixtures.openProbe).
    await tx.execute(sql.raw('reset role'));
    for (const statement of statements) await tx.execute(sql.raw(statement));
  });
}

// AC-11 for the probe app: every route of the probe app is classified and points to a declared resource.
export function probeClassificationProblems(owner: readonly string[]): string[] {
  return classificationProblems({
    routes: labelsOf(OWNER_ROUTES),
    classification: probeRouteClassification,
    resources,
    ownerTables: owner,
  });
}
