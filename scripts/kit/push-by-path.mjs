// The by-path tests of gate:push (docs/template/specs/push-gate-by-path.md): the few tests that read a changed file by its
// path, which the import graph does not see.

/**
 * @param {string} root
 * @param {{ changed: readonly string[], added: readonly string[] }} diff
 * @returns {{ tests: string[], fout: null } | { tests: null, fout: string }} `tests` is sorted and without duplicates;
 *   `fout` is the whole reason, `<fixture path> is unreadable`
 */
export function byPathTests(root, diff) {
  throw new Error('not implemented', { cause: { root, diff } });
}
