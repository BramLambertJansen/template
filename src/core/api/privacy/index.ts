import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { assert } from '../../shared/assert.ts';
import type { UserId } from '../../shared/ids.ts';
import type { Tx } from '../db/types.ts';

// Privacy mechanism (spec privacy, parts B and C, ADR 0051 point 10 and 11): the app registers exporters and erasers in
// createApp({ privacy }); a route reaches them only through ctx.privacy.

// An exporter filters explicitly on userId, not only through RLS; its output must pass `output` (else INTERNAL_ERROR).
export interface Exporter<T> {
  readonly name: string;
  readonly output: z.ZodType<T>;
  readonly run: (tx: Tx, userId: string) => Promise<T>;
}

// Only for data without a foreign key to better_auth."user"; runs after app.delete_account, in the same tx.
export interface Eraser {
  readonly name: string;
  readonly run: (tx: Tx, userId: string) => Promise<void>;
}

export interface PrivacyConfig {
  readonly exporters: readonly Exporter<unknown>[];
  readonly erasers: readonly Eraser[];
}

export interface PrivacyContext {
  // Bound to ctx.actor.userId, no argument: each output under the name of its exporter.
  readonly exportForActor: () => Promise<Record<string, unknown>>;
  // app.delete_account, then the erasers; the only way from a route to an eraser.
  readonly deleteAccount: (userId: string) => Promise<void>;
}

export function defineExporter<T>(exporter: Exporter<T>): Exporter<T> {
  return exporter;
}

export function defineEraser(eraser: Eraser): Eraser {
  return eraser;
}

// ctx.privacy in the prepare and partner path, and without privacy in createApp: there the mechanism is not available
// (spec privacy, "Registration (core)").
export const privacyUnavailable: PrivacyContext = {
  exportForActor: () => Promise.reject(new Error('ctx.privacy is hier niet beschikbaar')),
  deleteAccount: () => Promise.reject(new Error('ctx.privacy is hier niet beschikbaar')),
};

const NAME = /^[a-z][a-z0-9-]*$/;

// Names are unique and [a-z][a-z0-9-]*; otherwise an Error with the name in it.
function assertNames(kind: string, names: readonly string[]): void {
  const seen = new Set<string>();
  for (const name of names) {
    if (!NAME.test(name))
      throw new Error(`createApp: ${kind}-naam "${name}" past niet bij [a-z][a-z0-9-]* (spec privacy)`);
    if (seen.has(name)) throw new Error(`createApp: ${kind}-naam "${name}" komt twee keer voor (spec privacy)`);
    seen.add(name);
  }
}

// Startup check for createApp (AC-7): names of exporters and erasers unique and [a-z][a-z0-9-]*.
export function assertPrivacyConfig(config: PrivacyConfig | undefined): void {
  if (config === undefined) return;
  assertNames(
    'exporter',
    config.exporters.map((exporter) => exporter.name),
  );
  assertNames(
    'verwijderaar',
    config.erasers.map((eraser) => eraser.name),
  );
}

// Runs each exporter one after the other in the tx of the request (one connection). An output outside the schema
// becomes an error without the value or the zod message: onError turns it into INTERNAL_ERROR (AC-8).
async function runExporters(
  exporters: readonly Exporter<unknown>[],
  scope: { readonly tx: Tx; readonly userId: UserId },
): Promise<Record<string, unknown>> {
  const result: Record<string, unknown> = {};
  for (const exporter of exporters) {
    const parsed = exporter.output.safeParse(await exporter.run(scope.tx, scope.userId));
    if (!parsed.success) throw new Error(`privacy: uitvoer van exporter ${exporter.name} past niet bij zijn schema`);
    result[exporter.name] = parsed.data;
  }
  return result;
}

// app.delete_account (rights, lock, refusals, audit, cascade) and then each eraser one after the other, all in the tx
// of the request: if one throws, everything rolls back and onError turns it into INTERNAL_ERROR (AC-16).
async function runDelete(erasers: readonly Eraser[], tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select app.delete_account(${userId})`);
  for (const eraser of erasers) await eraser.run(tx, userId);
}

// ctx.privacy of one request in the ordinary route path: the tx of the request and the ID of ctx.actor.
export function createPrivacy(
  config: PrivacyConfig | undefined,
  scope: { readonly tx: Tx; readonly userId: UserId },
): PrivacyContext {
  if (config === undefined) return privacyUnavailable;
  assert(scope.userId !== '', 'createPrivacy needs the actor id');
  return {
    exportForActor: () => runExporters(config.exporters, scope),
    deleteAccount: (userId) => runDelete(config.erasers, scope.tx, userId),
  };
}
