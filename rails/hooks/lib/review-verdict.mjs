// The verdict of the agent `reviewer` (spec reviewer-verdict): the line of its report and the record in the git directory.
// Shared by the SubagentStop hook (writes) and pr-merge.mjs (reads).

/** @typedef {'approved' | 'approved subject to runner checks' | 'blocked'} RecordedWord */
/** @typedef {{ verdict: RecordedWord, sha: string } | { verdict: 'spec only', sha: null }} Verdict */
/** @typedef {{ head: string, agent: string, verdict: RecordedWord, package: string | null }} VerdictRecord */
/** @typedef {{ verdict: RecordedWord, package: string | null }} StoredVerdict */

/**
 * The one verdict line of a report (spec reviewer-verdict/AC-1); null without exactly one valid line.
 * @param {string} message
 * @returns {Verdict | null}
 */
export function verdictOf(message) {
  void [message];
  throw new Error('not implemented');
}

/**
 * Writes the reviewer's verdict on a head into the verdicts folder, replacing its older one (spec reviewer-verdict/AC-8).
 * Any error throws.
 * @param {string} dir @param {VerdictRecord} record
 * @returns {void}
 */
export function writeVerdict(dir, record) {
  void [dir, record];
  throw new Error('not implemented');
}

/**
 * The verdicts of a head (spec reviewer-verdict/AC-9): `null` only when the folder does not exist, `undefined` when the
 * folder or a record of the head cannot be read or is invalid.
 * @param {string} dir @param {string} head
 * @returns {StoredVerdict[] | null | undefined}
 */
export function readVerdicts(dir, head) {
  void [dir, head];
  throw new Error('not implemented');
}
