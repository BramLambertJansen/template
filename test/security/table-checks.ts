import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Contract } from '../../src/core/shared/contract.ts';
import { tablePageParam, tableTotal } from '../../src/core/shared/table-search.ts';
import type { Answer } from './fixtures.ts';
import type { RouteClass } from './resources.ts';

// The table part of the ownership suite (spec table-pages, design 4): which kind of list a contract is, the walk over the
// pages by number, the table check and the check on the whole registry. Every function returns problems as text.

type ListContract = Pick<Contract, 'method' | 'path' | 'input' | 'output'>;

export const MAX_PAGES = 25;
const LAST_PAGE_ASKED = 10_000;

function shapeOf(schema: object): ReadonlyMap<string, unknown> {
  const shape: unknown = 'shape' in schema ? schema.shape : undefined;
  return new Map(typeof shape === 'object' && shape !== null ? Object.entries(shape) : []);
}

export interface TableShape {
  readonly sorts: readonly string[];
  readonly filters: readonly (readonly [string, readonly string[]])[];
}

export type ListKind =
  // `extra`: a field of the answer beside items and nextCursor, in which a total could hide.
  | { readonly kind: 'cursor'; readonly extra: string | undefined }
  | ({ readonly kind: 'table' } & TableShape)
  | { readonly kind: 'refused'; readonly field: string; readonly reason: string };

const refused = (field: string, reason: string): ListKind => ({ kind: 'refused', field, reason });

// Of the kit is the one schema object of the kit, not a schema with its shape.
function halfProblem(page: unknown, total: unknown): ListKind | undefined {
  if (page !== undefined && page !== tablePageParam) return refused('page', 'is not the page of defineTableSearch');
  if (total !== undefined && total !== tableTotal) return refused('total', 'is not the total of tablePageSchema');
  if (page === undefined) return refused('page', 'is missing beside the total: a table is asked by page');
  if (total === undefined) return refused('total', 'is missing beside the page: a table answers with a total');
  return undefined;
}

const choicesOf = (field: unknown): readonly string[] | undefined =>
  field instanceof z.ZodEnum ? field.options.map(String) : undefined;

const TABLE_FIELDS: readonly string[] = ['q', 'sort', 'page', 'limit'];

function tableShape(input: ReadonlyMap<string, unknown>): ListKind {
  if (input.has('cursor')) return refused('cursor', 'does not go with page');
  const filters: [string, readonly string[]][] = [];
  for (const [name, field] of input) {
    if (TABLE_FIELDS.includes(name)) continue;
    const values = field instanceof z.ZodOptional ? choicesOf(field.unwrap()) : undefined;
    if (values === undefined) return refused(name, 'is no optional choice filter, so the suite cannot test it');
    filters.push([name, values]);
  }
  const limit = input.get('limit');
  if (!(limit instanceof z.ZodType) || !limit.safeParse(1).success) return refused('limit', 'does not take 1');
  const sort = input.get('sort');
  const sorts = sort instanceof z.ZodDefault ? choicesOf(sort.unwrap()) : undefined;
  if (sorts === undefined) return refused('sort', 'is no choice of sort orders with a default');
  return { kind: 'table', sorts, filters };
}

// The contract decides, before the first request.
export function listKind(contract: ListContract): ListKind {
  const input = shapeOf(contract.input);
  const output = shapeOf(contract.output);
  const page = input.get('page');
  const total = output.get('total');
  if (page === undefined && total === undefined) {
    return { kind: 'cursor', extra: [...output.keys()].find((name) => name !== 'items' && name !== 'nextCursor') };
  }
  return halfProblem(page, total) ?? tableShape(input);
}

// ---------------------------------------------------------------------------------------------------------------------
// The walk: page 1, 2, … until the answer gives another page than asked, or no items.
// ---------------------------------------------------------------------------------------------------------------------
const tableAnswer = z
  .object({
    items: z.array(z.unknown()),
    page: z.number(),
    pageSize: z.number(),
    total: z.object({ count: z.number(), more: z.boolean() }).strict(),
  })
  .strict();
type TableAnswer = z.infer<typeof tableAnswer>;

const itemId = z.object({ id: z.string() });
const idsOf = (items: readonly unknown[]): string[] => items.map((item) => itemId.parse(item).id);

