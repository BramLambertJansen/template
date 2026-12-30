/** Node's message when the word table itself is missing, not an import of it. */
const TABLE_MISSING = /Cannot find module '[^']*bilingual\.mjs'/;

/**
 * The word table (rails/hooks/lib/bilingual.mjs), loaded dynamically by facts.mjs and pnpm-install.mjs: a copy of
 * only scripts/kit/ without rails/ (the toolchain tests, the worktree-install tests; worktree-install.mjs imports
 * pnpm-install.mjs) must keep working. When the module is missing, null: pnpm-install.mjs reads both names itself, facts.mjs then
 * knows only the Dutch words; every other error throws.
 * @returns {Promise<typeof import('../../rails/hooks/lib/bilingual.mjs') | null>}
 */
export async function wordTable() {
  try {
    return await import('../../rails/hooks/lib/bilingual.mjs');
  } catch (error) {
    // Only when the table itself is missing; a missing import of the table throws (review deel G PR 2).
    if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'ERR_MODULE_NOT_FOUND' &&
      TABLE_MISSING.test(error.message)
    )
      return null;
    throw error;
  }
}
