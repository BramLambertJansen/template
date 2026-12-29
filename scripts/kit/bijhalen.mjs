// Brings in `main` or moves the branch forward with a fast-forward without writing protected paths (spec bijhalen,
// lesson #789 part b). Three modes: `main` puts a merge with origin/main in the index and MERGE_HEAD, `volg <ref>` moves
// the branch to a successor, `terug` aborts a running merge of `main`. Protected is what falls under the fixed list or
// turns out not writable beforehand; its new content goes under os.tmpdir()/bijhalen/<sha>/ and the agent takes it over
// with Edit. Order: checks, writable files, index, refs; when a step fails, the script restores everything.
// The script fetches nothing (the agent runs `git fetch` first). Without dependencies, so it runs on a bare Node.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import {
  accessSync,
  chmodSync,
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canonical } from '../../rails/hooks/lib/bilingual.mjs';

/**
 * @typedef {{ stand: 'main' } | { stand: 'volg', ref: string } | { stand: 'terug' }} CatchUpState
 * @typedef {{ filePath: string, content: Buffer | null, executable: boolean }} WorktreeStep
 * @typedef {{
 *   read: (filePath: string) => { content: Buffer, executable: boolean } | null,
 *   write: (filePath: string, content: Buffer, executable: boolean) => void,
 *   remove: (filePath: string) => void,
 * }} WorktreeIo
 * @typedef {{ filePath: string, oldMode: string, newMode: string, newSha: string }} Change
 * @typedef {{ sha: string, boom: string, changes: Change[], refs: () => void, repairRefs: () => void }} Plan
 */

export const USAGE = 'Usage: node scripts/kit/bijhalen.mjs main | volg <ref> | terug';

export const PROTECTED_DIRS = ['.claude/skills/', '.claude/agents/', '.claude/hooks/'];
export const PROTECTED_FILES = ['.claude/settings.json', '.claude/settings.local.json'];
const NONE = '000000';
const SPECIAL = ['120000', '160000'];

/** A refusal or error with the lines the script reports literally. */
class Message extends Error {
  /** @param {string[]} lines */
  constructor(lines) {
    super(lines[0] ?? '');
    this.lines = lines;
  }
}

/** @param {string} reason @returns {Message} */
const refused = (reason) => new Message([`✗ bijhalen refused: ${reason}`]);

/** @param {unknown} error @returns {string} */
const reason = (error) => (error instanceof Error ? error.message : String(error));

/** @param {unknown} error @returns {string} */
const errorCode = (error) =>
  error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : reason(error);

/**
 * Does the path fall under the fixed list that the sandbox cannot write?
 * @param {string} filePath path relative to the worktree root, with `/`
 * @returns {boolean}
 */
export function isSandboxProtected(filePath) {
  return PROTECTED_FILES.includes(filePath) || PROTECTED_DIRS.some((map) => filePath.startsWith(map));
}

/**
 * Splits paths into writable and protected, keeping the order of the input.
 * @param {readonly string[]} paden
 * @param {(filePath: string) => boolean} writable
 * @returns {{ schrijven: string[], isProtected: string[] }}
 */
export function dividePaths(paden, writable) {
  /** @type {string[]} */
  const schrijven = [];
  /** @type {string[]} */
  const isProtected = [];
  for (const filePath of paden)
    (isSandboxProtected(filePath) || !writable(filePath) ? isProtected : schrijven).push(filePath);
  return { schrijven, isProtected };
}

/**
 * Reads the mode from the arguments; invalid input throws an Error with the usage message.
 * @param {readonly string[]} args
 * @returns {CatchUpState}
 */
export function catchUpArgs(args) {
  const [word, ref] = args;
  // `follow` and `back` read as `volg` and `terug` (spec english-conversion-expand, AC-19 and AC-35).
  const stand = word === undefined ? undefined : (canonical('syncSubcommands', word) ?? word);
  if (args.length === 1 && stand === 'main') return { stand: 'main' };
  if (args.length === 1 && stand === 'terug') return { stand: 'terug' };
  if (args.length === 2 && stand === 'volg' && ref !== undefined && ref !== '' && !ref.startsWith('-'))
    return { stand: 'volg', ref };
  throw new Error(USAGE);
}

