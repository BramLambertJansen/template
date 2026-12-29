import { type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../src/core/api/db/types.ts';
import type { Method } from '../../src/core/shared/contract.ts';
import type { Answer } from './fixtures.ts';

// Small helper functions of the ownership checks (spec security-suite, AC-8 to AC-13). Test code only.

const rowsSchema = z.array(z.record(z.string(), z.unknown()));

// The rows of one statement in the transaction of the test kit.
export async function rowsOf(tx: Tx, statement: SQL): Promise<Record<string, unknown>[]> {
  const result = await tx.execute(statement);
  return rowsSchema.parse(result.rows);
}

// Rows and the number of affected rows (rowCount): an update or delete without returning gives only the count.
export async function outputOf(
  tx: Tx,
  statement: SQL,
): Promise<{ readonly rows: Record<string, unknown>[]; readonly count: number }> {
  const result = await tx.execute(statement);
  const rows = rowsSchema.parse(result.rows);
  return { rows, count: result.rowCount ?? rows.length };
}

const PG_CODE = /^[0-9A-Z]{5}$/;

// The SQLSTATE of a database error, also when the test kit has wrapped it in an AppError or Drizzle error.
export function pgCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth += 1) {
    if ('code' in current && typeof current.code === 'string' && PG_CODE.test(current.code)) return current.code;
    current = 'cause' in current ? current.cause : undefined;
  }
  return undefined;
}

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const methodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

// 'POST /probes/:id' becomes { method, pad }.
export function splitsLabel(label: string): { readonly method: Method; readonly path: string } {
  const [method, path] = label.split(' ');
  return { method: methodSchema.parse(method), path: z.string().startsWith('/').parse(path) };
}

export const pathParameters = (path: string): string[] =>
  [...path.matchAll(/:([A-Za-z0-9_]+)/g)].flatMap((found) => (found[1] === undefined ? [] : [found[1]]));

const codeSchema = z.object({ code: z.string() });

export function codeOf(answer: Answer): string | undefined {
  const parsed = codeSchema.safeParse(answer.json);
  return parsed.success ? parsed.data.code : undefined;
}

// The response without requestId (that differs per request): for "same response as for an unknown id".
export function withoutRequestId(answer: Answer): unknown {
  const parsed = z.record(z.string(), z.unknown()).safeParse(answer.json);
  if (!parsed.success) return answer.json;
  return Object.fromEntries(Object.entries(parsed.data).filter(([name]) => name !== 'requestId'));
}
