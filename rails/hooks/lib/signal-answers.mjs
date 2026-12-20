// The answers to the `## Signals` block of the review package (spec signal-answers): which lines of the block are non-zero,
// which of them an answering text (the reviewer's report, or the `## Signals` section of a PR description) answers, and
// which package belongs to the head. Pure and builtins only, plus the word table: the SubagentStop hook loads only
// rails/hooks, and the kit scripts (reviewpakket.mjs, pr-merge.mjs) import these pieces from here (R-CODE-01).
import { conceptOf, escape } from './bilingual.mjs';

/** @typedef {{ label: string, value: string }} SignalLine */
/** @typedef {{ label: string, place: string }} Circumvention */
/** @typedef {{ nonZero: string[], unanswered: string[], circumventions: Circumvention[] }} AnswerCheck */
/** @typedef {{ name: string, mtimeMs: number }} PackageEntry */

/** The folder of the review packages in a worktree (written by scripts/kit/reviewpakket.mjs). */
export const PACKAGE_DIR = '.reviewpakket';
const FENCE = '```';
const SIGNALS_HEADING = '## Signals';
const ZERO_VALUES = new Set(['0', 'no', 'n/a (no code)', 'not changed']);
const FULL_HEAD = /^[0-9a-f]{40}$/;
// `signal <place>`: a run of non-space characters, a colon and digits (`signal src/a.ts:12`).
const CIRCUMVENTION = /\bsignal (\S*:\d+)/;
// The fifth `reviewReport` pair, taken by position (spec signal-answers/AC-3): the first four belong to werkstraat.mjs.
const ANSWER_WORDS = conceptOf('reviewReport').pairs[4] ?? ['', ''];

/**
 * The signal lines of a review package, in order: the lines between `## Signals` and the next `## ` heading that start with
 * `- ` (no indentation) and hold `: `. Without the heading `[]`.
 * @param {string} packageText
 * @returns {SignalLine[]}
 */
export function signalLines(packageText) {
  const lines = packageText.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === SIGNALS_HEADING);
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).flatMap((line) => {
    if (!line.startsWith('- ')) return [];
    const colon = line.indexOf(': ');
    return colon === -1 ? [] : [{ label: line.slice(2, colon), value: line.slice(colon + 2) }];
  });
}

/**
 * A value is non-zero unless it is exactly `0`, `no`, `n/a (no code)` or `not changed` (spec signals, "Non-zero").
 * @param {string} value
 */
export function isNonZero(value) {
  return !ZERO_VALUES.has(value);
}

/** The lines of a text outside fenced code blocks (the fence lines themselves are not answers). @param {string} text */
function unfenced(text) {
  let open = false;
  return text.split('\n').filter((line) => {
    if (line.startsWith(FENCE)) {
      open = !open;
      return false;
    }
    return !open;
  });
}

/**
 * How the lines answer one label: `answered` when a line holds the label and after its first occurrence an answer word or a
 * `signal <place>`; `place` is that of the first circumvention line.
 * @param {readonly string[]} lines @param {string} label
 * @returns {{ answered: boolean, place: string | null }}
 */
function answerOf(lines, label) {
  let answered = false;
  /** @type {string | null} */
  let place = null;
  for (const line of lines) {
    const at = line.indexOf(label);
    if (at === -1) continue;
    const after = line.slice(at + label.length);
    const found = CIRCUMVENTION.exec(after)?.[1];
    if (found !== undefined && place === null) place = found;
    if (found !== undefined || ANSWER_WORDS.some((word) => word !== '' && after.includes(word))) answered = true;
  }
  return { answered, place };
}

/**
 * The non-zero labels of a package, those without an answer in the answering text, and the circumvention answers (the
 * first one per label), each in package order.
 * @param {string} packageText @param {string} answeringText
 * @returns {AnswerCheck}
 */
export function answerCheck(packageText, answeringText) {
  const nonZero = [...new Set(signalLines(packageText).filter(({ value }) => isNonZero(value)).map(({ label }) => label))];
  const lines = unfenced(answeringText);
  const answers = nonZero.map((label) => ({ label, ...answerOf(lines, label) }));
  return {
    nonZero,
    unanswered: answers.filter(({ answered }) => !answered).map(({ label }) => label),
    circumventions: answers.flatMap(({ label, place }) => (place === null ? [] : [{ label, place }])),
  };
}

/**
 * The branch part of a package name: every character outside `[A-Za-z0-9._-]` becomes `-`.
 * @param {string} branch
 */
export function packageSlug(branch) {
  return branch.replace(/[^A-Za-z0-9._-]/g, '-');
}

/**
 * The names of the packages of this head on this branch: `<slug>-<head7>.md` and `<slug>-<head7>-fix-<sha7>.md`, in the
 * order given (agent-samenvoegen/AC-15). Without a head of 40 lowercase hex characters none.
 * @param {readonly string[]} names @param {string} branch @param {string} head
 * @returns {string[]}
 */
export function headPackages(names, branch, head) {
  if (!FULL_HEAD.test(head)) return [];
  const matcher = new RegExp(`^${escape(packageSlug(branch))}-${head.slice(0, 7)}(?:-fix-[0-9a-f]{7})?\\.md$`);
  return names.filter((name) => matcher.test(name));
}

/**
 * The package modified last; on equal times the name last in byte order. Null without entries.
 * @param {readonly PackageEntry[]} entries
 * @returns {PackageEntry | null}
 */
export function pickPackage(entries) {
  /** @type {PackageEntry | null} */
  let best = null;
  for (const entry of entries) {
    if (best === null || entry.mtimeMs > best.mtimeMs || (entry.mtimeMs === best.mtimeMs && entry.name > best.name))
      best = entry;
  }
  return best;
}
