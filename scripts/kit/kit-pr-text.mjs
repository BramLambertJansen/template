// The text of the PR of a kit update (spec kit-update-text), pure: it gets text and gives text. Only `node:` modules and
// kit files.

/** A file that is the app's and that the kit changed; the counts are null for a binary file. @typedef {{ path: string, added: number | null, removed: number | null }} Seed */
/**
 * @typedef {object} PrInput
 * @property {string} from the tag of the old release
 * @property {string} to the tag of the new release
 * @property {import('./kit-plan.mjs').Note[]} notes the notes of the plan, "To know"
 * @property {Seed[]} seeds
 * @property {string | null} releaseNotes the text of `.kit/release-notes.md` of the new release, null without that file
 */

/**
 * The text for `pr.md`.
 * @param {PrInput} input
 * @returns {string}
 */
export function prText(input) {
  throw new Error(`not implemented: prText(${input.to})`);
}

/**
 * Text from elsewhere without its meaning for GitHub ("Text from elsewhere").
 * @param {string} text
 * @returns {string}
 */
export function quiet(text) {
  throw new Error(`not implemented: quiet(${String(text.length)})`);
}

/**
 * The text in a fence that is longer than any run of backticks in it.
 * @param {string} text
 * @returns {string}
 */
export function fenced(text) {
  throw new Error(`not implemented: fenced(${String(text.length)})`);
}

/**
 * At most 100 lines in a fence, then `and <n> more`; `none` for no line.
 * @param {readonly string[]} lines
 * @param {number} [characters] cut at the end of a line within this many; without it, no limit of characters
 * @returns {string}
 */
export function list(lines, characters) {
  throw new Error(`not implemented: list(${String(lines.length)}, ${String(characters)})`);
}
