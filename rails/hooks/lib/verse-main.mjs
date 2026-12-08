// New work starts from a fresh main (framework §8): a command that creates a new local branch starts from
// `origin/main` and fetches it first in the same command, joined with `&&` only. The role gate uses no network;
// because of the `&&` no branch comes into being when the fetch fails. Holds for every role, in the template and in
// every app. The message names only the form with `switch --no-track -c` (ADR 0083 point 1); the other forms
// (`checkout -b`, `git branch`, `worktree add -b`) stay allowed, only the text does not name them.
import { gitSubcommand, programName, splitCommand, tokenize } from './shell.mjs';

export const VERSE_MAIN_MELDING =
  'nieuw werk begint vanaf een verse main: `git fetch origin main && git switch --no-track -c <naam> origin/main` in één ' +
  'commando (framework §8). Een branch op een andere basis maakt de eigenaar zelf.';

// Keywords before a command (`{ git …; }`, `! git …`, `if git …`); the command after them counts as usual.
const SHELL_KEYWORDS = new Set(['{', '!', 'if', 'then', 'elif', 'else', 'do', 'while', 'until', 'time']);
const SEPARATORS = new Set([';', '&&', '||', '|', '&', '|&', '\n', '(', ')']);
const ORIGIN_MAIN = new Set(['origin/main', 'refs/remotes/origin/main']);
const MAIN_REFSPECS = new Set(['main', 'refs/heads/main']);
// Options with which `git branch` does something other than create a branch (read, delete, rename, copy, upstream);
// every other option, also formatting such as `--abbrev`, `--sort` or `--column`, keeps it a create (fail closed).
const BRANCH_OTHER_LONG = /^--(?:d|mo|cop|l|al|rem|v|con|no-con|me|no-me|po|sh|se|u|e)/;
const BRANCH_OTHER_SHORT = /^-[a-zA-Z]*[dDmMcClarvu]/;
// Options of `git fetch` with a separate value, and options after which origin/main is not really updated.
const FETCH_VALUE_OPTIONS = new Set(['--depth', '--deepen', '--shallow-since', '--shallow-exclude', '-j', '--jobs',
  '--upload-pack', '--negotiation-tip', '-o', '--server-option', '--filter']);
const FETCH_NO_UPDATE = /^--(?:dr|refm|pref|negotiate-o)/;

/** @typedef {{ words: string[], before: string | null }} Segment */

/**
 * Separate commands with the operator before them (`&&`, `;`, …); redirect targets do not count as a word.
 * @param {string} command
 * @returns {Segment[]}
 */
function segments(command, oud = false) {
  /** @type {Segment[]} */
  const found = [];
  /** @type {Segment} */
  let current = { words: [], before: null };
  let skipNext = false;
  for (const token of tokenize(command, [], oud)) {
    if (token.kind === 'op' && SEPARATORS.has(token.value)) {
      // `&&` followed by a line end or `(` stays `&&`: no command stands between them yet.
      const continues = current.words.length === 0 && current.before !== null && ['\n', '('].includes(token.value);
      if (current.words.length > 0) found.push(current);
      if (!continues) current = { words: [], before: token.value };
    } else if (token.kind === 'op') skipNext = true;
    else if (skipNext) skipNext = false;
    else current.words.push(token.value);
  }
  if (current.words.length > 0) found.push(current);
  return found;
}

/**
 * The name of the new branch is in the option itself (`-cfeat/x`, `--create=feat/x`) or in the next word.
 * @param {readonly string[]} rest
 * @param {{ short: RegExp, long: RegExp }} flags
 * @returns {{ creates: boolean, operands: string[] }}
 */
function createOperands(rest, { short, long }) {
  let creates = false;
  /** @type {string[]} */
  const operands = [];
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? '';
    if (arg === '--') break;
    const shortAt = /^-[^-]/.test(arg) ? arg.slice(1).search(short) : -1;
    const isLong = long.test(arg.split('=')[0] ?? '');
    if (shortAt !== -1 || isLong) {
      creates = true;
      const inline = isLong ? arg.includes('=') : arg.length > shortAt + 2;
      if (!inline) index += 1;
    } else if (!arg.startsWith('-')) operands.push(arg);
  }
  return { creates, operands };
}

/**
 * `git worktree add [-b|-B <naam>] <pad> [start]`. Without `-b`/`-B`/`--detach` and without a start, git creates a
 * branch named after the path itself, from HEAD; `--orphan` creates one without history.
 * @param {readonly string[]} args the words after `add`
 * @returns {string | null}
 */
