// What the two entries of the update code share (spec kit-update-apply, "The modules"): the arguments, the three trees,
// the plan, the sections of its text and the one write at the end. Only `node:` modules and kit files.

/** @typedef {import('./kit-plan.mjs').Plan} Plan */
/** @typedef {import('./kit-plan.mjs').Tree} Tree */
/** @typedef {import('./kit-plan.mjs').Release} Release */
/**
 * The six arguments of the contract, those in `K`, and `words`: what stands behind `--`.
 * @template {string} [K=never]
 * @typedef {Record<'app' | 'main' | 'head' | 'releases' | 'from' | 'to' | K, string> & { words: string[] }} Call
 */
/** What an entry answers: the exit code and the lines of its text. @typedef {{ status: number, lines: string[] }} Answer */

/** A line of the spec that ends the run before there is a plan. */
export class Stop extends Error {}

/**
 * The arguments of the entry; one that is missing throws.
 * @template {string} K
 * @param {readonly K[]} more the arguments beside the six
 * @returns {Call<K>}
 */
export function calledWith(more) {
  throw new Error(`not implemented: calledWith(${more.join(', ')})`);
}

/**
 * The plan of the update, or a Stop.
 * @param {Call} call
 * @returns {{ plan: Plan, app: Tree, next: Release }}
 */
export function planOf(call) {
  throw new Error(`not implemented: planOf(${call.to})`);
}

/**
 * The two short commits of the second line.
 * @param {Call} call
 * @returns {{ head: string, main: string }}
 */
export function comparedWith(call) {
  throw new Error(`not implemented: comparedWith(${call.head})`);
}

/**
 * The sections, from "Blocks" to "Yours, and changed in the kit".
 * @param {Plan} plan
 * @returns {string[]}
 */
export function planLines(plan) {
  throw new Error(`not implemented: planLines(${plan.to})`);
}

/**
 * Runs, writes the whole text once and sets the exit code; anything but a Stop is exit 2.
 * @param {() => Answer} run
 * @returns {void}
 */
export function answer(run) {
  throw new Error(`not implemented: answer(${run.name})`);
}
