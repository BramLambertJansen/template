// check:kit (spec check-kit): a PR in an app changes no file of the kit. Runs in `.github/workflows/kit.yml` with the code of
// `main`; the PR is only git data. It proves that the release of the birth card may be trusted and starts the comparison of
// that release (kit-compare.mjs). Only `node:` modules and kit-card.mjs. The messages are the table "Edge cases" of the spec.
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { blobs, blobText, CARD, checkText, entriesOf, gitBytes, isFile, objectIn } from './kit-card.mjs';
import { releasedValues, releaseHash, SHA, TAG, treeEntries } from './kit-card.mjs';

const PR = 'refs/check-kit/pr';
const COMPARE = 'scripts/kit/kit-compare.mjs';
const FETCH_TIMEOUT_MS = 120_000;
const HASH = /^sha256:[0-9a-f]{64}$/;
const VALUE = /^sha256:[0-9a-f]{64}(?:\+x)?$/;
const REPOSITORY = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
// The fetch keeps the URL rewriting and certificates of the machine, never its hooks or credentials: the starter is public.
const NETWORK_CONFIG = ['core.hooksPath=/dev/null', 'core.fsmonitor=false', 'credential.helper=', 'core.askPass='];
const REPOSITORY_VARIABLES = new Set(
  ['DIR', 'WORK_TREE', 'INDEX_FILE', 'OBJECT_DIRECTORY', 'COMMON_DIR', 'NAMESPACE'].map((name) => `GIT_${name}`),
);

const REPAIR = 'The owner repairs it: docs/landing-boundary.md, "When check:kit is broken on main".';
const NO_MAIN_CARD = `main has no birth card (${CARD}), so there is no release to compare with. ${REPAIR}`;
const MAIN_UNREADABLE = `the birth card on main (${CARD}) cannot be read. ${REPAIR}`;
const NOT_CHECKED =
  'NOT CHECKED. This is the starter repository itself: its content comes from the kit, and this check cannot compare it yet.';
const TRIAL = 'this app was made from a trial: its birth card names no release. Start again from a release.';
const COMBINE = 'this PR cannot be combined with main. Solve the conflict and push; the check then runs again.';
const REMOVED = `this PR removes the birth card (${CARD}). Put it back as it is on main.`;
const PR_UNREADABLE = `the birth card in this PR (${CARD}) cannot be read. Put it back as it is on main.`;
const NO_TAG = 'the birth card in this PR names no kit release (template-v<x.y.z>). Put it back as it is on main.';
const UNFINISHED =
  'the check could not finish, so nothing is proven. Run it again. Still red: see docs/landing-boundary.md, "When check:kit is broken on main".';

/** A line of the spec that ends the run. */
class Refusal extends Error {}

/** @typedef {{ starter: string, kit: string, tag: string | null, commit: string | null, releaseHash: string }} MainCard */
/** @typedef {{ gitDir: string, main: string, pr: string }} App */
/** @typedef {{ gitDir: string, commit: string, files: Map<string, import('./kit-card.mjs').TreeEntry> }} Release */

/** True when a git call ended with exit status 1, which for the calls here means "no". @param {unknown} error */
const saysNo = (error) => error instanceof Error && 'status' in error && error.status === 1;

/** The output of a git call, or null when it says no. @param {readonly string[]} args */
function gitAnswer(args) {
  try {
    return gitBytes(args).toString('utf8').trim();
  } catch (error) {
    if (saysNo(error)) return null;
    throw error;
  }
}

/** Whether a value is a map of paths to file values. @param {unknown} value */
function isFileMap(value) {
  const entries = entriesOf(value);
  return entries !== null && [...entries.values()].every((one) => typeof one === 'string' && VALUE.test(one));
}

/** @param {unknown} value @param {RegExp} form @returns {value is string} */
const hasForm = (value, form) => typeof value === 'string' && form.test(value);

/** `<owner>/<repo>` that can go into a URL. @param {unknown} value @returns {value is string} */
const isRepository = (value) =>
  hasForm(value, REPOSITORY) && value.split('/').every((part) => part !== '.' && part !== '..');

