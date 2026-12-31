import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import type { TestDb, TestUser } from '../../src/core/api/db/testing.ts';
import type { Contract, Method } from '../../src/core/shared/contract.ts';
import type { Role } from '../../src/shared/roles.ts';
import { routeLabel, type Answer, type SecurityFixtures } from './fixtures.ts';
import {
  codeOf,
  errorText,
  pathParameters,
  pgCode,
  rowsOf,
  splitsLabel,
  outputOf,
  withoutRequestId,
} from './helpers.ts';
import type { Action, ResourceRow, RouteClass } from './resources.ts';
import { listKind, MAX_PAGES, tableProblems, walkTable, type TableShape, type TableWalk } from './table-checks.ts';

// The check functions of the ownership suite (spec security-suite, AC-8 to AC-11). Every function returns the problems as
// text (empty = in order) instead of asserting itself, so the self-test (AC-13) can prove that they catch a broken
// variant. Real database and real pipeline; only the session of the probe app comes from the test gateway of asUser.

export type Resources = Readonly<Record<string, ResourceRow>>;
export type Classification = Readonly<Record<string, RouteClass>>;
const secondSample = z.object({ createSecond: z.record(z.string(), z.unknown()) });

// ---------------------------------------------------------------------------------------------------------------------
// Catalogue and direct database access (AC-8, AC-10).
// ---------------------------------------------------------------------------------------------------------------------
export interface Players {
  readonly db: TestDb;
  readonly A: TestUser;
  readonly B: TestUser;
}

// Every table in public with a column owner_id (the same criterion as the owner-tables invariant, db/tests/invariants.sql).
export async function ownerTables(players: Players): Promise<string[]> {
  return players.db.withUser(players.A.actor, async (tx) => {
    const rows = await rowsOf(
      tx,
      sql`select format('%I.%I', n.nspname, c.relname) as tabel
        from pg_catalog.pg_class c
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'owner_id' and not a.attisdropped
        where c.relkind in ('r', 'p') and n.nspname = 'public'
        order by 1`,
    );
    return rows.map((row) => z.string().parse(row.tabel));
  });
}

const entryFor = (resources: Resources, table: string): ResourceRow | undefined =>
  Object.values(resources).find((entry) => entry.table === table);

function insertSql(table: string, columns: Readonly<Record<string, unknown>>): SQL {
  const names = sql.join(
    Object.keys(columns).map((name) => sql.identifier(name)),
    sql`, `,
  );
  const values = sql.join(
    Object.values(columns).map((value) => sql`${value}`),
    sql`, `,
  );
  return sql`insert into ${sql.raw(table)} (${names}) values (${values}) returning id`;
}

// The row itself (all columns, also owner_id and created_at) as jsonb: "unchanged" is a comparison on the row, not on ids.
const rowSql = (table: string, id: string): SQL =>
  sql`select to_jsonb(t) as rij from ${sql.raw(table)} t where t.id = ${id}`;

export interface Attempt {
  readonly rows: Record<string, unknown>[];
  readonly count: number;
  readonly pg: string | undefined;
  readonly notice: string | undefined;
}

// One statement as this user (a savepoint, so an error leaves the rest of the test transaction intact).
async function attemptQuery(db: TestDb, who: TestUser, statement: SQL): Promise<Attempt> {
  try {
    const { rows, count } = await db.withUser(who.actor, (tx) => outputOf(tx, statement));
    return { rows, count, pg: undefined, notice: undefined };
  } catch (error) {
    return { rows: [], count: 0, pg: pgCode(error), notice: errorText(error) };
  }
}

const idSchema = z.object({ id: z.string() });

function idFrom(attempt: Attempt): string | undefined {
  const parsed = idSchema.safeParse(attempt.rows[0]);
  return parsed.success ? parsed.data.id : undefined;
}

const okSchema = z.object({ ok: z.boolean() });

// The column of the update trial: from sample.updateRow when it is there, otherwise from sample.update (same pattern as
// sample.row next to sample.create), so an API field name that differs from the column name is possible.
interface UpdateTarget {
  readonly column: string;
  readonly value: unknown;
  readonly source: 'sample.update' | 'sample.updateRow';
}

function updateTarget(entry: ResourceRow): UpdateTarget | undefined {
  const source = entry.sample.updateRow === undefined ? 'sample.update' : 'sample.updateRow';
  const [column, value] = Object.entries(entry.sample.updateRow ?? entry.sample.update ?? {})[0] ?? [];
  return column === undefined ? undefined : { column, value, source };
}

