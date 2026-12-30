// Read forms of the role gate (spec rolhek-lezen AC-11, AC-13 and AC-14; ADR 0099): one form check for the reviewer's
// read list and for `readsOnly` (AC-17, AC-18), so that a form the reviewer may use counts as reading for every role.
// Pure; the caller checks paths (the reviewer with `ctx.followed`, AC-11), because for starting the path does not matter
// (AC-17).

/** @typedef {{ word: string, pattern: string, raw: string, expands: boolean }} Word a word with its forms from `Command` */

// A positional word may also be a ref with `~` or `^` (`HEAD~1`, `HEAD^:path`).
const SAFE_REF = /^[A-Za-z0-9_./,:~^-]+$/;

/**
 * A single word or path of the reviewer stays inside the repository (reviewer-opties/AC-3): no `/` or `~` at the start
 * and no segment `..`, also not after `<ref>:`, and no URL (`gh pr view <url>` reads another repo). Otherwise
 * `git diff /dev/null .env` (implicitly --no-index) shows a file outside the read rules.
 * @param {string} word
 */
export function insideRepo(word) {
  return SAFE_REF.test(word) && !/^[/~]/.test(word) && !word.includes('://') && !word.split(/[/:]/).includes('..');
}

// rolhek-lezen/AC-8: `insideRepo` plus the glob characters `*`, `?`, `[` and `]`.
const SAFE_PATHSPEC = /^[A-Za-z0-9_./,:~^*?[\]-]+$/;

/** A path or glob inside the repo, without `:` at the start (pathspec magic), `-`, `/` or `~` (rolhek-lezen/AC-8). @param {string} word */
export function pathspecInside(word) {
  return SAFE_PATHSPEC.test(word) && !/^[-/~:]/.test(word) && !word.split(/[/:]/).includes('..');
}

