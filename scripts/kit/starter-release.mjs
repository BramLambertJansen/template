// `pnpm starter:release <tag>` and `pnpm starter:release --trial <sha>` (spec starter-release, ADR 0129): puts a kit release as one
// branch and one PR in the starter repository. The owner lands and tags.
import { Refusal, run } from './github-rest.mjs';

const SCRIPT = 'starter:release';

/** The files that make the assembly: `starter-assemble.mjs` and everything it imports, repo-relative. @type {readonly string[]} */
export const ASSEMBLER_FILES = [];

/** The URL of the starter in the form of `origin`. @param {string} origin @returns {string} */
export function starterUrl(origin) {
  return origin;
}

/**
 * The text of the PR in the starter.
 * @param {{ tag: string, sha: string, added: readonly string[], changed: readonly string[], deleted: readonly string[], notes: string }} release
 * @returns {string}
 */
export function prText(release) {
  return release.tag;
}

/** @param {readonly string[]} args @returns {string} the output line */
export function release(args) {
  throw new Refusal(`${SCRIPT}: not built (${String(args.length)})`);
}

if (import.meta.main) run(SCRIPT, () => release(process.argv.slice(2)));
