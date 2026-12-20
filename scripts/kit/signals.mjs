// Signals block of the review package (spec signals): counts of possible circumvention and the mechanical review checks.
// Stub: the bodies follow once the tests exist.

/** @typedef {{ label: string, value: string, items: string[], rows: string[] }} SignalLine */
/** @typedef {{ from: string, head: string, lines: SignalLine[] }} SignalsResult */

/**
 * @param {string} root
 * @param {{ from: string, head: string, branch: string }} range
 * @param {Record<string, string | undefined>} env
 * @returns {SignalsResult}
 */
export function signals(root, range, env) {
  throw new Error(`not implemented: ${root} ${range.from} ${String(Object.keys(env).length)}`);
}

/** @param {SignalsResult} result @returns {string[]} */
export function signalsText(result) {
  throw new Error(`not implemented: ${result.from}`);
}