export interface TableWalk {
  // The rows per page of the walk, and the whole answers of those pages.
  readonly pages: unknown[][];
  readonly answers: unknown[];
  readonly problems: string[];
}

interface Walked {
  readonly pages: unknown[][];
  readonly answers: unknown[];
  readonly totals: TableAnswer['total'][];
  readonly ids: Set<string>;
  readonly problems: string[];
}

async function askPage(ask: () => Promise<Answer>, description: string): Promise<{ json: unknown; data: TableAnswer }> {
  const answer = await ask();
  const parsed = tableAnswer.safeParse(answer.json);
  if (answer.status !== 200 || !parsed.success) {
    throw new Error(`${description} gave ${String(answer.status)} ${answer.text.slice(0, 160)}`);
  }
  return { json: answer.json, data: parsed.data };
}

function totalProblems(walked: Walked, description: string): string[] {
  const [first] = walked.totals;
  if (first === undefined) return [];
  const rows = walked.pages.flat().length;
  const problems: string[] = [];
  if (walked.totals.some((total) => !isDeepStrictEqual(total, first))) {
    problems.push(`${description}: the total is not the same on every page`);
  }
  if (walked.totals.some((total) => total.more)) problems.push(`${description}: total.more is true`);
  if (first.count !== rows) {
    problems.push(`${description}: total.count is ${String(first.count)}, but the walk found ${String(rows)} row(s)`);
  }
  return problems;
}

// The answer that ends the walk, with another page than asked or with no items: it must be the last page walked, as a
// page after it gives that. Only page 1 of an empty table ends it with page 1.
function endProblems(walked: Walked, asked: number, data: TableAnswer): string[] {
  if (asked === 1) return data.page === 1 ? [] : [`page 1 gives page ${String(data.page)}`];
  const last = walked.pages.length;
  if (data.page === last && isDeepStrictEqual(data.items, walked.pages.at(-1))) return [];
  return [`page ${String(asked)} does not give the last page ${String(last)} of the walk`];
}

export async function walkTable(ask: (page: number) => Promise<Answer>, description: string): Promise<TableWalk> {
  const walked: Walked = { pages: [], answers: [], totals: [], ids: new Set(), problems: [] };
  for (let asked = 1; asked <= MAX_PAGES; asked += 1) {
    const { json, data } = await askPage(() => ask(asked), `${description}, page ${String(asked)}`);
    walked.totals.push(data.total);
    if (data.page !== asked || data.items.length === 0) {
      const end = endProblems(walked, asked, data).map((problem) => `${description}: ${problem}`);
      return { ...walked, problems: [...walked.problems, ...end, ...totalProblems(walked, description)] };
    }
    if (data.items.length > 1) walked.problems.push(`${description}: a page holds more rows than limit 1`);
    for (const id of idsOf(data.items)) {
      // A repeated row ends the walk: a route that always gives the same page would never end.
      if (walked.ids.has(id)) {
        return { ...walked, problems: [...walked.problems, `${description}: gives a row twice`] };
      }
      walked.ids.add(id);
    }
    walked.pages.push(data.items);
    walked.answers.push(json);
  }
  return { ...walked, problems: [...walked.problems, `${description}: does not end after ${String(MAX_PAGES)} pages`] };
}

// ---------------------------------------------------------------------------------------------------------------------
// The table check: every sort order, every filter value and the highest page. The search walks are those of every list.
// ---------------------------------------------------------------------------------------------------------------------
type Who = 'A' | 'B';

export interface TableCheck extends TableShape {
  readonly name: string;
  readonly ids: Readonly<Record<Who, readonly string[]>>;
  // Walks the list as this user; the problems of the walk itself are kept by the caller.
  readonly walk: (who: Who, extra: Readonly<Record<string, unknown>>) => Promise<TableWalk>;
  readonly ask: (who: Who, input: Readonly<Record<string, unknown>>) => Promise<Answer>;
}

async function sortProblems(check: TableCheck): Promise<string[]> {
  const problems: string[] = [];
  for (const sort of check.sorts) {
    for (const who of ['A', 'B'] as const) {
      const ids = idsOf((await check.walk(who, { sort })).pages.flat());
      if (isDeepStrictEqual(ids.toSorted(), check.ids[who].toSorted())) continue;
      problems.push(
        `${check.name}: the list of ${who} with sort='${sort}' does not hold exactly the ${String(check.ids[who].length)} rows ${who} made`,
      );
    }
  }
  return problems;
}

