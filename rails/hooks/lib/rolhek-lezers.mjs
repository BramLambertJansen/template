// Read forms of the role gate (spec rolhek-lezen AC-11, AC-13 and AC-14; ADR 0099): one form check for the reviewer's
// read list and for `leestAlleen` (AC-17, AC-18), so that a form the reviewer may use counts as reading for every role.
// Pure; the caller checks paths (the reviewer with `ctx.gevolgd`, AC-11), because for starting the path does not matter
// (AC-17).

/** @typedef {{ word: string, pattern: string, raw: string, expands: boolean }} Woord a word with its forms from `Command` */

// A positional word may also be a ref with `~` or `^` (`HEAD~1`, `HEAD^:pad`).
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
export function pathspecBinnen(word) {
  return SAFE_PATHSPEC.test(word) && !/^[-/~:]/.test(word) && !word.split(/[/:]/).includes('..');
}

/** A path per AC-8 with a quoted glob character (`Command.patterns`), so that git applies the glob and not bash. @param {Woord} woord */
function pathspecAangehaald({ word, pattern }) {
  return pathspecBinnen(word) && !/[*?[]/.test(pattern);
}

const GETAL = /^[0-9]{1,7}$/;
const SED_SCRIPT = /^(?:[0-9]{1,7}|\$)(?:,(?:[0-9]{1,7}|\$))?p$/;
const WC_OPTIE = /^-[lwcm]+$/;
const LS_OPTIE = /^-[1aAlhdrtSRF]+$/;

/**
 * Where the options of a file reader end, or null when the form does not match (AC-11): `wc` with a cluster from
 * `lwcm`; `head` with `-n <N>` or `-<N>`; `tail` also with `-n +<N>`; `sed` only `-n '<a>p'` or `-n '<a>,<b>p'`; `ls`
 * with a cluster from `1aAlhdrtSRF`.
 * @param {string} programma @param {readonly string[]} woorden the words after the program name
 * @returns {number | null}
 */
function optiesEinde(programma, woorden) {
  const [eerste = '', tweede = ''] = woorden;
  switch (programma) {
    case 'wc':
    case 'ls': {
      const optie = programma === 'wc' ? WC_OPTIE : LS_OPTIE;
      const einde = woorden.findIndex((woord) => !optie.test(woord));
      return einde === -1 ? woorden.length : einde;
    }
    case 'head':
    case 'tail':
      return aantalEinde(programma, woorden);
    case 'sed':
      return eerste === '-n' && SED_SCRIPT.test(tweede) ? 2 : null;
    default:
      return null;
  }
}

/** `-n <N>` or `-<N>` (for `tail` also `-n +<N>`); without a count the paths start right away. @param {string} programma @param {readonly string[]} woorden */
function aantalEinde(programma, woorden) {
  const [eerste = '', tweede = ''] = woorden;
  const aantal = programma === 'tail' ? /^\+?[0-9]{1,7}$/ : GETAL;
  if (eerste === '-n' && aantal.test(tweede)) return 2;
  return /^-[0-9]{1,7}$/.test(eerste) ? 1 : 0;
}

/**
 * The path arguments of `wc`, `head`, `tail`, `sed` or `ls` when the form matches (AC-11), otherwise null. After the
 * options (or the sed script) every word with `-` at the start is refused, except one `--`: GNU programs also read an
 * option after a path. No glob character (quoted or not) and no expanded word.
 * @param {string} programma @param {readonly Woord[]} args the words after the program name
 * @returns {string[] | null}
 */
export function lezerPaden(programma, args) {
  if (args.some(({ word, expands }) => expands || /[*?[]/.test(word))) return null;
  const woorden = args.map(({ word }) => word);
  const einde = optiesEinde(programma, woorden);
  if (einde === null) return null;
  const rest = woorden.slice(einde);
  if (rest.filter((woord) => woord === '--').length > 1 || rest.some((woord) => woord.startsWith('-') && woord !== '--')) return null;
  return rest.filter((woord) => woord !== '--');
}

/** The git subcommands with a read form of their own (AC-13, AC-14). */
export const GIT_VORMEN = new Set(['worktree', 'branch', 'tag', 'ls-tree', 'cat-file', 'rev-parse']);

const BRANCH = { flags: ['-r', '-a', '-v', '-vv', '--list', '-l'], values: ['--merged', '--no-merged', '--contains'] };
const TAG = { flags: ['--list', '-l'], values: ['--contains', '--points-at'] };
const LS_TREE = new Set(['-r', '-t', '-d', '-l', '--long', '--name-only', '--name-status', '--full-name', '--full-tree']);
const CAT_FILE = new Set(['-s', '-t', '-e', '-p']);
const REV_PARSE = new Set(['--show-toplevel', '--show-prefix', '--show-cdup', '--is-inside-work-tree', '--abbrev-ref', '--short',
  '--verify', '--symbolic-full-name']);

/**
 * A read form of `git worktree|branch|tag|ls-tree|cat-file|rev-parse` (AC-13, AC-14); any other word or an expanded
 * word is no read form.
 * @param {string} subcommando @param {readonly Woord[]} args the words after the subcommand
 */
export function gitLeesvorm(subcommando, args) {
  if (args.some(({ expands }) => expands)) return false;
  const woorden = args.map(({ word }) => word);
  switch (subcommando) {
    case 'worktree':
      return woorden[0] === 'list' && (woorden.length === 1 || (woorden.length === 2 && woorden[1] === '--porcelain'));
    case 'branch':
      return lijstVorm(args, BRANCH);
    case 'tag':
      return lijstVorm(args, TAG);
    case 'ls-tree':
      return lsTreeVorm(args);
    case 'cat-file':
      return woorden.length === 2 && CAT_FILE.has(woorden[0] ?? '') && insideRepo(woorden[1] ?? '');
    case 'rev-parse':
      return woorden.every((woord) => REV_PARSE.has(woord) || (!woord.startsWith('-') && insideRepo(woord)));
    default:
      return false;
  }
}

/**
 * `git branch` and `git tag` that only list: fixed flags, a value option with a ref per `insideRepo`, and a single word
 * only after `--list` or `-l` (a pattern; without `--list` it creates a branch or tag).
 * @param {readonly Woord[]} args @param {{ flags: string[], values: string[] }} vorm
 */
function lijstVorm(args, { flags, values }) {
  let lijst = false;
  for (let index = 0; index < args.length; index += 1) {
    const woord = args[index] ?? { word: '', pattern: '', raw: '', expands: false };
    if (flags.includes(woord.word)) lijst ||= woord.word === '--list' || woord.word === '-l';
    else if (values.includes(woord.word)) {
      const ref = args[index + 1]?.word ?? '';
      if (ref.startsWith('-') || !insideRepo(ref)) return false;
      index += 1;
    } else if (!lijst || !lijstPatroon(woord)) return false;
  }
  return true;
}

/**
 * A pattern of `git branch --list` or `git tag --list`: characters from `[A-Za-z0-9_./*-]`, not with `-` at the start,
 * and a `*` only quoted (`Command.patterns`), otherwise bash expands it to file names.
 * @param {Woord} woord
 */
function lijstPatroon({ word, pattern }) {
  return /^[A-Za-z0-9_./*-]+$/.test(word) && !word.startsWith('-') && !pattern.includes('*');
}

/**
 * `git ls-tree` with fixed flags, exactly one tree-ish per `insideRepo` and then paths per AC-8 (single or after `--`).
 * @param {readonly Woord[]} args
 */
function lsTreeVorm(args) {
  const streep = args.findIndex(({ word }) => word === '--');
  const voor = streep === -1 ? args : args.slice(0, streep);
  const na = streep === -1 ? [] : args.slice(streep + 1);
  if (voor.some(({ word }) => word.startsWith('-') && !LS_TREE.has(word))) return false;
  const [treeIsh, ...paden] = voor.filter(({ word }) => !word.startsWith('-'));
  if (treeIsh === undefined || !insideRepo(treeIsh.word)) return false;
  return [...paden, ...na].every(pathspecAangehaald);
}
