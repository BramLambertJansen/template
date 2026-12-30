import { expect } from 'vitest';
import type { loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { object, textList } from './path-table-kit.ts';

// Shared helpers for the tests of spec app-padtabel (the app file `.claude/gates.app.json`). The new exports are loaded
// dynamically: if one is missing, the test fails on an assertion with the export's name and not on an import error.
type SqlFunction = (...args: unknown[]) => unknown;
const isFunction = (value: unknown): value is SqlFunction => typeof value === 'function';

async function exportOf(load: () => Promise<object>, module: string, name: string): Promise<SqlFunction> {
  const loaded: object | null = await load().catch(() => null);
  const found: unknown = loaded === null ? undefined : Object.entries(loaded).find(([key]) => key === name)?.[1];
  if (!isFunction(found)) return expect.fail(`${module} does not export ${name}`);
  return found;
}

/** `combined(ruw, app)` from rails/hooks/lib/path-table.mjs; throws what the function throws. */
export async function loadCombined(): Promise<(raw: unknown, app: unknown) => Record<string, unknown>> {
  const fn = await exportOf(
    () => import('../../rails/hooks/lib/path-table.mjs'),
    'rails/hooks/lib/path-table.mjs',
    'combined',
  );
  return (raw, app) => object(fn(raw, app));
}

/** `appGlobs(app)` from rails/hooks/lib/path-table.mjs. */
export async function loadAppGlobs(): Promise<(app: unknown) => string[]> {
  const fn = await exportOf(
    () => import('../../rails/hooks/lib/path-table.mjs'),
    'rails/hooks/lib/path-table.mjs',
    'appGlobs',
  );
  return (app) => textList(fn(app));
}

/** `loadConfig(tekst, appText)` from rails/hooks/lib/role-gate.mjs: the existing function with the new second parameter. */
export async function loadLoadConfig(): Promise<
  (text: string, appText?: string | null) => ReturnType<typeof loadConfig>
> {
  const fn = await exportOf(
    () => import('../../rails/hooks/lib/role-gate.mjs'),
    'rails/hooks/lib/role-gate.mjs',
    'loadConfig',
  );
  return (text, appText) =>
    unsafeCast<ReturnType<typeof loadConfig>>(
      appText === undefined ? fn(text) : fn(text, appText),
      'test: dynamically loaded loadConfig with the existing return shape',
    );
}

export type Optional = string | { absent: true };

/** `trustedTextOptional(root, sha, pad)` from rails/hooks/lib/objects.mjs; throws what the function throws. */
export async function loadTrustedTextOptional(): Promise<(root: string, sha: string, path: string) => Optional> {
  const fn = await exportOf(
    () => import('../../rails/hooks/lib/objects.mjs'),
    'rails/hooks/lib/objects.mjs',
    'trustedTextOptional',
  );
  return (root, sha, path) => optional(fn(root, sha, path));
}

/** A string, or exactly `{ absent: true }`; any other shape is a failed assertion. */
export function optional(value: unknown): Optional {
  if (typeof value === 'string') return value;
  const keys = typeof value === 'object' && value !== null ? Object.entries(value) : [];
  if (keys.length === 1 && keys[0]?.[0] === 'absent' && keys[0][1] === true) return { absent: true };
  return expect.fail(`expected a string or { absent: true }, got ${JSON.stringify(value)}`);
}

/** The app file from the spec (AC-1): a payment module with beforeReview and decision-pr. */
export const APP_PAYMENTS = {
  paths: { 'payments/**': { write: 'beforeReview', decision: 'decision-pr' } },
};

/** A paths object from a merged result. */
export function pathsOf(raw: Record<string, unknown>): Record<string, unknown> {
  return object(raw['paths']);
}
