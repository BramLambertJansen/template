// What check:kit and kit:update share: fetch a kit release from the starter repository and judge it before any of its code
// runs (specs check-kit and kit-update). Only `node:` modules and kit-card.mjs.
/** @typedef {import('./kit-card.mjs').TreeEntry} TreeEntry */
/** A birth card with every field in its form. @typedef {{ starter: string, kit: string, tag: string | null, commit: string | null, releaseHash: string }} Card */
/** A release in a repository that holds nothing of the app. @typedef {{ commit: string, files: Map<string, TreeEntry> }} Release */

/** The fetch did not succeed. */
export class Unreachable extends Error {}

/** @param {unknown[]} given */
const unfinished = (...given) => new Error(`not built yet (${String(given.length)})`);

/**
 * The ordinary absolute folders of a PATH, without `node_modules/.bin` and without every folder below `root`.
 * @param {string | undefined} value @param {string} root @returns {string | null} null when none is left
 */
export function programPath(value, root) {
  throw unfinished(value, root);
}

/** Whether a release tag is older than another, compared as numbers. @param {string} tag @param {string} than @returns {boolean} */
export function tagIsOlder(tag, than) {
  throw unfinished(tag, than);
}

/** The card with every field in its form, or null. @param {string} text @returns {Card | null} */
export function cardIn(text) {
  throw unfinished(text);
}

/**
 * One fetch of `main` and the tags into an empty repository.
 * @param {string} gitDir @param {{ repository: string, tags: readonly string[], env: NodeJS.ProcessEnv }} what
 * @returns {void}
 */
export function fetchReleases(gitDir, what) {
  throw unfinished(gitDir, what);
}

/** The release of a tag. @param {string} gitDir @param {string} tag @returns {Release | 'absent' | 'stray'} `stray`: not in the history of `main` */
export function releaseAt(gitDir, tag) {
  throw unfinished(gitDir, tag);
}

/**
 * Why a release may not be trusted, or null.
 * @param {string} gitDir @param {Release} release
 * @param {{ starter: string, tag: string, known: Card | null }} expected `known` is the card of an app that has this release
 * @returns {'moved' | 'unfit' | null}
 */
export function releaseProblem(gitDir, release, expected) {
  throw unfinished(gitDir, release, expected);
}

/** Writes `scripts/kit/` of a release below a folder. @param {string} gitDir @param {Release} release @param {string} folder @returns {void} */
export function writeScripts(gitDir, release, folder) {
  throw unfinished(gitDir, release, folder);
}
