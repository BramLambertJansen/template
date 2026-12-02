import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { assert } from '../../shared/assert.ts';
import type { UserId } from '../../shared/ids.ts';
import type { Tx } from '../db/types.ts';

// Privacymechanisme (spec privacy, deel B en C, ADR 0051 punt 10 en 11): de app registreert exporters en verwijderaars in
// createApp({ privacy }); een route komt er alleen via ctx.privacy bij.

// Een exporter filtert expliciet op userId, niet alleen via RLS; zijn uitvoer moet door `output` komen (anders INTERNAL_ERROR).
export interface Exporter<T> {
  readonly name: string;
  readonly output: z.ZodType<T>;
  readonly run: (tx: Tx, userId: string) => Promise<T>;
}

// Alleen voor data zonder foreign key naar better_auth."user"; draait na app.delete_account, in dezelfde tx.
export interface Eraser {
  readonly name: string;
  readonly run: (tx: Tx, userId: string) => Promise<void>;
}

export interface PrivacyConfig {
  readonly exporters: readonly Exporter<unknown>[];
  readonly erasers: readonly Eraser[];
}

export interface PrivacyContext {
  // Gebonden aan ctx.actor.userId, geen argument: elke uitvoer onder de naam van zijn exporter.
  readonly exportForActor: () => Promise<Record<string, unknown>>;
  // app.delete_account, daarna de verwijderaars; de enige weg van een route naar een verwijderaar.
  readonly deleteAccount: (userId: string) => Promise<void>;
}

export function defineExporter<T>(exporter: Exporter<T>): Exporter<T> {
  return exporter;
}

export function defineEraser(eraser: Eraser): Eraser {
  return eraser;
}

// ctx.privacy in het prepare- en partnerpad, en zonder privacy in createApp: daar is het mechanisme niet beschikbaar
// (spec privacy, "Registratie (core)").
export const privacyUnavailable: PrivacyContext = {
  exportForActor: () => Promise.reject(new Error('ctx.privacy is hier niet beschikbaar')),
  deleteAccount: () => Promise.reject(new Error('ctx.privacy is hier niet beschikbaar')),
};

const NAME = /^[a-z][a-z0-9-]*$/;

// Namen zijn uniek en [a-z][a-z0-9-]*; anders een Error met de naam erin.
function assertNames(kind: string, names: readonly string[]): void {
  const seen = new Set<string>();
  for (const name of names) {
    if (!NAME.test(name))
      throw new Error(`createApp: ${kind}-naam "${name}" past niet bij [a-z][a-z0-9-]* (spec privacy)`);
    if (seen.has(name)) throw new Error(`createApp: ${kind}-naam "${name}" komt twee keer voor (spec privacy)`);
    seen.add(name);
  }
}

// Opstartcontrole voor createApp (AC-7): namen van exporters en verwijderaars uniek en [a-z][a-z0-9-]*.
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

// Draait elke exporter na elkaar in de tx van het request (één verbinding). Een uitvoer buiten het schema wordt een fout
// zonder de waarde of de zod-melding: onError maakt er INTERNAL_ERROR van (AC-8).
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

// app.delete_account (rechten, lock, weigeringen, audit, cascade) en daarna elke verwijderaar na elkaar, allemaal in de tx van
// het request: gooit er één, dan rolt alles terug en maakt onError er INTERNAL_ERROR van (AC-16).
async function runDelete(erasers: readonly Eraser[], tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select app.delete_account(${userId})`);
  for (const eraser of erasers) await eraser.run(tx, userId);
}

// ctx.privacy van één request in het gewone routepad: de tx van het request en het ID van ctx.actor.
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
