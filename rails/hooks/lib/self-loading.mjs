// Self-loading paths (ADR 0071 point 2, spec rolhek-vooraf AC-3): what Claude Code, git or pnpm loads or runs itself
// (`.git/**`, the hook stubs, `.claude/settings.json`, `lefthook.yml`, `.pnpmfile.cjs`). A write there can switch off
// the role gate itself; that is why it checks these paths up front, on every word of the command.
import path from 'node:path';
import { refuse } from './refusal-rules.mjs';
import { gitSubcommand, globTextRegex, programName } from './shell.mjs';

// Reading without writing; `sed` only without `-i`/`--in-place` (AC-3).
const READ_LIST = new Set(['cat', 'head', 'tail', 'ls', 'stat', 'wc', 'diff', 'grep', 'rg', 'jq']);
// Git subcommands that write the worktree (AC-3).
const GIT_WORKTREE = new Set([
  'checkout', 'switch', 'restore', 'reset', 'stash', 'apply', 'am', 'cherry-pick', 'merge', 'pull', 'rebase', 'revert',
  'read-tree', 'checkout-index',
]);
// Git subcommands that do not write the worktree (AC-3); only their write options count. Every other subcommand
// (`merge-file`, `clone`, `submodule`, `bundle`, an unknown or new subcommand) checks every word, fail closed.
const GIT_READ = new Set([
  'status', 'log', 'show', 'diff', 'diff-tree', 'diff-index', 'diff-files', 'grep', 'blame', 'ls-files', 'ls-tree', 'ls-remote',
  'rev-parse', 'rev-list', 'cat-file', 'fetch', 'push', 'branch', 'add', 'commit', 'remote', 'describe', 'shortlog', 'reflog',
  'for-each-ref', 'merge-base', 'name-rev', 'format-patch', 'var', 'version', 'help', 'check-ignore', 'check-attr',
  'count-objects', 'show-ref', 'whatchanged', 'range-diff',
  // R-ROLE-08 already refuses writing with `git config` separately (only reading is allowed).
  'config',
]);
// Only these take paths (after `--`); with `apply`, `am`, `stash` … a word after `--` is a patch or something else.
const PATH_SUBCOMMAND = new Set(['checkout', 'restore', 'checkout-index', 'reset']);
// With these subcommands every word without `-` is a path (there are no refs as single words).
const ONLY_PATHS = new Set(['restore', 'checkout-index']);
const GLOB = /[*?[]/;
// Characters that occur in a path; the rest separates (quotes, brackets, `=`, commas in `node -e` text).
const SEPARATOR = /[^\w./*?[\]@+~-]+/;

/**
 * @typedef {{ root: string, cwd: string, cwdUnknown?: boolean, clean?: boolean, config: { selfLoading?: readonly string[] | undefined } }} SelfCtx
 * `clean`: `Command.clean` of the segment; a glob class then reads broadly (`globTextRegex`, review B3, #622).
 * @typedef {{ deny: string[], ask: string[] }} SelfDecision
 */

/** @param {string} glob */
function base(glob) {
  return glob.replace(/\/\*\*$/, '');
}

/**
 * A glob word as a regular expression per path part; `*`, `?` and `[…]` do not match a leading `.` (bash without
 * dotglob). A class as bash reads it, also with POSIX classes (AC-3, #618); without a closing `]` the `[` is literal
 * (spec rolhek-vooraf AC-2 (c), #622). `clean`: the command had a `\`, `'` or `"`; a class can then match any character
 * (review B3, owner decision 7 November 2026, `globTextRegex`).
 * @param {string} piece @param {boolean} [clean]
 */
function pieceRegex(piece, clean = false) {
  const before = GLOB.test(piece[0] ?? '') ? '(?!\\.)' : '';
  const { regex } = globTextRegex(piece, { char: pieceChar, each: '[^/]', wildcard: '[\\s\\S]*', clean });
  return new RegExp(`^${before}${regex}$`, 'i');
}

/** One character outside a class: `*`, `?` or literal. @param {string} char */
function pieceChar(char) {
  if (char === '*') return '[^/]*';
  if (char === '?') return '[^/]';
  return char.replace(/[.+^${}()|\\[\]]/g, '\\$&');
}

/**
 * The self-loading pattern `rel` points to, or null. A plain word points to the path itself or the directory of a
 * `/**` pattern; a glob points to it when bash can make it match such a path. Case does not count (`.Git` on macOS).
 * `clean`: see `pieceRegex` (review B3, #622).
 * @param {string} rel @param {readonly string[]} list @param {boolean} [clean]
 */
export function selfLoadingPattern(rel, list, clean = false) {
  const except = list.filter((item) => item.startsWith('!')).map((item) => item.slice(1));
  const pieces = rel.split('/');
  for (const pattern of list.filter((item) => !item.startsWith('!'))) {
    const under = pattern.endsWith('/**');
    const target = base(pattern).split('/');
    if (pieces.length < target.length || (!under && pieces.length !== target.length)) continue;
    if (!target.every((piece, index) => pieceRegex(pieces[index] ?? '', clean).test(piece))) continue;
    const excepted = except.some((exception) => {
      const map = base(exception).split('/');
      return pieces.length >= map.length && map.every((piece, index) => (pieces[index] ?? '').toLowerCase() === piece.toLowerCase());
    });
    if (!excepted) return pattern;
  }
  return null;
}

/** Repo-relative path of a word, or null when it is outside the repository. @param {string} word @param {SelfCtx} ctx */
function relative(word, ctx) {
  const absolute = path.posix.resolve(ctx.cwd, word.replace(/^~(?=\/|$)/, '/~'));
  const rel = path.posix.relative(ctx.root, absolute);
  return rel === '' || rel.startsWith('..') || path.posix.isAbsolute(rel) ? null : rel;
}

/**
 * A word as a path: git pathspec magic (`:/x`, `:(top)x`, `:!x`) points from the root of the repository.
 * @param {string} part @param {SelfCtx} ctx
 */
function pathOf(part, ctx) {
  const magic = /^:(?:\([^)]*\)|[/!^]*)/.exec(part);
  if (magic === null) return relative(part, ctx);
  return relative(path.posix.join(ctx.root, part.slice(magic[0].length)), ctx);
}

/** The self-loading paths these words point to. @param {readonly string[]} words @param {SelfCtx} ctx */
function targets(words, ctx) {
  const list = ctx.config.selfLoading ?? [];
  const found = new Set();
  for (const word of words)
    for (const part of [word, ...word.split(SEPARATOR)]) {
      const rel = part === '' ? null : pathOf(part, ctx);
      if (rel !== null && selfLoadingPattern(rel, list, ctx.clean) !== null) found.add(rel);
    }
  return [...found];
}

/**
 * `sed` writes with `-i`/`--in-place`, with a script from a file (`-f`) and with the command `w`/`W` (`s/a/b/w x`, `w x`).
 * @param {readonly string[]} args
 */
function sedWrites(args) {
  if (args.some((arg) => /^(?:-[^-]*[if]|--in-place|--file)/.test(arg))) return true;
  // The script: the values of `-e`/`--expression`, otherwise the first word without `-`. Any `w`, `W` or `e` in it can
  // write or start a command (`s|a|b|w x`, `$!w x`, `e cp …`, `s/a/b/e`); fail closed, also on a literal e.
  const scripts = args.flatMap((arg, index) => {
    if (/^--e[a-z]*=/.test(arg)) return [arg.slice(arg.indexOf('=') + 1)];
    if (/^-[^-]*e./.test(arg)) return [arg.slice(arg.indexOf('e') + 1)];
    const previous = args[index - 1] ?? '';
    return /^-[^-]*e$/.test(previous) || /^--e[a-z]*$/.test(previous) ? [arg] : [];
  });
  const script = scripts.length > 0 ? scripts : args.filter((arg) => !arg.startsWith('-')).slice(0, 1);
  return script.some((text) => /[wWe]/.test(text));
}

/**
 * Words the program can write: for a read program none (only the redirects), for git outside the worktree only the
 * values of write options (`--output=…`, `-o …`, `--output-directory …`).
 * @param {readonly string[]} argv
 */
function writeWords(argv) {
  const name = programName(argv[0] ?? '');
  const args = argv.slice(1);
  if (name === 'sed' && !sedWrites(args)) return [];
  if (READ_LIST.has(name)) return [];
  if (name !== 'git') return argv.slice(1);
  const { subcommand, rest } = gitSubcommand(args);
  // `git archive` writes its `-o` file and counts every word; an attached value (`-o.git/x`) is a word of its own too.
  if (!GIT_READ.has(subcommand)) return subcommand === 'archive' ? [...args, ...rest.flatMap(onOFixed)] : args;
  return rest.flatMap((arg, index) => {
    if (/^--o[a-z-]*=/.test(arg)) return [arg.slice(arg.indexOf('=') + 1)];
    const previous = rest[index - 1] ?? '';
    return /^-[^-]*o$/.test(previous) || /^--o[a-z-]*$/.test(previous) ? [arg] : onOFixed(arg);
  });
}

/** The value attached to `-o` in a short option (`-o.git/x`, `-ko.git/x`). @param {string} arg @returns {string[]} */
function onOFixed(arg) {
  const value = /^-[^-o]*o(.+)$/.exec(arg)?.[1];
  return value === undefined ? [] : [value];
}

/**
 * `git restore --staged` without `--worktree` touches only the index (also `-S` and an abbreviation such as `--stag`).
 * @param {readonly string[]} options the words before `--`
 */
function onlyIndex(options) {
  const index = options.some((arg) => /^--stag/.test(arg) || /^-[^-]*S/.test(arg));
  const worktree = options.some((arg) => /^--wor/.test(arg) || /^-[^-]*W/.test(arg));
  return index && !worktree;
}

/**
 * A literal path in the repository that is not self-loading and contains none either (`.`, `.claude` do not count).
 * @param {string} path @param {SelfCtx} ctx
 */
function explicitOutside(path, ctx) {
  const rel = GLOB.test(path) || path.startsWith(':') || path.includes('\\') ? null : relative(path, ctx);
  if (rel === null || targets([path], ctx).length > 0) return false;
  return !(ctx.config.selfLoading ?? []).some((pattern) => !pattern.startsWith('!') && base(pattern).toLowerCase().startsWith(`${rel.toLowerCase()}/`));
}

/**
 * A git subcommand that writes the worktree is allowed for a subagent only with explicit paths outside the self-loading
 * list (`git checkout -- src/x.ts`).
 * @param {readonly string[]} argv @param {SelfCtx} ctx
 */
function gitWorktreeWithoutPaths(argv, ctx) {
  // `git -C /elders …` writes another repository; `targets` checks the paths themselves.
  if (programName(argv[0] ?? '') !== 'git' || relative(ctx.cwd, ctx) === null && ctx.cwd !== ctx.root) return null;
  const { subcommand, rest } = gitSubcommand(argv.slice(1));
  if (!GIT_WORKTREE.has(subcommand) || withoutWorktreePaths(subcommand, rest, ctx)) return null;
  const paths = gitPaths(subcommand, rest);
  return paths.length > 0 && paths.every((path) => explicitOutside(path, ctx)) ? null : subcommand;
}

/**
 * A branch switch without paths (`git switch -c x`, `git checkout feat/x`; AC-6, fresh main) only puts down committed
 * content; `git restore --staged` touches only the index.
 * @param {string} subcommand @param {readonly string[]} rest @param {SelfCtx} ctx
 */
function withoutWorktreePaths(subcommand, rest, ctx) {
  const separator = rest.indexOf('--');
  if (rest.some((arg) => arg.startsWith('--pathspec-f'))) return false;
  if (subcommand === 'switch') return true;
  const loose = rest.filter((arg) => !arg.startsWith('-'));
  // `git checkout .` or `git checkout .claude` is a path, not a branch: only a word that cannot be a self-loading path
  // or a directory above one counts as a branch switch.
  if (subcommand === 'checkout') return separator < 0 && loose.length <= 1 && loose.every((word) => !canTouchSelfLoading(word, ctx));
  return subcommand === 'restore' && onlyIndex(separator >= 0 ? rest.slice(0, separator) : rest);
}

/** A word that (through a glob, pathspec magic or as a directory above) can hit a self-loading path. @param {string} word @param {SelfCtx} ctx */
function canTouchSelfLoading(word, ctx) {
  return GLOB.test(word) || word.startsWith(':') || word.includes('\\') || targets([word], ctx).length > 0 || aboveSelfLoading(word, ctx);
}

/** The paths the command names: after `--`, or the single words where git reads them as a path. @param {string} subcommand @param {readonly string[]} rest */
function gitPaths(subcommand, rest) {
  if (!PATH_SUBCOMMAND.has(subcommand) || rest.some((arg) => arg.startsWith('--pathspec-f'))) return [];
  const separator = rest.indexOf('--');
  if (separator >= 0) return rest.slice(separator + 1);
  const loose = rest.filter((arg) => !arg.startsWith('-'));
  if (ONLY_PATHS.has(subcommand)) return loose;
  return subcommand === 'checkout' ? loose.slice(1) : [];
}

/**
 * `git -C <directory>` moves where the paths apply; `--work-tree`/`--git-dir` move the worktree itself (then the check fails closed).
 * @param {readonly string[]} argv @param {SelfCtx} ctx
 * @returns {{ ctx: SelfCtx, rerouted: boolean }}
 */
function gitWorktree(argv, ctx) {
  if (programName(argv[0] ?? '') !== 'git') return { ctx, rerouted: false };
  let cwd = ctx.cwd;
  let rerouted = false;
  for (let index = 1; index < argv.length && (argv[index] ?? '').startsWith('-'); index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '-C') cwd = path.posix.resolve(cwd, argv[(index += 1)] ?? '');
    else if (/^--(?:work-tree|git-dir)/.test(arg)) {
      rerouted = true;
      if (!arg.includes('=')) index += 1;
    } else if (['-c', '--namespace', '--exec-path'].includes(arg)) index += 1;
  }
  return { ctx: { ...ctx, cwd }, rerouted };
}

