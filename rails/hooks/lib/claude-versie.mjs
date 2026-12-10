// Minimum Claude Code version (ADR 0045 point 3, spec rolhek-dicht AC-3): from 2.1.295 on `onFailure: "block"` exists, with
// which the role gate fails closed on a crash, timeout or invalid output. The same limit is in `scripts/doctor.sh` (a test guards that).
export const MIN_CLAUDE_VERSIE = '2.1.295';

const DICHT = `the role gate fails closed on a fault only from ${MIN_CLAUDE_VERSIE} onwards`;
const OPLOSSING = '  → update Claude Code';

/** @param {string} versie @returns {number[]} */
const delen = (versie) => versie.split('.').map(Number);

/** -1, 0 or 1 for a against b, numeric per part. @param {string} a @param {string} b */
function vergelijk(a, b) {
  const [x, y] = [delen(a), delen(b)];
  for (let i = 0; i < 3; i += 1) {
    const verschil = (x[i] ?? 0) - (y[i] ?? 0);
    if (verschil !== 0) return Math.sign(verschil);
  }
  return 0;
}

/**
 * Report lines for a version that is too old or unreadable; empty if the version suffices or `claude` is missing (null or
 * empty output).
 * @param {string | null} uitvoer stdout of `claude --version`, for example `2.1.317 (Claude Code)`
 * @returns {string[]}
 */
export function claudeVersieMelding(uitvoer) {
  const tekst = (uitvoer ?? '').trim();
  if (tekst === '') return [];
  const versie = /^(\d+\.\d+\.\d+)/.exec(tekst)?.[1];
  if (versie === undefined) return [`✗ Claude Code version unreadable: ${DICHT}`, OPLOSSING];
  return vergelijk(versie, MIN_CLAUDE_VERSIE) < 0 ? [`✗ Claude Code ${versie} is too old: ${DICHT}`, OPLOSSING] : [];
}
