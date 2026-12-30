// The environment of a child process in a test. A name that a person has set must not change the result, so a test clears
// or sets it here instead of passing `process.env` on.

export type Env = Record<string, string | undefined>;

const defined = (env: Env): Record<string, string> =>
  Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined));

/** A copy of `base` without the names. `base` is not changed. */
export function envWithout(base: Env, ...names: string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(defined(base)).filter(([key]) => !names.includes(key)));
}

/** A copy of `base` with each name in `values` set to its value; an `undefined` value removes it. `base` is not changed. */
export function envWith(base: Env, values: Env): Record<string, string> {
  return { ...envWithout(base, ...Object.keys(values)), ...defined(values) };
}
