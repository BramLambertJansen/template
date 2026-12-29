// The root a hook works in, for the role gate and the workflow hooks (framework §8, ADR 0046 point 22).
import { execFileSync } from 'node:child_process';

/**
 * `cwd` from the hook payload; without it (or with an empty payload) the directory the hook runs in.
 * @param {unknown} payload
 */
export function payloadCwd(payload) {
  return typeof payload === 'object' && payload !== null && 'cwd' in payload && typeof payload.cwd === 'string'
    ? payload.cwd
    : process.cwd();
}

/**
 * The root of the worktree the session works in, not CLAUDE_PROJECT_DIR: in a worktree under .claude/worktrees/ every path
 * would otherwise fall under the gate `.claude/**`, and lint and gate:fast would run on the main directory instead of on the
 * changed code. In a hook the configuration (gates.json) does not come from this root but from the anchor (`roleGateContext`,
 * ADR 0045). Only outside git does it fall back to CLAUDE_PROJECT_DIR and then to `fallback`; without both it rethrows the
 * git error (the role gate then fails closed).
 * @param {string} cwd
 * @param {string} [fallback]
 */
export function projectRoot(cwd, fallback) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch (error) {
    const projectDir = process.env['CLAUDE_PROJECT_DIR'] ?? fallback;
    if (projectDir === undefined) throw error;
    return projectDir;
  }
}
