// What check:kit and kit:update share: fetch a kit release from the starter repository and judge it before any of its code
// runs (specs check-kit and kit-update). Only `node:` modules and kit-card.mjs.
import { Buffer, isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { blobs, blobText, CARD, entriesOf, gitBytes, isFile, objectIn } from './kit-card.mjs';
import { releasedValues, releaseHash, SHA, TAG, treeEntries } from './kit-card.mjs';

/** @typedef {import('./kit-card.mjs').TreeEntry} TreeEntry */
/** A birth card with every field in its form. @typedef {{ starter: string, kit: string, tag: string | null, commit: string | null, releaseHash: string }} Card */
/** A release in a repository that holds nothing of the app. @typedef {{ commit: string, files: Map<string, TreeEntry> }} Release */

const FETCH_TIMEOUT_MS = 120_000;
const HASH = /^sha256:[0-9a-f]{64}$/;
const VALUE = /^sha256:[0-9a-f]{64}(?:\+x)?$/;
const REPOSITORY = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
// The fetch keeps the URL rewriting and certificates of the machine, never its hooks or credentials: what it reads is public.
const NETWORK_CONFIG = ['core.hooksPath=/dev/null', 'core.fsmonitor=false', 'credential.helper=', 'core.askPass='];
const BAD_CHARACTER = /[\\\p{Cc}]/u;

/** The fetch did not succeed. */
export class Unreachable extends Error {}

/** True when a git call ended with exit status 1, which for the calls here means "no". @param {unknown} error */
const saysNo = (error) => error instanceof Error && 'status' in error && error.status === 1;

/** The output of a git call, or null when it says no. @param {readonly string[]} args */
export function gitAnswer(args) {
  try {
    return gitBytes(args).toString('utf8').trim();
  } catch (error) {
    if (saysNo(error)) return null;
    throw error;
  }
}

/** The real path of a folder, or null when nothing can be started from it. @param {string} folder */
function realFolder(folder) {
  try {
    return realpathSync(folder);
  } catch {
    return null;
  }
}

/**
 * The ordinary absolute folders of a PATH, without `node_modules/.bin` and without every folder below `root`.
 * @param {string | undefined} value @param {string} root @returns {string | null} null when none is left
 */
export function programPath(value, root) {
  const inside = realFolder(root) ?? root;
  const folders = (value ?? '').split(':').filter((folder) => {
    // An empty or relative entry means the working directory.
    if (!path.isAbsolute(folder) || /\/node_modules\/\.bin\/?$/.test(path.normalize(folder))) return false;
    const real = realFolder(folder);
    return real !== null && real !== inside && !real.startsWith(`${inside}${path.sep}`);
  });
  return folders.length === 0 ? null : folders.join(':');
}

/** The three numbers of a tag. @param {string} tag */
const versionOf = (tag) => tag.slice('template-v'.length).split('.').map(BigInt);

/** Whether a release tag is older than another, compared as numbers. @param {string} tag @param {string} than @returns {boolean} */
export function tagIsOlder(tag, than) {
  const other = versionOf(than);
  const numbers = versionOf(tag);
  const at = numbers.findIndex((number, index) => number !== other[index]);
  return at !== -1 && (numbers[at] ?? 0n) < (other[at] ?? 0n);
}

/** Whether a value is a map of paths to file values. @param {unknown} value */
function isFileMap(value) {
  const entries = entriesOf(value);
  return entries !== null && [...entries.values()].every((one) => typeof one === 'string' && VALUE.test(one));
}

/** @param {unknown} value @param {RegExp} form @returns {value is string} */
const hasForm = (value, form) => typeof value === 'string' && form.test(value);

/** `<owner>/<repo>` that can go into a URL. @param {unknown} value @returns {value is string} */
export const isRepository = (value) =>
  hasForm(value, REPOSITORY) && value.split('/').every((part) => part !== '.' && part !== '..');

/** The card with every field in its form, or null. @param {string} text @returns {Card | null} */
export function cardIn(text) {
  const card = objectIn(text);
  if (card === null) return null;
  const [starter, kit, tag, commit, hash] = ['starter', 'kit', 'tag', 'commit', 'releaseHash'].map((f) => card.get(f));
  if (!isRepository(starter) || typeof kit !== 'string' || kit === '' || !hasForm(hash, HASH)) return null;
  if (typeof card.get('$comment') !== 'string') return null;
  if (!isFileMap(card.get('kitFiles')) || !isFileMap(card.get('seedFiles'))) return null;
  if (tag !== null && !hasForm(tag, TAG)) return null;
  if (commit === null) return tag === null ? { starter, kit, tag, commit, releaseHash: hash } : null;
  return hasForm(commit, SHA) ? { starter, kit, tag, commit, releaseHash: hash } : null;
}

/**
 * The environment of a git call with every hook turned off that the configuration of that call names: `core.hooksPath`
 * does not turn those off (git 2.54). By `GIT_CONFIG_*`, because a name can hold `=`, behind what is there already.
 * @param {NodeJS.ProcessEnv} env @param {(args: string[]) => Buffer} read runs git with the configuration of that call
 * @returns {NodeJS.ProcessEnv}
 */
export function withoutNamedHooks(env, read) {
  /** @type {Buffer} */
  let listed = Buffer.alloc(0);
  try {
    listed = read(['config', '-z', '--name-only', '--get-regexp', '^hook\\.']);
  } catch (error) {
    if (!saysNo(error)) throw error;
  }
  // Such a name cannot be passed on, so it cannot be turned off either.
  if (!isUtf8(listed)) throw new Error('a hook whose name is not UTF-8');
  // `hook.<name>.<key>`: a name can hold dots, and a key of `hook` itself names no hook.
  const keys = listed
    .toString('utf8')
    .split('\0')
    .filter((key) => key.indexOf('.') !== key.lastIndexOf('.'));
  const names = [...new Set(keys.map((key) => key.slice('hook.'.length, key.lastIndexOf('.'))))];
  if (names.length === 0) return env;
  const from = Number(env['GIT_CONFIG_COUNT'] ?? 0);
  const added = names.flatMap((name, at) => [
    [`GIT_CONFIG_KEY_${String(from + at)}`, `hook.${name}.enabled`],
    [`GIT_CONFIG_VALUE_${String(from + at)}`, 'false'],
  ]);
  return { ...env, ...Object.fromEntries(added), GIT_CONFIG_COUNT: String(from + names.length) };
}

/**
 * One fetch of `main` and the tags into an empty repository.
 * @param {string} gitDir @param {{ repository: string, tags: readonly string[], env: NodeJS.ProcessEnv }} what
 * @returns {void}
 */
export function fetchReleases(gitDir, { repository, tags, env }) {
  const config = NETWORK_CONFIG.flatMap((setting) => ['-c', setting]);
  const wanted = tags.map((tag) => `+refs/tags/${tag}*:refs/starter/tags/${tag}*`);
  const refspecs = ['+refs/heads/main:refs/starter/main', ...wanted];
  const args = ['--git-dir', gitDir, 'fetch', '-q', '--no-tags', '--no-recurse-submodules'];
  // The fetch moves refs, so it starts the hooks that the configuration of the user names.
  const quiet = withoutNamedHooks(env, (query) =>
    execFileSync('git', [...config, '--git-dir', gitDir, ...query], { env, stdio: ['ignore', 'pipe', 'ignore'] }),
  );
  try {
    execFileSync('git', [...config, ...args, `https://github.com/${repository}.git`, ...refspecs], {
      env: { ...quiet, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '' },
      stdio: 'ignore',
      timeout: FETCH_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
  } catch {
    throw new Unreachable(`${repository} cannot be fetched`);
  }
}

/** The release of a tag. @param {string} gitDir @param {string} tag @returns {Release | 'absent' | 'stray'} `stray`: not in the history of `main` */
export function releaseAt(gitDir, tag) {
  const repository = ['--git-dir', gitDir];
  const commit = gitAnswer([...repository, 'rev-parse', '--verify', '-q', `refs/starter/tags/${tag}^{commit}`]);
  if (commit === null) return 'absent';
  if (gitAnswer([...repository, 'merge-base', '--is-ancestor', commit, 'refs/starter/main']) === null) return 'stray';
  return { commit, files: treeEntries(gitDir, commit) };
}

/** Whether a path of a release stays where it is put: no way out of its folder, into git or into the log. @param {string} file */
const isOrdinary = (file) =>
  !BAD_CHARACTER.test(file) && file.split('/').every((part) => !['', '.', '..', '.git'].includes(part.toLowerCase()));

/** The release hash from the git objects, or null when the release holds more than files. */
function hashOf(/** @type {string} */ gitDir, /** @type {Release['files']} */ files) {
  if (![...files.values()].every((entry) => isFile(entry))) return null;
  return releaseHash(releasedValues(gitDir, files));
}

/** Whether a release differs from the one on the card of the app. */
function differs(
  /** @type {Map<string, unknown> | null} */ card,
  /** @type {string | null} */ hash,
  /** @type {Card} */ known,
) {
  const fields = /** @type {const} */ (['starter', 'kit', 'tag', 'commit']);
  return hash !== known.releaseHash || fields.some((field) => card?.get(field) !== known[field]);
}

/**
 * Why a release may not be trusted, or null. `moved`: it is not the release that the app of `known` has under this tag.
 * Paths must be ordinary, except in the release that this app has already: that one is judged as it was taken.
 * @param {string} gitDir @param {Release} release
 * @param {{ starter: string, tag: string, known: Card | null }} expected `known` is the card of an app that has this release
 * @returns {'moved' | 'unfit' | null}
 */
export function releaseProblem(gitDir, release, { starter, tag, known }) {
  const entry = release.files.get(CARD);
  const card = entry !== undefined && isFile(entry) ? objectIn(blobText(gitDir, entry.oid)) : null;
  const hash = hashOf(gitDir, release.files);
  const had = known?.tag === tag ? known : null;
  if (had !== null && differs(card, hash, had)) return 'moved';
  const ordinary = had !== null || [...release.files.keys()].every(isOrdinary);
  const fits = ordinary && hash !== null && card?.get('releaseHash') === hash && hasForm(card.get('commit'), SHA);
  return fits && card.get('tag') === tag && card.get('starter') === starter ? null : 'unfit';
}

/** Writes `scripts/kit/` of a release below a folder. @param {string} gitDir @param {Release} release @param {string} folder @returns {void} */
export function writeScripts(gitDir, { files }, folder) {
  const scripts = [...files].filter(([file]) => file.startsWith('scripts/kit/'));
  const bytes = blobs(
    gitDir,
    scripts.map(([, entry]) => entry.oid),
  );
  for (const [at, [file]] of scripts.entries()) {
    mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    writeFileSync(path.join(folder, file), bytes[at] ?? Buffer.alloc(0));
  }
}
