import { isDeepStrictEqual } from 'node:util';
import { assert } from 'vitest';

// Negative table that first proves its base (lesson #401). All rows of a table returned `false`, but the shared
// base was itself already false: removing a guarded condition left everything green. So first: the base is true.
// Then per row: the change changes something, makes the outcome false and leaves the base itself untouched. So every row proves
// that exactly its condition in the code decides the outcome. The base is deep-frozen (plain objects and arrays),
// so a row that changes it fails at once, even if `check` does not see that change. The rail `rails/negatieve-tabel`
// (eslint.config.js) allows a table that requires `false` per row only via this route.

export interface NegativeCase<B> {
  /** Which single condition this row makes false; appears in the message. */
  readonly name: string;
  /** A new value based on the base, with exactly that one condition changed (intent; not enforceable). */
  readonly change: (base: B) => B;
}

export interface NegativeTable<B> {
  /** A valid input: `check(base)` is true. */
  readonly base: B;
  readonly check: (input: B) => boolean;
  readonly cases: readonly NegativeCase<B>[];
}

function deepFreeze(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
}

function caseFailure<B>(table: NegativeTable<B>, row: NegativeCase<B>): string | null {
  let changed: B;
  try {
    changed = row.change(table.base);
  } catch (error) {
    if (error instanceof TypeError) return `"${row.name}" wijzigt de basis zelf; geef een nieuwe waarde terug`;
    throw error;
  }
  if (isDeepStrictEqual(changed, table.base)) return `"${row.name}" verandert niets aan de basis`;
  if (table.check(changed)) return `"${row.name}" geeft nog steeds waar; die voorwaarde wordt niet bewaakt`;
  return null;
}

export function expectNegativeTable<B>(table: NegativeTable<B>): void {
  if (table.cases.length === 0) throw new Error('expectNegativeTable: geef minstens één rij');
  if (!table.check(table.base)) {
    throw new Error(
      'expectNegativeTable: de basis is al onwaar, dus geen rij bewijst iets; maak eerst de basis geldig',
    );
  }
  deepFreeze(table.base);
  const failures = table.cases.map((row) => caseFailure(table, row)).filter((failure) => failure !== null);
  // A row error is an assertion (lesson #875): leerpunt-bewijs counts only an AssertionError as red on the base.
  if (failures.length > 0) assert.fail(`expectNegativeTable:\n- ${failures.join('\n- ')}`);
}