// Empty = the column exists and B has UPDATE privilege on it, so the update trial proves something.
async function columnProblems(players: Players, table: string, target: UpdateTarget): Promise<string[]> {
  const exists = await attemptQuery(
    players.db,
    players.B,
    sql`select exists (
      select 1 from pg_catalog.pg_attribute a
      where a.attrelid = ${table}::regclass and a.attname = ${target.column}::name and a.attnum > 0 and not a.attisdropped
    ) as ok`,
  );
  const right = await attemptQuery(
    players.db,
    players.B,
    sql`select has_column_privilege(${table}::text, ${target.column}::text, 'UPDATE') as ok`,
  );
  const columnExists = okSchema.safeParse(exists.rows[0]);
  const allowed = okSchema.safeParse(right.rows[0]);
  if (!columnExists.success || !columnExists.data.ok) {
    return [
      `${table}: column ${target.column} from ${target.source} does not exist in ${table}; use the column name (test/security/app/resources.ts)`,
    ];
  }
  if (!allowed.success || !allowed.data.ok) {
    return [
      `${table}: B has no UPDATE privilege on '${target.column}': choose an updatable column in ${target.source} (test/security/app/resources.ts)`,
    ];
  }
  return [];
}

// B may see or touch nothing: 0 rows, or "no privilege" (42501). Another error means the check proves nothing.
// Update and delete run without where and returning: those read no columns, so only the update and delete policy decide
// (a where or returning pulls in the select policy, and that would mask a too-broad update or delete policy). B has no
// rows of its own, so every row touched is A's. A 42501 on update does not count as a refusal: B has the column privilege
// (that was checked beforehand), so a 42501 means the policy did let the row of A match and only the with check refused.
// Without a target (no UPDATE privilege on the table, or no sample) only the update trial drops out; select and delete
// always run.
async function bTouchesNothing(players: Players, table: string, target: UpdateTarget | undefined): Promise<string[]> {
  const problems = target === undefined ? [] : await columnProblems(players, table, target);
  const attempts: [string, SQL][] = [['select', sql`select id from ${sql.raw(table)}`]];
  if (target !== undefined && problems.length === 0) {
    const fresh = typeof target.value === 'string' ? `${target.value}-by-b` : target.value;
    attempts.push(['update', sql`update ${sql.raw(table)} set ${sql.identifier(target.column)} = ${fresh}`]);
  }
  attempts.push(['delete', sql`delete from ${sql.raw(table)}`]);
  for (const [action, statement] of attempts) {
    const attempt = await attemptQuery(players.db, players.B, statement);
    if (attempt.count > 0) {
      problems.push(`${table}: B touches via ${action} ${String(attempt.count)} row(s) of A`);
    } else if (attempt.notice !== undefined && (attempt.pg !== '42501' || action === 'update')) {
      problems.push(`${table}: B ${action} gave an unexpected error: ${attempt.notice}`);
    }
  }
  return problems;
}

export type UpdateRight =
  | { readonly outcome: 'right' }
  | { readonly outcome: 'no-right' }
  | { readonly outcome: 'unknown'; readonly problem: string };

// Reads the catalogue answer to `select has_any_column_privilege(<table>, 'UPDATE') as ok` (spec suite-volgt-contract,
// design 4). Fail-closed: an error, no (or more than one) row, null or anything other than a boolean is `unknown` with
// the problem, never `no-right`; otherwise a failed catalogue query would silently drop the update trial.
export function updateRightFrom(table: string, attempt: Attempt): UpdateRight {
  const unknown = (reason: string): UpdateRight => ({
    outcome: 'unknown',
    problem: `${table}: update privilege cannot be determined: ${reason}`,
  });
  if (attempt.notice !== undefined || attempt.pg !== undefined) {
    return unknown(attempt.notice ?? `the catalogue query gave error ${String(attempt.pg)}`);
  }
  const [row] = attempt.rows;
  if (row === undefined || attempt.rows.length !== 1) {
    return unknown(`the catalogue query gave ${String(attempt.rows.length)} rows, expected 1`);
  }
  const ok = new Map(Object.entries(row)).get('ok');
  if (typeof ok !== 'boolean') {
    return unknown(`the catalogue query gave no boolean (${ok === null ? 'null' : typeof ok})`);
  }
  return { outcome: ok ? 'right' : 'no-right' };
}

export interface TableReport {
  readonly problems: string[];
  // What the check deliberately skipped (not a problem): the test writes it to the test output.
  readonly messages: string[];
}

interface UpdatePart extends TableReport {
  readonly target: UpdateTarget | undefined;
}

// The three outcomes for the update privilege of the app role (the same role as B) on the table.
async function updatePart(players: Players, table: string, entry: ResourceRow): Promise<UpdatePart> {
  const query = sql`select has_any_column_privilege(${table}::text, 'UPDATE') as ok`;
  const right = updateRightFrom(table, await attemptQuery(players.db, players.B, query));
  if (right.outcome === 'unknown') return { problems: [right.problem], messages: [], target: undefined };
  if (right.outcome === 'right') {
    const target = updateTarget(entry);
    const missing = `${table}: sample.update is missing or empty: the app role has UPDATE privilege, choose an updatable column in sample.update or sample.updateRow (test/security/app/resources.ts)`;
    return { problems: target === undefined ? [missing] : [], messages: [], target };
  }
  // No privilege: sample.update is not needed. Stricter than just skipping: an update without where must fail for A and
  // for B on the missing privilege (42501), otherwise the catalogue answer does not match what the database does.
  const problems: string[] = [];
  for (const who of ['A', 'B'] as const) {
    const attempt = await attemptQuery(players.db, players[who], sql`update ${sql.raw(table)} set id = id`);
    problems.push(...expectNoRight(`${table}: ${who} update without UPDATE privilege`, attempt));
  }
  const message = `${table}: the app role has no UPDATE privilege; the update trial was skipped (select and delete by B do run)`;
  return { problems, messages: [message], target: undefined };
}