/** A path per AC-8 with a quoted glob character (`Command.patterns`), so that git applies the glob and not bash. @param {Word} word */
function pathspecQuoted({ word, pattern }) {
  return pathspecInside(word) && !/[*?[]/.test(pattern);
}

const NUMBER = /^[0-9]{1,7}$/;
const SED_SCRIPT = /^(?:[0-9]{1,7}|\$)(?:,(?:[0-9]{1,7}|\$))?p$/;
const WC_OPTION = /^-[lwcm]+$/;
const LS_OPTION = /^-[1aAlhdrtSRF]+$/;

/**
 * Where the options of a file reader end, or null when the form does not match (AC-11): `wc` with a cluster from
 * `lwcm`; `head` with `-n <N>` or `-<N>`; `tail` also with `-n +<N>`; `sed` only `-n '<a>p'` or `-n '<a>,<b>p'`; `ls`
 * with a cluster from `1aAlhdrtSRF`.
 * @param {string} program @param {readonly string[]} words the words after the program name
 * @returns {number | null}
 */
function optionsEnd(program, words) {
  const [first = '', second = ''] = words;
  switch (program) {
    case 'wc':
    case 'ls': {
      const option = program === 'wc' ? WC_OPTION : LS_OPTION;
      const end = words.findIndex((word) => !option.test(word));
      return end === -1 ? words.length : end;
    }
    case 'head':
    case 'tail':
      return countEnd(program, words);
    case 'sed':
      return first === '-n' && SED_SCRIPT.test(second) ? 2 : null;
    default:
      return null;
  }
}

/** `-n <N>` or `-<N>` (for `tail` also `-n +<N>`); without a count the paths start right away. @param {string} program @param {readonly string[]} words */
function countEnd(program, words) {
  const [first = '', second = ''] = words;
  const count = program === 'tail' ? /^\+?[0-9]{1,7}$/ : NUMBER;
  if (first === '-n' && count.test(second)) return 2;
  return /^-[0-9]{1,7}$/.test(first) ? 1 : 0;
}

/**
 * The path arguments of `wc`, `head`, `tail`, `sed` or `ls` when the form matches (AC-11), otherwise null. After the
 * options (or the sed script) every word with `-` at the start is refused, except one `--`: GNU programs also read an
 * option after a path. No glob character (quoted or not) and no expanded word.
 * @param {string} program @param {readonly Word[]} args the words after the program name
 * @returns {string[] | null}
 */
export function readerPaths(program, args) {
  if (args.some(({ word, expands }) => expands || /[*?[]/.test(word))) return null;
  const words = args.map(({ word }) => word);
  const end = optionsEnd(program, words);
  if (end === null) return null;
  const rest = words.slice(end);
  if (rest.filter((word) => word === '--').length > 1 || rest.some((word) => word.startsWith('-') && word !== '--')) return null;
  return rest.filter((word) => word !== '--');
}

/** The git subcommands with a read form of their own (AC-13, AC-14). */
export const GIT_FORMS = new Set(['worktree', 'branch', 'tag', 'ls-tree', 'cat-file', 'rev-parse']);

const BRANCH = { flags: ['-r', '-a', '-v', '-vv', '--list', '-l'], values: ['--merged', '--no-merged', '--contains'] };
const TAG = { flags: ['--list', '-l'], values: ['--contains', '--points-at'] };
const LS_TREE = new Set(['-r', '-t', '-d', '-l', '--long', '--name-only', '--name-status', '--full-name', '--full-tree']);
const CAT_FILE = new Set(['-s', '-t', '-e', '-p']);
const REV_PARSE = new Set(['--show-toplevel', '--show-prefix', '--show-cdup', '--is-inside-work-tree', '--abbrev-ref', '--short',
  '--verify', '--symbolic-full-name']);

/**
 * A read form of `git worktree|branch|tag|ls-tree|cat-file|rev-parse` (AC-13, AC-14); any other word or an expanded
 * word is no read form.
 * @param {string} subcommand @param {readonly Word[]} args the words after the subcommand
 */
export function gitReadForm(subcommand, args) {
  if (args.some(({ expands }) => expands)) return false;
  const words = args.map(({ word }) => word);
  switch (subcommand) {
    case 'worktree':
      return words[0] === 'list' && (words.length === 1 || (words.length === 2 && words[1] === '--porcelain'));
    case 'branch':
      return listForm(args, BRANCH);
    case 'tag':
      return listForm(args, TAG);
    case 'ls-tree':
      return lsTreeForm(args);
    case 'cat-file':
      return words.length === 2 && CAT_FILE.has(words[0] ?? '') && insideRepo(words[1] ?? '');
    case 'rev-parse':
      return words.every((word) => REV_PARSE.has(word) || (!word.startsWith('-') && insideRepo(word)));
    default:
      return false;
  }
}

/**
 * `git branch` and `git tag` that only list: fixed flags, a value option with a ref per `insideRepo`, and a single word
 * only after `--list` or `-l` (a pattern; without `--list` it creates a branch or tag).
 * @param {readonly Word[]} args @param {{ flags: string[], values: string[] }} form
 */
function listForm(args, { flags, values }) {
  let list = false;
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index] ?? { word: '', pattern: '', raw: '', expands: false };
    if (flags.includes(word.word)) list ||= word.word === '--list' || word.word === '-l';
    else if (values.includes(word.word)) {
      const ref = args[index + 1]?.word ?? '';
      if (ref.startsWith('-') || !insideRepo(ref)) return false;
      index += 1;
    } else if (!list || !listPattern(word)) return false;
  }
  return true;
}

/**
 * A pattern of `git branch --list` or `git tag --list`: characters from `[A-Za-z0-9_./*-]`, not with `-` at the start,
 * and a `*` only quoted (`Command.patterns`), otherwise bash expands it to file names.
 * @param {Word} word
 */
function listPattern({ word, pattern }) {
  return /^[A-Za-z0-9_./*-]+$/.test(word) && !word.startsWith('-') && !pattern.includes('*');
}

/**
 * `git ls-tree` with fixed flags, exactly one tree-ish per `insideRepo` and then paths per AC-8 (single or after `--`).
 * @param {readonly Word[]} args
 */
function lsTreeForm(args) {
  const dash = args.findIndex(({ word }) => word === '--');
  const before = dash === -1 ? args : args.slice(0, dash);
  const after = dash === -1 ? [] : args.slice(dash + 1);
  if (before.some(({ word }) => word.startsWith('-') && !LS_TREE.has(word))) return false;
  const [treeIsh, ...paths] = before.filter(({ word }) => !word.startsWith('-'));
  if (treeIsh === undefined || !insideRepo(treeIsh.word)) return false;
  return [...paths, ...after].every(pathspecQuoted);
}
