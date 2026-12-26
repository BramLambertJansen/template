// The three-way merge of a shared file at an update (spec kit-update, "The shared files"). Pure. What an app may have in such
// a file is judged by kit-merged.mjs, never here.
/** @typedef {import('./kit-plan.mjs').Release} Release */
/** @typedef {import('./kit-plan.mjs').Tree} Tree */
/** @typedef {import('./kit-plan.mjs').Block} Block */
/** @typedef {import('./kit-plan.mjs').Note} Note */

/**
 * @param {string} file the path of a shared file
 * @param {{ old: Release, next: Release, app: Tree }} trees
 * @returns {{ text: string | null, notes: Note[], blocks: Block[] }} `text` is null when the file stays as the app has it
 */
export function mergeShared(file, trees) {
  if (trees.next.classes.get(file) !== 'merged') throw new Error(`${file} is no shared file`);
  return { text: null, notes: [], blocks: [] };
}
