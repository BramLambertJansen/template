/** Node's message when the word table itself is missing, not an import of it. */
const TABLE_MISSING = /Cannot find module '[^']*bilingual\.mjs'/;

/**
 * The word table (rails/hooks/lib/bilingual.mjs), loaded dynamically by feiten.mjs and pnpm-installeer.mjs: a copy of
 * only scripts/kit/ without rails/ (the toolchain tests, the worktree-install tests; worktree-install.mjs imports
 * pnpm-installeer.mjs) must keep working. When the module is missing, null and only the Dutch words apply; every other
 * error throws.
 * @returns {Promise<typeof import('../../rails/hooks/lib/bilingual.mjs') | null>}
 */
export async function woordtabel() {
  try {
    return await import('../../rails/hooks/lib/bilingual.mjs');
  } catch (fout) {
    // Only when the table itself is missing; a missing import of the table throws (review deel G PR 2).
    if (
      fout instanceof Error &&
      'code' in fout &&
      fout.code === 'ERR_MODULE_NOT_FOUND' &&
      TABLE_MISSING.test(fout.message)
    )
      return null;
    throw fout;
  }
}