const COPY = new Set(['cp', 'rsync', 'install', 'ln']);
// A source name that can itself become a self-loading path or a directory above one.
const RISK_NAME = new Set(['.', '.git', '.claude', 'hooks', 'settings.json', 'lefthook.yml', '.pnpmfile.cjs']);
// Extractors: the target is the option value or, without it, the current directory.
const UNWRAP = [
  { names: ['tar', 'bsdtar'], extracts: /^(?:-[a-zA-Z]*x|--extract|--get)/, target: /^(?:-C|--directory|--cd)/ },
  { names: ['unzip'], extracts: /./, target: /^-d$/ },
  { names: ['cpio'], extracts: /^(?:-[a-zA-Z]*i|--extract)/, target: /^(?:-D|--directory)/ },
  { names: ['pax'], extracts: /^-[a-zA-Z]*r/, target: /(?!)/ },
  { names: ['ar'], extracts: /^-[a-zA-Z]*x/, target: /^--output/ },
];
// Deleting or moving: every source that is a directory above self-loading paths can replace them (`mv .claude /tmp/o`).
const WIPE = new Set(['rm', 'rmdir', 'mv', 'shred', 'unlink']);

/**
 * The target of an extractor, or undefined when the program is no extractor.
 * @param {string} name @param {{ args: readonly string[], loose: readonly string[], value: (option: RegExp) => string | null }} command
 * @returns {string[] | undefined}
 */