async function ownTableReport(players: Players, table: string, entry: ResourceRow): Promise<TableReport> {
  const row = entry.sample.row ?? entry.sample.create;
  const { problems, messages, target } = await updatePart(players, table, entry);
  const created = await attemptQuery(players.db, players.A, insertSql(table, row));
  const id = idFrom(created);
  if (id === undefined) {
    problems.push(`${table}: A cannot create its own row (${created.notice ?? 'no row returned'})`);
    return { problems, messages };
  }
  const before = await attemptQuery(players.db, players.A, rowSql(table, id));
  if (before.rows.length !== 1) {
    problems.push(`${table}: A does not see its own row back (select policy missing or too strict)`);
    return { problems, messages };
  }
  problems.push(...(await bTouchesNothing(players, table, target)));
  const after = await attemptQuery(players.db, players.A, rowSql(table, id));
  if (!isDeepStrictEqual(before.rows, after.rows)) problems.push(`${table}: the row of A was changed by B`);
  return { problems, messages };
}

// AC-8: for every owner table in the catalogue A creates a row and B touches 0 rows with select, update and delete; the
// row of A stays as it was. An owner table without a resources entry is itself a problem (AC-11). The update trial follows
// the update privilege of the app role (spec suite-volgt-contract, design 4): without the privilege it drops out, with a
// notice.
export async function tableOwnerReport(players: Players, resources: Resources): Promise<TableReport> {
  const problems: string[] = [];
  const messages: string[] = [];
  for (const table of await ownerTables(players)) {
    const entry = entryFor(resources, table);
    if (entry === undefined) {
      problems.push(`${table}: owner table without an entry in APP_RESOURCES (test/security/app/resources.ts)`);
      continue;
    }
    const report = await ownTableReport(players, table, entry);
    problems.push(...report.problems);
    messages.push(...report.messages);
  }
  return { problems, messages };
}

// The problems of tableOwnerReport, for callers that do not show the notices.
export async function tableOwnerProblems(players: Players, resources: Resources): Promise<string[]> {
  return (await tableOwnerReport(players, resources)).problems;
}

function spoofColumns(players: Players): [string, Record<string, unknown>][] {
  return [
    ['owner_id of B', { owner_id: players.B.actor.userId }],
    ['its own owner_id', { owner_id: players.A.actor.userId }],
    ['a self-chosen id', { id: randomUUID() }],
    ['a self-chosen created_at', { created_at: new Date().toISOString() }],
  ];
}

// An attempt that must fail with 42501 (no privilege, or the with check of the policy).
function expectNoRight(description: string, attempt: Attempt): string[] {
  if (attempt.pg === '42501') return [];
  const outcome = attempt.notice === undefined ? 'it succeeded' : `error ${attempt.pg ?? '?'}: ${attempt.notice}`;
  return [`${description}: ${outcome}, expected 42501`];
}

async function spoofTableProblems(players: Players, table: string, entry: ResourceRow): Promise<string[]> {
  const row = entry.sample.row ?? entry.sample.create;
  // First the own row: an attempt that wrongly succeeds then hits the unique index and still stays visible as a problem.
  const id = idFrom(await attemptQuery(players.db, players.A, insertSql(table, row)));
  if (id === undefined) return [`${table}: A cannot create its own row to change`];
  const before = await attemptQuery(players.db, players.A, rowSql(table, id));
  const problems: string[] = [];
  for (const [name, extra] of spoofColumns(players)) {
    const attempt = await attemptQuery(players.db, players.A, insertSql(table, { ...row, ...extra }));
    problems.push(...expectNoRight(`${table}: A insert with ${name}`, attempt));
  }
  for (const [name, extra] of spoofColumns(players)) {
    const [column, value] = Object.entries(extra)[0] ?? [];
    if (column === undefined) continue;
    const update = sql`update ${sql.raw(table)} set ${sql.identifier(column)} = ${value} where id = ${id} returning id`;
    problems.push(
      ...expectNoRight(`${table}: A update with ${name}`, await attemptQuery(players.db, players.A, update)),
    );
  }
  const after = await attemptQuery(players.db, players.A, rowSql(table, id));
  if (!isDeepStrictEqual(before.rows, after.rows))
    problems.push(`${table}: the row of A was changed by a failed attempt`);
  const bSees = await attemptQuery(players.db, players.B, sql`select id from ${sql.raw(table)}`);
  if (bSees.rows.length > 0) problems.push(`${table}: B sees a row after the attempts of A`);
  return problems;
}

