// Context of the role gate (ADR 0045): configuration from the anchor, trusted base, reading from the worktree.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from './role-gate.mjs';
import { gitText, readAuthority, repositoryName, trustedBase } from './authority-context.mjs';
import { anchor } from './objects.mjs';
import { APP_FILE } from './path-table.mjs';
import { anchorStale, kitCheck, mergeModeOn, trustedRunner } from './runner-authority.mjs';

/**
 * @param {string} root
 * @param {string[]} args
 */
function git(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    // `ls-files` over a large app repo does not fit in the default 1 MiB.
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

/** @param {() => boolean} probe */
function safe(probe) {
  try {
    return probe();
  } catch {
    return false;
  }
}

/**
 * The configuration and whether it comes from the anchor. Inside a hook (anchor set) only from the anchor, read with
 * checks, otherwise an error (the role gate then fails closed); outside it the trusted base of readAuthority, with a
 * fallback to the worktree. The app file `.claude/gates.app.json` (spec app-padtabel) comes from the same source as
 * gates.json; absent means no app rows.
 * @param {string} root
 * @param {{ read: (file: string) => string | null, readOptional?: (file: string) => string | { absent: true } } | null} base
 * @param {import('./task-authority.mjs').Authority | null} authority
 */
function configuration(root, base, authority) {
  if (anchor() !== null) {
    const text = base?.read('.claude/gates.json') ?? null;
    if (text === null) throw new Error('no checked .claude/gates.json in the anchor (ADR 0045)');
    if (base?.readOptional === undefined) throw new Error(`no checked ${APP_FILE} in the anchor (ADR 0045)`);
    return { config: loadConfig(text, appText(base.readOptional(APP_FILE))), isTrusted: true };
  }
  const trusted = authority?.trusted('.claude/gates.json') ?? null;
  if (trusted === null) {
    const text = readFileSync(path.join(root, '.claude/gates.json'), 'utf8');
    return { config: loadConfig(text, worktreeApp(root)), isTrusted: false };
  }
  // A base object without readOptional (older caller, test stub): outside a hook the app file counts as absent.
  const app = base?.readOptional === undefined ? null : appText(base.readOptional(APP_FILE));
  return { config: loadConfig(trusted, app), isTrusted: true };
}

const SETTINGS = '.claude/settings.json';

/**
 * Spec cloud-netwerkvorm (Ontwerp punt 1, AC-7): the patterns from `sandbox.excludedCommands`, from the same source as
 * gates.json. Inside a hook only from the anchor: when the file is missing there, an empty list (OV-8); unreadable or
 * not valid JSON throws (the role gate fails closed). Outside it the trusted base with a fallback to the worktree; when
 * the file is missing there, no patterns. Without `excludedCommands` an empty list.
 * @param {string} root
 * @param {{ read: (file: string) => string | null, readOptional?: (file: string) => string | { absent: true } } | null} base
 * @param {import('./task-authority.mjs').Authority | null} authority
 * @returns {string[]}
 */
function networkForms(root, base, authority) {
  if (anchor() !== null) {
    if (base?.readOptional === undefined) throw new Error(`no checked ${SETTINGS} in the anchor (spec cloud-netwerkvorm)`);
    const parsed = base.readOptional(SETTINGS);
    return typeof parsed === 'string' ? excludedCommands(parsed) : [];
  }
  const text = authority?.trusted(SETTINGS) ?? worktreeText(root, SETTINGS);
  return text === null ? [] : excludedCommands(text);
}

/**
 * Spec rolhek-leerpunten/AC-6: the local list, the union of `sandbox.excludedCommands` from `.claude/settings.json` and
 * `.claude/settings.local.json` in `projectDir` (`CLAUDE_PROJECT_DIR`: the sandbox loads the settings from exactly that
 * directory). A missing or unreadable file, or invalid JSON, adds nothing. Without `projectDir` (no Claude Code session)
 * `undefined`.
 * @param {string | undefined} projectDir
 * @returns {string[] | undefined}
 */
export function localNetworkForms(projectDir) {
  if (projectDir === undefined || projectDir === '') return undefined;
  const list = ['.claude/settings.json', '.claude/settings.local.json'].flatMap((rel) => {
    try {
      return excludedCommands(readFileSync(path.join(projectDir, rel), 'utf8'));
    } catch {
      return [];
    }
  });
  return [...new Set(list)];
}

/** `sandbox.excludedCommands` from the text of a settings file; invalid JSON throws. @param {string} text */
function excludedCommands(text) {
  /** @type {unknown} */
  const raw = JSON.parse(text);
  const kind = (/** @type {unknown} */ value, /** @type {string} */ key) =>
    typeof value === 'object' && value !== null ? Object.entries(value).find(([name]) => name === key)?.[1] : undefined;
  const list = kind(kind(raw, 'sandbox'), 'excludedCommands');
  return Array.isArray(list) ? list.filter((line) => typeof line === 'string') : [];
}

/** A file from the worktree: ENOENT is absent (null), any other error throws. @param {string} root @param {string} rel */
function worktreeText(root, rel) {
  try {
    return readFileSync(path.join(root, rel), 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

/** @param {string | { absent: true }} parsed */
const appText = (parsed) => (typeof parsed === 'string' ? parsed : null);

/** The app file from the worktree: ENOENT is absent, any other error throws. @param {string} root */
function worktreeApp(root) {
  return worktreeText(root, APP_FILE);
}

/**
 * Maintenance mode (ADR 0045 point 8): only from the configuration of the anchor and only when origin is that repository.
 * @param {import('./role-gate.mjs').Config} config
 * @param {boolean} isTrusted
 * @param {string} root
 */
function maintenanceActive(config, isTrusted, root) {
  const target = config.maintenance?.repository;
  const origin = repositoryName(gitText(root, ['config', '--get', 'remote.origin.url'])?.trim() ?? '');
  return isTrusted && target !== undefined && origin !== null && origin.toLowerCase() === target.toLowerCase();
}

/**
 * @param {string} root
 * @param {string} cwd
 */
export function roleGateContext(root, cwd) {
  /** @type {boolean | undefined} */
  let trusted;
  /** @type {import('./anchor-check.mjs').Verdict | undefined} */
  let kitVerdict;
  const authority = readAuthority({ root });
  const base = trustedBase(root, undefined);
  const { config, isTrusted } = configuration(root, base, authority);
  // Spec github-route: the worktree list is read from the session root; without it every kit script is refused.
  const sessionRoot = process.env['CLAUDE_PROJECT_DIR'];
  const kit = () => (kitVerdict ??= sessionRoot ? kitCheck(root, base, sessionRoot) : { trusted: false });
  return {
    root,
    cwd,
    config,
    networkForms: networkForms(root, base, authority),
    // Spec rolhek-leerpunten/AC-6: only for the message text; the verdict comes from the anchor (`networkForms`).
    localNetworkForms: localNetworkForms(process.env['CLAUDE_PROJECT_DIR']),
    maintenance: maintenanceActive(config, isTrusted, root),
    read: (/** @type {string} */ rel) => {
      try {
        return readFileSync(path.join(root, rel), 'utf8');
      } catch {
        return null;
      }
    },
    committed: migrationCommitted(root, base?.sha ?? null),
    // Lesson #887: a test file only counts as existing when it is on the anchor or on origin/main.
    existing: opMain(root, base?.sha ?? null),
    isDir: (/** @type {string} */ rel) => safe(() => statSync(path.join(root, rel)).isDirectory()),
    // A directory as target (rm -r, find -delete, cp -r): what is under it, tracked or new and not ignored (R-ROLE-08).
    files: (/** @type {string} */ rel) =>
      git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', rel === '' ? '.' : rel])
        .split('\0')
        .filter((file) => file !== ''),
    branch: gitBranch(root),
    followed: (/** @type {readonly string[]} */ paths) => followedFiles({ root, cwd }, paths),
    worktrees: () => worktreeRoots(root),
    authority,
    runnerTrusted: () => (trusted ??= trustedRunner(root, base)),
    mergeTrusted: () => mergeModeOn(base) && kit().trusted,
    kitTrusted: () => kit().trusted,
    // Spec github-route, branch fallback: only for the message on a refusal of the anchor check.
    kitFallback: () => kit().file,
    cloud: process.env['CLAUDE_CODE_REMOTE'] === 'true',
    // Spec github-route AC-22: no free read while the environment points `gh` somewhere else.
    ghTarget: process.env['GH_REPO'] !== undefined || process.env['GH_HOST'] !== undefined,
    // Lesson #888: only for the message on a refusal of the anchor check.
    anchorStale: (/** @type {'merge' | 'kit'} */ mode) => anchorStale(root, base, mode),
  };
}

/**
 * A migration is committed when it is in the tip of the anchor or of origin/main (lesson #927), like `opMain`: HEAD
 * does not count, because an agent can move HEAD (`checkout --orphan`, `reset --soft`). When both are unreadable,
 * 'without-origin' ("git fetch origin") for a migration on disk or in HEAD, so that it fails closed; a new migration
 * that is nowhere yet stays writable.
 * @param {string} root
 * @param {string | null} base
 * @returns {(rel: string) => boolean | 'without-origin'}
 */
export function migrationCommitted(root, base) {
  const opTip = opMain(root, base);
  return (rel) => {
    const result = opTip(rel);
    if (result !== 'without-origin') return result;
    const somewhere = existsSync(path.join(root, rel)) || safe(() => git(root, ['cat-file', '-e', `HEAD:${rel}`]) === '');
    return somewhere ? 'without-origin' : false;
  };
}

/**
 * Lesson #887: is the path in the tip of the anchor or of origin/main? HEAD does not count, because an agent can move
 * HEAD (`checkout --orphan`, `reset --soft`). When neither is readable, 'without-origin': the caller counts that as
 * existing (fails closed).
 * @param {string} root
 * @param {string | null} base
 * @returns {(rel: string) => boolean | 'without-origin'}
 */
export function opMain(root, base) {
  /** @type {string[] | undefined} */
  let tips;
  const exists = (/** @type {string} */ tree, /** @type {string} */ rel) =>
    safe(() => git(root, ['cat-file', '-e', `${tree}:${rel}`]) === '');
  return (rel) => {
    // The full name: a short `origin/main` can shadow a local branch `refs/heads/origin/main` (review #927).
    tips ??= [base, 'refs/remotes/origin/main'].flatMap((ref) => {
      if (ref === null) return [];
      try {
        const sha = git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
        return /^[0-9a-f]{40}$/.test(sha) ? [sha] : [];
      } catch {
        return [];
      }
    });
    return tips.length === 0 ? 'without-origin' : tips.some((tip) => exists(tip, rel));
  };
}

const PLAIN_FILE = new Set(['100644', '100755']);

/**
 * Spec rolhek-lezen/AC-11: the passed paths (as typed, resolved against `cwd`) that git tracks as a regular file. A path
 * only counts when it and its `realpath` are inside the root and both are exactly in the index with mode 100644 or
 * 100755: so a link to the outside, a directory that is a link on disk, a tracked link to an untracked file and a
 * directory as pathspec stay closed. One call `git --literal-pathspecs ls-files -s -z -- <paths>` (`--`: a path never
 * becomes an option; no pathspec magic; `-z`: no quoting of special names). When git fails, no path counts (closed).
 * @param {{ root: string, cwd: string }} spot @param {readonly string[]} paths
 * @returns {Set<string>}
 */
function followedFiles({ root, cwd }, paths) {
  const inside = (/** @type {string} */ base, /** @type {string} */ target) => {
    const rel = path.relative(base, target);
    return rel === '' || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel.split(path.sep).join('/');
  };
  const candidates = paths.flatMap((filePath) => {
    try {
      const absolute = path.resolve(cwd, filePath);
      const typed = inside(root, absolute);
      const real = inside(realpathSync(root), realpathSync(absolute));
      return typed === null || real === null ? [] : [{ filePath, typed, real }];
    } catch {
      return [];
    }
  });
  if (candidates.length === 0) return new Set();
  const mode = indexModi(root, [...new Set(candidates.flatMap(({ typed, real }) => [typed, real]))]);
  const plain = (/** @type {string} */ rel) => PLAIN_FILE.has(mode.get(rel) ?? '');
  return new Set(candidates.filter(({ typed, real }) => plain(typed) && plain(real)).map(({ filePath }) => filePath));
}

/**
 * The mode per path from the index; empty when git fails.
 * @param {string} root @param {readonly string[]} paths repo-relative
 * @returns {Map<string, string>}
 */
function indexModi(root, paths) {
  /** @type {Map<string, string>} */
  const modi = new Map();
  try {
    const out = git(root, ['--literal-pathspecs', 'ls-files', '-s', '-z', '--', ...paths]);
    for (const line of out.split('\0')) {
      const tab = line.indexOf('\t');
      if (tab !== -1) modi.set(line.slice(tab + 1), line.split(' ')[0] ?? '');
    }
  } catch {
    modi.clear();
  }
  return modi;
}

/**
 * Spec rolhek-lezen/AC-15: the roots from `git worktree list --porcelain`, without a worktree with a `prunable` line
 * (the directory is gone; whoever creates it again gets no root); when git fails, only `root` (closed).
 * @param {string} root @returns {string[]}
 */
function worktreeRoots(root) {
  try {
    const blocks = git(root, ['worktree', 'list', '--porcelain']).split(/\n\s*\n/).map((block) => block.split('\n'));
    const living = blocks.filter((lines) => !lines.some((line) => line === 'prunable' || line.startsWith('prunable ')));
    const roots = living.flatMap((lines) => lines.filter((line) => line.startsWith('worktree ')).map((line) => line.slice('worktree '.length)));
    return [root, ...roots];
  } catch {
    return [root];
  }
}

/** @param {string} root */
function gitBranch(root) {
  try {
    return git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  } catch {
    return '';
  }
}