function unwrapTarget(name, { args, loose, value }) {
  const unwrap = UNWRAP.find((kind) => kind.names.includes(name));
  // `tar xf x.tar`, `ar x lib.a`: the first word may be an option cluster without `-`.
  const withoutDash = /^[a-zA-Z]*x[a-zA-Z]*$/.test(args[0] ?? '') && name !== 'unzip';
  if (unwrap !== undefined) return withoutDash || args.some((arg) => unwrap.extracts.test(arg)) ? [value(unwrap.target) ?? '.'] : [];
  if (/^7z[a-z]?$/.test(name)) return ['x', 'e'].includes(loose[0] ?? '') ? [value(/^-o/) ?? '.'] : [];
  return undefined;
}

/** The start paths of `find` with `-delete` or `-exec` (without a path: the current directory). @param {readonly string[]} args */
function findPaths(args) {
  if (!args.some((arg) => /^-(?:delete|exec|execdir|ok|okdir)$/.test(arg))) return [];
  const first = args.findIndex((arg) => arg.startsWith('-'));
  const paths = first < 0 ? args : args.slice(0, first);
  return paths.length > 0 ? [...paths] : ['.'];
}

/**
 * Target directories of copying, moving and extracting (`cp -r /tmp/x/. .`, `mv /tmp/x .claude`, `tar -x -C .claude`,
 * `unzip -o x.zip`, `7z x x.zip`), and what `rm`, `mv` or `find -delete` deletes.
 * @param {readonly string[]} argv
 * @returns {string[]}
 */
