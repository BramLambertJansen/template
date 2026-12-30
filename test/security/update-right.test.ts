import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';

// suitecontract/AC-9 (docs/template/specs/suite-volgt-contract.md, design 4): reading the catalogue answer about UPDATE
// privilege is a separate, exported function `updateRightFrom(table, attempt)` in test/security/checks.ts. Fail-closed:
// an error, an empty row, null or an answer that is not a boolean gives `unknown` with the problem
// `<table>: updaterecht niet vast te stellen: <reason>`, never `no-right`.
//
// Expected shape (the spec does not name the shape of the result; this test pins it, the developer follows):
//   updateRightFrom(table: string, attempt: Attempt):
//     | { outcome: 'right' } | { outcome: 'no-right' } | { outcome: 'unknown'; problem: string }
// `attempt` is the exported interface Attempt from checks.ts: { rows, count, pg, notice }, and the
// catalogue answer is a row with the boolean in the column `ok` (like the existing `has_column_privilege(...) as ok`).
//
// Unit test without a database: checks.ts reads APP_ORIGIN via fixtures.ts on load, so stub first and then import
// dynamically. The function is read via a schema, so this file compiles before it exists and then fails on an assertion.
interface Attempt {
  readonly rows: Record<string, unknown>[];
  readonly count: number;
  readonly pg: string | undefined;
  readonly notice: string | undefined;
}

const outcomeSchema = z.union([
  z.object({ outcome: z.literal('right') }).strict(),
  z.object({ outcome: z.literal('no-right') }).strict(),
  z.object({ outcome: z.literal('unknown'), problem: z.string() }).strict(),
]);
type Outcome = z.infer<typeof outcomeSchema>;
type UpdateRightFrom = (table: string, attempt: Attempt) => unknown;

const checksModule = z.object({
  updateRightFrom: z.custom<UpdateRightFrom>((value) => typeof value === 'function'),
});
let fn: UpdateRightFrom | undefined;
beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  const parsed = checksModule.safeParse(await import('./checks.ts'));
  fn = parsed.success ? parsed.data.updateRightFrom : undefined;
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const TABLE = 'public.invoices';
const PREFIX = `${TABLE}: update privilege cannot be determined: `;

// The outcome; a missing export or a different shape is a failed assertion, not an import error.
function read(attempt: Attempt): Outcome | undefined {
  expect(typeof fn, 'test/security/checks.ts exports updateRightFrom(table, attempt)').toBe('function');
  const raw = fn?.(TABLE, attempt);
  const parsed = outcomeSchema.safeParse(raw);
  expect(parsed.success, `updateRightFrom gave an unexpected shape: ${JSON.stringify(raw)}`).toBe(true);
  return parsed.data;
}

const answer = (row: Record<string, unknown>): Attempt => ({
  rows: [row],
  count: 1,
  pg: undefined,
  notice: undefined,
});

// The reason after the prefix; empty when the problem does not have the shape of the spec.
function reason(outcome: Outcome | undefined): string {
  if (outcome?.outcome !== 'unknown' || !outcome.problem.startsWith(PREFIX)) return '';
  return outcome.problem.slice(PREFIX.length);
}

describe('suitecontract/AC-9: updateRightFrom reads a valid catalogue answer', () => {
  test('suitecontract/AC-9: true gives right', () => {
    expect(read(answer({ ok: true }))).toStrictEqual({ outcome: 'right' });
  });

  test('suitecontract/AC-9: false gives no-right', () => {
    expect(read(answer({ ok: false }))).toStrictEqual({ outcome: 'no-right' });
  });
});

describe('suitecontract/AC-9: updateRightFrom is fail-closed (unknown, never no-right)', () => {
  test('suitecontract/AC-9: an error of the catalogue query gives unknown with the problem and the reason of the error', () => {
    const outcome = read({
      rows: [],
      count: 0,
      pg: '42501',
      notice: 'permission denied for function has_any_column_privilege',
    });

    expect(outcome?.outcome).toBe('unknown');
    expect(reason(outcome)).toContain('permission denied for function has_any_column_privilege');
  });

  test('suitecontract/AC-9: an error without SQLSTATE (only a message) gives unknown', () => {
    const outcome = read({ rows: [], count: 0, pg: undefined, notice: 'connection terminated' });

    expect(outcome?.outcome).toBe('unknown');
    expect(reason(outcome)).toContain('connection terminated');
  });

  test('suitecontract/AC-9: an error wins over a row with true (the row then says nothing)', () => {
    const outcome = read({ rows: [{ ok: true }], count: 1, pg: '42P01', notice: 'relation does not exist' });

    expect(outcome?.outcome).toBe('unknown');
  });

  test('suitecontract/AC-9: no row gives unknown with a non-empty reason', () => {
    const outcome = read({ rows: [], count: 0, pg: undefined, notice: undefined });

    expect(outcome?.outcome).toBe('unknown');
    expect(reason(outcome).trim()).not.toBe('');
  });

  test('suitecontract/AC-9: a row with null (unknown table) gives unknown with a non-empty reason', () => {
    const outcome = read(answer({ ok: null }));

    expect(outcome?.outcome).toBe('unknown');
    expect(reason(outcome).trim()).not.toBe('');
  });

  test.each([
    ['the text "true"', { ok: 'true' }],
    ['the text "t" (the raw pg text)', { ok: 't' }],
    ['the number 1', { ok: 1 }],
    ['the number 0', { ok: 0 }],
    ['a row without the column', { anders: true }],
    ['an empty row', {}],
    ['undefined', { ok: undefined }],
    ['an object', { ok: { value: true } }],
  ])('suitecontract/AC-9: an answer that is not a boolean (%s) gives unknown with a non-empty reason', (_, row) => {
    const outcome = read(answer(row));

    expect(outcome?.outcome).toBe('unknown');
    expect(reason(outcome).trim()).not.toBe('');
  });

  test('suitecontract/AC-9: the problem starts with the table name and has exactly the shape "<table>: update privilege cannot be determined: <reason>"', () => {
    const outcome = read(answer({ ok: null }));

    expect(outcome?.outcome).toBe('unknown');
    expect(outcome?.outcome === 'unknown' ? outcome.problem.startsWith(PREFIX) : undefined).toBe(true);
  });
});
