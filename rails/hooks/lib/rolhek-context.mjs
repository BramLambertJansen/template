// Context of the role gate (ADR 0045): configuration from the anchor, trusted base, reading from the worktree.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from './rolhek.mjs';
import { gitText, readAuthority, repositoryName, trustedBase } from './authority-context.mjs';
import { anker } from './objecten.mjs';
import { APP_BESTAND } from './padtabel.mjs';
import { ankerVerouderd, kitCheck, mergeModeOn, trustedRunner } from './runner-authority.mjs';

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
 * @param {{ read: (file: string) => string | null, readOptional?: (file: string) => string | { afwezig: true } } | null} basis
 * @param {import('./task-authority.mjs').Authority | null} authority
 */
function configuratie(root, basis, authority) {
  if (anker() !== null) {
    const text = basis?.read('.claude/gates.json') ?? null;
    if (text === null) throw new Error('no checked .claude/gates.json in the anchor (ADR 0045)');
    if (basis?.readOptional === undefined) throw new Error(`no checked ${APP_BESTAND} in the anchor (ADR 0045)`);
    return { config: loadConfig(text, appTekst(basis.readOptional(APP_BESTAND))), vertrouwd: true };
  }
  const trusted = authority?.trusted('.claude/gates.json') ?? null;
  if (trusted === null) {
    const text = readFileSync(path.join(root, '.claude/gates.json'), 'utf8');
    return { config: loadConfig(text, werkmapApp(root)), vertrouwd: false };
  }
  // A base object without readOptional (older caller, test stub): outside a hook the app file counts as absent.
  const app = basis?.readOptional === undefined ? null : appTekst(basis.readOptional(APP_BESTAND));
  return { config: loadConfig(trusted, app), vertrouwd: true };
}

const SETTINGS = '.claude/settings.json';

/**
 * Spec cloud-netwerkvorm (Ontwerp punt 1, AC-7): the patterns from `sandbox.excludedCommands`, from the same source as
 * gates.json. Inside a hook only from the anchor: when the file is missing there, an empty list (OV-8); unreadable or
 * not valid JSON throws (the role gate fails closed). Outside it the trusted base with a fallback to the worktree; when
 * the file is missing there, no patterns. Without `excludedCommands` an empty list.
 * @param {string} root
 * @param {{ read: (file: string) => string | null, readOptional?: (file: string) => string | { afwezig: true } } | null} basis
 * @param {import('./task-authority.mjs').Authority | null} authority
 * @returns {string[]}
 */
