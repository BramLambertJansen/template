// Spec ci-log point 10: the cause of a red CI job from its log, for `pnpm pr:log`.

/**
 * @param {string} log the job log
 * @param {(log: string) => string[]} excerpt the fallback (`foutUittreksel`)
 * @returns {string[]}
 */
export function jobLines(log, excerpt) {
  throw new Error(`not implemented: ${String(log.length)} ${excerpt.name}`);
}