/** The card with every field in its form, or null. @param {string} text @returns {MainCard | null} */
function cardIn(text) {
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

/** @param {App} app @returns {MainCard} */
function mainCard({ gitDir, main }) {
  const entry = treeEntries(gitDir, main, CARD).get(CARD);
  if (entry === undefined) throw new Refusal(NO_MAIN_CARD);
  const card = isFile(entry) ? cardIn(blobText(gitDir, entry.oid)) : null;
  if (card === null) throw new Refusal(MAIN_UNREADABLE);
  return card;
}

/** The tree that landing the PR would give. @param {App} app */
function resultTree({ gitDir, main, pr }) {
  const repository = ['--git-dir', gitDir];
  if (gitAnswer([...repository, 'merge-base', main, pr]) === null) throw new Refusal(COMBINE);
  const merged = gitAnswer([
    ...repository,
    '-c',
    'merge.directoryRenames=false',
    'merge-tree',
    '--write-tree',
    main,
    pr,
  ]);
  const [tree = ''] = (merged ?? '').split('\n');
  if (merged === null) throw new Refusal(COMBINE);
  return tree;
}

/** The three numbers of a tag. @param {string} tag */
const versionOf = (tag) => tag.slice('template-v'.length).split('.').map(BigInt);

/** @param {string} tag @param {string} than */
function isOlder(tag, than) {
  const other = versionOf(than);
  const numbers = versionOf(tag);
  const at = numbers.findIndex((number, index) => number !== other[index]);
  return at !== -1 && (numbers[at] ?? 0n) < (other[at] ?? 0n);
}

/** The tag of the card in the result, the only part of it that is used here. @param {string} gitDir @param {string} tree @param {string} mainTag */
function resultTag(gitDir, tree, mainTag) {
  const entry = treeEntries(gitDir, tree, CARD).get(CARD);
  if (entry === undefined) throw new Refusal(REMOVED);
  const card = isFile(entry) ? objectIn(blobText(gitDir, entry.oid)) : null;
  if (card === null) throw new Refusal(PR_UNREADABLE);
  const tag = card.get('tag');
  if (!hasForm(tag, TAG)) throw new Refusal(NO_TAG);
  if (isOlder(tag, mainTag)) {
    throw new Refusal(
      `this PR goes back from kit release ${mainTag} to ${tag}. An app never goes to an older release.`,
    );
  }
  return tag;
}

/** One fetch of `main` and the tag of the starter; a tag that is not there is an absent ref. @param {string} gitDir @param {string} starter @param {string} tag */
function fetchStarter(gitDir, starter, tag) {
  const inherited = Object.entries(process.env).filter(([name]) => !REPOSITORY_VARIABLES.has(name));
  const config = NETWORK_CONFIG.flatMap((setting) => ['-c', setting]);
  const refspecs = ['+refs/heads/main:refs/starter/main', `+refs/tags/${tag}*:refs/starter/tags/${tag}*`];
  const args = ['--git-dir', gitDir, 'fetch', '-q', '--no-tags', '--no-recurse-submodules'];
  try {
    execFileSync('git', [...config, ...args, `https://github.com/${starter}.git`, ...refspecs], {
      env: { ...Object.fromEntries(inherited), GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '' },
      stdio: 'ignore',
      timeout: FETCH_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
  } catch {
    throw new Refusal(`${starter} cannot be fetched, so nothing was compared. Run the check again later.`);
  }
}

/** The release of a tag, in a new repository that holds nothing of the app. @param {string} dir @param {string} starter @param {string} tag @returns {Release} */
function fetchRelease(dir, starter, tag) {
  const gitDir = path.join(dir, 'release');
  gitBytes(['init', '-q', '--bare', '--template=', gitDir]);
  fetchStarter(gitDir, starter, tag);
  const repository = ['--git-dir', gitDir];
  const commit = gitAnswer([...repository, 'rev-parse', '--verify', '-q', `refs/starter/tags/${tag}^{commit}`]);
  if (commit === null) throw new Refusal(`${starter} has no release ${tag}.`);
  if (gitAnswer([...repository, 'merge-base', '--is-ancestor', commit, 'refs/starter/main']) === null) {
    throw new Refusal(`${tag} is not in the history of main of ${starter}. Nothing of it was run.`);
  }
  return { gitDir, commit, files: treeEntries(gitDir, commit) };
}

/** The release hash from the git objects, or null when the release holds more than files. @param {Release} release */
function hashOf({ gitDir, files }) {
  if (![...files.values()].every(isFile)) return null;
  return releaseHash(releasedValues(gitDir, files));
}

/** Refuses a release that may not be trusted. @param {Release} release @param {MainCard} main @param {string} tag */
function judgeRelease(release, main, tag) {
  const entry = release.files.get(CARD);
  const card = entry !== undefined && isFile(entry) ? objectIn(blobText(release.gitDir, entry.oid)) : null;
  const hash = hashOf(release);
  const fields = /** @type {const} */ (['starter', 'kit', 'tag', 'commit']);
  if (tag === main.tag && (hash !== main.releaseHash || fields.some((field) => card?.get(field) !== main[field]))) {
    throw new Refusal(
      `kit release ${tag} is no longer the one this app has: its content changed in ${main.starter}. Nothing of it was run. The owner looks at that tag.`,
    );
  }
  const fits = hash !== null && card?.get('releaseHash') === hash;
  if (!fits || card?.get('tag') !== tag || card.get('starter') !== main.starter) {
    throw new Refusal(`kit release ${tag} does not fit its own birth card. Do not use it; report it as a kit lesson.`);
  }
}

/** Writes `scripts/kit/` of the release below `dir`. @param {Release} release @param {string} dir */
function writeScripts({ gitDir, files }, dir) {
  const scripts = [...files].filter(([file]) => file.startsWith('scripts/kit/'));
  const bytes = blobs(
    gitDir,
    scripts.map(([, entry]) => entry.oid),
  );
  for (const [at, [file]] of scripts.entries()) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), bytes[at] ?? Buffer.alloc(0));
  }
}

