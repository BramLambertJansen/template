import { sql } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineRoute } from '../../src/api/kit.ts';
import type { Tx } from '../../src/core/api/db/types.ts';
import { decodeCursor, encodeCursor, pageSchema } from '../../src/core/shared/cursor.ts';
import {
  DEFAULT_PAGE_SIZE,
  MAX_CURSOR_LENGTH,
  MAX_PAGE_SIZE,
  MAX_SEARCH_LENGTH,
} from '../../src/core/shared/limits.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import {
  classificationProblems,
  ownerApiProblems,
  ownerTables,
  spoofApiProblems,
  spoofDbProblems,
  type Classification,
  type OwnerSetup,
  type Resources,
  type Players,
  type Sender,
} from './controles.ts';
import { pgCode, rowsOf } from './hulp.ts';
import { OWNER_ROUTES, labelsOf, openOwnerProbe, type OwnerProbe } from './probe-eigenaar.ts';
import { resources, resourcesOutsideProbe, type ResourceRow } from './resources.ts';

// The suite follows the contract of the resource (spec suite-volgt-contract, AC-5 to AC-8 and AC-10): the list check reads
// the contract of the list route, the update check on the database first looks whether there is UPDATE privilege, and a
// probe in generator shape (table from the template with only `grant insert (label)`, list with pageSize, no PATCH and no
// GET /:id) passes all checks. Real database and RLS; every variant runs in its own transaction that is rolled back.
// `pnpm test:db`.
//
// New names (`tabelEigenaarVerslag`, `openGeneratorProbe`, `EigenaarOpzet.routes`, `sample.updateRij`) are read so that
// this file compiles before they exist and then fails on an assertion (dynamic import with a schema, a spread without a
// fresh object).
const LANG = 120_000;
const TABLE = 'public.security_probes';
const SELECT_POLICY = 'security_probes_select_own';
const DELETE_POLICY = 'security_probes_delete_own';
const LIST = 'GET /probes';
const LIST_PATH = '/probes';
const NO_LIMIT = `security_probes: the list contract '${LIST}' has no limit; give defineListSearch a pageSize (spec suite-volgt-contract)`;
const ABORTED = 'check aborted';
const NO_UPDATE_RIGHT = 'revoke update (label) on public.security_probes from app_authenticated';
const ALL_VISIBLE = [
  `drop policy ${SELECT_POLICY} on public.security_probes`,
  `create policy ${SELECT_POLICY} on public.security_probes for select to app_authenticated using (true)`,
];
const ALL_DELETABLE = [
  `drop policy ${DELETE_POLICY} on public.security_probes`,
  `create policy ${DELETE_POLICY} on public.security_probes for delete to app_authenticated using (true)`,
];

// ---------------------------------------------------------------------------------------------------------------------
// The first probe, with a preparation as owner of the schema (like a migration).
// ---------------------------------------------------------------------------------------------------------------------
async function withProbe<T>(preparation: readonly string[], work: (ep: OwnerProbe) => Promise<T>): Promise<T> {
  const ep = await openOwnerProbe();
  try {
    await ep.asOwner(preparation);
    return await work(ep);
  } finally {
    await ep.close();
  }
}

function baseEntry(): ResourceRow {
  const entry = resources.security_probes;
  if (entry === undefined) throw new Error('resources.security_probes is missing');
  return entry;
}

function withSample(sample: ResourceRow['sample']): Resources {
  return { ...resourcesOutsideProbe, security_probes: { ...baseEntry(), sample } };
}

// The sample without update and without updateRij.
function sampleWithoutUpdate(): ResourceRow['sample'] {
  const { create, createTweede, spoof } = baseEntry().sample;
  return { create, createTweede, ...(spoof === undefined ? {} : { spoof }) };
}

// An API field name that is not a column, with the column in updateRij (same pattern as sample.rij beside
// sample.create).
function sampleWithUpdateRow(): ResourceRow['sample'] {
  const extra = { updateRij: { label: 'securitytest-changed' } };
  return { ...sampleWithoutUpdate(), update: { titel: 'securitytest-api' }, ...extra };
}