/** @param {WorktreeStep} step @param {WorktreeIo} io */
function putStep(step, io) {
  if (step.content === null) io.remove(step.filePath);
  else io.write(step.filePath, step.content, step.executable);
}

/** Restores recovery steps as well as possible; an error here does not displace the original error.
 * @param {readonly WorktreeStep[]} repair @param {WorktreeIo} io */
function repairSilently(repair, io) {
  for (const step of repair) {
    try {
      putStep(step, io);
    } catch {
      // Best effort: the original error takes precedence.
    }
  }
}

/**
 * Applies the steps to the worktree (`inhoud: null` is delete). When a step fails, the function restores the earlier
 * steps and rethrows the original error. Returns the recovery steps (newest first), with which the caller can restore
 * everything when a later step fails.
 * @param {readonly WorktreeStep[]} steps
 * @param {WorktreeIo} io
 * @returns {WorktreeStep[]}
 */
export function applyToWorktree(steps, io) {
  /** @type {WorktreeStep[]} */
  const repair = [];
  for (const step of steps) {
    try {
      const old = io.read(step.filePath);
      repair.unshift({ filePath: step.filePath, content: old?.content ?? null, executable: old?.executable ?? false });
      putStep(step, io);
    } catch (error) {
      repairSilently(repair, io);
      throw error;
    }
  }
  return repair;
}

/** @returns {Record<string, string>} */
function envWithoutGit() {
  /** @type {Record<string, string>} */
  const env = {};
  for (const [name, value] of Object.entries(process.env))
    if (value !== undefined && !/^GIT_/i.test(name)) env[name] = value;
  return env;
}

const MAX_BUFFER = 512 * 1024 * 1024;

/** First non-empty line of an error output, without further explanation. @param {string} text @returns {string} */
const firstLine = (text) =>
  (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  ).replace(/\s+/g, ' ');

/**
 * Runs git without GIT_* variables of the caller (GIT_DIR, GIT_INDEX_FILE …). A non-zero status outside
 * `toegestaan` is an error with a short message, without a stack trace.
 * @param {string} root
 * @param {string[]} args
 * @param {number[]} [permitted]
 * @returns {{ status: number, stdout: string, stderr: string }}
 */
function git(root, args, permitted = []) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: envWithoutGit(), maxBuffer: MAX_BUFFER });
  if (r.error !== undefined || r.status === null || (r.status !== 0 && !permitted.includes(r.status))) {
    throw new Error(`git ${args[0] ?? ''} fails: ${firstLine(r.error?.message ?? r.stderr)}`);
  }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** @param {string} root @param {string} sha @returns {Buffer} */
function gitBlob(root, sha) {
  const r = spawnSync('git', ['cat-file', 'blob', sha], { cwd: root, env: envWithoutGit(), maxBuffer: MAX_BUFFER });
  if (r.error !== undefined || r.status !== 0)
    throw new Error(`git cat-file fails: ${(r.error?.message ?? r.stderr.toString()).trim()}`);
  return r.stdout;
}

/** @param {string} root @param {string} name @returns {string} */
const gitPath = (root, name) => path.resolve(root, git(root, ['rev-parse', '--git-path', name]).stdout.trim());

/** @param {string} root @param {string} ref @returns {string | null} */
function commitOf(root, ref) {
  const r = git(root, ['rev-parse', '--verify', '-q', `${ref}^{commit}`], [1, 128]);
  return r.status === 0 ? r.stdout.trim() : null;
}

/** @param {string} root @param {string} a @param {string} b @returns {boolean} */
const isAncestor = (root, a, b) => git(root, ['merge-base', '--is-ancestor', a, b], [1]).status === 0;

/**
 * Writable according to the file system: W_OK on the path itself, or else on the deepest existing ancestor.
 * @param {string} root @param {string} filePath @returns {boolean}
 */
