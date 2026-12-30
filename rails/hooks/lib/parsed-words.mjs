// The words the kit parses in documents, reports and GitHub text (spec english-conversion-contract, D4), one list per
// concept, so a reader and the text it reads cannot drift apart. Import-free and builtins only, so the role gate can load
// it. Compared exactly, case included; a word outside the list is no word of the concept.

/** @typedef {readonly [variant: string, word: string]} Variant */
/** `variants` are extra spellings a reader accepts, each tied to a word of the concept. */
/** @typedef {{ readonly words: readonly string[], readonly variants?: readonly Variant[] }} Concept */

/** @param {readonly string[]} words @param {{ variants?: readonly Variant[] }} [extra] @returns {Concept} */
const concept = (words, extra = {}) => Object.freeze({ words: Object.freeze(words), ...extra });

/** @type {Readonly<Record<string, Concept>>} */
export const WORDS = Object.freeze({
  // `built` is no owner status (ADR 0104): it follows from the AC coverage.
  specStatus: concept(['proposed', 'approved', 'withdrawn']),
  adrStatus: concept(['proposed', 'accepted', 'superseded by', 'withdrawn']),
  specHeading: concept([
    'Goal',
    'Roles and who sees what',
    'Data changes (with grants)',
    'Routes and error codes',
    'Integration',
    'Copy the shape of',
    'Reuse and UX',
    'Acceptance criteria',
    'Edge cases',
    'Also affects',
    'Out of scope',
    'Test plan',
    'Open questions',
  ]),
  testField: concept(['Test:']),
  pathMarker: concept(['(new)', '(example)', '(withdrawn)', '(not yet built)']),
  notApplicable: concept(['n/a']),
  revisionLabel: concept(['Revised:']),
  acWithdrawal: concept(['Withdrawn by ADR']),
  normHeading: concept(['How (not a norm)']),
  testChangeMarker: concept(['CHANGED']),
  acTextHolds: concept(['AC text holds']),
  // A changelog fragment: its kinds name the subheadings of a release.
  fragmentKind: concept(['added', 'changed', 'fixed', 'removed', 'documentation']),
  fragmentKey: concept(['kind:']),
  updateHeading: concept(['When updating']),
  dropped: concept(['dropped:']),
  // The column words of the recipe card; `same` is a whole Cloud cell.
  recipeTable: concept(['Task', 'Local', 'same']),
  // A refusal word around a command in an agent instruction exempts it from the recipe check.
  refusalWord: concept(['never', 'refuses', 'refuse', 'forbidden', 'closed']),
  // The words of a "without a prompt" claim (without-prompt.mjs); the first is the claim phrase.
  noPrompt: concept(['without a prompt', 'role gate', 'and', 'or']),
  shellHeading: concept(['A second shell']),
  // The facts line of the agent files and of AGENTS.md.
  factsStart: concept(['Start with the facts', 'Start with task-relevant facts']),
  // The GitHub text of the lesson scripts: PR bodies, issue forms and owner comments.
  lessonSection: concept(['Lesson', 'step', 'evidence']),
  ownerComment: concept(['outdated:', 'duplicate of', 'resolved:']),
  issueFormHeading: concept([
    'Kind',
    'Source',
    'Cost',
    'Generic reproduction',
    'Proposed place',
    'Rationale',
    'Template SHA of the app',
    'Earlier',
  ]),
  lessonKind: concept([
    'Missed error',
    'Repeated manual work',
    'Unclear instruction',
    'Missing component',
    'Friction in the workflow',
    'Pitfall without a check',
    'Code efficiency',
    'Coding agent strength',
    'Token efficiency',
  ]),
  lessonPlace: concept([
    'Remove or simplify',
    'Type',
    'Check',
    'Golden path or generator',
    'Skill',
    'Path rule',
    'AGENTS.md',
  ]),
  rationalePart: concept(['Metrics:', 'Takeover:', 'Fallback:']),
  // The reviewer report that the stop hook reads: the heading, the two parts of an evidence line, the reservation and the
  // answer word of the Signals block (signal-answers/AC-3).
  reviewReport: concept([
    'Findings',
    'Runner evidence:',
    'green on',
    'approved subject to runner checks',
    'Circumvention: none',
  ]),
  // The trigger word of a point of work, with the one spelling variant of this list; no reader uses it today.
  triggerMetric: concept(['metrics'], { variants: [['metric', 'metrics']] }),
  // An issue title, compared as a whole by check-toolchain.
  toolchainIssueTitle: concept(['Toolchain: backlog or next major']),
});

/**
 * The concept of that name; an unknown name throws: it is a programming error, not input.
 * @param {string} name @returns {Concept}
 */
export function conceptOf(name) {
  const found = Object.entries(WORDS).find(([key]) => key === name);
  if (found === undefined) throw new Error(`parsed-words: unknown concept "${name}"`);
  return found[1];
}

/**
 * The word of the concept: the word itself, the main word for a variant, and `undefined` for any other word.
 * @param {string} name @param {string} word @returns {string | undefined}
 */
export function canonical(name, word) {
  const { words, variants = [] } = conceptOf(name);
  const main = variants.find(([variant]) => variant === word)?.[1] ?? word;
  return words.find((known) => known === main);
}

/**
 * `word`, checked to be a word of the concept: a reader that needs one word names it here, so a word that leaves the list
 * throws in its reader instead of matching nothing.
 * @param {string} name @param {string} word @returns {string}
 */
export function wordOf(name, word) {
  if (!conceptOf(name).words.includes(word)) throw new Error(`parsed-words: "${word}" is no word of ${name}`);
  return word;
}

/** `word` with every regex metacharacter escaped. @param {string} word */
export const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A regex source that matches one word of the concept, escaped, without anchors. @param {string} name @param {string} word */
export const wordPattern = (name, word) => `(?:${escape(wordOf(name, word))})`;

/** `words`, each checked to be a word of the concept, in the order given. @param {string} name @param {readonly string[]} words @returns {readonly string[]} */
export const selectWords = (name, words) => Object.freeze(words.map((word) => wordOf(name, word)));

/**
 * The words longest first, ties in code-point order, so a longer word wins over a shorter one it starts with.
 * @param {Iterable<string>} words @returns {string[]}
 */
export function longestFirst(words) {
  return [...new Set(words)].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
}

/** Every word a reader of the concept accepts, variants included, longest first. @param {string} name @returns {string[]} */
export function readWords(name) {
  const { words, variants = [] } = conceptOf(name);
  return longestFirst([...words, ...variants.map(([variant]) => variant)]);
}

/**
 * A non-capturing regex group source that matches every word of the concept, each escaped, longest first, without anchors
 * (the caller anchors it).
 * @param {string} name @returns {string}
 */
export function alternation(name) {
  return `(?:${readWords(name).map(escape).join('|')})`;
}
