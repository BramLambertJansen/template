import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import { defineRoute } from '../../src/api/kit.ts';
import { pageSchema } from '../../src/core/shared/cursor.ts';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '../../src/core/shared/limits.ts';
import { defineTableSearch, tablePageParam, tablePageSchema, tableTotal } from '../../src/core/shared/table-search.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import { APP_ORIGIN } from '../auth/harness.ts';
import { ownerApiProblems, spoofApiProblems, type ContractRoute, type OwnerSetup, type Sender } from './checks.ts';
import {
  OWNER_ROUTES,
  TABLE_FAULT_COUNT_ALL,
  TABLE_FAULT_COUNT_NO_FILTER,
  TABLE_FAULT_COUNT_NO_SEARCH,
  TABLE_FAULT_DROP_AFTER,
  TABLE_FAULT_EMPTY_AFTER_LAST,
  TABLE_FAULT_FILTER_EMPTY,
  TABLE_FAULT_FILTER_IGNORED,
  TABLE_FAULT_FIRST_PAGE,
  TABLE_FAULT_LATER_PAGE,
  TABLE_FAULT_OTHER_AFTER_LAST,
  TABLE_ROUTES,
  TABLE_ROUTES_OWN,
  openOwnerProbe,
  type OwnerProbe,
} from './probe-owner.ts';
import { probeRouteClassification, resources, routeClassification, type RouteClass } from './resources.ts';
import { tableContractProblems } from './table-checks.ts';

// Spec table-pages, AC-13 to AC-25: the table route of the probe through the real pipeline, the suite on that route, and
// the suite on routes with a planted fault. Real database and RLS; every test runs in its own rolled-back transaction.
// `pnpm test:db`.
const LONG = 120_000;
const NAME = 'security_probes';
const LIST = 'GET /probes';
const ALL_VISIBLE = [
  'drop policy security_probes_select_own on public.security_probes',
  'create policy security_probes_select_own on public.security_probes for select to app_authenticated using (true)',
];

type Routes = NonNullable<Parameters<OwnerProbe['setup']>[0]>;

async function withProbe<T>(preparation: readonly string[], work: (ep: OwnerProbe) => Promise<T>): Promise<T> {
  const ep = await openOwnerProbe();
  try {
    await ep.asOwner(preparation);
    return await work(ep);
  } finally {
    await ep.close();
  }
}

interface ListRequest {
  readonly who: 'A' | 'B';
  readonly input: Readonly<Record<string, unknown>>;
}

function recording(setup: OwnerSetup): { readonly setup: OwnerSetup; readonly requests: ListRequest[] } {
  const requests: ListRequest[] = [];
  const send: Sender = (who, call) => {
    if (call.method === 'GET' && call.path === '/probes') requests.push({ who, input: { ...call.input } });
    return setup.send(who, call);
  };
  return { setup: { ...setup, send }, requests };
}

const suiteOn = (list: Routes, preparation: readonly string[] = []): Promise<string[]> =>
  withProbe(preparation, (ep) => ownerApiProblems(ep.setup(list)));

// For the faults that need a policy that lets every row through: only create and list. With read, update and delete the
// open policy alone is already red, and the test would not show that the table check sees the fault.
const listOnly = (list: Routes): Promise<string[]> =>
  withProbe(ALL_VISIBLE, (ep) => {
    const classification: Record<string, RouteClass> = Object.fromEntries(
      Object.entries(probeRouteClassification).filter(([label]) => label === 'POST /probes' || label === LIST),
    );
    return ownerApiProblems({ ...ep.setup(list), classification });
  });

const TOTAL = /: total\.count is \d+, but the walk found \d+ row\(s\)$/;

// ---------------------------------------------------------------------------------------------------------------------
// AC-13: page on the route.
// ---------------------------------------------------------------------------------------------------------------------
const answerSchema = z.object({ items: z.array(z.unknown()), page: z.number() });

async function getAsA(ep: OwnerProbe, query: string): Promise<{ status: number; json: unknown }> {
  const response = await ep.appFor('A', TABLE_ROUTES).fetch(
    new Request(`${APP_ORIGIN}/api/probes?${query}`, {
      headers: { 'sec-fetch-site': 'same-origin', origin: APP_ORIGIN },
    }),
  );
  const json: unknown = await response.json();
  return { status: response.status, json };
}