const isFunction = (value: unknown): boolean => typeof value === 'function';

// ---------------------------------------------------------------------------------------------------------------------
// tabelEigenaarVerslag(spelers, resources) -> { problemen, meldingen } (spec design 4).
// ---------------------------------------------------------------------------------------------------------------------
interface Report {
  readonly problems: string[];
  readonly messages: string[];
}
const reportSchema = z.object({ problems: z.array(z.string()), messages: z.array(z.string()) });
const checksModule = z.object({
  tabelEigenaarVerslag: z.custom<(players: Players, list: Resources) => Promise<unknown>>(isFunction),
});

async function reportOf(players: Players, list: Resources): Promise<Report> {
  const parsed = checksModule.safeParse(await import('./controles.ts'));
  expect(parsed.success, 'test/security/controles.ts exports tabelEigenaarVerslag(spelers, resources)').toBe(true);
  if (!parsed.success) throw new Error('test/security/controles.ts does not export tabelEigenaarVerslag');
  const raw = await parsed.data.tabelEigenaarVerslag(players, list);
  const report = reportSchema.safeParse(raw);
  expect(report.success, `tabelEigenaarVerslag gave an unexpected shape: ${JSON.stringify(raw)}`).toBe(true);
  if (!report.success) throw new Error('tabelEigenaarVerslag gave an unexpected shape');
  return report.data;
}

// The notice that the update trial for this table was skipped (the spec does not give the sentence literally: table name
// and "overgeslagen").
const isSkipped = (table: string) => (message: string) =>
  message.includes(table) && message.toLowerCase().includes('skipped');

// ---------------------------------------------------------------------------------------------------------------------
// List variants of the probe app: the same create, read, update and delete as the first probe, with its own list.
// ---------------------------------------------------------------------------------------------------------------------
type Routes = NonNullable<Parameters<OwnerProbe['opzet']>[0]>;

const [create, , read, update, remove] = OWNER_ROUTES;
const rowSchema = z.object({ id: z.string(), label: z.string() }).strict();
const cursorKey = z.object({ id: z.uuid() }).strict();
const output = pageSchema(rowSchema);
const SELECT = sql`select p.id::text as id, p.label from public.security_probes p`;

const searchTerm = z.string().trim().max(MAX_SEARCH_LENGTH).optional();
const cursorField = z.string().max(MAX_CURSOR_LENGTH).optional();
const limitField = z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE);

interface ListInput {
  readonly q?: string | undefined;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
}

async function readPage(tx: Tx, input: ListInput): Promise<z.input<typeof output>> {
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  const after = input.cursor === undefined ? sql`` : sql`and p.id > ${decodeCursor(input.cursor, cursorKey).id}::uuid`;
  const search = input.q === undefined ? sql`` : sql`and position(lower(${input.q}) in lower(p.label)) > 0`;
  const rows = await rowsOf(tx, sql`${SELECT} where true ${after} ${search} order by p.id limit ${limit + 1}`);
  const items = rows.slice(0, limit).map((row) => rowSchema.parse(row));
  const last = items.at(-1);
  const nextCursor = rows.length > limit && last !== undefined ? encodeCursor({ id: last.id }) : null;
  return { items, nextCursor };
}

const listContract = <const I extends z.ZodObject>(input: I) =>
  defineContract({ method: 'GET', path: LIST_PATH, input, output: output, permission: 'app.use' });

