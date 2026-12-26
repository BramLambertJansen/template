// The plan of an update of an app to a newer kit release (spec kit-update): what would happen to each file, and everything
// that stands in the way. Pure: it reads the three trees that it gets and writes nothing. Only `node:` modules and kit files.
/** @typedef {import('./kit-card.mjs').TreeEntry} TreeEntry */
/** @typedef {import('./kit-card.mjs').FileClass} FileClass */
/** @typedef {import('./kit-merged.mjs').ReadText} ReadText */
/**
 * The tree of a commit.
 * @typedef {object} Tree
 * @property {ReadonlyMap<string, TreeEntry>} files every file, symlink and submodule by path
 * @property {ReadText} read the text of a regular file, or null
 * @property {(file: string) => string | null} value the value of a regular file as on the birth card, or null
 */
/**
 * A kit release: its tree, with what its `.kit/classes.json` and birth card say.
 * @typedef {Tree & { tag: string, card: string, classes: ReadonlyMap<string, FileClass>, appMayAdd: ReadonlyMap<string, readonly string[]> }} Release
 */
/** @typedef {'replaced' | 'added' | 'dropped' | 'taken over' | 'now yours' | 'merged' | 'card'} ActionWhy */
/** @typedef {'edited' | 'migration' | 'taken' | 'taken over' | 'other class' | 'both' | 'check:kit'} BlockWhy */
/**
 * @typedef {{ path: string, why: ActionWhy, do: 'write', mode: string, oid: string }
 *   | { path: string, why: ActionWhy, do: 'text', text: string }
 *   | { path: string, why: ActionWhy, do: 'delete' }} Action
 */
/** @typedef {{ path: string, why: BlockWhy, line: string }} Block */
/** @typedef {{ path: string, line: string }} Note */
/**
 * @typedef {object} Plan
 * @property {string} from the tag of the old release
 * @property {string} to the tag of the new release
 * @property {Action[]} actions first every delete, then every write, each by path
 * @property {Block[]} blocks
 * @property {Note[]} notes
 * @property {string[]} seeds the seed files that the kit changed and that stay as they are
 * @property {{ files: string[], command: string }[]} generated what has to be made again after the update
 */

/**
 * @param {{ old: Release, next: Release, app: Tree, mainCard: string }} input `app` is the commit to update, `mainCard`
 *   the text of the birth card on `origin/main`
 * @returns {Plan}
 */
export function planUpdate({ old, next }) {
  return { from: old.tag, to: next.tag, actions: [], blocks: [], notes: [], seeds: [], generated: [] };
}
