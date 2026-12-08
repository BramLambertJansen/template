import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

// Shared helpers for the tests of spec template-repo (docs/template/specs/template-repo.md, AC-1 to AC-11); not a test
// itself. The tests for code that does not exist yet go through `exported` and `prop`: a missing export or key is then
// a failed assertion with a clear message instead of an import or type error.
export const ROOT = path.join(import.meta.dirname, '../..');
export const GATES = '.claude/gates.json';

/** The real `.claude/gates.json`, as text. */
export function echteGates(): string {
  return readFileSync(path.join(ROOT, GATES), 'utf8');
}

/** An object (not a list) or an error. */
export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('verwacht een object');
  return Object.fromEntries(Object.entries(value));
}

/** The value of an own key, or undefined (also when `value` is not an object). */
export function prop(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

/** `template.repository` from a gates text, or undefined. */
export function templateRepositoryVan(text: string): unknown {
  return prop(prop(JSON.parse(text), 'template'), 'repository');
}

/**
 * The `template.repository` of the real `.claude/gates.json`: the value every other test relies on. If the key is
 * missing, the test fails here on an assertion (the implementation of AC-1 adds it).
 */
export function echteTemplateRepository(): string {
  const value = templateRepositoryVan(echteGates());
  expect(value, '.claude/gates.json heeft geen template.repository').toEqual(expect.any(String));
  return String(value);
}

/**
 * The real gates.json with `template` and/or `onderhoud` replaced; `undefined` removes the key. A key that is not in
 * `wijziging` stays as it is in the real gates.json.
 */
export function gatesMet(wijziging: { template?: unknown; onderhoud?: unknown }): string {
  const ruw = object(JSON.parse(echteGates()));
  const vervangen = new Set(Object.keys(wijziging));
  const behouden = Object.entries(ruw).filter(([sleutel]) => !vervangen.has(sleutel));
  const nieuw = Object.entries(wijziging).filter(([, waarde]) => waarde !== undefined);
  return JSON.stringify(Object.fromEntries([...behouden, ...nieuw]));
}

/** An app: the real gates.json without `onderhoud`, with `template` (or without, when `repository` is undefined). */
export function appGates(repository: string | undefined): string {
  return gatesMet({ onderhoud: undefined, template: repository === undefined ? undefined : { repository } });
}

type Functie = (...args: unknown[]) => unknown;

function isFunctie(value: unknown): value is Functie {
  return typeof value === 'function';
}

/** An exported function of a module, or a failed assertion when it does not exist (yet). */
export function exported(module: object, name: string): Functie {
  const value: unknown = Reflect.get(module, name);
  expect(typeof value, `${name} is niet geëxporteerd (of geen functie)`).toBe('function');
  if (!isFunctie(value)) throw new Error(`${name} is geen functie`);
  return value;
}

/** The outcome of `fn`: `{ waarde }` or `{ fout }` with the message, so that a test can check both. */
export function probeer(fn: () => unknown): { waarde?: unknown; fout?: string } {
  try {
    return { waarde: fn() };
  } catch (error) {
    // A failed assertion (for example a missing export) is not a "throws" of the code under test.
    if (error instanceof Error && error.name === 'AssertionError') throw error;
    return { fout: error instanceof Error ? error.message : String(error) };
  }
}