async function filterProblems(check: TableCheck): Promise<string[]> {
  const problems: string[] = [];
  for (const [filter, values] of check.filters) {
    let leftOut = false;
    let finds = false;
    for (const value of values) {
      const ids = idsOf((await check.walk('B', { [filter]: value })).pages.flat());
      if (ids.some((id) => !check.ids.B.includes(id))) {
        problems.push(`${check.name}: the list of B with ${filter}='${value}' holds a row that is not B's`);
      }
      if (ids.length < check.ids.B.length) leftOut = true;
      if (ids.length > 0) finds = true;
    }
    if (!finds) {
      problems.push(
        `${check.name}: no value of filter '${filter}' finds a row, so the filter is not proven; let sample.create or sample.createSecond match a value (test/security/app/resources.ts)`,
      );
    }
    if (!leftOut) {
      problems.push(
        `${check.name}: no value of filter '${filter}' leaves out a row, so the filter is not proven; let sample.create and sample.createSecond differ in it (test/security/app/resources.ts)`,
      );
    }
  }
  return problems;
}

// A page that does not exist gives the last one that does.
async function highestPageProblems(check: TableCheck): Promise<string[]> {
  const [sort] = check.sorts;
  const { answers } = await check.walk('B', { sort });
  const last = answers.at(-1);
  if (last === undefined) return [];
  const highest = await check.ask('B', { sort, limit: 1, page: LAST_PAGE_ASKED });
  if (highest.status === 200 && isDeepStrictEqual(highest.json, last)) return [];
  return [
    `${check.name}: page ${String(LAST_PAGE_ASKED)} of the list of B does not give the same answer as its last page ${String(answers.length)}`,
  ];
}

export async function tableProblems(check: TableCheck): Promise<string[]> {
  return [...(await sortProblems(check)), ...(await filterProblems(check)), ...(await highestPageProblems(check))];
}

// ---------------------------------------------------------------------------------------------------------------------
// The whole registry: no route with a total outside what the suite or a pgTAP test proves.
// ---------------------------------------------------------------------------------------------------------------------
const PAGING_FIELDS = ['page', 'cursor', 'limit'];

// Only a read can answer a page, and a bare array or null can hold no total. A union, a wrapper or a transform hides
// the fields, and with them a total; an object that is loose or has a catchall lets one through undeclared.
function hidesATotal({ method, output }: ListContract): boolean {
  if (method !== 'GET' || output instanceof z.ZodArray || output instanceof z.ZodNull) return false;
  if (!(output instanceof z.ZodObject)) return true;
  const { catchall } = output.def;
  return catchall !== undefined && !(catchall instanceof z.ZodNever);
}

function tableRouteProblem(contract: ListContract, routeClass: RouteClass | undefined): string | undefined {
  const input = shapeOf(contract.input);
  const output = shapeOf(contract.output);
  const page = input.get('page') === tablePageParam;
  const total = output.get('total') === tableTotal;
  const paged = PAGING_FIELDS.some((name) => input.has(name));
  if (paged && hidesATotal(contract)) {
    return 'a paged answer must be an object whose fields can be read and that lets no other field through, otherwise a total cannot be seen';
  }
  if (!page && !total && !(paged && output.has('items') && output.has('total'))) return undefined;
  if (!page || !total) {
    return 'a paged answer with a total needs both the page of defineTableSearch and the total of tablePageSchema';
  }
  if (routeClass?.scope === 'admin' || (routeClass?.scope === 'owner' && routeClass.action === 'list'))
    return undefined;
  return "a table is classified as 'owner' with action 'list', or as 'admin' (test/security/app/resources.ts)";
}

export function tableContractProblems(
  routes: readonly { readonly contract: ListContract }[],
  classification: Readonly<Record<string, RouteClass>>,
): string[] {
  const classes = new Map(Object.entries(classification));
  return routes.flatMap(({ contract }) => {
    const label = `${contract.method} ${contract.path}`;
    const problem = tableRouteProblem(contract, classes.get(label));
    return problem === undefined ? [] : [`route '${label}': ${problem}`];
  });
}
