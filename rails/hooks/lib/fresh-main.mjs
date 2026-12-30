// New work starts from a fresh main (framework §8): a command that creates a new local branch starts from
// `origin/main` and fetches it first in the same command, joined with `&&` only. The role gate uses no network;
// because of the `&&` no branch comes into being when the fetch fails. Holds for every role, in the template and in
// every app. The message names only the form with `switch --no-track -c` (ADR 0083 point 1); the other forms
// (`checkout -b`, `git branch`, `worktree add -b`) stay allowed, only the text does not name them.
import { gitSubcommand, launchedCommands, programName, splitCommand, tokenize } from './shell.mjs';

export const FRESH_MAIN_MESSAGE =
  'new work starts from a fresh main: `git fetch origin main && git switch --no-track -c <name> origin/main` in one ' +
  'command (framework §8). The owner creates a branch on another base.';

// Keywords before a command (`{ git …; }`, `! git …`, `if git …`); the command after them counts as usual.
const SHELL_KEYWORDS = new Set(['{', '!', 'if', 'then', 'elif', 'else', 'do', 'while', 'until']);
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
function segments(command, old = false) {
  /** @type {Segment[]} */
  const found = [];
  /** @type {Segment} */
  let current = { words: [], before: null };
  let skipNext = false;
  for (const token of tokenize(command, [], old)) {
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
 * `git worktree add [-b|-B <name>] <path> [start]`. Without `-b`/`-B`/`--detach` and without a start, git itself
 * creates a branch named after the path, from HEAD; `--orphan` creates one without history.
 * @param {readonly string[]} args the words after `add`
 * @returns {string | null}
 */
function worktreeStart(args) {
  // `--reason` with its value in the next word, also shortened; that value is no start point.
  const reason = (/** @type {string} */ arg) => !arg.includes('=') && abbreviates(arg, '--reason', 3);
  const words = args.filter((arg, index) => !reason(arg) && !reason(args[index - 1] ?? ''));
  const { creates, operands } = createOperands(words, { short: /[bB]/, long: /^--orp/ });
  if (creates) return operands[1] ?? 'HEAD';
  if (words.some((arg) => /^--det/.test(arg) || /^-[a-zA-Z]*d/.test(arg))) return null;
  return operands.length === 1 ? 'HEAD' : null;
}

// The names git completes to main, and to origin/main (refs/remotes/origin/HEAD points there, so its names count too).
export const MAIN_NAMES = ['main', 'heads/main', 'refs/heads/main'];
export const ORIGIN_MAIN_NAMES = [
  ...['origin/main', 'remotes/origin/main', 'refs/remotes/origin/main'],
  ...['origin', 'origin/head', 'remotes/origin', 'remotes/origin/head', 'refs/remotes/origin', 'refs/remotes/origin/head'],
  ...['refs/origin/main', 'refs/origin/head'],
];

/**
 * Whether the destination of a refspec, also a pattern, can be one of `names`; capitals do not count.
 * @param {string} spec @param {readonly string[]} names
 */
export function canName(spec, names) {
  const destination = spec.slice(spec.lastIndexOf(':') + 1).replace(/^\+/, '');
  // Adjacent stars are one: each `.*` more is another place to backtrack to.
  const parts = destination.split(/\*+/).map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`^${parts.join('.*')}$`, 'i');
  return names.some((name) => pattern.test(name));
}

/**
 * `arg` is `full` or an abbreviation of it from `min` characters on (git accepts a unique prefix), with or without `=value`.
 * @param {string} arg @param {string} full @param {number} min
 */
export function abbreviates(arg, full, min) {
  const name = arg.split('=')[0] ?? '';
  return name.length >= min && full.startsWith(name);
}

// What `git branch` and `git tag` do with a word: the long options whose value can be the next word, those that surely
// take none, the short forms of both, and the forms with which the command names nothing new. A list option can be
// taken back by `--no-list`, and another one by a form of `UNDOES`: then the command counts as one that names.
const FILTERS = ['--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--delete'];
const UNDOES = ['--no-points-at', '--no-set-upstream-to', '--no-delete', '--no-verify'];
const BRANCH_WORDS = {
  takes: ['--sort', '--format', '--set-upstream-to'],
  takesShort: /^-[^-u]*u$/,
  flags: ['--force', '--quiet', '--track', '--verbose', '--create-reflog', '--ignore-case', '--move', '--copy', '--color', '--column', '--abbrev'],
  flagsShort: /^-(?:[aCcDdfilMmqrtv]+|[^-]*[tu].+)$/,
  reads: /^-[^-ut]*[dDu]/,
  lists: /^-[^-ut]*l/,
  readsLong: [...FILTERS, '--set-upstream-to'],
};
const TAG_WORDS = {
  takes: ['--message', '--file', '--local-user', '--cleanup', '--sort', '--format', '--trailer'],
  takesShort: /^-[^-mFu]*[mFu]$/,
  flags: ['--annotate', '--sign', '--force', '--edit', '--create-reflog', '--ignore-case', '--color', '--column'],
  flagsShort: /^-(?:[aefis]+|[^-]*[mFu].+)$/,
  reads: /^-[^-mFu]*[dnv]/,
  lists: /^-[^-mFu]*l/,
  readsLong: [...FILTERS, '--verify', '--set-upstream-to'],
};

/**
 * The options and the other words of `git branch` or `git tag`. A word behind an option that is not known may be its
 * value: it is `unsure`.
 * @param {readonly string[]} rest @param {typeof BRANCH_WORDS} kind
 */
function nameWords(rest, kind) {
  /** @type {string[]} */
  const options = [];
  /** @type {{ word: string, unsure: boolean }[]} */
  const operands = [];
  let unsure = false;
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? '';
    if (arg === '--') {
      operands.push(...rest.slice(index + 1).map((word) => ({ word, unsure: false })));
      break;
    }
    if (!arg.startsWith('-')) operands.push({ word: arg, unsure });
    else options.push(arg);
    const takes = kind.takesShort.test(arg) || (!arg.includes('=') && kind.takes.some((full) => abbreviates(arg, full, 4)));
    unsure = arg.startsWith('-') && !takes && !isFlag(arg, kind);
    if (takes) index += 1;
  }
  return { options, operands };
}

