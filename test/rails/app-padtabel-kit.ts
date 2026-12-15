import { expect } from 'vitest';
import type { loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { object, tekstLijst } from './padtabel-kit';

// Shared helpers for the tests of spec app-padtabel (the app file `.claude/gates.app.json`). The new exports are loaded
// dynamically: if one is missing, the test fails on an assertion with the export's name and not on an import error.
type Functie = (...args: unknown[]) => unknown;
const isFunctie = (waarde: unknown): waarde is Functie => typeof waarde === 'function';

async function exportVan(laden: () => Promise<object>, module: string, naam: string): Promise<Functie> {
  const geladen: object | null = await laden().catch(() => null);
  const gevonden: unknown =
    geladen === null ? undefined : Object.entries(geladen).find(([sleutel]) => sleutel === naam)?.[1];
  if (!isFunctie(gevonden)) return expect.fail(`${module} does not export ${naam}`);
  return gevonden;
}

/** `samengevoegd(ruw, app)` from rails/hooks/lib/padtabel.mjs; throws what the function throws. */
export async function laadSamengevoegd(): Promise<(ruw: unknown, app: unknown) => Record<string, unknown>> {
  const functie = await exportVan(
    () => import('../../rails/hooks/lib/padtabel.mjs'),
    'rails/hooks/lib/padtabel.mjs',
    'samengevoegd',
  );
  return (ruw, app) => object(functie(ruw, app));
}

/** `appGlobs(app)` from rails/hooks/lib/padtabel.mjs. */
export async function laadAppGlobs(): Promise<(app: unknown) => string[]> {
  const functie = await exportVan(
    () => import('../../rails/hooks/lib/padtabel.mjs'),
    'rails/hooks/lib/padtabel.mjs',
    'appGlobs',
  );
  return (app) => tekstLijst(functie(app));
}

/** `loadConfig(tekst, appTekst)` from rails/hooks/lib/rolhek.mjs: the existing function with the new second parameter. */
export async function laadLoadConfig(): Promise<
  (tekst: string, appTekst?: string | null) => ReturnType<typeof loadConfig>
> {
  const functie = await exportVan(
    () => import('../../rails/hooks/lib/rolhek.mjs'),
    'rails/hooks/lib/rolhek.mjs',
    'loadConfig',
  );
  return (tekst, appTekst) =>
    unsafeCast<ReturnType<typeof loadConfig>>(
      appTekst === undefined ? functie(tekst) : functie(tekst, appTekst),
      'test: dynamically loaded loadConfig with the existing return shape',
    );
}

export type Optioneel = string | { afwezig: true };

/** `vertrouwdeTekstOptioneel(root, sha, pad)` from rails/hooks/lib/objecten.mjs; throws what the function throws. */
export async function laadVertrouwdeTekstOptioneel(): Promise<(root: string, sha: string, pad: string) => Optioneel> {
  const functie = await exportVan(
    () => import('../../rails/hooks/lib/objecten.mjs'),
    'rails/hooks/lib/objecten.mjs',
    'vertrouwdeTekstOptioneel',
  );
  return (root, sha, pad) => optioneel(functie(root, sha, pad));
}

/** A string, or exactly `{ afwezig: true }`; any other shape is a failed assertion. */
export function optioneel(waarde: unknown): Optioneel {
  if (typeof waarde === 'string') return waarde;
  const sleutels = typeof waarde === 'object' && waarde !== null ? Object.entries(waarde) : [];
  if (sleutels.length === 1 && sleutels[0]?.[0] === 'afwezig' && sleutels[0][1] === true) return { afwezig: true };
  return expect.fail(`expected a string or { afwezig: true }, got ${JSON.stringify(waarde)}`);
}

/** The app file from the spec (AC-1): a payment module with voorReview and besluit-pr. */
export const APP_PAYMENTS = {
  paden: { 'payments/**': { schrijven: 'voorReview', besluit: 'besluit-pr' } },
};

/** A paden object from a merged result. */
export function padenVan(ruw: Record<string, unknown>): Record<string, unknown> {
  return object(ruw['paden']);
}
