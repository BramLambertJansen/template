import type { z } from 'zod';
import { assert } from '../../shared/assert.ts';
import type { UserId } from '../../shared/ids.ts';
import type { Tx } from '../db/types.ts';

// Privacymechanisme (spec privacy, deel B en C, ADR 0051 punt 10 en 11): de app registreert exporters en verwijderaars in
// createApp({ privacy }); een route komt er alleen via ctx.privacy bij. STUB: de signaturen zijn definitief, het gedrag nog
// niet (spec-skill stap 6); de tests van de tester falen tot de bouw.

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

const notImplemented = (): Promise<never> => Promise.reject(new Error('not implemented'));

// ctx.privacy in het prepare- en partnerpad, en zonder privacy in createApp: daar is het mechanisme niet beschikbaar
// (spec privacy, "Registratie (core)").
export const privacyUnavailable: PrivacyContext = {
  exportForActor: () => Promise.reject(new Error('ctx.privacy is hier niet beschikbaar')),
  deleteAccount: () => Promise.reject(new Error('ctx.privacy is hier niet beschikbaar')),
};

// Opstartcontrole voor createApp (AC-7): namen uniek en [a-z][a-z0-9-]*. STUB: controleert nog niets.
export function assertPrivacyConfig(config: PrivacyConfig | undefined): void {
  if (config === undefined) return;
}

// ctx.privacy van één request in het gewone routepad: de tx van het request en het ID van ctx.actor. STUB: gooit bij aanroep.
export function createPrivacy(
  config: PrivacyConfig | undefined,
  scope: { readonly tx: Tx; readonly userId: UserId },
): PrivacyContext {
  if (config === undefined) return privacyUnavailable;
  assert(scope.userId !== '', 'createPrivacy needs the actor id');
  return { exportForActor: notImplemented, deleteAccount: notImplemented };
}
