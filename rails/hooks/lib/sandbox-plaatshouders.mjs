// Placeholders the Claude Code sandbox puts in the worktree (ADR 0084 point 2, ADR 0091 point 2): `pnpm pr:verify` does
// not count them as a change of the worktree (scripts/kit/pr-verify.mjs, `verifyWorktree`).

/**
 * An untracked path on this list is a placeholder if it is an empty regular file without an executable bit or a character
 * device 1,3. The list only grows with owner approval. `.env` and `.env.local` (lesson #642): only these full paths from
 * the root, no base name or pattern.
 */
export const SANDBOX_LEEG = Object.freeze([
  '.bash_profile',
  '.bashrc',
  '.profile',
  '.zshrc',
  '.zprofile',
  '.gitconfig',
  '.gitmodules',
  '.ripgreprc',
  '.mcp.json',
  '.idea',
  '.claude/commands',
  '.claude/launch.json',
  '.claude/loop.md',
  '.claude/output-styles',
  '.claude/routines',
  '.claude/scheduled_tasks.json',
  '.claude/workflows',
  '.env',
  '.env.local',
]);

// `makedev(1, 3)` in the Linux encoding (glibc): the encoding is unambiguous, so only this value is major 1, minor 3.
const RDEV_NUL = 1 * 256 + 3;

/**
 * A character device with major 1 and minor 3 (`/dev/null`).
 * @param {{ rdev: number, isCharacterDevice: () => boolean }} stat
 */
export const isNulApparaat = (stat) => stat.isCharacterDevice() && stat.rdev === RDEV_NUL;