function mapTargets(argv) {
  const name = programName(argv[0] ?? '');
  const args = argv.slice(1);
  const loose = args.filter((arg) => !arg.startsWith('-'));
  const value = (/** @type {RegExp} */ option) => {
    const index = args.findIndex((arg) => option.test(arg));
    if (index < 0) return null;
    const arg = args[index] ?? '';
    if (arg.includes('=')) return arg.slice(arg.indexOf('=') + 1);
    return /^-[a-zA-Z]$/.test(arg) || arg.startsWith('--') ? args[index + 1] ?? null : arg.slice(2);
  };
  const unwrap = unwrapTarget(name, { args, loose, value });
  if (unwrap !== undefined) return unwrap;
  if (name === 'find') return findPaths(args);
  // `-t map`, `-tmap` and `--target-directory=map`: then all single words are sources.
  const targetOption = value(/^(?:-t|--target-directory)/);
  if (WIPE.has(name)) return targetOption === null ? loose : [...loose, targetOption];
  if (!COPY.has(name)) return [];
  const sources = targetOption === null ? loose.slice(0, -1) : loose;
  const recursive = args.some((arg) => /^(?:-[a-zA-Z]*[rRa]|--recursive|--archive)/.test(arg));
  const risk = recursive || sources.some((source) => RISK_NAME.has(path.posix.basename(source)));
  const target = targetOption ?? loose.at(-1);
  return risk && target !== undefined ? [target] : [];
}