// A list without limit: only q and cursor (strict), like a defineListSearch without pageSize.
const listWithoutLimit = defineRoute(
  listContract(z.object({ q: searchTerm, cursor: cursorField }).strict()),
  ({ tx, input }) => readPage(tx, input),
);
// Same with another mandatory field: the suite does not know that field, and still may not get confused by it.
const listWithoutLimitWithRequiredField = defineRoute(
  listContract(z.object({ q: searchTerm, cursor: cursorField, status: z.enum(['open', 'closed']) }).strict()),
  ({ tx, input }) => readPage(tx, input),
);
// A list with limit, and another mandatory field: only the field limit counts for the decision.
const listWithLimitAndRequiredField = defineRoute(
  listContract(
    z.object({ q: searchTerm, cursor: cursorField, limit: limitField, status: z.enum(['open', 'closed']) }).strict(),
  ),
  ({ tx, input }) => readPage(tx, input),
);
// A limit field that refuses the value 1: counts as "accepts no limit".
const listLimitRefusesOne = defineRoute(
  listContract(
    z
      .object({
        q: searchTerm,
        cursor: cursorField,
        limit: z.coerce.number().int().min(5).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
      })
      .strict(),
  ),
  ({ tx, input }) => readPage(tx, input),
);
// A list without q: there is no search path to leak, so the q variant drops out.
const listWithoutQ = defineRoute(
  listContract(z.object({ cursor: cursorField, limit: limitField }).strict()),
  ({ tx, input }) => readPage(tx, input),
);
// A list with q that refuses the search term from the sample (longer than 3 characters).
const listQRefusesSample = defineRoute(
  listContract(z.object({ q: z.string().trim().max(3).optional(), cursor: cursorField, limit: limitField }).strict()),
  ({ tx, input }) => readPage(tx, input),
);
// Deliberately broken: accepts limit, but always gives everything on one page.
const listIgnoresLimit = defineRoute(
  listContract(z.object({ q: searchTerm, cursor: cursorField, limit: limitField }).strict()),
  ({ tx, input }) => readPage(tx, { q: input.q, limit: MAX_PAGE_SIZE }),
);

const withList = (list: Routes[number]): Routes => [create, list, read, update, remove];

// The setup for these routes, with `routes` set explicitly (the spec's design choice: the routes the sender works on).
const withRoutes = (opzet: OwnerSetup, routes: Routes) => ({ ...opzet, routes });

// Records the input of every list request, so a test can see what the suite really sends (limit, q).
function recording<O extends OwnerSetup>(
  opzet: O,
): { readonly opzet: O; readonly requests: Record<string, unknown>[] } {
  const requests: Record<string, unknown>[] = [];
  const send: Sender = (who, call) => {
    if (call.method === 'GET' && call.path === LIST_PATH) requests.push({ ...call.input });
    return opzet.send(who, call);
  };
  return { opzet: { ...opzet, send }, requests };
}

interface ListOutcome {
  readonly problems: string[];
  readonly requests: Record<string, unknown>[];
}

async function listOutcome(routes: Routes): Promise<ListOutcome> {
  return withProbe([], async (ep) => {
    const recorded = recording(withRoutes(ep.opzet(routes), routes));
    return { problems: await ownerApiProblems(recorded.opzet), requests: recorded.requests };
  });
}

const sendsNo = (requests: readonly Record<string, unknown>[], field: string): boolean =>
  requests.every((input) => !Object.hasOwn(input, field));