/** An option that surely takes no value from the next word. @param {string} arg @param {typeof BRANCH_WORDS} kind */
function isFlag(arg, kind) {
  if (!arg.startsWith('--')) return kind.flagsShort.test(arg);
  return arg.includes('=') || arg.startsWith('--no-') || kind.flags.some((full) => abbreviates(arg, full, 4));
}

/** Whether the command only reads or changes what it names. @param {readonly string[]} options @param {typeof BRANCH_WORDS} kind */
function readsOnly(options, kind) {
  if (options.some((arg) => UNDOES.some((full) => abbreviates(arg, full, 6)))) return false;
  if (options.some((arg) => kind.reads.test(arg) || kind.readsLong.some((full) => abbreviates(arg, full, 4)))) return true;
  let lists = false;
  for (const arg of options) {
    if (kind.lists.test(arg) || abbreviates(arg, '--list', 4)) lists = true;
    else if (abbreviates(arg, '--no-list', 6)) lists = false;
  }
  return lists;
}

/** The options of `git branch` and its other words, without the values of options. @param {readonly string[]} rest */
export function branchWords(rest) {
  const { options, operands } = nameWords(rest, BRANCH_WORDS);
  return { options, operands: operands.map(({ word }) => word) };
}

/**
 * The names `git branch` or `git tag` creates or renames to: every word that is not surely something else.
 * @param {string} subcommand @param {readonly string[]} rest
 */
function createdNames(subcommand, rest) {
  const kind = subcommand === 'branch' ? BRANCH_WORDS : TAG_WORDS;
  const { options, operands } = nameWords(rest, kind);
  if (readsOnly(options, kind)) return [];
  const renames = subcommand === 'branch' && branchActions(options).renames;
  const sure = operands.findIndex(({ unsure }) => !unsure);
  return operands.slice(0, renames || sure < 0 ? operands.length : sure + 1).map(({ word }) => word);
}

/**
 * The value of the option that makes a branch: attached to the letter or the long name, or the next word.
 * @param {readonly string[]} rest @param {{ short: RegExp, long: readonly [string, number][] }} flags
 */
function optionNames(rest, { short, long }) {
  return rest.flatMap((arg, index) => {
    const next = rest[index + 1] ?? '';
    if (long.some(([full, min]) => abbreviates(arg, full, min))) return [arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : next];
    const attached = short.exec(arg)?.[1];
    return attached === undefined ? [] : [attached || next];
  });
}

/**
 * The names `git checkout` or `git switch` gives: by an option, or with `--track` from the name of the remote branch.
 * @param {string} subcommand @param {readonly string[]} rest
 */
