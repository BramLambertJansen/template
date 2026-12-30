// Shared loader for the hook stubs (ADR 0045 point 3): runs `rails/hooks/<name>.mjs` as it is on main of the remote, never
// the version from the worktree, the branch or a bent local `origin/main`. Anchor and cache are in `.claude/hooks/.cache/`,
// a directory the Claude Code sandbox cannot write: `main` (the commit SHA of the remote, refreshed at the start of a
// session) and per tree oid the unpacked version, checked against the blob hashes before every run. The role gate and the
// workflow fail closed, also when the script crashes (except workflow session-start, which lets it through on purpose).
// `workflow toolchain-repair` (ADR 0112) refreshes the anchor like session-start and reports a loader error on stdout
// with exit 0.
// Before the first git call the loader moves a planted `.git/commondir` in a main checkout aside (ADR 0083 point 1): git
// would otherwise follow config and hooks from elsewhere. That rename is the only, deliberate exception to "the hook puts
// nothing back".
// After `workflow session-start` the loader cleans up old unpacked versions in its own cache (`cleanUp`), never before
// or during this hook.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GIT_DIR = path.resolve(HERE, '..', '..', '.git');
const CACHE = path.join(HERE, '.cache');
const ANCHOR = path.join(CACHE, 'main');
const COMPLETE = '.complete';
const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
// No replace objects (otherwise `git replace` forges the unpacked content) and never ask for credentials.
const GIT_ENV = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' };

/** @param {string[]} args @param {number} [timeout] */
function git(args, timeout) {
  return execFileSync('git', args, { cwd: HERE, encoding: 'utf8', env: GIT_ENV, stdio: ['ignore', 'pipe', 'ignore'], timeout });
}

/** @param {string} oid */
function blob(oid) {
  return execFileSync('git', ['cat-file', 'blob', oid], { cwd: HERE, env: GIT_ENV, stdio: ['ignore', 'pipe', 'ignore'] });
}