/**
 * Runs the comparison of the release. The call, the exit codes 0 and 1 and the first words of its output are a contract
 * between releases. Its stderr is dropped: a stack can hold a path of the PR.
 * @param {string} dir @param {Release} release @param {App & { result: string }} app
 */
function compare(dir, release, { gitDir, main, result }) {
  if (!release.files.has(COMPARE)) return null;
  writeScripts(release, dir);
  const flags = { app: gitDir, main, result, release: release.gitDir, commit: release.commit };
  const args = Object.entries(flags).flatMap(([name, value]) => [`--${name}`, value]);
  const run = spawnSync(process.execPath, [path.join(dir, COMPARE), ...args], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
  const { status, stdout } = run;
  if ((status !== 0 && status !== 1) || !stdout.startsWith('check:kit: ')) throw new Refusal(UNFINISHED);
  return { status, text: stdout };
}

/** The steps of "Order of trust"; the first one that refuses ends the run. @param {string} dir a temporary directory */
function check(dir) {
  const gitDir = gitBytes(['rev-parse', '--absolute-git-dir']).toString('utf8').trim();
  const commitOf = (/** @type {string} */ name) =>
    gitBytes(['--git-dir', gitDir, 'rev-parse', '--verify', `${name}^{commit}`])
      .toString('utf8')
      .trim();
  const app = { gitDir, main: commitOf('HEAD'), pr: commitOf(PR) };
  const main = mainCard(app);
  if (process.env['REPO']?.toLowerCase() === main.starter.toLowerCase()) {
    return { status: 0, text: checkText('warning', [`check:kit: ${NOT_CHECKED}`]) };
  }
  if (main.tag === null) throw new Refusal(TRIAL);
  const result = resultTree(app);
  const tag = resultTag(gitDir, result, main.tag);
  const release = fetchRelease(dir, main.starter, tag);
  judgeRelease(release, main, tag);
  const compared = compare(dir, release, { ...app, result });
  if (compared === null) throw new Refusal(`kit release ${tag} does not hold this check. Take a newer release.`);
  return compared;
}

/** The outcome of a run; anything unexpected is red and says nothing of what git or Node said. */
function outcome() {
  try {
    const dir = mkdtempSync(path.join(tmpdir(), 'check-kit-'));
    try {
      return check(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  } catch (error) {
    const message = error instanceof Refusal ? error.message : UNFINISHED;
    return { status: 1, text: checkText('error', [`check:kit: ${message}`]) };
  }
}

// No `import.meta.main` around this: a Node that does not know it would do nothing and leave the required check green.
// Nothing imports this file.
const { status, text } = outcome();
process.stdout.write(text);
process.exitCode = status;