async function twoRows(ep: OwnerProbe): Promise<void> {
  for (const label of ['row-one', 'row-two']) {
    const made = await ep
      .setup(TABLE_ROUTES)
      .send('A', { method: 'POST', path: '/probes', params: {}, input: { label } });
    expect(made.status, made.text).toBe(200);
  }
}

describe('table-pages/AC-13: page on the table route', { timeout: LONG }, () => {
  test('table-pages/AC-13: every page that is no whole number from 1 to 10000 is 400 VALIDATION', async () => {
    await withProbe([], async (ep) => {
      await twoRows(ep);
      const good = await getAsA(ep, 'limit=1&page=10000');
      expect(good.status, JSON.stringify(good.json)).toBe(200);
      expect(answerSchema.parse(good.json).page).toBe(2);

      for (const page of ['0', '-1', '1.5', '10001', '1e309', '', 'abc']) {
        const answer = await getAsA(ep, `limit=1&page=${page}`);
        expect.soft(answer.status, `page '${page}'`).toBe(400);
        expect.soft(answer.json, `page '${page}'`).toMatchObject({ code: 'VALIDATION' });
      }
    });
  });

  test('table-pages/AC-13: of a repeated page the first one counts and is checked', async () => {
    await withProbe([], async (ep) => {
      await twoRows(ep);
      const first = await getAsA(ep, 'limit=1&page=2&page=abc');
      const second = await getAsA(ep, 'limit=1&page=abc&page=2');

      expect(first.status, JSON.stringify(first.json)).toBe(200);
      expect(answerSchema.parse(first.json).page).toBe(2);
      expect(second.status).toBe(400);
      expect(second.json).toMatchObject({ code: 'VALIDATION' });
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-14: the correct table route.
// ---------------------------------------------------------------------------------------------------------------------
describe('table-pages/AC-14: the suite on the correct table route', { timeout: LONG }, () => {
  test('table-pages/AC-14: no problem, and it asks limit 1, a second page, every sort order, every filter value, q and page 10000, at most 30 list requests per person', async () => {
    const { problems, requests } = await withProbe([], async (ep) => {
      const recorded = recording(ep.setup(TABLE_ROUTES));
      return { problems: await ownerApiProblems(recorded.setup), requests: recorded.requests };
    });
    const inputs = requests.map(({ input }) => input);
    const sent = (field: string): unknown[] => [...new Set(inputs.map((input) => input[field]))];

    expect(problems).toStrictEqual([]);
    expect(sent('limit')).toStrictEqual([1]);
    expect(sent('page')).toEqual(expect.arrayContaining([1, 2, 10_000]));
    expect(sent('sort')).toEqual(expect.arrayContaining(['label', 'newest']));
    expect(sent('series')).toEqual(expect.arrayContaining(['a', 'b']));
    expect(sent('q')).toEqual(expect.arrayContaining(['securitytest-a', '%', '_']));
    const asked = (who: 'A' | 'B', field: string): unknown[] =>
      requests.flatMap((request) => (request.who === who ? [request.input[field]] : []));
    for (const who of ['A', 'B'] as const) {
      expect(asked(who, 'sort'), who).toEqual(expect.arrayContaining(['label', 'newest']));
    }
    expect(asked('A', 'q')).toEqual(expect.arrayContaining(['%', '_']));
    for (const who of ['A', 'B'] as const) {
      const count = requests.filter((request) => request.who === who).length;
      expect(count, who).toBeGreaterThan(0);
      expect(count, who).toBeLessThanOrEqual(30);
    }
  });

  test('table-pages/AC-14: the spoof check on the table route gives no problem either', async () => {
    const problems = await withProbe([], (ep) => spoofApiProblems(ep.setup(TABLE_ROUTES)));

    expect(problems).toStrictEqual([]);
  });

  test('table-pages/AC-14: with an owner condition of its own, under a policy that lets every row through, no problem (the base of the faults under that policy)', async () => {
    expect(await listOnly(TABLE_ROUTES_OWN)).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The planted faults.
// ---------------------------------------------------------------------------------------------------------------------
describe('table-pages: the suite on a table with a planted fault', { timeout: LONG }, () => {
  test('table-pages/AC-15: a count of its own that also counts a row of someone else: the total is reported', async () => {
    const problems = await listOnly(TABLE_FAULT_COUNT_ALL);

    expect(problems).toContain(
      `${NAME}: the list of B with sort='label': total.count is 4, but the walk found 2 row(s)`,
    );
    expect(problems.filter((problem) => !TOTAL.test(problem))).toStrictEqual([]);
  });

  test('table-pages/AC-23: rows of someone else dropped from items after tablePage: the total is reported', async () => {
    const problems = await listOnly(TABLE_FAULT_DROP_AFTER);

    expect(problems.filter((problem) => problem.includes("B with sort='label': total.count is 4"))).toHaveLength(1);
  });

  test('table-pages/AC-16: a count that skips the search is reported', async () => {
    const problems = await suiteOn(TABLE_FAULT_COUNT_NO_SEARCH);

    expect(problems).toContain(`${NAME}: the list of A with q='%': total.count is 2, but the walk found 1 row(s)`);
    expect(problems.filter((problem) => !TOTAL.test(problem) || !problem.includes("q='"))).toStrictEqual([]);
  });

  test('table-pages/AC-17: a count that skips the filter is reported, with the name of the filter', async () => {
    const problems = await suiteOn(TABLE_FAULT_COUNT_NO_FILTER);

    expect(problems).toStrictEqual([
      `${NAME}: the list of B with series='a': total.count is 2, but the walk found 1 row(s)`,
      `${NAME}: the list of B with series='b': total.count is 2, but the walk found 1 row(s)`,
    ]);
  });

  test('table-pages/AC-24: a filter of which no value leaves out a row is reported as not proven', async () => {
    const problems = await suiteOn(TABLE_FAULT_FILTER_IGNORED);

    expect(problems).toStrictEqual([
      `${NAME}: no value of filter 'series' leaves out a row, so the filter is not proven; let sample.create and sample.createSecond differ in it (test/security/app/resources.ts)`,
    ]);
  });

  test('table-pages/AC-24: a filter of which no value finds a row is reported as not proven', async () => {
    const problems = await suiteOn(TABLE_FAULT_FILTER_EMPTY);

    expect(problems).toStrictEqual([
      `${NAME}: no value of filter 'series' finds a row, so the filter is not proven; let sample.create or sample.createSecond match a value (test/security/app/resources.ts)`,
    ]);
  });

  test('table-pages: a page after the last one with other rows than the last page is reported', async () => {
    const problems = await suiteOn(TABLE_FAULT_OTHER_AFTER_LAST);

    expect(problems).toContain(
      `${NAME}: the list of B with sort='label': page 3 does not give the last page 2 of the walk`,
    );
  });

  test('table-pages/AC-18: a row of someone else on a later page only is reported', async () => {
    const problems = await listOnly(TABLE_FAULT_LATER_PAGE);

    expect(problems).toContain(`${NAME}: the list of B without a search term holds a row of A`);
    expect(problems.filter((problem) => problem.includes('total.count'))).toStrictEqual([]);
  });

  test('table-pages/AC-25: always the rows of page 1, with the page asked for, is reported as a repeated row', async () => {
    const problems = await suiteOn(TABLE_FAULT_FIRST_PAGE);

    expect(problems).toContain(`${NAME}: the list of B with sort='label': gives a row twice`);
  });

  test('table-pages/AC-19: a page after the last one with no items is reported', async () => {
    const problems = await suiteOn(TABLE_FAULT_EMPTY_AFTER_LAST);

    // Every walk that finds a row asks one page further: per list the rows it holds, plus one.
    const walks: readonly (readonly [string, number])[] = [
      ["A with q='%'", 1],
      ["A with q='_'", 1],
      ['A without parameters', 2],
      ["A with q='securitytest-a'", 1],
      ['B without parameters', 2],
      ["B with q='securitytest-a'", 1],
      ["A with sort='label'", 2],
      ["B with sort='label'", 2],
      ["A with sort='newest'", 2],
      ["B with sort='newest'", 2],
      ["B with series='a'", 1],
      ["B with series='b'", 1],
    ];
    expect(problems).toStrictEqual([
      `${NAME}: page 10000 of the list of B does not give the same answer as its last page 2`,
      ...walks.map(
        ([list, rows]) =>
          `${NAME}: the list of ${list}: page ${String(rows + 1)} does not give the last page ${String(rows)} of the walk`,
      ),
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-20 and AC-21: what the contract alone decides, before any request.
// ---------------------------------------------------------------------------------------------------------------------
const row = z.object({ id: z.string(), label: z.string() }).strict();
const limit = z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE);
const sort = z.enum(['label', 'newest']).default('label');
const q = z.string().optional();
const tableOutput = tablePageSchema(row);
const tableInput = { q, sort, page: tablePageParam, limit };
const items = z.array(row);
const handmadeTotal = z.object({ count: z.number(), more: z.boolean() }).strict();

const listRoute = (input: z.core.$ZodShape, output: z.ZodType): ContractRoute => ({
  contract: defineContract({
    method: 'GET',
    path: '/probes',
    input: z.object(input).strict(),
    output,
    permission: 'app.use',
  }),
});

// No send may happen: the setup needs no database.
async function contractOutcome(route: ContractRoute): Promise<{ problems: string[]; sent: number }> {
  let sent = 0;
  const problems = await ownerApiProblems({
    send: () => {
      sent += 1;
      return Promise.reject(new Error('the suite sent a request'));
    },
    classification: probeRouteClassification,
    resources,
    routes: [route],
    users: { A: 'a', B: 'b' },
  });
  return { problems, sent };
}

const NOT_PAGE = 'is not the page of defineTableSearch';
const NOT_TOTAL = 'is not the total of tablePageSchema';
const NO_TOTAL = 'is missing beside the page: a table answers with a total';
const NO_FILTER = 'is no optional choice filter, so the suite cannot test it';
const NO_SORT = 'is no choice of sort orders with a default';
const NO_ONE = 'does not take 1';

const refusedForms: [form: string, field: string, reason: string, route: ContractRoute][] = [
  [
    'a page that is not of the kit',
    'page',
    NOT_PAGE,
    listRoute({ ...tableInput, page: z.coerce.number().default(1) }, tableOutput),
  ],
  [
    'a total that is not of the kit',
    'total',
    NOT_TOTAL,
    listRoute(tableInput, z.object({ items: z.array(row), page: z.number(), total: handmadeTotal })),
  ],
  [
    'a cursor list with a total of its own',
    'total',
    NOT_TOTAL,
    listRoute(
      { cursor: q, limit },
      z.object({ items: z.array(row), nextCursor: z.string().nullable(), total: z.number() }),
    ),
  ],
  [
    'the page of the kit without a total',
    'total',
    NO_TOTAL,
    listRoute(tableInput, z.object({ items: z.array(row), page: z.number() })),
  ],
  [
    'the total of the kit without a page',
    'page',
    'is missing beside the total: a table is asked by page',
    listRoute({ q, sort, limit }, tableOutput),
  ],
  ['cursor beside page', 'cursor', 'does not go with page', listRoute({ ...tableInput, cursor: q }, tableOutput)],
  ['a text field as filter', 'owner', NO_FILTER, listRoute({ ...tableInput, owner: q }, tableOutput)],
  [
    'a choice filter that is mandatory',
    'status',
    NO_FILTER,
    listRoute({ ...tableInput, status: z.enum(['on']) }, tableOutput),
  ],
  [
    'the page and total of the kit without limit',
    'limit',
    NO_ONE,
    listRoute({ q, sort, page: tablePageParam }, tableOutput),
  ],
  [
    'a limit that refuses 1',
    'limit',
    NO_ONE,
    listRoute({ ...tableInput, limit: z.coerce.number().int().min(5).default(5) }, tableOutput),
  ],
  ['a table without sort', 'sort', NO_SORT, listRoute({ q, page: tablePageParam, limit }, tableOutput)],
  [
    'a sort without a default',
    'sort',
    NO_SORT,
    listRoute({ ...tableInput, sort: z.enum(['label', 'newest']) }, tableOutput),
  ],
];

describe('table-pages/AC-20: a list contract that is neither a cursor list nor a table', () => {
  test.each(
    refusedForms.map(([form, field, reason, route]): [string, string, ContractRoute] => [
      form,
      `${NAME}: the list contract '${LIST}', field '${field}': ${reason} (spec table-pages)`,
      route,
    ]),
  )(
    'table-pages/AC-20: %s gives one problem with the route, the field and the reason, before any request',
    async (_form, expected, route) => {
      const { problems, sent } = await contractOutcome(route);

      expect(problems).toStrictEqual([expected]);
      expect(sent).toBe(0);
    },
  );

  test('table-pages/AC-20: with neither limit nor page the problem keeps the text of suitecontract/AC-5', async () => {
    const { problems, sent } = await contractOutcome(listRoute({ q }, pageSchema(row)));

    expect(problems).toStrictEqual([
      `${NAME}: the list contract '${LIST}' has no limit; give defineListSearch a pageSize (spec suite-volgt-contract)`,
    ]);
    expect(sent).toBe(0);
  });
});

const EXTRA = (field: string): string =>
  `${NAME}: the list '${LIST}' has a cursor and also the field '${field}' in its answer; only items and nextCursor, a total needs a table (spec table-pages)`;

describe('table-pages/AC-21: a cursor list with a field beside items and nextCursor', { timeout: LONG }, () => {
  test('table-pages/AC-21: a field in the output of the contract is reported, before any request', async () => {
    const output = z.object({ items: z.array(row), nextCursor: z.string().nullable(), count: z.number() });
    const { problems, sent } = await contractOutcome(listRoute({ cursor: q, limit }, output));

    expect(problems).toStrictEqual([EXTRA('count')]);
    expect(sent).toBe(0);
  });

  test('table-pages/AC-21: a field that only shows in the answer is reported', async () => {
    const leaking = defineRoute(
      defineContract({
        method: 'GET',
        path: '/probes',
        input: z.object({ cursor: q, limit }).strict(),
        output: z.looseObject({ items: z.array(row), nextCursor: z.string().nullable() }),
        permission: 'app.use',
      }),
      () => ({ items: [], nextCursor: null, count: 2 }),
    );
    const [create, , read, update, remove] = OWNER_ROUTES;
    const problems = await suiteOn([create, leaking, read, update, remove]);

    expect(problems).toContain(EXTRA('count'));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-22: the whole registry.
// ---------------------------------------------------------------------------------------------------------------------
const kitTable = defineTableSearch({ sorts: ['name'], filters: {}, pageSize: 25 });

const route = (path: `/${string}`, input: z.core.$ZodShape, output: z.ZodType): ContractRoute => ({
  contract: defineContract({ method: 'GET', path, input: z.object(input).strict(), output, permission: 'app.use' }),
});
const table = (path: `/${string}`): ContractRoute => ({
  contract: defineContract({
    method: 'GET',
    path,
    input: kitTable.api,
    output: tablePageSchema(row),
    permission: 'app.use',
  }),
});
const change = (method: 'POST' | 'PATCH' | 'DELETE', input: z.core.$ZodShape, output: z.ZodType): ContractRoute => ({
  contract: defineContract({ method, path: '/bad', input: z.object(input).strict(), output, permission: 'app.use' }),
});
const owner = (action: 'list' | 'read'): RouteClass => ({ scope: 'owner', resource: 'r', action });
const admin: RouteClass = { scope: 'admin' };

const onlyProblem = (candidate: ContractRoute, routeClass: RouteClass): string[] => {
  const label = `${candidate.contract.method} ${candidate.contract.path}`;
  return tableContractProblems([candidate], { [label]: routeClass });
};

describe('table-pages/AC-22: tableContractProblems on a registry', () => {
  test('table-pages/AC-22: a table of the kit as an own list and one for an admin give no problem', () => {
    const problems = tableContractProblems([table('/orders'), table('/all-orders')], {
      'GET /orders': owner('list'),
      'GET /all-orders': admin,
    });

    expect(problems).toStrictEqual([]);
  });

  test.each([
    ['a detail route with its own total in cents', route('/invoices/one', {}, z.object({ total: z.number() }))],
    [
      'a detail route with items beside that total',
      route('/orders/one', {}, z.object({ items: z.array(row), total: z.number() })),
    ],
    [
      'a route with a page of its own and no total',
      route('/books', { page: z.coerce.number() }, z.object({ items: z.array(row), page: z.number() })),
    ],
    [
      'a route with a paging field and a total but no items',
      route('/sums', { limit }, z.object({ total: z.number() })),
    ],
    ['a change with a field named limit that answers nothing', change('PATCH', { limit }, z.null())],
    ['a removal with a page field of its own', change('DELETE', { page: q }, z.null())],
    [
      'a change with a page field of its own that answers a row or nothing',
      change('PATCH', { page: q }, row.nullable()),
    ],
    ['a read with a limit that answers a bare array', route('/top', { limit }, z.array(row))],
    ['a read with a limit that answers nothing', route('/touch', { limit }, z.null())],
    ['a read with a limit that answers a plain object', route('/plain', { limit }, z.object({ items: z.array(row) }))],
    [
      'a read with a limit that answers a strict object',
      route('/strict', { limit }, z.object({ items: z.array(row) }).strict()),
    ],
  ])('table-pages/AC-22: %s is left alone', (_name, candidate) => {
    expect(onlyProblem(candidate, owner('read'))).toStrictEqual([]);
  });

  test.each<[string, ContractRoute, RouteClass]>([
    [
      'a paged list with a total made by hand',
      route('/bad', { limit }, z.object({ items: z.array(row), total: handmadeTotal })),
      admin,
    ],
    [
      'a list with a page of its own and a total made by hand',
      route('/bad', { page: z.coerce.number() }, z.object({ items: z.array(row), total: handmadeTotal })),
      admin,
    ],
    [
      'a cursor list with a total made by hand',
      route('/bad', { cursor: q }, z.object({ items: z.array(row), total: handmadeTotal })),
      admin,
    ],
    [
      'a paged route whose answer is a union',
      route('/bad', { limit }, z.union([z.object({ items: z.array(row), total: handmadeTotal }), z.null()])),
      admin,
    ],
    ['a paged route whose answer is a loose object', route('/bad', { limit }, z.looseObject({ items })), admin],
    [
      'a paged route whose answer lets other fields through by a catchall',
      route('/bad', { limit }, z.object({ items }).catchall(z.number())),
      admin,
    ],
    ['a paged route whose answer is nullable', route('/bad', { cursor: q }, tablePageSchema(row).nullable()), admin],
    ['a paged route whose answer is read only', route('/bad', { limit }, tableOutput.readonly()), admin],
    [
      'a paged route whose answer is transformed',
      route(
        '/bad',
        { limit },
        z.object({ total: z.number() }).transform((value) => value),
      ),
      admin,
    ],
    [
      'a change that answers a paged list with a total made by hand',
      change('POST', { limit }, z.object({ items: z.array(row), total: handmadeTotal })),
      admin,
    ],
    ['the page of the kit without the total', route('/bad', { page: tablePageParam }, z.object({})), admin],
    ['the total of the kit without the page', route('/bad', {}, z.object({ total: tableTotal })), admin],
    ['a table of the kit classified as own-account', table('/bad'), { scope: 'own-account' }],
    ['a table of the kit classified as another action', table('/bad'), owner('read')],
  ])('table-pages/AC-22: %s gives one problem with the label of the route', (_name, candidate, routeClass) => {
    const problems = onlyProblem(candidate, routeClass);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`route '${candidate.contract.method} /bad': `);
  });

  test('table-pages/AC-22: the real registry gives none', () => {
    expect(routes.length).toBeGreaterThan(0);
    expect(tableContractProblems(routes, routeClassification)).toStrictEqual([]);
  });
});
