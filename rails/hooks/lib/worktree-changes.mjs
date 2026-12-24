// The changes of a worktree that block evidence and approvals (spec reviewer-verdict/AC-17).

/**
 * The paths that block, or `null` when git gives no status.
 * @param {{ root: string, base: string }} context `base` is the trusted base commit
 * @returns {string[] | null}
 */
export function worktreeChanges({ root, base }) {
  void [root, base];
  throw new Error('not implemented');
}