// ---------------------------------------------------------------------------------------------------------------------
// AC-5: the list contract decides whether the suite sends limit.
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-5: the list check reads the contract of the list route', { timeout: LANG }, () => {
  test('suitecontract/AC-5: a list that accepts limit gets limit 1 and a cursor, without problems', async () => {
    const outcome = await listOutcome(withList(OWNER_ROUTES[1]));

    expect(outcome.problems).toStrictEqual([]);
    expect(outcome.requests.length).toBeGreaterThan(0);
    expect(outcome.requests.every((input) => input.limit === 1)).toBe(true);
    expect(outcome.requests.some((input) => typeof input.cursor === 'string')).toBe(true);
  });

  test('suitecontract/AC-5: a list that accepts limit but ignores it (two rows of B on one page) is a problem', async () => {
    const outcome = await listOutcome(withList(listIgnoresLimit));

    expect(outcome.problems.some((problem) => problem.includes('second page'))).toBe(true);
    expect(outcome.requests.every((input) => input.limit === 1)).toBe(true);
  });

  test('suitecontract/AC-5: a list contract without limit gives the problem from the spec, sends no limit and does not abort', async () => {
    const outcome = await listOutcome(withList(listWithoutLimit));

    expect(outcome.problems.filter((problem) => problem === NO_LIMIT)).toStrictEqual([NO_LIMIT]);
    expect(outcome.problems.some((problem) => problem.includes(ABORTED))).toBe(false);
    expect(sendsNo(outcome.requests, 'limit')).toBe(true);
  });

  test('suitecontract/AC-5: a list contract without limit but with another mandatory field gives the same problem and no "check aborted"', async () => {
    const outcome = await listOutcome(withList(listWithoutLimitWithRequiredField));

    expect(outcome.problems).toContain(NO_LIMIT);
    expect(outcome.problems.some((problem) => problem.includes(ABORTED))).toBe(false);
    expect(sendsNo(outcome.requests, 'limit')).toBe(true);
  });

  test('suitecontract/AC-5: a limit field that refuses the value 1 counts as "has no limit"', async () => {
    const outcome = await listOutcome(withList(listLimitRefusesOne));

    expect(outcome.problems).toContain(NO_LIMIT);
    expect(outcome.problems.some((problem) => problem.includes(ABORTED))).toBe(false);
    expect(sendsNo(outcome.requests, 'limit')).toBe(true);
  });

  test('suitecontract/AC-5: another mandatory field does not decide the outcome: with a limit field there is no "has no limit" and limit 1 goes along', async () => {
    const outcome = await listOutcome(withList(listWithLimitAndRequiredField));

    expect(outcome.problems.some((problem) => problem.includes('has no limit'))).toBe(false);
    expect(outcome.requests.every((input) => input.limit === 1)).toBe(true);
  });

  test('suitecontract/AC-5: a setup without a contract for the list route is a problem with the label of the route', async () => {
    const none: Routes = [];
    const problems = await withProbe([], (ep) => ownerApiProblems(withRoutes(ep.opzet(), none)));

    expect(problems.some((problem) => problem.includes(LIST))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-6: the q variant follows the contract.
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-6: the q variant runs only when the list contract has q', { timeout: LANG }, () => {
  test('suitecontract/AC-6: a list with q gets the q variant with the search term from the sample, without problems', async () => {
    const search = baseEntry().sample.create.label;
    const outcome = await listOutcome(withList(OWNER_ROUTES[1]));

    expect(typeof search).toBe('string');
    expect(outcome.problems).toStrictEqual([]);
    expect(outcome.requests.some((input) => input.q === search)).toBe(true);
  });

  test('suitecontract/AC-6: if q refuses the search term from the sample, that is a problem with the name of the resource (no aborted check)', async () => {
    const outcome = await listOutcome(withList(listQRefusesSample));
    const own = outcome.problems.filter(
      (problem) => problem.startsWith('security_probes: ') && /\bq\b/.test(problem) && !problem.includes(ABORTED),
    );

    expect(own.length).toBeGreaterThan(0);
  });

  test('suitecontract/AC-6: a list without q gets no q, no problem and no aborted check', async () => {
    const outcome = await listOutcome(withList(listWithoutQ));

    expect(outcome.problems).toStrictEqual([]);
    expect(outcome.requests.length).toBeGreaterThan(0);
    expect(sendsNo(outcome.requests, 'q')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-18 (#813): the search term is the first text value of sample.create and must find the row of A.
// ---------------------------------------------------------------------------------------------------------------------
const NAME = 'security_probes';
const SEARCH_TERM = 'securitytest-a';

interface WhoRequest {
  readonly who: 'A' | 'B';
  readonly input: Record<string, unknown>;
}

interface WhoOutcome {
  readonly problems: string[];
  readonly requests: WhoRequest[];
}

// Like `opnemend`, but also records who made the list request (the existing helper stays unchanged).
function recordingWithWho<O extends OwnerSetup>(opzet: O): { readonly opzet: O; readonly requests: WhoRequest[] } {
  const requests: WhoRequest[] = [];
  const send: Sender = (who, call) => {
    if (call.method === 'GET' && call.path === LIST_PATH) requests.push({ who, input: { ...call.input } });
    return opzet.send(who, call);
  };
  return { opzet: { ...opzet, send }, requests };
}

async function listOutcomeWithWho(routes: Routes, sample: ResourceRow['sample']): Promise<WhoOutcome> {
  return withProbe([], async (ep) => {
    const recorded = recordingWithWho({ ...withRoutes(ep.opzet(routes), routes), resources: withSample(sample) });
    return { problems: await ownerApiProblems(recorded.opzet), requests: recorded.requests };
  });
}

// The base sample, with a different create and createTweede (update and spoof stay as they are).
function sampleWithCreate(first: Record<string, unknown>, second: Record<string, unknown>): ResourceRow['sample'] {
  return { ...baseEntry().sample, create: first, createTweede: second };
}

// A create route without a text field: only a number; the route itself makes the label of the row.
const createWithoutText = defineRoute(
  defineContract({
    method: 'POST',
    path: LIST_PATH,
    input: z.object({ aantal: z.number().int() }).strict(),
    output: rowSchema,
    permission: 'app.use',
  }),
  async ({ tx, input }) => {
    const label = `row-${String(input.aantal)}`;
    const rows = await rowsOf(
      tx,
      sql`insert into public.security_probes (label) values (${label}) returning id::text as id, label`,
    );
    return rowSchema.parse(rows[0]);
  },
);

// A list with q that accepts the term, but searches on the id instead of on the label: the row of A is not found.
const listQSearchesById = defineRoute(
  listContract(z.object({ q: searchTerm, cursor: cursorField, limit: limitField }).strict()),
  async ({ tx, input }) => {
    const after =
      input.cursor === undefined ? sql`` : sql`and p.id > ${decodeCursor(input.cursor, cursorKey).id}::uuid`;
    const search = input.q === undefined ? sql`` : sql`and position(lower(${input.q}) in p.id::text) > 0`;
    const rows = await rowsOf(tx, sql`${SELECT} where true ${after} ${search} order by p.id limit ${input.limit + 1}`);
    const items = rows.slice(0, input.limit).map((row) => rowSchema.parse(row));
    const last = items.at(-1);
    const nextCursor = rows.length > input.limit && last !== undefined ? encodeCursor({ id: last.id }) : null;
    return { items, nextCursor };
  },
);

const isNoTextValue = (problem: string): boolean =>
  problem.startsWith(`${NAME}: `) && problem.includes('sample.create') && problem.includes('no text value');

describe('suitecontract/AC-18: the search term finds the row of A (#813)', { timeout: LANG }, () => {
  test('suitecontract/AC-18: a list with q and a sample.create without a text value gives a problem about sample.create, no aborted check', async () => {
    const sample = sampleWithCreate({ aantal: 1 }, { aantal: 2 });
    const routes: Routes = [createWithoutText, OWNER_ROUTES[1], read, update, remove];
    const outcome = await listOutcomeWithWho(routes, sample);

    expect(outcome.problems.filter(isNoTextValue).length).toBeGreaterThan(0);
    expect(outcome.problems.some((problem) => problem.includes(ABORTED))).toBe(false);
    expect(
      sendsNo(
        outcome.requests.map(({ input }) => input),
        'q',
      ),
    ).toBe(true);
  });

  test('suitecontract/AC-18: a sample.create whose only text is whitespace only gives the same problem', async () => {
    const sample = sampleWithCreate({ label: '   ' }, { label: '  ' });
    const outcome = await listOutcomeWithWho(withList(OWNER_ROUTES[1]), sample);

    expect(outcome.problems.filter(isNoTextValue).length).toBeGreaterThan(0);
    expect(outcome.problems.some((problem) => problem.includes(ABORTED))).toBe(false);
    expect(
      sendsNo(
        outcome.requests.map(({ input }) => input),
        'q',
      ),
    ).toBe(true);
  });

  test('suitecontract/AC-18: a list that accepts the term but does not find the row of A gives a problem with sample.create and the term between single quotes', async () => {
    const outcome = await listOutcomeWithWho(withList(listQSearchesById), baseEntry().sample);
    const own = outcome.problems.filter(
      (problem) =>
        problem.startsWith(`${NAME}: `) &&
        problem.includes('sample.create') &&
        problem.includes(`'${SEARCH_TERM}'`) &&
        !problem.includes(ABORTED),
    );

    expect(own.length).toBeGreaterThan(0);
    expect(outcome.requests.some(({ who, input }) => who === 'B' && input.q === SEARCH_TERM)).toBe(true);
  });

  test('suitecontract/AC-18: a list that finds the row of A with the term: A requests the list with q and there is no problem', async () => {
    const outcome = await listOutcomeWithWho(withList(OWNER_ROUTES[1]), baseEntry().sample);

    expect(outcome.problems).toStrictEqual([]);
    expect(outcome.requests.some(({ who, input }) => who === 'A' && input.q === SEARCH_TERM)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-7: the table has UPDATE privilege (the first probe): column from sample.updateRij or sample.update.
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-7: an owner table with UPDATE privilege', { timeout: LANG }, () => {
  test('suitecontract/AC-7: with sample.update there is no problem and no notice about a skipped update trial', async () => {
    const report = await withProbe([], (ep) => reportOf(ep.players, resources));

    expect(report.problems).toStrictEqual([]);
    expect(report.messages.some(isSkipped(TABLE))).toBe(false);
  });

  test('suitecontract/AC-7: the column comes from sample.updateRij when it is there, also when sample.update is an API field name', async () => {
    const report = await withProbe([], (ep) => reportOf(ep.players, withSample(sampleWithUpdateRow())));

    expect(report.problems).toStrictEqual([]);
  });

  test('suitecontract/AC-7: sample.updateRij alone (without sample.update) is enough', async () => {
    const extra = { updateRij: { label: 'securitytest-changed' } };
    const report = await withProbe([], (ep) =>
      reportOf(ep.players, withSample({ ...sampleWithoutUpdate(), ...extra })),
    );

    expect(report.problems).toStrictEqual([]);
  });

  test('suitecontract/AC-7: without updateRij sample.update stays the column: an API field name that is not a column gives a problem', async () => {
    const withoutRow = { ...sampleWithoutUpdate(), update: { titel: 'securitytest-api' } };
    const report = await withProbe([], (ep) => reportOf(ep.players, withSample(withoutRow)));

    expect(report.problems.some((problem) => problem.includes('titel'))).toBe(true);
  });

  test('suitecontract/AC-7: an updateRij with a column without update privilege gives a problem with the column name', async () => {
    const extra = { updateRij: { created_at: '2020-01-01T00:00:00Z' } };
    const report = await withProbe([], (ep) =>
      reportOf(ep.players, withSample({ ...sampleWithoutUpdate(), ...extra })),
    );

    expect(report.problems.some((problem) => problem.includes('created_at'))).toBe(true);
  });

  test('suitecontract/AC-7: if sample.update and sample.updateRij are missing, that is a problem and select, delete and the comparison of the row of A still run', async () => {
    const preparation = [...ALL_VISIBLE, ...ALL_DELETABLE];
    const report = await withProbe(preparation, (ep) => reportOf(ep.players, withSample(sampleWithoutUpdate())));

    expect(report.problems.some((problem) => problem.startsWith(TABLE) && problem.includes('sample.update'))).toBe(
      true,
    );
    expect(report.problems).toContain(`${TABLE}: B touches via select 1 row(s) of A`);
    expect(report.problems).toContain(`${TABLE}: B touches via delete 1 row(s) of A`);
    expect(report.problems).toContain(`${TABLE}: the row of A was changed by B`);
  });

  test('suitecontract/AC-7: if both samples are missing on a good table, that is the only problem', async () => {
    const report = await withProbe([], (ep) => reportOf(ep.players, withSample(sampleWithoutUpdate())));

    expect(report.problems).toHaveLength(1);
    expect(report.problems[0]).toContain('sample.update');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-8: the table has no UPDATE privilege (the first probe without update grant).
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-8: an owner table without UPDATE privilege', { timeout: LANG }, () => {
  test('suitecontract/AC-8: no problem, and a notice with the table name that the update trial was skipped', async () => {
    const report = await withProbe([NO_UPDATE_RIGHT], (ep) => reportOf(ep.players, resources));

    expect(report.problems).toStrictEqual([]);
    expect(report.messages.some(isSkipped(TABLE))).toBe(true);
  });

  test('suitecontract/AC-8: sample.update is not needed (no problem about update privilege or about sample.update)', async () => {
    const report = await withProbe([NO_UPDATE_RIGHT], (ep) => reportOf(ep.players, withSample(sampleWithoutUpdate())));

    expect(report.problems).toStrictEqual([]);
    expect(report.messages.some(isSkipped(TABLE))).toBe(true);
  });

  test('suitecontract/AC-8: a sample.update with a column that B may not change is no problem either without UPDATE privilege', async () => {
    const entries = withSample({ ...sampleWithoutUpdate(), update: { created_at: '2020-01-01T00:00:00Z' } });
    const report = await withProbe([NO_UPDATE_RIGHT], (ep) => reportOf(ep.players, entries));

    expect(report.problems).toStrictEqual([]);
  });

  test('suitecontract/AC-8: select and delete by B stay: a too broad select and delete policy is still red', async () => {
    const preparation = [NO_UPDATE_RIGHT, ...ALL_VISIBLE, ...ALL_DELETABLE];
    const report = await withProbe(preparation, (ep) => reportOf(ep.players, resources));

    expect(report.problems).toContain(`${TABLE}: B touches via select 1 row(s) of A`);
    expect(report.problems).toContain(`${TABLE}: B touches via delete 1 row(s) of A`);
    expect(report.problems).toContain(`${TABLE}: the row of A was changed by B`);
  });

  test('suitecontract/AC-8: the assumption of the trial holds: without UPDATE privilege "update <tabel> set id = id" fails as A and as B with 42501', async () => {
    const errors = await withProbe([NO_UPDATE_RIGHT], async (ep) => {
      const outcomes: Record<string, string | undefined> = {};
      for (const who of ['A', 'B'] as const) {
        const error = await ep.players.db
          .withUser(ep.players[who].actor, (tx) => tx.execute(sql`update public.security_probes set id = id`))
          .then(
            () => undefined,
            (error: unknown) => error,
          );
        outcomes[who] = pgCode(error);
      }
      return outcomes;
    });

    expect(errors).toStrictEqual({ A: '42501', B: '42501' });
  });

  test('suitecontract/AC-8: tabelEigenaarProblemen gives the same problems as the report (too broad select and delete policy, sample.update missing)', async () => {
    const preparation = [...ALL_VISIBLE, ...ALL_DELETABLE];
    const list = withSample(sampleWithoutUpdate());
    // Every call gets its own transaction: they all create rows with the same sample (unique index owner_id, label).
    const report = await withProbe(preparation, (ep) => reportOf(ep.players, list));
    const problems = await withProbe(preparation, async (ep) => {
      const { tableOwnerProblems: tabelEigenaarProblemen } = await import('./controles.ts');
      return tabelEigenaarProblemen(ep.players, list);
    });

    expect(report.problems.length).toBeGreaterThan(0);
    expect(problems).toStrictEqual(report.problems);
  });

  test('suitecontract/AC-8: tabelEigenaarProblemen gives the same (empty) problems as the report without UPDATE privilege', async () => {
    const report = await withProbe([NO_UPDATE_RIGHT], (ep) => reportOf(ep.players, resources));
    const problems = await withProbe([NO_UPDATE_RIGHT], async (ep) => {
      const { tableOwnerProblems: tabelEigenaarProblemen } = await import('./controles.ts');
      return tabelEigenaarProblemen(ep.players, resources);
    });

    expect(report.messages.some(isSkipped(TABLE))).toBe(true);
    expect(problems).toStrictEqual(report.problems);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-10: the probe in generator shape (openGeneratorProbe, table security_probes_gen).
// ---------------------------------------------------------------------------------------------------------------------
type GeneratorSetup = OwnerSetup & { readonly routes: Routes };
interface GeneratorProbe {
  readonly players: Players;
  readonly opzet: () => GeneratorSetup;
  readonly close: () => Promise<void>;
}
const probeModule = z.object({ openGeneratorProbe: z.custom<() => Promise<GeneratorProbe>>(isFunction) });
const GEN_TABLE = 'public.security_probes_gen';

async function withGeneratorProbe<T>(work: (gp: GeneratorProbe) => Promise<T>): Promise<T> {
  const parsed = probeModule.safeParse(await import('./probe-eigenaar.ts'));
  expect(parsed.success, 'test/security/probe-eigenaar.ts exports openGeneratorProbe()').toBe(true);
  if (!parsed.success) throw new Error('test/security/probe-eigenaar.ts does not export openGeneratorProbe');
  const gp = await parsed.data.openGeneratorProbe();
  try {
    return await work(gp);
  } finally {
    await gp.close();
  }
}

function hasLimit(opzet: GeneratorSetup): boolean {
  // The probe setup also holds the entries of the real resources (resourcesBuitenProbe); the list contract is that of the
  // own probe.
  const list = opzet.resources['security_probes_gen']?.list;
  const route = opzet.routes.find((candidate) => `${candidate.contract.method} ${candidate.contract.path}` === list);
  const field: unknown = Object.entries(route?.contract.input.shape ?? {}).find(([name]) => name === 'limit')?.[1];
  return field instanceof z.ZodType && z.safeParse(field, 1).success;
}

describe('suitecontract/AC-10: the probe in generator shape passes all checks', { timeout: LANG }, () => {
  test('suitecontract/AC-10: the probe has the template table with only insert on label (no update grant) and a list with limit, without PATCH and GET /:id', async () => {
    const outcome = await withGeneratorProbe(async (gp) => {
      const opzet = gp.opzet();
      const tables = await ownerTables(gp.players);
      const rights = await gp.players.db.withUser(gp.players.B.actor, (tx) =>
        rowsOf(
          tx,
          sql`select has_any_column_privilege('public.security_probes_gen', 'UPDATE') as update_recht,
            has_column_privilege('public.security_probes_gen', 'label', 'INSERT') as insert_label`,
        ),
      );
      const actions = Object.values(opzet.classificatie).flatMap((routeClass) =>
        routeClass.scope === 'eigenaar' ? [routeClass.action] : [],
      );
      return {
        tabellen: tables,
        rechten: rights,
        actions: actions.sort(),
        labels: labelsOf(opzet.routes),
        limit: hasLimit(opzet),
      };
    });

    expect(outcome.tabellen).toContain(GEN_TABLE);
    expect(outcome.rechten).toStrictEqual([{ update_recht: false, insert_label: true }]);
    expect(outcome.actions).toStrictEqual(['create', 'delete', 'list']);
    expect(outcome.labels.some((label) => label.startsWith('PATCH '))).toBe(false);
    expect(outcome.labels.some((label) => label.startsWith('GET ') && label.includes(':'))).toBe(false);
    expect(outcome.limit).toBe(true);
  });

  test('suitecontract/AC-10: tabelEigenaarVerslag gives no problems and reports the skipped update trial with the table name', async () => {
    const report = await withGeneratorProbe((gp) => reportOf(gp.players, gp.opzet().resources));

    expect(report.problems).toStrictEqual([]);
    expect(report.messages.some(isSkipped(GEN_TABLE))).toBe(true);
  });

  test('suitecontract/AC-10: spoofDbProblemen gives no problems', async () => {
    const problems = await withGeneratorProbe((gp) => spoofDbProblems(gp.players, gp.opzet().resources));

    expect(problems).toStrictEqual([]);
  });

  test('suitecontract/AC-10: eigenaarApiProblemen gives no problems', async () => {
    const problems = await withGeneratorProbe((gp) => ownerApiProblems(gp.opzet()));

    expect(problems).toStrictEqual([]);
  });

  test('suitecontract/AC-10: spoofApiProblemen gives no problems', async () => {
    const problems = await withGeneratorProbe((gp) => spoofApiProblems(gp.opzet()));

    expect(problems).toStrictEqual([]);
  });

  test('suitecontract/AC-10: the classification check gives no problems (every route classified, every owner table an entry)', async () => {
    const problems = await withGeneratorProbe(async (gp) => {
      const opzet = gp.opzet();
      const classificatie: Classification = opzet.classificatie;
      return classificationProblems({
        routes: labelsOf(opzet.routes),
        classificatie,
        resources: opzet.resources,
        ownerTables: await ownerTables(gp.players),
      });
    });

    expect(problems).toStrictEqual([]);
  });
});