/** A directory above (or equal to) a self-loading path, the root included. @param {string} target @param {SelfCtx} ctx */
function aboveSelfLoading(target, ctx) {
  const absolute = path.posix.resolve(ctx.cwd, target);
  const rel = path.posix.relative(ctx.root, absolute);
  // `rm -rf ..` or `/`: a directory above the repository contains all self-loading paths too.
  if (rel.split('/').every((piece) => piece === '..')) return true;
  if (rel.startsWith('..') || path.posix.isAbsolute(rel)) return false;
  return (ctx.config.selfLoading ?? []).some((pattern) =>
    !pattern.startsWith('!') && (rel === '' || base(pattern).toLowerCase().startsWith(`${rel.toLowerCase()}/`)));
}

/**
 * A refusal: ask for the main session, deny for a subagent.
 * @param {string} message @param {string} role @param {SelfDecision} decision
 */
function refuseWrite(message, role, decision) {
  if (role === 'main-session') decision.ask.push(message);
  else refuse(decision, 'self-loading-path', `subagent: ${message}`);
}

/**
 * Git that writes the worktree: closed with `--work-tree`/`--git-dir`; for a subagent only with explicit paths outside
 * the list; for the main session ask on a directory above self-loading paths or a glob (`git checkout .claude`,
 * `git restore .`).
 * @param {readonly string[]} argv @param {{ ctx: SelfCtx, rerouted: boolean, role: string }} who @param {SelfDecision} decision
 */
