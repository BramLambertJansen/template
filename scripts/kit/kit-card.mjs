// The birth card of an app, `.kit/owned.json` (spec app-knows-its-kit): which kit release it is made from and the hash of every
// file it got. The assembler writes it. Only `node:` modules, so the check in an app can use it too.

export const KIT = 'BramLambertJansen/template';
export const STARTER = 'BramLambertJansen/app-starter';
export const CARD = '.kit/owned.json';
export const CLASSES_FILE = '.kit/classes.json';

/** @typedef {'kit' | 'seed' | 'merged' | 'generated'} FileClass */
/** Who names the release: a tag with its commit, or a trial. @typedef {{ tag: string | null, commit: string | null }} Release */

/**
 * The release that a caller names, checked; anything else is an AssembleError.
 * @param {{ tag?: string | undefined, commit?: string | undefined, trial?: boolean | undefined }} options
 * @returns {Release}
 */
export function namedRelease(options) {
  throw new Error(`not implemented: ${JSON.stringify(options)}`);
}

/** The value of a file: `sha256:<hex>`, with `+x` when it is executable. @param {Uint8Array} bytes @param {boolean} executable @returns {string} */
export function fileValue(bytes, executable) {
  throw new Error(`not implemented: ${String(bytes.length)} ${String(executable)}`);
}

/** The hash over every released file but the card. @param {ReadonlyMap<string, string>} values path to value @returns {string} */
export function releaseHash(values) {
  throw new Error(`not implemented: ${String(values.size)}`);
}

/**
 * The text of `.kit/classes.json`.
 * @param {ReadonlyMap<string, FileClass>} classes @param {ReadonlyMap<string, readonly string[]>} appMayAdd
 * @returns {string}
 */
export function classesText(classes, appMayAdd) {
  throw new Error(`not implemented: ${String(classes.size + appMayAdd.size)}`);
}

/**
 * The text of the card.
 * @param {Release} release @param {ReadonlyMap<string, string>} values @param {ReadonlyMap<string, FileClass>} classes
 * @returns {string}
 */
export function cardText(release, values, classes) {
  throw new Error(`not implemented: ${String(release.tag)} ${String(values.size + classes.size)}`);
}
