// The form of an AC id (gebouwd-zonder-nummer/AC-30): `AC-<n>` with an optional single lowercase letter suffix (`AC-5b`).
// A regex source string, so every reader builds its own pattern; callers end it with a tail such as `(?![\w-])` so that
// `AC-5bc` and `AC-5B` are no id. Its own module, because ac-coverage.mjs imports document-state.mjs.
export const AC_NR = 'AC-\\d+[a-z]?';

/**
 * Natural order of AC ids: by number, then the bare id before the suffixed one (AC-5, AC-5b, AC-10).
 * @param {string} a @param {string} b
 */
export function acOrder(a, b) {
  const [, after = '0', sa = ''] = /^AC-(\d+)([a-z]?)$/.exec(a) ?? [];
  const [, nb = '0', sb = ''] = /^AC-(\d+)([a-z]?)$/.exec(b) ?? [];
  return Number(after) - Number(nb) || (sa < sb ? -1 : sa > sb ? 1 : 0);
}