function switchedNames(subcommand, rest) {
  const checkout = subcommand === 'checkout';
  const named = optionNames(rest, checkout
    ? { short: /^-[^-bB]*[bB](.*)$/, long: [['--orphan', 4]] }
    : { short: /^-[^-cC]*[cC](.*)$/, long: [['--orphan', 4], ['--create', 4], ['--force-create', 8]] });
  if (named.length > 0 || !rest.some((arg) => /^-[^-]*t/.test(arg) || abbreviates(arg, '--track', 3))) return named;
  return rest.map((word) => word.replace(/^(?:refs\/)?(?:remotes\/)?[^/]+\//, ''));
}

/**
 * The names a git command gives to a branch or tag.
 * @param {string} subcommand @param {readonly string[]} rest
 * @returns {string[]}
 */
export function givenNames(subcommand, rest) {
  if (subcommand === 'branch' || subcommand === 'tag') return createdNames(subcommand, rest);
  if (subcommand === 'checkout' || subcommand === 'switch') return switchedNames(subcommand, rest);
  if (subcommand === 'stash') return rest[0] === 'branch' ? rest.slice(1, 2) : [];
  const adds = subcommand === 'worktree' && rest[0] === 'add';
  return adds ? optionNames(rest.slice(1), { short: /^-[^-bB]*[bB](.*)$/, long: [] }) : [];
}

/**
 * Whether a rename (`-m`, `--move`) or copy (`-c`, `--copy`) is set and not taken back by a later `--no-` form. The
 * capital letter is an option of its own, which that form leaves.
 * @param {readonly string[]} rest
 * @param {{ short: string, long: string, min: number }} option
 */
function renamesBy(rest, { short, long, min }) {
  let set = false;
  let capital = false;
  for (const arg of rest) {
    const letters = /^-[^-]/.test(arg) ? (arg.slice(1).split('u')[0] ?? '') : '';
    capital ||= letters.includes(short.toUpperCase());
    if (letters.includes(short) || abbreviates(arg, long, min)) set = true;
    else if (abbreviates(arg, `--no-${long.slice(2)}`, min + 3)) set = false;
  }
  return set || capital;
}

/**
 * What a `git branch` command does with an existing branch: a force, a delete, a rename or copy. A letter counts
 * anywhere in a cluster, but not in the value of `-u`; a long option also shortened.
 * @param {readonly string[]} rest
 * @returns {{ forces: boolean, deletes: boolean, renames: boolean }}
 */
export function branchActions(rest) {
  const letters = rest.filter((arg) => /^-[^-]/.test(arg)).map((arg) => arg.slice(1).split('u')[0]).join('');
  /** @param {string} full @param {number} min */
  const long = (full, min) => rest.some((arg) => abbreviates(arg, full, min));
  return {
    forces: letters.includes('f') || long('--force', 5),
    deletes: /[dD]/.test(letters) || long('--delete', 3),
    renames:
      renamesBy(rest, { short: 'm', long: '--move', min: 4 }) || renamesBy(rest, { short: 'c', long: '--copy', min: 5 }),
  };
}

/**
 * `git branch`: a force resets the branch, whatever else stands there, unless it deletes, renames or copies; without a
 * force only a command with no other action creates one.
 * @param {readonly string[]} rest
 * @returns {string | null}
 */
function branchStart(rest) {
  const { options, operands } = branchWords(rest);
  if (operands.length === 0) return null;
  const { forces, deletes, renames } = branchActions(options);
  const other = options.some((arg) => BRANCH_OTHER_SHORT.test(arg) || BRANCH_OTHER_LONG.test(arg));
  if (other && !(forces && !deletes && !renames)) return null;
  return operands[1] ?? 'HEAD';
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
  return subcommand === 'branch' ? branchStart(rest) : null;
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
 * `looseLines`: a launcher runs git in another directory (`env -C ../x git fetch`) or can return before git is done (`setsid`).
 * @param {Segment} segment
 * @returns {{ subcommand: string, rest: string[], looseLines: boolean } | null}
 */
function gitCall(segment) {
  const words = segment.words.slice(segment.words.findIndex((word) => !SHELL_KEYWORDS.has(word)));
  const { argv, chdir, closed } = splitCommand(words);
  if (programName(argv[0] ?? '') !== 'git') return null;
  const { subcommand, rest } = gitSubcommand(argv.slice(1));
  return { subcommand, rest, looseLines: chdir !== null || closed.includes('setsid') };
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
    // Also behind a package launcher (spec guard-package-launchers); a fetch there does not count as done.
    const launched = launchedCommands(segment.words).map(({ words }) => gitCall({ ...segment, words }));
    if ([git, ...launched].some((call) => startsStale(call, fetched))) found.push(FRESH_MAIN_MESSAGE);
    // After `||` bash skips the fetch when the previous command succeeded; so it does not count.
    if (git !== null && !git.looseLines && fetchesMain(git.subcommand, git.rest)) fetched = segment.before !== '||';
  }
  return found;
}

/** @param {ReturnType<typeof gitCall>} git @param {boolean} fetched */
function startsStale(git, fetched) {
  if (git === null) return false;
  const start = newBranchStart(git.subcommand, git.rest);
  return start !== null && !(fetched && ORIGIN_MAIN.has(start));
}
