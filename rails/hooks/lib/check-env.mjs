import { ANCHOR_NAMES } from './objecten.mjs';

/**
 * The environment for the checks the workflow hook starts. The anchor (`RAILS_ANKER`, `RAILS_ANCHOR`) is for the hooks themselves: vitest
 * and scripts would otherwise let that anchor replace their own trusted base (ADR 0045).
 * @param {NodeJS.ProcessEnv} base
 * @param {Record<string, string> | undefined} extra
 * @returns {NodeJS.ProcessEnv}
 */
export function checkEnv(base, extra) {
  return { ...Object.fromEntries(Object.entries(base).filter(([name]) => !ANCHOR_NAMES.includes(name))), ...extra };
}