// AC-10 (directly on the database): A cannot choose owner_id, id and created_at, on neither insert nor update (42501), and
// nothing changes.
export async function spoofDbProblems(players: Players, resources: Resources): Promise<string[]> {
  const problems: string[] = [];
  for (const table of await ownerTables(players)) {
    const entry = entryFor(resources, table);
    if (entry === undefined) {
      problems.push(`${table}: owner table without an entry in APP_RESOURCES (test/security/app/resources.ts)`);
    } else {
      problems.push(...(await spoofTableProblems(players, table, entry)));
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------------------------------
// Classification (AC-11): fail-closed, never skip.
// ---------------------------------------------------------------------------------------------------------------------
export interface Inventory {
  // 'METHODE /pad' of every route in the registry.
  readonly routes: readonly string[];
  readonly classification: Classification;
  readonly resources: Resources;
  // 'schema.tabel' of every owner table in the catalogue.
  readonly ownerTables: readonly string[];
}

export function classificationProblems(inventory: Inventory): string[] {
  const { classification, resources } = inventory;
  const classified = new Set(Object.keys(classification));
  const missing = inventory.routes
    .filter((label) => !classified.has(label))
    .map((label) => `route '${label}' is not in APP_ROUTES (test/security/app/resources.ts)`);
  const withoutResource = Object.entries(classification).flatMap(([label, routeClass]) =>
    routeClass.scope === 'owner' && !Object.hasOwn(resources, routeClass.resource)
      ? [
          `route '${label}' points to resource '${routeClass.resource}', which is not in APP_RESOURCES (test/security/app/resources.ts)`,
        ]
      : [],
  );
  const withoutEntry = inventory.ownerTables
    .filter((table) => entryFor(resources, table) === undefined)
    .map((table) => `owner table '${table}' has no entry in APP_RESOURCES (test/security/app/resources.ts)`);
  const outdated = Object.keys(classification)
    .filter((label) => !inventory.routes.includes(label))
    .map((label) => `routeClassification holds '${label}', but that route is not in the registry`);
  const withoutSecond = Object.entries(resources)
    .filter(([, entry]) => !secondSample.safeParse(entry.sample).success)
    .map(([name]) => `${name}: sample.createSecond is missing; two rows per owner are required for pagination`);
  return [...missing, ...outdated, ...withoutResource, ...withoutEntry, ...withoutSecond];
}

// What the suite reads of a route: only the contract (registry route or probe route).
export interface ContractRoute {
  readonly contract: Pick<Contract, 'method' | 'path' | 'input' | 'output'>;
}

// A route without strict input silently lets an unknown field (owner_id!) through: createApp and defineContract refuse that
// at startup, this check also proves it for what is in the registry.
export function strictProblems(list: readonly ContractRoute[]): string[] {
  return list
    .filter(({ contract }) => contract.input.def.catchall?._zod.def.type !== 'never')
    .map(({ contract }) => `route '${contract.method} ${contract.path}': input is not strict`);
}

// ---------------------------------------------------------------------------------------------------------------------
// Ownership via the API (AC-9, AC-10): A and B call the same routes; the sender decides how (probe app or real registry).
// ---------------------------------------------------------------------------------------------------------------------
export type Who = 'A' | 'B';

export interface Call {
  readonly method: Method;
  // The path with :parameters, as in the contract.
  readonly path: string;
  readonly params: Readonly<Record<string, string>>;
  readonly input: Readonly<Record<string, unknown>>;
}

export type Sender = (who: Who, call: Call) => Promise<Answer>;

export interface OwnerSetup {
  readonly send: Sender;
  readonly classification: Classification;
  readonly resources: Resources;
  // The routes the sender works on (real registry: `routes` from src/api/app.ts; probe app: the probe routes). The suite
  // reads the contract of the list route from them (spec suite-volgt-contract, design 3).
  readonly routes: readonly ContractRoute[];
  readonly users: { readonly A: string; readonly B: string };
  // The app for a URL that create returns (only needed for a resource with `finish`, like files: the signed URL).
  readonly fetch?: (request: Request) => Promise<Response>;
}

// The sender for the real registry: real Better Auth sessions and cookies of A and B from the fixtures.
export function realSender(t: SecurityFixtures, role: Role = 'user'): Sender {
  return async (who, call) => {
    const label = `${call.method} ${call.path}`;
    const route = routes.find((candidate) => routeLabel(candidate) === label);
    if (route === undefined) throw new Error(`route '${label}' is not in the registry`);
    const actor = await (who === 'A' ? t.A(role) : t.B(role));
    return t.sendWithBrowser(actor.browser, route, { sample: { params: call.params, input: call.input } });
  };
}

interface Context {
  readonly o: OwnerSetup;
  readonly name: string;
  readonly entry: ResourceRow;
  readonly routeLabels: ReadonlyMap<Action, string>;
  // The field q of the list contract, or undefined when the list does not search. (That the contract accepts limit is
  // already established.)
  readonly listQ: z.core.$ZodType | undefined;
  // Set when the list is a table (pages by number); otherwise a cursor list.
  readonly table: TableShape | undefined;
  readonly ids: { readonly A: string[]; readonly B: string[] };
  // What the walks over a table found: every walk counts, also the one that reads the rows of A.
  readonly found: Set<string>;
}

const page = z.object({ items: z.array(z.unknown()), nextCursor: z.string().nullable() });

function labelOf(ctx: Context, action: Action): string {
  const label = ctx.routeLabels.get(action);
  if (label === undefined) throw new Error(`${ctx.name}: no route with action '${action}' in the classification`);
  return label;
}

function idParameter(label: string): string {
  const names = pathParameters(splitsLabel(label).path);
  const [name] = names;
  if (names.length !== 1 || name === undefined)
    throw new Error(`${label}: expected exactly one path parameter for the id`);
  return name;
}

async function send(
  ctx: Context,
  who: Who,
  target: { readonly action: Action; readonly id?: string; readonly input?: Readonly<Record<string, unknown>> },
): Promise<Answer> {
  const label = labelOf(ctx, target.action);
  const params = target.id === undefined ? {} : { [idParameter(label)]: target.id };
  return ctx.o.send(who, { ...splitsLabel(label), params, input: target.input ?? {} });
}

async function makeRow(ctx: Context, who: Who, sample: 'create' | 'createSecond'): Promise<void> {
  const answer = await send(ctx, who, { action: 'create', input: ctx.entry.sample[sample] });
  const parsed = idSchema.safeParse(answer.json);
  if (answer.status !== 200 || !parsed.success) {
    throw new Error(
      `${ctx.name}: ${who} could not create a row with sample.${sample} (${String(answer.status)} ${answer.text.slice(0, 160)})`,
    );
  }
  if (ctx.ids[who].includes(parsed.data.id)) throw new Error(`${ctx.name}: create gave the same id twice`);
  ctx.ids[who].push(parsed.data.id);
  await finishRow(ctx, { who, id: parsed.data.id, answer: answer.json });
}

// A resource with `finish` (files) is only visible in list and download after those steps; they run as the same user.
async function finishRow(
  ctx: Context,
  { who, id, answer }: { readonly who: Who; readonly id: string; readonly answer: unknown },
): Promise<void> {
  const { finish } = ctx.entry;
  if (finish === undefined) return;
  const { fetch } = ctx.o;
  if (fetch === undefined) throw new Error(`${ctx.name}: finish needs OwnerSetup.fetch (the app of the fixtures)`);
  await finish({ id, answer, fetch, send: (call) => ctx.o.send(who, { ...call }) });
}

// A problem that stops the check of this resource but is not an aborted check: the text is the whole problem.
class ContractProblem extends Error {}

const isZodType = (value: unknown): value is z.core.$ZodType =>
  typeof value === 'object' && value !== null && '_zod' in value;

// The contract of the list route (spec suite-volgt-contract, design 3; spec table-pages, design 4). The decision looks per
// field at that one field, not at the whole schema: another mandatory filter may not decide whether the suite sends limit.
// Fail-closed, before the first request: without a contract, without limit or with half a table the resource is red with
// this reason, not with a 400 halfway.
function listContractOf(o: OwnerSetup, name: string, label: string): Pick<Context, 'listQ' | 'table'> {
  const route = o.routes.find(({ contract }) => `${contract.method} ${contract.path}` === label);
  if (route === undefined) {
    throw new ContractProblem(
      `${name}: the contract of the list route '${label}' is missing from the routes of the setup (OwnerSetup.routes)`,
    );
  }
  const fields = new Map<string, unknown>(Object.entries(route.contract.input.shape));
  const q = fields.get('q');
  const listQ = isZodType(q) ? q : undefined;
  const kind = listKind(route.contract);
  if (kind.kind === 'table') return { listQ, table: kind };
  if (kind.kind === 'refused') {
    throw new ContractProblem(
      `${name}: the list contract '${label}', field '${kind.field}': ${kind.reason} (spec table-pages)`,
    );
  }
  const limit = fields.get('limit');
  if (!isZodType(limit) || !z.safeParse(limit, 1).success) {
    throw new ContractProblem(
      `${name}: the list contract '${label}' has no limit; give defineListSearch a pageSize (spec suite-volgt-contract)`,
    );
  }
  if (kind.extra !== undefined) throw new ContractProblem(extraField(name, label, kind.extra));
  return { listQ, table: undefined };
}

const extraField = (name: string, label: string, field: string): string =>
  `${name}: the list '${label}' has a cursor and also the field '${field}' in its answer; only items and nextCursor, a total needs a table (spec table-pages)`;

// Preparing a resource: the routes per action, and always two different rows for A and for B.
async function prepareOwner(o: OwnerSetup, name: string): Promise<Context> {
  const entry = Object.entries(o.resources).find(([key]) => key === name)?.[1];
  if (entry === undefined)
    throw new Error(`resource '${name}' is not in APP_RESOURCES (test/security/app/resources.ts)`);
  if (!secondSample.safeParse(entry.sample).success) throw new Error(`${name}: sample.createSecond is missing`);
  const routeLabels = new Map<Action, string>();
  for (const [label, routeClass] of Object.entries(o.classification)) {
    if (routeClass.scope !== 'owner' || routeClass.resource !== name) continue;
    if (routeLabels.has(routeClass.action))
      throw new Error(`${name}: two routes with action '${routeClass.action}' (${label})`);
    routeLabels.set(routeClass.action, label);
  }
  const listLabel = routeLabels.get('list');
  if (listLabel === undefined) throw new Error(`${name}: no route with action 'list' in the classification`);
  if (listLabel !== entry.list) throw new Error(`${name}: list '${entry.list}' is not the list route`);
  const list = listContractOf(o, name, listLabel);
  const ctx: Context = { o, name, entry, routeLabels, ...list, ids: { A: [], B: [] }, found: new Set() };
  for (const who of ['A', 'B'] as const) {
    await makeRow(ctx, who, 'create');
    await makeRow(ctx, who, 'createSecond');
  }
  return ctx;
}

const described = (extra: Readonly<Record<string, unknown>>): string => {
  const fields = Object.entries(extra).map(([name, value]) => `${name}='${String(value)}'`);
  return fields.length === 0 ? 'without parameters' : `with ${fields.join(' and ')}`;
};

async function walkList(ctx: Context, who: Who, extra: Readonly<Record<string, unknown>>): Promise<TableWalk> {
  const ask = (page: number): Promise<Answer> =>
    send(ctx, who, { action: 'list', input: { limit: 1, ...extra, page } });
  const walk = await walkTable(ask, `${ctx.name}: the list of ${who} ${described(extra)}`);
  for (const problem of walk.problems) ctx.found.add(problem);
  return walk;
}

// A field beside items and nextCursor that only shows in the answer (an output schema that lets it through).
function checkAnswerFields(ctx: Context, json: unknown): void {
  const fields = Object.keys(z.record(z.string(), z.unknown()).parse(json));
  const extra = fields.find((name) => name !== 'items' && name !== 'nextCursor');
  if (extra !== undefined) throw new ContractProblem(extraField(ctx.name, labelOf(ctx, 'list'), extra));
}

// All pages of the list as this user, via the cursor or by page number (limit 1 makes the pagination really work; that the
// list contract accepts limit was established in prepareOwner).
async function listItems(ctx: Context, who: Who, extra: Readonly<Record<string, unknown>>): Promise<unknown[][]> {
  if (ctx.table !== undefined) return (await walkList(ctx, who, extra)).pages;
  const pages: unknown[][] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const input = { limit: 1, ...extra, ...(cursor === undefined ? {} : { cursor }) };
    const answer = await send(ctx, who, { action: 'list', input });
    const parsed = page.safeParse(answer.json);
    if (answer.status !== 200 || !parsed.success) {
      throw new Error(`${ctx.name}: list as ${who} gave ${String(answer.status)} ${answer.text.slice(0, 160)}`);
    }
    checkAnswerFields(ctx, answer.json);
    pages.push(parsed.data.items);
    cursor = parsed.data.nextCursor ?? undefined;
    if (cursor !== undefined && seen.has(cursor))
      throw new Error(`${ctx.name}: the list repeats a cursor (non-terminating pagination)`);
    if (cursor !== undefined) seen.add(cursor);
  } while (cursor !== undefined && pages.length < MAX_PAGES);
  if (cursor !== undefined) throw new Error(`${ctx.name}: the list does not end after ${String(MAX_PAGES)} pages`);
  return pages;
}

const idsFrom = (pages: readonly unknown[][]): string[] => pages.flat().map((item) => idSchema.parse(item).id);

// The search term: the first text value of sample.create in declaration order; empty or whitespace-only text does not
// count (#813).
function firstText(input: Readonly<Record<string, unknown>>): string | undefined {
  return Object.values(input).find((value): value is string => typeof value === 'string' && value.trim() !== '');
}

// The q variant runs only when the list contract has a field q (without q there is no search path to leak). No text value
// in the sample, or a field that refuses the search term, is a problem: otherwise the variant would silently drop out or
// abort on a 400.
function searchVariant(ctx: Context): { readonly q?: string; readonly problems: string[] } {
  if (ctx.listQ === undefined) return { problems: [] };
  const q = firstText(ctx.entry.sample.create);
  if (q === undefined) {
    return {
      problems: [
        `${ctx.name}: the list contract '${ctx.entry.list}' has q, but sample.create has no text value; the search variant was not tried (test/security/app/resources.ts)`,
      ],
    };
  }
  if (z.safeParse(ctx.listQ, q).success) return { q, problems: [] };
  return {
    problems: [
      `${ctx.name}: the list contract '${ctx.entry.list}' refuses in q the search term from sample.create; the search variant was not tried (test/security/app/resources.ts)`,
    ],
  };
}

// The q variant only proves something when A finds its row from sample.create (the first row of A) with the same term
// (#813).
async function searchTermProblems(ctx: Context, q: string): Promise<string[]> {
  const [own] = ctx.ids.A;
  if (own === undefined) throw new Error(`${ctx.name}: A has no row`);
  if (idsFrom(await listItems(ctx, 'A', { q })).includes(own)) return [];
  return [
    `${ctx.name}: the list of A with q '${q}' does not find the row from sample.create, so the search variant proves nothing; put the searched field as the first text value in sample.create (test/security/app/resources.ts)`,
  ];
}

// AC-16: the rows for pagination also form the positive and negative example for every literal search term.
async function searchEscapeProblems(ctx: Context): Promise<string[]> {
  const { listQ } = ctx;
  if (listQ === undefined) return [];
  const chars = ['%', '_'] as const;
  const first = firstText(ctx.entry.sample.create);
  const second = firstText(ctx.entry.sample.createSecond);
  if (
    first === undefined ||
    second === undefined ||
    chars.some((char) => first.includes(char) || !second.includes(char))
  ) {
    return [
      `${ctx.name}: use no % or _ in the first text value of sample.create and both characters in that of sample.createSecond (test/security/app/resources.ts)`,
    ];
  }

  const expected = [ctx.ids.A[1]];
  const problems: string[] = [];
  for (const q of chars) {
    const description = `${ctx.name}: search term '${q}'`;
    if (!z.safeParse(listQ, q).success) {
      problems.push(`${description} is refused by the list contract '${ctx.entry.list}'`);
      continue;
    }
    problems.push(
      ...(await guarded(description, async () => {
        const ids = idsFrom(await listItems(ctx, 'A', { q }));
        return isDeepStrictEqual(ids, expected)
          ? []
          : [`${description} gave ${String(ids.length)} row(s); expected only the row from sample.createSecond, once`];
      })),
    );
  }
  return problems;
}

// The list of B holds nothing of A: plain, with q equal to a value of A, and across several pages.
async function listProblems(ctx: Context): Promise<string[]> {
  const { q, problems } = searchVariant(ctx);
  const variants: [string, Record<string, unknown>][] = [['without a search term', {}]];
  if (q !== undefined) {
    problems.push(...(await searchTermProblems(ctx, q)));
    variants.push(['with q equal to a value of A', { q }]);
  }
  for (const [description, extra] of variants) {
    const pages = await listItems(ctx, 'B', extra);
    const ids = idsFrom(pages);
    const foreign = ids.filter((id) => !ctx.ids.B.includes(id));
    if (foreign.length > 0)
      problems.push(
        `${ctx.name}: the list of B ${description} holds ${String(foreign.length)} row(s) that are not B's`,
      );
    if (ctx.ids.A.some((id) => ids.includes(id)))
      problems.push(`${ctx.name}: the list of B ${description} holds a row of A`);
    if (ctx.table === undefined && extra.q === undefined && ctx.ids.B.length > 1 && pages.length < 2) {
      problems.push(`${ctx.name}: the list with limit 1 gave no second page; the cursor was not tried`);
    }
  }
  if (ctx.table !== undefined) {
    const ask = (who: Who, input: Readonly<Record<string, unknown>>): Promise<Answer> =>
      send(ctx, who, { action: 'list', input });
    const walk = (who: Who, extra: Readonly<Record<string, unknown>>) => walkList(ctx, who, extra);
    problems.push(...(await tableProblems({ ...ctx.table, name: ctx.name, ids: ctx.ids, walk, ask })));
  }
  return problems;
}

function notFound(name: string, action: Action, answers: { real: Answer; unknown: Answer }): string[] {
  const { real, unknown } = answers;
  const problems: string[] = [];
  if (real.status !== 404 || codeOf(real) !== 'NOT_FOUND') {
    problems.push(
      `${name}: B ${action} on a row of A gave ${String(real.status)} ${codeOf(real) ?? '?'}, expected 404 NOT_FOUND`,
    );
  }
  if (real.status !== unknown.status || !isDeepStrictEqual(withoutRequestId(real), withoutRequestId(unknown))) {
    problems.push(`${name}: B ${action} on a row of A gives a different response than on an unknown id (enumeration)`);
  }
  return problems;
}

// B uses the id of A for read, update and delete: 404, equal to the response to an unknown id.
async function idProblems(ctx: Context): Promise<string[]> {
  const [aId] = ctx.ids.A;
  if (aId === undefined) throw new Error(`${ctx.name}: A has no row`);
  const problems: string[] = [];
  for (const action of ['read', 'update', 'delete'] as const) {
    if (!ctx.routeLabels.has(action)) continue;
    const input = action === 'update' ? ctx.entry.sample.update : {};
    if (input === undefined) throw new Error(`${ctx.name}: sample.update is missing (test/security/app/resources.ts)`);
    const real = await send(ctx, 'B', { action, id: aId, input });
    const unknown = await send(ctx, 'B', { action, id: randomUUID(), input });
    problems.push(...notFound(ctx.name, action, { real, unknown }));
  }
  return problems;
}

// The row of A itself, via the list (all fields): before and after must be equal.
async function rowsOfA(ctx: Context): Promise<unknown[]> {
  const items = (await listItems(ctx, 'A', {})).flat();
  return items.sort((x, y) => idSchema.parse(x).id.localeCompare(idSchema.parse(y).id));
}

async function resourceProblems(o: OwnerSetup, name: string): Promise<string[]> {
  const ctx = await prepareOwner(o, name);
  const searchProblems = await searchEscapeProblems(ctx);
  const ownership = await guarded(name, async () => {
    const before = await rowsOfA(ctx);
    const problems: string[] = [];
    if (before.length !== ctx.ids.A.length) {
      problems.push(
        `${name}: A sees ${String(before.length)} rows in the list but created ${String(ctx.ids.A.length)}`,
      );
    }
    problems.push(...(await idProblems(ctx)), ...(await listProblems(ctx)));
    if (!isDeepStrictEqual(before, await rowsOfA(ctx))) problems.push(`${name}: the rows of A were changed by B`);
    return problems;
  });
  return [...searchProblems, ...ownership, ...ctx.found];
}

const resourcesOf = (classification: Classification): string[] => [
  ...new Set(
    Object.values(classification).flatMap((routeClass) => (routeClass.scope === 'owner' ? [routeClass.resource] : [])),
  ),
];

// A check that aborts (setup failed, unexpected response) is a problem with the reason, not a silent dropout.
async function guarded(name: string, work: () => Promise<string[]>): Promise<string[]> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ContractProblem) return [error.message];
    return [`${name}: check aborted: ${errorText(error)}`];
  }
}