function worktreeStart(args) {
  const words = args.filter((arg, index) => arg !== '--reason' && args[index - 1] !== '--reason');
  const { creates, operands } = createOperands(words, { short: /[bB]/, long: /^--orp/ });
  if (creates) return operands[1] ?? 'HEAD';
  if (words.some((arg) => /^--det/.test(arg) || /^-[a-zA-Z]*d/.test(arg))) return null;
  return operands.length === 1 ? 'HEAD' : null;
}

/**
 * The start point of a new branch (HEAD when it is missing), or null when the command creates no branch.
 * @param {string} subcommand
 * @param {readonly string[]} rest
 * @returns {string | null}
 */
export function newBranchStart(subcommand, rest) {
  if (subcommand === 'switch') {
    const { creates, operands } = createOperands(rest, { short: /[cC]/, long: /^--(?:cr|force-|orp)/ });
    return creates ? (operands[0] ?? 'HEAD') : null;
  }
  if (subcommand === 'checkout') {
    const { creates, operands } = createOperands(rest, { short: /[bB]/, long: /^--orp/ });
    return creates ? (operands[0] ?? 'HEAD') : null;
  }
  if (subcommand === 'worktree' && rest[0] === 'add') return worktreeStart(rest.slice(1));
  if (subcommand !== 'branch') return null;
  const operands = rest.filter((arg) => !arg.startsWith('-'));
  const other = rest.some((arg) => BRANCH_OTHER_SHORT.test(arg) || BRANCH_OTHER_LONG.test(arg));
  if (operands.length === 0 || other) return null;
  return operands[1] ?? 'HEAD';
}

/**
 * `git fetch origin` or `git fetch origin main`, with only options before or between them.
 * @param {string} subcommand
 * @param {readonly string[]} rest
 */
function fetchesMain(subcommand, rest) {
  if (subcommand !== 'fetch' || rest.some((arg) => FETCH_NO_UPDATE.test(arg))) return false;
  const operands = rest.filter((arg, index) => !arg.startsWith('-') && !FETCH_VALUE_OPTIONS.has(rest[index - 1] ?? ''));
  return operands[0] === 'origin' && operands.slice(1).every((spec) => MAIN_REFSPECS.has(spec));
}

/**
 * @param {Segment} segment
 * @returns {{ subcommand: string, rest: string[] } | null}
 */
function gitCall(segment) {
  const words = segment.words.slice(segment.words.findIndex((word) => !SHELL_KEYWORDS.has(word)));
  const { argv } = splitCommand(withoutTimeout(splitCommand(words).argv));
  if (programName(argv[0] ?? '') !== 'git') return null;
  const { subcommand, rest } = gitSubcommand(argv.slice(1));
  return { subcommand, rest };
}

/**
 * `timeout [opties] <duur> cmd …` → `cmd …`: under WSL a fetch with a timeout is common, and this way a branch
 * command behind timeout does not escape the rule either.
 * @param {readonly string[]} words
 */
function withoutTimeout(words) {
  if (programName(words[0] ?? '') !== 'timeout') return words;
  let index = 1;
  while ((words[index] ?? '').startsWith('-')) index += ['-s', '-k', '--signal', '--kill-after'].includes(words[index] ?? '') ? 2 : 1;
  return words.slice(index + 1);
}

/**
 * Refusals for every command that creates a branch without a fresh origin/main before it.
 * @param {string} command
 * @returns {string[]}
 */
export function staleBranchStart(command) {
  // Both readings of spec rolhek-herstel/AC-4: a refusal in either one counts (review N1).
  return [...new Set([...staleIn(segments(command)), ...staleIn(segments(command, true))])];
}

/** @param {Segment[]} parts @returns {string[]} */
function staleIn(parts) {
  /** @type {string[]} */
  const found = [];
  let fetched = false;
  for (const segment of parts) {
    if (segment.before !== '&&') fetched = false;
    const git = gitCall(segment);
    if (git === null) continue;
    const start = newBranchStart(git.subcommand, git.rest);
    if (start !== null && !(fetched && ORIGIN_MAIN.has(start))) found.push(VERSE_MAIN_MELDING);
    // After `||` bash skips the fetch when the previous command succeeded; so it does not count.
    if (fetchesMain(git.subcommand, git.rest)) fetched = segment.before !== '||';
  }
  return found;
}
