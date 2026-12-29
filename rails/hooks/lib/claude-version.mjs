// Minimum Claude Code version (ADR 0045 point 3, spec rolhek-dicht AC-3). `onFailure: "block"`, with which the role gate
// fails closed on a crash, timeout or invalid output, exists from 2.1.295 on; the minimum is higher. The same limit is in
// `scripts/doctor.sh` (a test guards that).
export const MIN_CLAUDE_VERSION = '2.1.314';

const LIMIT = `the minimum is ${MIN_CLAUDE_VERSION}`;
const REMEDY = '  → update Claude Code';

/** @param {string} version @returns {number[]} */
const parts = (version) => version.split('.').map(Number);

/** -1, 0 or 1 for a against b, numeric per part. @param {string} a @param {string} b */
function compare(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i += 1) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

/**
 * Report lines for a version that is too old or unreadable; empty if the version suffices or `claude` is missing (null or
 * empty output).
 * @param {string | null} output stdout of `claude --version`, for example `2.1.317 (Claude Code)`
 * @returns {string[]}
 */
export function claudeVersionMessage(output) {
  const text = (output ?? '').trim();
  if (text === '') return [];
  const version = /^(\d+\.\d+\.\d+)/.exec(text)?.[1];
  if (version === undefined) return [`✗ Claude Code version unreadable: ${LIMIT}`, REMEDY];
  return compare(version, MIN_CLAUDE_VERSION) < 0 ? [`✗ Claude Code ${version} is too old: ${LIMIT}`, REMEDY] : [];
}