function gitDecision(argv, { ctx, rerouted, role }, decision) {
  if (programName(argv[0] ?? '') !== 'git') return;
  const { subcommand } = gitSubcommand(argv.slice(1));
  if (rerouted && !GIT_READ.has(subcommand)) {
    refuseWrite(`git ${subcommand} with --work-tree/--git-dir: the role gate does not see which worktree is written`, role, decision);
    return;
  }
  const { rest } = gitSubcommand(argv.slice(1));
  // `git rm -r .claude`, `git mv .claude x`, `git rm -r ':/'`: deleting or moving above self-loading paths;
  // `git sparse-checkout` takes whole directories out of the worktree.
  const wiped = (subcommand === 'rm' && !rest.some((arg) => /^--cac/.test(arg))) || subcommand === 'mv';
  if (subcommand === 'sparse-checkout' || (wiped && rest.some((word) => !word.startsWith('-') && canTouchSelfLoading(word, ctx)))) {
    refuseWrite(`git ${subcommand} can take self-loading paths out of the worktree (spec rolhek-vooraf AC-3)`, role, decision);
    return;
  }
  const git = gitWorktreeWithoutPaths(argv, ctx);
  if (git === null) return;
  if (role !== 'main-session')
    refuse(decision, 'self-loading-path', `subagent: git ${git} writes the worktree, self-loading paths too; only with explicit paths outside the self-loading list (spec rolhek-vooraf AC-3)`);
  else if (argv.slice(2).some((word) => !word.startsWith('-') && canTouchSelfLoading(word, ctx)))
    decision.ask.push(`git ${git} with a directory above self-loading paths or a glob may write them back (spec rolhek-vooraf AC-3)`);
}

/**
 * AC-3: `.git/**` is deny for every role; the other self-loading paths deny for a subagent and ask for the main
 * session. `ctx.cwd` is the directory after an earlier `cd` in the same command.
 * `clean`: `Command.clean`; then a glob class in every word and every redirect matches any character (review B3, #622,
 * owner decision 7 November 2026).
 * `chdir`: the directory a launcher starts the command in; redirects and `locks` are read from before it.
 * @param {{ argv: readonly string[], redirects: readonly string[], role: string, clean?: boolean,
 *   locks?: readonly string[], chdir?: string | null }} command
 * @param {SelfCtx} baseCtx @param {SelfDecision} decision
 */
export function selfLoading({ argv, redirects, role, clean = false, locks = [], chdir = null }, baseCtx, decision) {
  // The shell opens redirects and lock files from the directory of the segment, before a launcher or `git -C` moves it.
  const shellCtx = { ...baseCtx, clean };
  const { ctx, rerouted } = gitWorktree(argv, chdir === null ? shellCtx : { ...shellCtx, cwd: path.posix.resolve(baseCtx.cwd, chdir) });
  const opened = [...redirects, ...locks];
  if (ctx.cwdUnknown === true && (opened.length > 0 || writeWords(argv).length > 0 || gitWorktreeWithoutPaths(argv, ctx) !== null)) {
    const message = 'after a `cd` to a directory known only at run time ($, backtick, or more than 32 possible directories), the role gate does not see where paths land (spec rolhek-vooraf AC-3)';
    // A target with a `.git` part can hit `.git/**` from an unknown directory: deny for every role, as in a known
    // directory (R-ROLE-03; spec rolhek-aanvalscorpus, review B5).
    // The same split as `targets` (`--target-directory=.git/hooks`), then per path part.
    const gitTarget = [...opened, ...writeWords(argv)]
      .flatMap((word) => [word, ...word.split(SEPARATOR)])
      .some((part) => part.split('/').some((piece) => pieceRegex(piece, clean).test('.git')));
    if (gitTarget) refuse(decision, 'git-dir-write', `${message}; a target with .git is forbidden, for every role (R-ROLE-03)`);
    else refuseWrite(message, role, decision);
  }
  for (const rel of new Set([...targets(opened, shellCtx), ...targets(writeWords(argv), ctx)])) {
    const message = `${rel} is a self-loading path (spec rolhek-vooraf AC-3): Claude Code, git or pnpm loads it itself, bypassing the role gate`;
    // A glob that bash makes match `.git` (`.gi[t]`, `.gi[[:alpha:]]`) also falls under `.git/**` (AC-3, #618).
    if (pieceRegex(rel.split('/')[0] ?? '', clean).test('.git')) refuse(decision, 'git-dir-write', `${message}; forbidden, for every role (R-ROLE-03)`);
    else refuseWrite(message, role, decision);
  }
  for (const target of mapTargets(argv).filter((candidate) => aboveSelfLoading(candidate, ctx)))
    refuseWrite(`\`${target}\` is a directory above self-loading paths; copying, moving, unpacking or deleting there can replace them (spec rolhek-vooraf AC-3)`, role, decision);
  gitDecision(argv, { ctx, rerouted, role }, decision);
}