/** @param {string} sha */
function hasCommit(sha) {
  try {
    git(['cat-file', '-e', `${sha}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function readAnchor() {
  try {
    const sha = readFileSync(ANCHOR, 'utf8').trim();
    return OID.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

/** Asks the remote for the SHA of main, fetches the object if needed and records it as the anchor; null on an error. */
function refresh() {
  try {
    const sha = git(['ls-remote', 'origin', 'refs/heads/main'], 4000).split('\t')[0]?.trim() ?? '';
    if (!OID.test(sha)) return null;
    if (!hasCommit(sha)) git(['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main'], 4000);
    if (!hasCommit(sha)) return null;
    mkdirSync(CACHE, { recursive: true });
    const temporary = `${ANCHOR}.tmp-${String(process.pid)}`;
    writeFileSync(temporary, sha);
    renameSync(temporary, ANCHOR);
    return sha;
  } catch {
    return null;
  }
}

/** Git oid of an object (sha1 or sha256, by the length of the expected oid). @param {string} kind @param {Uint8Array} data @param {number} length */
function objectOid(kind, data, length) {
  return createHash(length === 64 ? 'sha256' : 'sha1')
    .update(`${kind} ${String(data.length)}\0`)
    .update(data)
    .digest('hex');
}

/**
 * The raw content of an object, only if it matches its oid. Git does not check that on a plain read, and `.git/objects` is
 * writable for the sandbox: a loose, forged object under the anchor would otherwise unpack a tree of its own.
 * @param {string} kind @param {string} oid
 */
function checked(kind, oid) {
  const data = execFileSync('git', ['cat-file', kind, oid], { cwd: HERE, env: GIT_ENV, stdio: ['ignore', 'pipe', 'ignore'] });
  if (objectOid(kind, data, oid.length) !== oid) throw new Error(`object ${oid} does not match its hash`);
  return data;
}

/** Entries of a checked tree. @param {string} oid @returns {{ mode: string, name: string, oid: string }[]} */
function entries(oid) {
  const data = checked('tree', oid);
  const width = oid.length / 2;
  const list = [];
  for (let i = 0; i < data.length; ) {
    const space = data.indexOf(0x20, i);
    const nul = data.indexOf(0, space);
    if (space < 0 || nul < 0) throw new Error(`tree ${oid} is unreadable`);
    const id = data.subarray(nul + 1, nul + 1 + width).toString('hex');
    list.push({ mode: data.subarray(i, space).toString(), name: data.subarray(space + 1, nul).toString(), oid: id });
    i = nul + 1 + width;
  }
  return list;
}

/** Tree oid of `rails/hooks` in the commit if `<name>.mjs` is in it, otherwise null; every object on the path checked. @param {string | null} sha @param {string} name */
function treeOf(sha, name) {
  if (sha === null) return null;
  try {
    let oid = /^tree ([0-9a-f]+)\n/.exec(checked('commit', sha).toString())?.[1];
    for (const part of ['rails', 'hooks'])
      oid = oid === undefined ? undefined : entries(oid).find((entry) => entry.name === part && entry.mode === '40000')?.oid;
    return oid !== undefined && entries(oid).some((entry) => entry.name === `${name}.mjs`) ? oid : null;
  } catch {
    return null;
  }
}

/**
 * The anchor; refreshed without an anchor, when the hook is not in it, or at the start of a session. The role gate never
 * uses the network: when its timeout of 10 s expires, `onFailure: "block"` stops the call (ADR 0045 point 3).
 * Its anchor is recorded by `workflow session-start`.
 * @param {string} name @param {boolean} sessionStart
 */
function source(name, sessionStart) {
  const anchor = readAnchor();
  const current = sessionStart ? null : pair(anchor, name);
  // The role gate and the status line (which runs often) never via the network; a new status line comes with session-start.
  if (current !== null || name === 'role-gate' || name === 'status-line') return current;
  return pair(refresh(), name) ?? pair(anchor, name);
}

/** @param {string | null} sha @param {string} name @returns {{ sha: string, tree: string } | null} */
function pair(sha, name) {
  const tree = treeOf(sha, name);
  return sha === null || tree === null ? null : { sha, tree };
}

/** All files under a checked tree. @param {string} tree @param {string} [prefix] @returns {{ file: string, oid: string }[]} */
function content(tree, prefix = '') {
  return entries(tree).flatMap(({ mode, name, oid }) => {
    if (mode === '40000') return content(oid, `${prefix}${name}/`);
    if (mode !== '100644' && mode !== '100755') throw new Error(`rails/hooks/${prefix}${name} is not a regular file on main`);
    return [{ file: `${prefix}${name}`, oid }];
  });
}

/** Exactly the files of the tree (plus the marker), with the right content, without symlinks or extras. @param {string} dir @param {{ file: string, oid: string }[]} list */
function intact(dir, list) {
  try {
    const items = readdirSync(dir, { recursive: true, withFileTypes: true });
    if (items.some((item) => !item.isFile() && !item.isDirectory())) return false;
    const present = items
      .filter((item) => item.isFile())
      .map((item) => path.relative(dir, path.join(item.parentPath, item.name)).split(path.sep).join('/'));
    const expected = new Set([...list.map(({ file }) => file), COMPLETE]);
    if (present.length !== expected.size || present.some((file) => !expected.has(file))) return false;
    return list.every(({ file, oid }) => objectOid('blob', readFileSync(path.join(dir, file)), oid.length) === oid);
  } catch {
    return false;
  }
}

/** @param {{ file: string, oid: string }[]} list @param {string} target @param {string} tree */
function write(list, target, tree) {
  for (const { file, oid } of list) {
    const full = path.join(target, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, blob(oid));
  }
  writeFileSync(path.join(target, COMPLETE), tree);
}

/**
 * Sets the mtime of a reused version to now, so that `cleanUp` measures "not used for more than a day" and not "unpacked
 * long ago". It swallows an error: then only the moment of unpacking counts.
 * @param {string} dir
 */
function markUse(dir) {
  try {
    const now = new Date();
    utimesSync(dir, now, now);
  } catch {
    // Cannot be marked: the version runs as usual.
  }
}

/**
 * Moves a target directory that is not intact aside under a name that matches `CLEANABLE`, so that `cleanUp` cleans it up
 * later. A directory that is not there (any more), or that a parallel run meanwhile put down intact, is left alone: an
 * intact directory is never deleted while another hook loads it (spec cloud-toolchain-zelfherstel/AC-10).
 * @param {string} target @param {{ file: string, oid: string }[]} list @param {string} aside
 */
function putAside(target, list, aside) {
  try {
    lstatSync(target);
  } catch {
    return;
  }
  if (intact(target, list)) return;
  try {
    renameSync(target, aside);
  } catch {
    // Gone or replaced by a parallel run: the check after unpacking decides.
  }
}

/** Reuses an intact cache; otherwise unpacks again, atomically via a temporary directory. @param {string} tree */
function unpack(tree) {
  const list = content(tree);
  const target = path.join(CACHE, tree);
  if (intact(target, list)) {
    markUse(target);
    return target;
  }
  const time = Date.now();
  putAside(target, list, `${target}.tmp-${String(process.pid)}-${String(time)}`);
  // A different time than the directory moved aside, so the two names never coincide.
  const temporary = `${target}.tmp-${String(process.pid)}-${String(time + 1)}`;
  try {
    write(list, temporary, tree);
    renameSync(temporary, target);
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true });
    if (!intact(target, list)) throw error;
  }
  if (!intact(target, list)) throw new Error('the unpacked version does not match main');
  return target;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// A tree oid, or a temporary directory that `unpack` left behind (`<tree-oid>.tmp-<pid>-<time>`).
const CLEANABLE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?(?:\.tmp-\d+-\d+)?$/;

/**
 * Cleans up old unpacked versions: every real directory directly under the cache with a name fit for cleanup, except the
 * current one, if it has not been used for more than a day (`markUse`). That margin spares a version that another
 * session still uses. The anchor, symlinks and other names stay; every error is swallowed and the cleanup only comes after
 * the hook, so output and exit code do not change. If a version is still deleted while a hook loads it, the role gate
 * fails closed and the next call unpacks again.
 * @param {string} current tree oid of the version that just ran @param {number} now
 */
function cleanUp(current, now) {
  let names;
  try {
    names = readdirSync(CACHE);
  } catch {
    return;
  }
  for (const name of names) {
    if (name === current || !CLEANABLE.test(name)) continue;
    const dir = path.join(CACHE, name);
    try {
      const info = lstatSync(dir);
      if (info.isDirectory() && now - info.mtimeMs > DAY_MS) rmSync(dir, { recursive: true, force: true });
    } catch {
      // Cannot be deleted (permissions, just gone): leave it, the next session start tries again.
    }
  }
}

function readStdin() {
  try {
    return readFileSync(0);
  } catch {
    return new Uint8Array();
  }
}

/**
 * The path `.git/commondir` if something is on it in a main checkout (file, symlink, directory) or `lstat` gives an error
 * other than ENOENT; null in a worktree (`.git` is a file there) and if the path does not exist.
 */
function plantedPath() {
  try {
    if (!lstatSync(GIT_DIR).isDirectory()) return null;
  } catch {
    return null;
  }
  const planted = path.join(GIT_DIR, 'commondir');
  try {
    lstatSync(planted);
    return planted;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT' ? null : planted;
  }
}

/** `toolchain-repair`, or the name that a session of before the rename still sends (until phase 9). @param {string | undefined} event */
const isRepairEvent = (event) => event === 'toolchain-repair' || event === 'toolchain-herstel';

/** Block where the event knows it, report where it only gives context, stay silent for metrics and status line. @param {string} name @param {string | undefined} event */
function outcomeWhenPlanted(name, event) {
  if (name === 'metrics' || name === 'status-line') return 'silent';
  if (name === 'notification' || (name === 'workflow' && (event === 'session-start' || isRepairEvent(event)))) return 'reports';
  return 'blocks';
}

/**
 * The message when the rename fails. Hooks of one event run in parallel: ENOENT means another hook moved the file aside
 * just before; every other error asks the owner to remove it outside Claude Code.
 * @param {string} planted @param {unknown} error
 */
function messageOnRename(planted, error) {
  if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
    return `a planted ${planted} was already moved aside by another hook of this event as ${planted}.planted-*`;
  const reason = error instanceof Error ? error.message : String(error);
  return (
    `a planted ${planted} could not be moved aside (${reason}); remove it yourself outside Claude Code, for example with ` +
    '`mv .git/commondir .git/commondir.planted` in a terminal of your own'
  );
}

/**
 * ADR 0083 point 1 (lesson #553): a main checkout never has `.git/commondir`; if it is there, it redirects git to config
 * and hooks from elsewhere. Without a git call the loader moves it aside as `commondir.planted-<time>` and stops. If the
 * rename fails, the owner removes it outside Claude Code and the outcome per event stays the same. Returns true if the
 * loader must stop.
 * @param {string} name
 */
function plantedCommondir(name) {
  const planted = plantedPath();
  if (planted === null) return false;
  const aside = `${planted}.planted-${String(Date.now())}`;
  let message;
  try {
    renameSync(planted, aside);
    message = `a planted ${planted} was moved aside as ${aside}`;
  } catch (error) {
    message = messageOnRename(planted, error);
  }
  const outcome = outcomeWhenPlanted(name, process.argv[2]);
  const text = `hook ${name} (ADR 0083 point 1): ${message}; the hook made no git call`;
  if (outcome === 'blocks') process.stderr.write(`${text}; the hook fails closed\n`);
  else if (outcome === 'reports') process.stdout.write(`${text}\n`);
  process.exitCode = outcome === 'blocks' ? 2 : 0;
  return true;
}

// Events in which the workflow is a gate: there a crash (exit 1) would otherwise pass in Claude Code (lesson #995).
const GATES = new Set(['post-edit', 'stop', 'subagent-stop']);

/** `workflow toolchain-repair` (ADR 0112): refreshes the anchor and reports a loader error on stdout with exit 0. @param {string} name */
const isRepair = (name) => name === 'workflow' && isRepairEvent(process.argv[2]);

/**
 * An error of the loader. For `workflow toolchain-repair` one line on stdout and exit 0: SessionStart stops nothing, and
 * that way the line lands in the context of the start (spec cloud-toolchain-zelfherstel/AC-10).
 * @param {string} name @param {boolean} closed @param {string} reason
 */
function refuse(name, closed, reason) {
  if (isRepair(name)) {
    process.stdout.write(`! toolchain-repair not started (ADR 0045): ${reason}\n`);
    process.exitCode = 0;
    return;
  }
  process.stderr.write(`hook ${name} (ADR 0045): ${reason}${closed ? '; the hook fails closed' : ''}\n`);
  process.exitCode = closed ? 2 : 0;
}

/**
 * Outcome of `workflow toolchain-repair`: the script always ends with exit 0 and at most one line. If it stopped without
 * an exit code, or with another code without anything on stdout (a crash before its own try), then the `!` line of `refuse`
 * with exit 0; otherwise output and exit code pass through (spec cloud-toolchain-zelfherstel/AC-10).
 * @param {import('node:child_process').SpawnSyncReturns<Buffer>} result @param {string} name
 */
function afterRepair(result, name) {
  const output = result.stdout.toString();
  if (result.status === null || (result.status !== 0 && output === '')) {
    const how = result.status === null ? 'without an exit code' : `with exit code ${String(result.status)}`;
    return refuse(name, false, `rails/hooks/${name}.mjs stopped ${how}`);
  }
  process.stdout.write(output);
  process.exitCode = result.status;
}

/** The role gate and the workflow gates know only exit 0 and 2. @param {string} name */
const isGate = (name) => name === 'role-gate' || (name === 'workflow' && GATES.has(process.argv[2] ?? ''));

/**
 * The anchor and the unpacked, checked directory of the hook; null after `refuse`.
 * @param {string} name @param {boolean} closed @param {boolean} refreshing
 * @returns {{ dir: string, anchor: string } | null}
 */
function load(name, closed, refreshing) {
  try {
    const found = source(name, refreshing);
    if (found !== null) return { dir: unpack(found.tree), anchor: found.sha };
    refuse(name, closed, `no valid anchor with rails/hooks/${name}.mjs; a new session with network records it`);
  } catch (error) {
    refuse(name, closed, error instanceof Error ? error.message : String(error));
  }
  return null;
}

/** The environment of the hook with only the English name of the anchor. @param {string} anchor */
function hookEnv(anchor) {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, RAILS_ANCHOR: anchor };
  // An older name from outside would count as a second, different anchor (names, rule 5 point 3).
  delete env['RAILS_ANKER'];
  return env;
}

/**
 * Runs `rails/hooks/<name>.mjs` of main with the same args, stdin, env and cwd, and passes on output and exit code. The
 * role gate and the workflow gates (`GATES`) know only 0 and 2: every other exit code of the script (also a crash)
 * becomes 2 there.
 * @param {string} name
 * @param {boolean} closed true: a loader error is exit 2 (role gate, workflow); false: exit 0 (metrics)
 */
export function run(name, closed) {
  const input = readStdin();
  if (plantedCommondir(name)) return;
  const sessionStart = name === 'workflow' && process.argv[2] === 'session-start';
  // In the cloud toolchain-repair refreshes the anchor like session-start (on a fresh VM there is none otherwise), but
  // does not clean up; locally the hook does nothing and the loader does not ask the remote.
  const repair = isRepair(name);
  const refreshing = sessionStart || (repair && process.env['CLAUDE_CODE_REMOTE'] === 'true');
  const loaded = load(name, closed, refreshing);
  if (loaded === null) return;
  const { dir, anchor } = loaded;
  const result = spawnSync(process.execPath, [path.join(dir, `${name}.mjs`), ...process.argv.slice(2)], {
    input,
    stdio: ['pipe', repair ? 'pipe' : 'inherit', 'inherit'],
    // The script reads its trusted base (gates, registry, runner) from this anchor, not from the local origin/main.
    env: hookEnv(anchor),
  });
  if (repair) return afterRepair(result, name);
  if (result.status === null) return refuse(name, closed, `rails/hooks/${name}.mjs stopped without an exit code`);
  // The role gate and the workflow gates give only 0 or 2. Every other code is a crash, such as a load error before the
  // script's own try (exit 1), and Claude Code would let it pass. session-start lets an error pass on purpose (workflow.mjs).
  if (isGate(name) && result.status !== 0 && result.status !== 2)
    return refuse(name, true, `rails/hooks/${name}.mjs gave exit code ${String(result.status)}`);
  process.exitCode = result.status;
  // Only after the hook: its output and exit code are fixed by then.
  if (sessionStart) cleanUp(path.basename(dir), Date.now());
}