function netwerkvormen(root, basis, authority) {
  if (anker() !== null) {
    if (basis?.readOptional === undefined) throw new Error(`no checked ${SETTINGS} in the anchor (spec cloud-netwerkvorm)`);
    const gelezen = basis.readOptional(SETTINGS);
    return typeof gelezen === 'string' ? excludedCommands(gelezen) : [];
  }
  const text = authority?.trusted(SETTINGS) ?? werkmapTekst(root, SETTINGS);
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
export function lokaleNetwerkvormen(projectDir) {
  if (projectDir === undefined || projectDir === '') return undefined;
  const lijst = ['.claude/settings.json', '.claude/settings.local.json'].flatMap((rel) => {
    try {
      return excludedCommands(readFileSync(path.join(projectDir, rel), 'utf8'));
    } catch {
      return [];
    }
  });
  return [...new Set(lijst)];
}

/** `sandbox.excludedCommands` from the text of a settings file; invalid JSON throws. @param {string} text */
function excludedCommands(text) {
  /** @type {unknown} */
  const raw = JSON.parse(text);
  const kind = (/** @type {unknown} */ waarde, /** @type {string} */ sleutel) =>
    typeof waarde === 'object' && waarde !== null ? Object.entries(waarde).find(([naam]) => naam === sleutel)?.[1] : undefined;
  const lijst = kind(kind(raw, 'sandbox'), 'excludedCommands');
  return Array.isArray(lijst) ? lijst.filter((regel) => typeof regel === 'string') : [];
}

/** A file from the worktree: ENOENT is absent (null), any other error throws. @param {string} root @param {string} rel */
function werkmapTekst(root, rel) {
  try {
    return readFileSync(path.join(root, rel), 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

/** @param {string | { afwezig: true }} gelezen */
const appTekst = (gelezen) => (typeof gelezen === 'string' ? gelezen : null);

/** The app file from the worktree: ENOENT is absent, any other error throws. @param {string} root */
function werkmapApp(root) {
  return werkmapTekst(root, APP_BESTAND);
}

/**
 * Maintenance mode (ADR 0045 point 8): only from the configuration of the anchor and only when origin is that repository.
 * @param {import('./rolhek.mjs').Config} config
 * @param {boolean} vertrouwd
 * @param {string} root
 */
function onderhoudActief(config, vertrouwd, root) {
  const doel = config.onderhoud?.repository;
  const origin = repositoryName(gitText(root, ['config', '--get', 'remote.origin.url'])?.trim() ?? '');
  return vertrouwd && doel !== undefined && origin !== null && origin.toLowerCase() === doel.toLowerCase();
}

/**
 * @param {string} root
 * @param {string} cwd
 */
export function rolhekContext(root, cwd) {
  /** @type {boolean | undefined} */
  let trusted;
  /** @type {import('./anchor-check.mjs').Verdict | undefined} */
  let kitVerdict;
  const authority = readAuthority({ root });
  const basis = trustedBase(root, undefined);
  const { config, vertrouwd } = configuratie(root, basis, authority);
  // Spec github-route: the worktree list is read from the session root; without it every kit script is refused.
  const sessionRoot = process.env['CLAUDE_PROJECT_DIR'];
  const kit = () => (kitVerdict ??= sessionRoot ? kitCheck(root, basis, sessionRoot) : { trusted: false });
  return {
    root,
    cwd,
    config,
    netwerkvormen: netwerkvormen(root, basis, authority),
    // Spec rolhek-leerpunten/AC-6: only for the message text; the verdict comes from the anchor (`netwerkvormen`).
    lokaleNetwerkvormen: lokaleNetwerkvormen(process.env['CLAUDE_PROJECT_DIR']),
    onderhoud: onderhoudActief(config, vertrouwd, root),
    read: (/** @type {string} */ rel) => {
      try {
        return readFileSync(path.join(root, rel), 'utf8');
      } catch {
        return null;
      }
    },
    committed: migratieGecommit(root, basis?.sha ?? null),
    // Lesson #887: a test file only counts as existing when it is on the anchor or on origin/main.
    bestaand: opMain(root, basis?.sha ?? null),
    isDir: (/** @type {string} */ rel) => safe(() => statSync(path.join(root, rel)).isDirectory()),
    // A directory as target (rm -r, find -delete, cp -r): what is under it, tracked or new and not ignored (R-ROLE-08).
    files: (/** @type {string} */ rel) =>
      git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', rel === '' ? '.' : rel])
        .split('\0')
        .filter((file) => file !== ''),
    branch: gitBranch(root),
    gevolgd: (/** @type {readonly string[]} */ paden) => gevolgdeBestanden({ root, cwd }, paden),
    werkmappen: () => werkmapRoots(root),
    authority,
    runnerTrusted: () => (trusted ??= trustedRunner(root, basis)),
    mergeTrusted: () => mergeModeOn(basis) && kit().trusted,
    kitTrusted: () => kit().trusted,
    // Spec github-route, branch fallback: only for the message on a refusal of the anchor check.
    kitFallback: () => kit().file,
    cloud: process.env['CLAUDE_CODE_REMOTE'] === 'true',
    // Spec github-route AC-22: no free read while the environment points `gh` somewhere else.
    ghTarget: process.env['GH_REPO'] !== undefined || process.env['GH_HOST'] !== undefined,
    // Lesson #888: only for the message on a refusal of the anchor check.
    ankerVerouderd: (/** @type {'merge' | 'kit'} */ modus) => ankerVerouderd(root, basis, modus),
  };
}

/**
 * A migration is committed when it is in the tip of the anchor or of origin/main (lesson #927), like `opMain`: HEAD
 * does not count, because an agent can move HEAD (`checkout --orphan`, `reset --soft`). When both are unreadable,
 * 'zonder-origin' ("git fetch origin") for a migration on disk or in HEAD, so that it fails closed; a new migration
 * that is nowhere yet stays writable.
 * @param {string} root
 * @param {string | null} basis
 * @returns {(rel: string) => boolean | 'zonder-origin'}
 */
export function migratieGecommit(root, basis) {
  const opTip = opMain(root, basis);
  return (rel) => {
    const uitslag = opTip(rel);
    if (uitslag !== 'zonder-origin') return uitslag;
    const ergens = existsSync(path.join(root, rel)) || safe(() => git(root, ['cat-file', '-e', `HEAD:${rel}`]) === '');
    return ergens ? 'zonder-origin' : false;
  };
}

/**
 * Lesson #887: is the path in the tip of the anchor or of origin/main? HEAD does not count, because an agent can move
 * HEAD (`checkout --orphan`, `reset --soft`). When neither is readable, 'zonder-origin': the caller counts that as
 * existing (fails closed).
 * @param {string} root
 * @param {string | null} basis
 * @returns {(rel: string) => boolean | 'zonder-origin'}
 */
export function opMain(root, basis) {
  /** @type {string[] | undefined} */
  let tips;
  const exists = (/** @type {string} */ tree, /** @type {string} */ rel) =>
    safe(() => git(root, ['cat-file', '-e', `${tree}:${rel}`]) === '');
  return (rel) => {
    // The full name: a short `origin/main` can shadow a local branch `refs/heads/origin/main` (review #927).
    tips ??= [basis, 'refs/remotes/origin/main'].flatMap((ref) => {
      if (ref === null) return [];
      try {
        const sha = git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
        return /^[0-9a-f]{40}$/.test(sha) ? [sha] : [];
      } catch {
        return [];
      }
    });
    return tips.length === 0 ? 'zonder-origin' : tips.some((tip) => exists(tip, rel));
  };
}

const GEWOON_BESTAND = new Set(['100644', '100755']);

/**
 * Spec rolhek-lezen/AC-11: the passed paths (as typed, resolved against `cwd`) that git tracks as a regular file. A path
 * only counts when it and its `realpath` are inside the root and both are exactly in the index with mode 100644 or
 * 100755: so a link to the outside, a directory that is a link on disk, a tracked link to an untracked file and a
 * directory as pathspec stay closed. One call `git --literal-pathspecs ls-files -s -z -- <paden>` (`--`: a path never
 * becomes an option; no pathspec magic; `-z`: no quoting of special names). When git fails, no path counts (closed).
 * @param {{ root: string, cwd: string }} plek @param {readonly string[]} paden
 * @returns {Set<string>}
 */
function gevolgdeBestanden({ root, cwd }, paden) {
  const binnen = (/** @type {string} */ basis, /** @type {string} */ doel) => {
    const rel = path.relative(basis, doel);
    return rel === '' || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel.split(path.sep).join('/');
  };
  const kandidaten = paden.flatMap((pad) => {
    try {
      const absoluut = path.resolve(cwd, pad);
      const getypt = binnen(root, absoluut);
      const echt = binnen(realpathSync(root), realpathSync(absoluut));
      return getypt === null || echt === null ? [] : [{ pad, getypt, echt }];
    } catch {
      return [];
    }
  });
  if (kandidaten.length === 0) return new Set();
  const modus = indexModi(root, [...new Set(kandidaten.flatMap(({ getypt, echt }) => [getypt, echt]))]);
  const gewoon = (/** @type {string} */ rel) => GEWOON_BESTAND.has(modus.get(rel) ?? '');
  return new Set(kandidaten.filter(({ getypt, echt }) => gewoon(getypt) && gewoon(echt)).map(({ pad }) => pad));
}

/**
 * The mode per path from the index; empty when git fails.
 * @param {string} root @param {readonly string[]} paden repo-relative
 * @returns {Map<string, string>}
 */
function indexModi(root, paden) {
  /** @type {Map<string, string>} */
  const modi = new Map();
  try {
    const uit = git(root, ['--literal-pathspecs', 'ls-files', '-s', '-z', '--', ...paden]);
    for (const regel of uit.split('\0')) {
      const tab = regel.indexOf('\t');
      if (tab !== -1) modi.set(regel.slice(tab + 1), regel.split(' ')[0] ?? '');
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
function werkmapRoots(root) {
  try {
    const blokken = git(root, ['worktree', 'list', '--porcelain']).split(/\n\s*\n/).map((blok) => blok.split('\n'));
    const levend = blokken.filter((regels) => !regels.some((regel) => regel === 'prunable' || regel.startsWith('prunable ')));
    const roots = levend.flatMap((regels) => regels.filter((regel) => regel.startsWith('worktree ')).map((regel) => regel.slice('worktree '.length)));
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

