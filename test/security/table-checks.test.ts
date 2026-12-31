import { beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { tablePageParam, tablePageSchema } from '../../src/core/shared/table-search.ts';
import type { Sender } from './checks.ts';
import type { Answer } from './fixtures.ts';
import { tableProblems, walkTable, type TableCheck, type TableWalk } from './table-checks.ts';

// Spec table-pages: what the walk and the table check of the suite report, against made-up answers. No database.
const answerOf = (json: unknown): Answer => ({ status: 200, json, text: JSON.stringify(json), requestId: null });

interface Given {
  readonly ids?: readonly string[];
  readonly page?: number;
  readonly count?: number;
  readonly more?: boolean;
}

// An honest table of these rows, one per page; `change` makes it dishonest per asked page.
const fakeAsk =
  (rows: readonly string[], change: (asked: number) => Given = () => ({})) =>
  (asked: number): Promise<Answer> => {
    const honest = Math.min(asked, Math.max(rows.length, 1));
    const given = change(asked);
    const ids = given.ids ?? rows.slice(honest - 1, honest);
    return Promise.resolve(
      answerOf({
        items: ids.map((id) => ({ id })),
        page: given.page ?? honest,
        pageSize: 1,
        total: { count: given.count ?? rows.length, more: given.more ?? false },
      }),
    );
  };

const walkOf = async (ask: (asked: number) => Promise<Answer>): Promise<string[]> =>
  (await walkTable(ask, 'walk')).problems;

const NOT_LAST = 'walk: page 3 does not give the last page 2 of the walk';

describe('table-pages: the walk of the suite', () => {
  test('table-pages: an honest table gives no problem, also an empty one', async () => {
    expect(await walkOf(fakeAsk(['a', 'b']))).toStrictEqual([]);
    expect(await walkOf(fakeAsk([]))).toStrictEqual([]);
  });

  test.each<[string, (asked: number) => Given, string]>([
    [
      'a total that changes between pages',
      (asked) => (asked === 2 ? { count: 3 } : {}),
      'walk: the total is not the same on every page',
    ],
    ['a total that says there are more', () => ({ more: true }), 'walk: total.more is true'],
    [
      'two rows on a page of one',
      (asked) => (asked === 1 ? { ids: ['a', 'b'] } : { ids: ['a', 'b'], page: 1 }),
      'walk: a page holds more rows than limit 1',
    ],
    ['other rows than those of the last page after it', (asked) => (asked === 3 ? { ids: ['a'] } : {}), NOT_LAST],
    ['no rows after the last page', (asked) => (asked === 3 ? { ids: [] } : {}), NOT_LAST],
    ['no rows with the page asked for after the last', (asked) => (asked === 3 ? { ids: [], page: 3 } : {}), NOT_LAST],
    ['another page number than the last after it', (asked) => (asked === 3 ? { page: 1 } : {}), NOT_LAST],
  ])('table-pages: %s is reported', async (_name, change, expected) => {
    expect(await walkOf(fakeAsk(['a', 'b'], change))).toStrictEqual([expected]);
  });

  test('table-pages: another page than 1 on the first request is reported', async () => {
    expect(await walkOf(fakeAsk([], () => ({ page: 2 })))).toStrictEqual(['walk: page 1 gives page 2']);
  });

  test('table-pages: a table that does not end is reported, with what the walk already found', async () => {
    const endless = fakeAsk([], (asked) => ({ ids: asked === 1 ? ['a', 'b'] : [`row-${String(asked)}`], page: asked }));

    expect(await walkOf(endless)).toStrictEqual([
      'walk: a page holds more rows than limit 1',
      'walk: does not end after 25 pages',
    ]);
  });
});

type Rows = (who: 'A' | 'B', extra: Readonly<Record<string, unknown>>) => readonly string[];

const OWN = { A: ['a1', 'a2'], B: ['b1', 'b2'] };
// The filter 'kind' finds the first own row with 'x' and the second with 'y'.
const honestRows: Rows = (who, extra) => {
  if (extra.kind === 'x') return OWN[who].slice(0, 1);
  return extra.kind === 'y' ? OWN[who].slice(1) : OWN[who];
};

function problemsOf(rows: Rows): Promise<string[]> {
  const walk = (who: 'A' | 'B', extra: Readonly<Record<string, unknown>>): Promise<TableWalk> =>
    walkTable(fakeAsk(rows(who, extra)), 'walk');
  const check: TableCheck = {
    name: 't',
    sorts: ['up', 'down'],
    filters: [['kind', ['x', 'y']]],
    ids: OWN,
    walk,
    ask: (who, input) => fakeAsk(rows(who, input))(Number(input.page)),
  };
  return tableProblems(check);
}

describe('table-pages: the table check of the suite', () => {
  test('table-pages: an honest table gives no problem', async () => {
    expect(await problemsOf(honestRows)).toStrictEqual([]);
  });

  test.each([
    ['A', 'up'],
    ['A', 'down'],
    ['B', 'up'],
    ['B', 'down'],
  ])('table-pages: a row of %s missing in the sort order %s only is reported', async (user, order) => {
    const rows: Rows = (who, extra) =>
      who === user && extra.sort === order ? honestRows(who, extra).slice(1) : honestRows(who, extra);

    expect(await problemsOf(rows)).toStrictEqual([
      `t: the list of ${user} with sort='${order}' does not hold exactly the 2 rows ${user} made`,
    ]);
  });

  test("table-pages: a filter value that shows a row that is not B's is reported", async () => {
    const rows: Rows = (who, extra) => (extra.kind === 'y' ? ['a2'] : honestRows(who, extra));

    expect(await problemsOf(rows)).toStrictEqual(["t: the list of B with kind='y' holds a row that is not B's"]);
  });

  test('table-pages: a filter of which no value finds a row is not proven', async () => {
    const rows: Rows = (who, extra) => (extra.kind === undefined ? honestRows(who, extra) : []);

    expect(await problemsOf(rows)).toStrictEqual([
      "t: no value of filter 'kind' finds a row, so the filter is not proven; let sample.create or sample.createSecond match a value (test/security/app/resources.ts)",
    ]);
  });
});

describe('table-pages: the spoof check keeps what its walks found', () => {
  let checks: typeof import('./checks.ts');
  let resources: typeof import('./resources.ts');
  beforeAll(async () => {
    vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
    checks = await import('./checks.ts');
    resources = await import('./resources.ts');
    vi.unstubAllEnvs();
  });

  test('table-pages: a spoof check that stops halfway still reports the total', async () => {
    const contract = {
      method: 'GET' as const,
      path: '/probes',
      input: z.object({ page: tablePageParam, limit: z.coerce.number(), sort: z.enum(['up']).default('up') }).strict(),
      output: tablePageSchema(z.object({ id: z.string() }).strict()),
    };
    let made = 0;
    const list = fakeAsk(['a'], () => ({ count: 2 }));
    const send: Sender = (_who, call) => {
      if (call.method === 'GET') return list(Number(call.input.page));
      if (Object.hasOwn(call.input, 'owner_id')) return Promise.reject(new Error('stopped'));
      made += 1;
      return Promise.resolve(answerOf({ id: `row-${String(made)}` }));
    };
    const problems = await checks.spoofApiProblems({
      send,
      classification: Object.fromEntries(
        Object.entries(resources.probeRouteClassification).filter(([label]) =>
          ['POST /probes', 'GET /probes'].includes(label),
        ),
      ),
      resources: resources.resources,
      routes: [{ contract }],
      users: { A: 'a', B: 'b' },
    });

    expect(problems).toStrictEqual([
      'security_probes: check aborted: stopped',
      'security_probes: the list of A without parameters: total.count is 2, but the walk found 1 row(s)',
    ]);
  });
});