// AC-9: for every resource with owner routes: B gets 404 NOT_FOUND on the id of A (equal to an unknown id), the list of B
// holds nothing of A (also with cursor and q), and the rows of A stay as they were.
export async function ownerApiProblems(o: OwnerSetup): Promise<string[]> {
  const problems: string[] = [];
  for (const name of resourcesOf(o.classification)) {
    problems.push(...(await guarded(name, () => resourceProblems(o, name))));
  }
  return problems;
}

async function expectValidation(ctx: Context, who: Who, attempt: Parameters<typeof send>[2]): Promise<string[]> {
  const answer = await send(ctx, who, attempt);
  if (answer.status === 400 && codeOf(answer) === 'VALIDATION') return [];
  const fields = Object.keys(attempt.input ?? {}).join(', ');
  return [
    `${ctx.name}: ${attempt.action} with fields (${fields}) gave ${String(answer.status)} ${codeOf(answer) ?? '?'}, expected 400 VALIDATION`,
  ];
}

// The baseline of the spoof check: the same input without a spoof field must simply succeed (200). Otherwise a 400 on
// another field (enum, format, max) would make the check falsely green while the route does accept owner_id.
async function validBase(ctx: Context, target: Parameters<typeof send>[2]): Promise<string[]> {
  const answer = await send(ctx, 'A', target);
  if (answer.status === 200) return [];
  return [
    `${ctx.name}: ${target.action} without a spoof field gave ${String(answer.status)} ${codeOf(answer) ?? '?'}; sample.spoof/sample.update must be a valid input (test/security/app/resources.ts)`,
  ];
}

