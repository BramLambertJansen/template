import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';

// The environment names a person sets come in pairs (Dutch name, English name; spec english-conversion-expand, D17 deel L,
// D27, AC-44). A host that has the English name set must not change the result of a test that removes or sets the Dutch
// name, so a test removes or sets both names through these helpers. The pairs come from the shared table
// (rails/hooks/lib/bilingual.mjs); a concept the table does not hold yet falls back to the fixed pairs below.

export type Env = Record<string, string | undefined>;

const CONCEPTS = ['notifyEnv', 'memoryEnv', 'metricsEnv'] as const;

const FALLBACK: Record<(typeof CONCEPTS)[number], [string, string][]> = {
  notifyEnv: [['KIT_MELDING', 'KIT_NOTIFY']],
  memoryEnv: [['GATE_WEINIG_GEHEUGEN', 'GATE_LOW_MEMORY']],
  metricsEnv: [
    ['METING_DIR', 'METRICS_DIR'],
    ['METING_GH', 'METRICS_GH'],
    ['METING_GH_TIMEOUT_MS', 'METRICS_GH_TIMEOUT_MS'],
  ],
};

function conceptPairs(name: (typeof CONCEPTS)[number]): [string, string][] {
  try {
    return conceptOf(name).pairs.map(([dutch, english]): [string, string] => [dutch, english]);
  } catch {
    return FALLBACK[name];
  }
}

/** Every (Dutch name, English name) pair of an environment variable a person sets, from the shared table. */
export function envPairs(): [string, string][] {
  return CONCEPTS.flatMap((name) => conceptPairs(name));
}

/** The names of the pair `name` belongs to (both, the Dutch one first), or `[name]` when it is in no pair. */
export function namesOf(name: string): string[] {
  const pair = envPairs().find((names) => names.includes(name));
  return pair === undefined ? [name] : [...pair];
}

const defined = (env: Env): Record<string, string> =>
  Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined));

/** A copy of `base` without the names (and, for a paired name, without its partner too). `base` is not changed. */
export function envWithout(base: Env, ...names: string[]): Record<string, string> {
  const gone = new Set(names.flatMap((name) => namesOf(name)));
  return Object.fromEntries(Object.entries(defined(base)).filter(([key]) => !gone.has(key)));
}

/**
 * A copy of `base` where each name in `values` is set to its value under that name only, its partner removed; an
 * `undefined` value only removes. `base` is not changed.
 */
export function envWith(base: Env, values: Env): Record<string, string> {
  return { ...envWithout(base, ...Object.keys(values)), ...defined(values) };
}