function writable(root, filePath) {
  let current = path.join(root, filePath);
  for (;;) {
    try {
      accessSync(current, constants.W_OK);
      return true;
    } catch (error) {
      const code = errorCode(error);
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return false;
    }
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

/** @param {string} fullPath @returns {boolean} */
function exists(fullPath) {
  try {
    lstatSync(fullPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes a worktree file through one fd: open without following a symlink, write and set the mode on the same fd, so
 * no path is looked up again between check and use.
 * @param {string} fullPath @param {{ content: Buffer, executable: boolean }} state
 */
function writeWorktreeFile(fullPath, { content, executable }) {
  mkdirSync(path.dirname(fullPath), { recursive: true });
  const fd = openSync(
    fullPath,
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
    0o666,
  );
  try {
    writeFileSync(fd, content);
    const mode = fstatSync(fd).mode & 0o777;
    fchmodSync(fd, executable ? mode | ((mode & 0o444) >> 2) : mode & ~0o111);
  } finally {
    closeSync(fd);
  }
}

/**
 * The base directory `<os.tmpdir()>/bijhalen`: a real directory (no symlink) of this user, for the owner only
 * (like veiligeBasismap() in pnpm-installeer.mjs). An own directory with too wide permissions is closed first.
 * @returns {string}
 */
function safeTmpBase() {
  const base = path.join(tmpdir(), 'bijhalen');
  mkdirSync(base, { recursive: true, mode: 0o700 });
  const uid = process.getuid?.();
  const clean = () => {
    const stat = lstatSync(base);
    if (!stat.isDirectory()) throw new Error(`${base} is no plain directory`);
    if (uid !== undefined && stat.uid !== uid) throw new Error(`${base} belongs to another user`);
    return (stat.mode & 0o077) !== 0;
  };
  if (clean()) chmodSync(base, 0o700);
  if (clean()) throw new Error(`${base} is accessible to others (expected mode 0700)`);
  return base;
}

/**
 * Writes a new tmp file under the safe base directory: `wx` (never an existing file or symlink) and mode 0600,
 * or 0700 when the content is executable.
 * @param {string} fullPath @param {{ content: Buffer, executable: boolean }} state
 */
function writeTmpFile(fullPath, { content, executable }) {
  mkdirSync(path.dirname(fullPath), { recursive: true, mode: 0o700 });
  writeFileSync(fullPath, content, { flag: 'wx', mode: executable ? 0o700 : 0o600 });
}

/** Deletes a file and then the empty directories above it, up to the root (like git). @param {string} root @param {string} filePath */
function removeFile(root, filePath) {
  const fullPath = path.join(root, filePath);
  rmSync(fullPath, { force: true });
  let map = path.dirname(fullPath);
  while (map !== root && map.startsWith(`${root}${path.sep}`)) {
    try {
      rmdirSync(map);
    } catch {
      return;
    }
    map = path.dirname(map);
  }
}

/**
 * Reads a file through one fd without following a symlink (ELOOP is an error). Absent (ENOENT, ENOTDIR) returns null.
 * @param {string} fullPath @returns {{ content: Buffer, mode: number, plain: boolean } | null}
 */
function readWithoutSymlink(fullPath) {
  let fd;
  try {
    fd = openSync(fullPath, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return { content: Buffer.alloc(0), mode: stat.mode, plain: false };
    return { content: readFileSync(fd), mode: stat.mode, plain: true };
  } finally {
    closeSync(fd);
  }
}

/** @param {string} fullPath @returns {{ content: Buffer, executable: boolean } | null} */
function readFile(fullPath) {
  const state = readWithoutSymlink(fullPath);
  if (state === null) return null;
  if (!state.plain) throw new Error('no plain file');
  return { content: state.content, executable: (state.mode & 0o100) !== 0 };
}

/** Content of a regular file, or null when it is missing. @param {string} fullPath @returns {Buffer | null} */
const contentOrNull = (fullPath) => readFile(fullPath)?.content ?? null;

/**
 * @template T
 * @param {string} filePath @param {() => T} action @returns {T}
 */
function withPath(filePath, action) {
  try {
    return action();
  } catch (error) {
    throw new Error(`${filePath}: ${errorCode(error)}`, { cause: error });
  }
}

/**
 * Is an existing directory between the root and the path a symlink? Then writing or deleting could end up outside the
 * worktree (R-TOOL-03).
 * @param {string} root @param {string} filePath @returns {boolean}
 */
function hasSymlinkAncestor(root, filePath) {
  let map = root;
  for (const part of filePath.split('/').slice(0, -1)) {
    map = path.join(map, part);
    try {
      if (lstatSync(map).isSymbolicLink()) return true;
    } catch {
      return false;
    }
  }
  return false;
}

/** @param {string} root @param {string} filePath */
function requireNoSymlinkAncestor(root, filePath) {
  if (hasSymlinkAncestor(root, filePath)) throw new Error('a directory on the path is a symlink');
}

/** The real worktree; writing and deleting never follow a symlink in an ancestor. @param {string} root @returns {WorktreeIo} */
function worktreeIo(root) {
  return {
    read: (filePath) => withPath(filePath, () => readFile(path.join(root, filePath))),
    write: (filePath, content, executable) =>
      withPath(filePath, () => {
        requireNoSymlinkAncestor(root, filePath);
        writeWorktreeFile(path.join(root, filePath), { content, executable });
      }),
    remove: (filePath) =>
      withPath(filePath, () => {
        requireNoSymlinkAncestor(root, filePath);
        removeFile(root, filePath);
      }),
  };
}

/** Reads raw diff output with `-z`: `:<oud> <nieuw> <oudsha> <nieuwsha> <status>\0<pad>\0`. @param {string} out @returns {Change[]} */
function readRaw(out) {
  const parts = out.split('\0');
  /** @type {Change[]} */
  const list = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [oldMode = '', newMode = '', , newSha = ''] = (parts[i] ?? '').slice(1).split(' ');
    list.push({ filePath: parts[i + 1] ?? '', oldMode, newMode, newSha });
  }
  return list;
}

/** @param {string} root @param {string[]} args @returns {Change[]} */
const changes = (root, args) =>
  readRaw(git(root, [...args.slice(0, 1), '-r', '-z', '--no-renames', '--no-abbrev', ...args.slice(1)]).stdout);

/** @param {string} heading @param {string[]} paden @returns {Message} */
const listMessage = (heading, paden) => new Message([heading, ...paden]);

/**
 * Is the untracked file on the path of the change a regular file with exactly the content of the target? Anything else
 * (other bytes, a symlink, a directory, unreadable) counts as different. Writing the target over it loses nothing.
 * @param {string} root @param {Change} w @returns {boolean}
 */
function equalsTarget(root, w) {
  try {
    const fullPath = path.join(root, w.filePath);
    // lstat first: opening a FIFO would block until a writer appears.
    if (!lstatSync(fullPath).isFile()) return false;
    const state = readFile(fullPath);
    return state !== null && state.content.equals(gitBlob(root, w.newSha));
  } catch {
    return false;
  }
}

/**
 * Checks on the writable paths of the plan: symlinks or submodules, and untracked files that the target adds. An
 * untracked file that is byte for byte equal to its target is not an obstacle (a failed `git merge` in a sandbox leaves
 * those behind); the function returns those paths so the caller can report them.
 * @param {string} root @param {readonly Change[]} plain @returns {string[]}
 */
function checkPlain(root, plain) {
  const special = plain.filter((w) => SPECIAL.includes(w.oldMode) || SPECIAL.includes(w.newMode));
  if (special.length > 0)
    throw listMessage(
      '✗ bijhalen refused: symlink or submodule on a changed path:',
      special.map((w) => w.filePath),
    );
  const viaSymlink = plain.filter((w) => hasSymlinkAncestor(root, w.filePath));
  if (viaSymlink.length > 0)
    throw listMessage(
      '✗ bijhalen refused: a directory on the path is a symlink:',
      viaSymlink.map((w) => w.filePath),
    );
  const untracked = plain.filter((w) => w.oldMode === NONE && exists(path.join(root, w.filePath)));
  const deviating = untracked.filter((w) => !equalsTarget(root, w));
  if (deviating.length > 0)
    throw listMessage(
      '✗ bijhalen refused: untracked files would be overwritten:',
      deviating.map((w) => w.filePath),
    );
  return untracked.map((w) => w.filePath);
}

/** @param {readonly string[]} paden @returns {string[]} */
const adoptedBlock = (paden) =>
  paden.length === 0 ? [] : ['Taken over (untracked, byte for byte equal to the target):', ...paden];

/** @param {string} filePath @returns {string} */
const shellPath = (filePath) => (/^[\w./@+-]+$/.test(filePath) ? filePath : `'${filePath.replaceAll("'", "'\\''")}'`);

/**
 * Writes the new content of the protected paths to `<os.tmpdir()>/bijhalen/<sha>/` (emptied first) and returns the
 * block for the agent.
 * @param {string} root @param {string} sha @param {readonly Change[]} isProtected @returns {string[]}
 */
function keepProtected(root, sha, isProtected) {
  const base = path.join(safeTmpBase(), sha);
  rmSync(base, { recursive: true, force: true });
  if (isProtected.length === 0) return [];
  const lines = isProtected.map((w) => {
    if (w.newMode === NONE) return `${w.filePath} delete (owner)`;
    const target = path.join(base, w.filePath);
    writeTmpFile(target, { content: gitBlob(root, w.newSha), executable: w.newMode === '100755' });
    return `${w.filePath} ← ${target}`;
  });
  const paden = isProtected.map((w) => shellPath(w.filePath)).join(' ');
  const heading = `Protected, update with Edit (owner approval); then git diff --quiet -- ${paden} must succeed and no deleted path may still exist:`;
  return [heading, ...lines];
}

/** @param {string} root @param {Change} w @returns {WorktreeStep} */
const stepFor = (root, w) => ({
  filePath: w.filePath,
  content: w.newMode === NONE ? null : gitBlob(root, w.newSha),
  executable: w.newMode === '100755',
});

/**
 * Runs a plan in the fixed order: checks, writable files, index, refs. When the index or a ref fails, worktree and index
 * go back to the state from before the files. Returns the block with protected paths.
 * @param {string} root @param {Plan} plan @returns {string[]}
 */
function execute(root, plan) {
  const { isProtected } = dividePaths(
    plan.changes.map((w) => w.filePath),
    (filePath) => writable(root, filePath),
  );
  const protectedSet = new Set(isProtected);
  const plain = plan.changes.filter((w) => !protectedSet.has(w.filePath));
  const adopted = checkPlain(root, plain);
  const steps = plain.map((w) => stepFor(root, w));
  const block = keepProtected(
    root,
    plan.sha,
    plan.changes.filter((w) => protectedSet.has(w.filePath)),
  );
  const io = worktreeIo(root);
  const before = { files: steps.map((step) => currentStep(io, step.filePath)), index: readIndex(root) };
  try {
    applyToWorktree(steps, io);
  } catch (error) {
    throw repairMessage(`writing fails (${reason(error)})`, notRepaired(before.files, io));
  }
  try {
    git(root, ['read-tree', plan.boom]);
    plan.refs();
  } catch (error) {
    throw repairMessage(reason(error), repairAll(plan, before, io));
  }
  try {
    git(root, ['update-index', '-q', '--refresh'], [1]);
  } catch {
    // Only stat information; the steps succeeded (K1).
  }
  return [...block, ...adoptedBlock(adopted)];
}

/** @param {WorktreeIo} io @param {string} filePath @returns {WorktreeStep} */
function currentStep(io, filePath) {
  const state = io.read(filePath);
  return { filePath, content: state?.content ?? null, executable: state?.executable ?? false };
}

/** Paths that are not (or no longer) in their old state. @param {readonly WorktreeStep[]} before @param {WorktreeIo} io @returns {string[]} */
function notRepaired(before, io) {
  return before
    .filter((old) => {
      try {
        const now = currentStep(io, old.filePath);
        if (old.content === null || now.content === null) return old.content !== now.content;
        return !old.content.equals(now.content) || old.executable !== now.executable;
      } catch {
        return true;
      }
    })
    .map((old) => old.filePath);
}

/** @param {string} root @returns {{ fullPath: string, content: Buffer | null }} */
function readIndex(root) {
  const fullPath = gitPath(root, 'index');
  return { fullPath, content: contentOrNull(fullPath) };
}

/** Restores the index file byte for byte when it changed. @param {{ fullPath: string, content: Buffer | null }} index */
function repairIndex({ fullPath, content }) {
  const now = contentOrNull(fullPath);
  if (content === null || now === null ? content === now : content.equals(now)) return;
  if (content === null) {
    rmSync(fullPath, { force: true });
    return;
  }
  const temporary = `${fullPath}.bijhalen-herstel`;
  rmSync(temporary, { force: true });
  writeFileSync(temporary, content, { flag: 'wx' });
  renameSync(temporary, fullPath);
}

/**
 * Restores refs, worktree and index after an error in step 3 or 4; returns what could not be restored.
 * @param {Plan} plan
 * @param {{ files: WorktreeStep[], index: { fullPath: string, content: Buffer | null } }} before
 * @param {WorktreeIo} io
 * @returns {string[]}
 */
function repairAll(plan, before, io) {
  /** @type {string[]} */
  const failed = [];
  try {
    plan.repairRefs();
  } catch (error) {
    failed.push(`refs (${reason(error)})`);
  }
  repairSilently(before.files, io);
  failed.push(...notRepaired(before.files, io));
  try {
    repairIndex(before.index);
  } catch (error) {
    failed.push(`index (${reason(error)})`);
  }
  return failed;
}

/** @param {string} text @param {string[]} failed @returns {Message} */
function repairMessage(text, failed) {
  if (failed.length === 0) return new Message([`✗ bijhalen: ${text}; everything is restored`]);
  return listMessage(`✗ bijhalen: ${text}; not restored:`, failed);
}

/**
 * Checks beforehand for `main` and `volg`: no running merge, HEAD on a branch, clean worktree and index.
 * @param {string} root @returns {{ branchRef: string, branch: string, head: string }}
 */
function checkClean(root) {
  if (existsSync(gitPath(root, 'MERGE_HEAD')))
    throw refused(
      'a merge is already in progress (MERGE_HEAD); finish it with git commit -F <file> or abort with bijhalen.mjs terug',
    );
  const ref = git(root, ['symbolic-ref', '-q', 'HEAD'], [1]);
  if (ref.status !== 0) throw refused('HEAD is not on a branch');
  const dirty =
    git(root, ['diff', '--quiet'], [1]).status !== 0 ||
    git(root, ['diff', '--cached', '--quiet', 'HEAD'], [1]).status !== 0;
  if (dirty) throw refused('worktree or index has changes; commit or restore them first');
  const branchRef = ref.stdout.trim();
  const head = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  return { branchRef, branch: branchRef.replace(/^refs\/heads\//, ''), head };
}

/**
 * The combined tree of HEAD and the target via `git merge-tree --write-tree -z --name-only`.
 * @param {string} root @param {string} head @param {string} target @returns {string}
 */
function mergeBoom(root, head, target) {
  const args = ['merge-tree', '--write-tree', '-z', '--name-only', head, target];
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: envWithoutGit(), maxBuffer: MAX_BUFFER });
  const parts = (r.stdout ?? '').split('\0');
  if (r.status === 0) return parts[0] ?? '';
  if (r.status === 1) {
    const end = parts.indexOf('', 1);
    const paden = [...new Set(parts.slice(1, end < 0 ? undefined : end))];
    throw listMessage(`✗ bijhalen: conflict in ${String(paden.length)} file(s); nothing has changed:`, paden);
  }
  const text = (r.error?.message ?? r.stderr ?? '').trim().replace(/\s+/g, ' ');
  throw new Message([`✗ bijhalen: git merge-tree fails: ${text}; nothing has changed`]);
}

/** @param {string} root @param {string} target @param {string} branch @returns {Pick<Plan, 'refs' | 'repairRefs'>} */
function mergeRefs(root, target, branch) {
  const mergeHead = gitPath(root, 'MERGE_HEAD');
  const mergeMsg = gitPath(root, 'MERGE_MSG');
  const touched = { head: false, msg: false };
  /** @type {Buffer | null} */
  let oldMsg = null;
  return {
    refs: () => {
      // One fd without following a symlink; a symlink or anything other than a regular file is an error.
      oldMsg = withPath('MERGE_MSG', () => contentOrNull(mergeMsg));
      // `wx`: a MERGE_HEAD that was already there (also a symlink) is never overwritten.
      withPath('MERGE_HEAD', () => writeFileSync(mergeHead, `${target}\n`, { flag: 'wx' }));
      touched.head = true;
      touched.msg = true;
      const notice = Buffer.from(`Merge remote-tracking branch 'origin/main' into ${branch}\n`);
      withPath('MERGE_MSG', () => writeWorktreeFile(mergeMsg, { content: notice, executable: false }));
    },
    repairRefs: () => {
      if (touched.head) rmSync(mergeHead, { force: true });
      if (!touched.msg) return;
      if (oldMsg === null) rmSync(mergeMsg, { force: true });
      else writeWorktreeFile(mergeMsg, { content: oldMsg, executable: false });
    },
  };
}

/** @param {string} root @returns {string[]} */
function standMain(root) {
  const { branch, head } = checkClean(root);
  const target = commitOf(root, 'refs/remotes/origin/main');
  if (target === null) throw refused('origin/main is no commit');
  if (target === head || isAncestor(root, target, head)) return ['✓ nothing to sync'];
  if (isAncestor(root, head, target))
    throw refused('HEAD is only behind origin/main; use bijhalen.mjs volg origin/main');
  const boom = mergeBoom(root, head, target);
  const plan = {
    sha: target,
    boom,
    changes: changes(root, ['diff-tree', head, boom]),
    ...mergeRefs(root, target, branch),
  };
  const block = execute(root, plan);
  return [
    `✓ merge is in the index (MERGE_HEAD ${target}); update the protected files and finish with git commit -F <file>`,
    ...block,
  ];
}

/** @param {string} root @param {string} ref @returns {string[]} */
function stateFollow(root, ref) {
  const { branchRef, branch, head } = checkClean(root);
  const target = commitOf(root, ref);
  if (target === null) throw refused(`${ref} is no commit`);
  if (target === head) return ['✓ nothing to sync'];
  if (!isAncestor(root, head, target)) throw refused(`${ref} is no descendant of HEAD; use bijhalen.mjs main`);
  const plan = {
    sha: target,
    boom: target,
    changes: changes(root, ['diff-tree', head, target]),
    refs: () => void git(root, ['update-ref', '-m', `bijhalen: volg ${ref}`, branchRef, target, head]),
    repairRefs: () => undefined,
  };
  const block = execute(root, plan);
  return [`✓ ${branch} is at ${target}`, ...block];
}

/** @param {string} root @returns {Pick<Plan, 'refs' | 'repairRefs'>} */
function backRefs(root) {
  const kept = ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE'].map((name) => {
    const fullPath = gitPath(root, name);
    return { fullPath, content: withPath(name, () => contentOrNull(fullPath)) };
  });
  return {
    refs: () => {
      for (const { fullPath } of kept) rmSync(fullPath, { force: true });
    },
    repairRefs: () => {
      // The files were just deleted; `wx` never follows a symlink that was placed there meanwhile.
      for (const { fullPath, content } of kept) if (content !== null) writeFileSync(fullPath, content, { flag: 'wx' });
    },
  };
}

/** @param {string} out @returns {string[]} */
const nulPaths = (out) => out.split('\0').filter((filePath) => filePath !== '');

/** @param {string} root @returns {string[]} */
function stateBack(root) {
  if (!existsSync(gitPath(root, 'MERGE_HEAD'))) throw refused('no merge in progress; nothing to restore');
  const head = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  // Own work after `main`: the worktree differs from the index, or the index from the tree that `main` put in it.
  const boom = mergeBoom(root, head, git(root, ['rev-parse', 'MERGE_HEAD']).stdout.trim());
  const deviating = new Set([
    ...nulPaths(git(root, ['diff', '--name-only', '-z']).stdout),
    ...nulPaths(git(root, ['diff-index', '--cached', '--name-only', '-z', boom]).stdout),
  ]);
  const { schrijven } = dividePaths([...deviating], (filePath) => writable(root, filePath));
  if (schrijven.length > 0)
    throw listMessage(
      '✗ bijhalen refused: these files changed after bijhalen; commit, restore or keep them first:',
      schrijven,
    );
  // -R: from the index to HEAD, so the new side is HEAD.
  const plan = {
    sha: head,
    boom: head,
    changes: changes(root, ['diff-index', '--cached', '-R', head]),
    ...backRefs(root),
  };
  const block = execute(root, plan);
  return ['✓ merge aborted; index and writable files are back at HEAD', ...block];
}

/** @param {string} root @param {CatchUpState} stand @returns {string[]} */
function executeState(root, stand) {
  switch (stand.stand) {
    case 'main':
      return standMain(root);
    case 'volg':
      return stateFollow(root, stand.ref);
    case 'terug':
      return stateBack(root);
  }
}

/** @returns {number} */
function runCli() {
  /** @type {CatchUpState} */
  let stand;
  try {
    stand = catchUpArgs(process.argv.slice(2));
  } catch {
    console.error(USAGE);
    return 1;
  }
  try {
    const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).stdout.trim();
    console.log(executeState(root, stand).join('\n'));
    return 0;
  } catch (error) {
    console.error(error instanceof Message ? error.lines.join('\n') : `✗ bijhalen: ${reason(error)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = runCli();