// What the walks found stays, also when the check after them stops halfway.
async function spoofResourceProblems(o: OwnerSetup, name: string): Promise<string[]> {
  const ctx = await prepareOwner(o, name);
  const problems = await guarded(name, () => spoofProblems(ctx));
  return [...problems, ...ctx.found];
}

async function spoofProblems(ctx: Context): Promise<string[]> {
  const { o, name } = ctx;
  const { spoof } = ctx.entry.sample;
  const update = ctx.entry.sample.update ?? {};
  if (spoof === undefined)
    throw new Error(
      `${name}: sample.spoof is missing, a valid and unique create input (test/security/app/resources.ts)`,
    );
  const [aId] = ctx.ids.A;
  const withUpdate = aId !== undefined && ctx.routeLabels.has('update');
  const problems = await validBase(ctx, { action: 'create', input: spoof });
  if (withUpdate) problems.push(...(await validBase(ctx, { action: 'update', id: aId, input: update })));
  const before = await rowsOfA(ctx);
  const values = { owner_id: o.users.B, id: randomUUID(), created_at: new Date().toISOString() };
  for (const [field, value] of Object.entries(values)) {
    problems.push(...(await expectValidation(ctx, 'A', { action: 'create', input: { ...spoof, [field]: value } })));
    if (!withUpdate || field === 'id') continue;
    problems.push(
      ...(await expectValidation(ctx, 'A', { action: 'update', id: aId, input: { ...update, [field]: value } })),
    );
  }
  if (!isDeepStrictEqual(before, await rowsOfA(ctx)))
    problems.push(`${name}: a spoof via the input changed or added a row of A`);
  return problems;
}

// AC-10 (via the API): owner_id, id and created_at in the input are unknown fields: 400 VALIDATION, and nothing changes.
// (On update the id comes from the path and overrides the field id in the body; there only owner_id and created_at can be
// spoofed.)
export async function spoofApiProblems(o: OwnerSetup): Promise<string[]> {
  const problems: string[] = [];
  for (const name of resourcesOf(o.classification)) {
    problems.push(...(await guarded(name, () => spoofResourceProblems(o, name))));
  }
  return problems;
}
