// Git facts for `pnpm pr:verify`; the status helpers of `pnpm docs:status` are gone (ADR 0095).
import { gitText } from '../../rails/hooks/lib/authority-context.mjs';

/** HEAD, branch and origin/main are still what they were at the start. @param {string} root @param {{ head: string, branch: string, base: string }} expected */
export function unchangedHead(root, expected) {
  return (
    gitText(root, ['rev-parse', 'HEAD'])?.trim() === expected.head &&
    gitText(root, ['branch', '--show-current'])?.trim() === expected.branch &&
    gitText(root, ['rev-parse', 'refs/remotes/origin/main'])?.trim() === expected.base
  );
}
