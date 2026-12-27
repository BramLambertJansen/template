// The launcher of `pnpm kit:update <tag>` in an app (spec kit-update): it finds, fetches and judges the release that the app
// has and the one that is asked for, and starts the update code of the new one. It holds only what has to happen before code
// of that release may run. Only `node:` modules, kit-card.mjs and kit-release.mjs.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { blobText, CARD, gitBytes, isFile, STARTER, TAG, treeEntries } from './kit-card.mjs';
import { cardIn, fetchReleases, programPath, releaseAt, releaseProblem } from './kit-release.mjs';
import { tagIsOlder, Unreachable, writeScripts } from './kit-release.mjs';

/** @typedef {import('./kit-release.mjs').Card} Card */
/** @typedef {import('./kit-release.mjs').Release} Release */
/** @typedef {{ root: string, gitDir: string, head: string, main: string, card: Card & { tag: string }, asked: string }} App */

const SHOW = 'scripts/kit/kit-plan-show.mjs';
// All that the fetch gets from the environment: no token, and no `GIT_CONFIG_*` that could change the address.
const FETCH_VARIABLES = [
  ...['PATH', 'HOME', 'XDG_CONFIG_HOME', 'TMPDIR'],
  ...['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'].flatMap((name) => [name, name.toUpperCase()]),
  ...['GIT_SSL_CAINFO', 'GIT_SSL_CAPATH', 'SSL_CERT_FILE', 'SSL_CERT_DIR'],
];
const RELEASE_NOTES = `.kit/release-notes.md of ${STARTER} whether another release has to come first; otherwise report it as a kit lesson.`;
const USAGE = 'give one kit release: pnpm kit:update template-v<x.y.z>.';
const NO_CHECKOUT =
  'this is not a checkout of an app with a commit and origin/main. Run git fetch origin main, then this again. Still the same: is the folder yours? git refuses one of another user.';
const NO_CARD = `origin/main has no birth card that can be read (${CARD}). See docs/landing-boundary.md, "When check:kit is broken on main".`;
const TRIAL = 'this app was made from a trial: its birth card names no release. Start again from a release.';
const UNFINISHED =
  'the command could not finish: is git there, and can a temporary folder be made outside this checkout? Run it again. Still the same: report it as a kit lesson.';

/** A line of the spec that ends the run. */
class Refusal extends Error {}

/** An answer of git about the repository; when git itself says no, this is no checkout of an app. */
function asked(/** @type {string} */ root, /** @type {string[]} */ ...args) {
  try {
    return gitBytes(['-C', root, 'rev-parse', ...args])
      .toString('utf8')
      .trim();
  } catch (error) {
    if (error instanceof Error && 'status' in error && typeof error.status === 'number') throw new Refusal(NO_CHECKOUT);
    throw error;
  }
}

/** The birth card on `origin/main`, never that of the branch or the worktree. @param {string} gitDir @param {string} main */
function cardOn(gitDir, main) {
  const entry = treeEntries(gitDir, main, CARD).get(CARD);
  const card = entry !== undefined && isFile(entry) ? cardIn(blobText(gitDir, entry.oid)) : null;
  if (card === null) throw new Refusal(NO_CARD);
  const { tag, starter } = card;
  if (tag === null) throw new Refusal(TRIAL);
  if (starter !== STARTER) {
    throw new Refusal(`the birth card on origin/main names ${starter}, and releases come only from ${STARTER}.`);
  }
  return { ...card, tag };
}

/**
 * The repository that the script stands in, and the release it has. git comes from a PATH without the folders of the app:
 * `pnpm` puts `node_modules/.bin` first.
 * @param {string} tag @returns {App}
 */
function appOf(tag) {
  const root = realpathSync(path.join(import.meta.dirname, '../..'));
  const folders = programPath(process.env['PATH'], root);
  if (folders === null) throw new Error('no folder on PATH to take git from');
  process.env['PATH'] = folders;
  const gitDir = asked(root, '--absolute-git-dir');
  const [head, main] = ['HEAD', 'refs/remotes/origin/main'].map((ref) =>
    asked(root, '--verify', '-q', `${ref}^{commit}`),
  );
  if (head === undefined || main === undefined) throw new Refusal(NO_CHECKOUT);
  const card = cardOn(gitDir, main);
  if (!tagIsOlder(card.tag, tag)) {
    throw new Refusal(
      `${tag} is not newer than ${card.tag}, the release of this app. An app never goes to an older release.`,
    );
  }
  return { root, gitDir, head, main, card, asked: tag };
}

/** A new folder outside the checkout: a `TMPDIR` inside it is refused before anything is made. @param {string} root */
function temporaryFolder(root) {
  // The real path: a relative `TMPDIR` or a link could lead into the checkout, and the update code gets it as its own place.
  const temporary = realpathSync(tmpdir());
  if (temporary === root || temporary.startsWith(`${root}${path.sep}`))
    throw new Error('TMPDIR lies inside the checkout');
  return mkdtempSync(path.join(temporary, 'kit-update-'));
}

/** Both releases in a new repository that holds nothing of the app. @param {string} gitDir @param {string[]} tags */
function fetched(gitDir, tags) {
  gitBytes(['init', '-q', '--bare', '--template=', gitDir]);
  const env = Object.fromEntries(
    FETCH_VARIABLES.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])),
  );
  try {
    fetchReleases(gitDir, { repository: STARTER, tags, env });
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error;
    throw new Refusal(
      `${STARTER} cannot be fetched from github.com. Check the connection, and whether your .gitconfig sends github.com elsewhere, and run this again.`,
    );
  }
  const releases = tags.map((tag) => ({ tag, release: releaseAt(gitDir, tag) }));
  const absent = releases.find(({ release }) => release === 'absent');
  if (absent !== undefined) throw new Refusal(`${STARTER} has no release ${absent.tag}.`);
  return releases.map(({ tag, release }) => {
    if (typeof release === 'string') {
      throw new Refusal(`${tag} is not in the history of main of ${STARTER}. Nothing of it was run.`);
    }
    return release;
  });
}

/** The two releases, judged before a byte of either runs. @param {string} gitDir @param {App} app */
function judged(gitDir, { card, asked: tag }) {
  const [old, next] = fetched(gitDir, [card.tag, tag]);
  if (old === undefined || next === undefined) throw new Error('two releases were asked for');
  if (releaseProblem(gitDir, old, { starter: STARTER, tag: card.tag, known: card }) !== null) {
    throw new Refusal(
      `kit release ${card.tag} is no longer the one this app has: its content changed in ${STARTER}. Nothing of it was run. The owner looks at that tag.`,
    );
  }
  if (releaseProblem(gitDir, next, { starter: STARTER, tag, known: null }) !== null) {
    throw new Refusal(`kit release ${tag} does not fit its own birth card. Do not use it. Look in ${RELEASE_NOTES}`);
  }
  if (!next.files.has(SHOW)) {
    throw new Refusal(`kit release ${tag} does not hold the update code. Take a newer release.`);
  }
  return { old, next };
}

/**
 * Starts the update code of the new release. The call, the short environment, the exit codes 0 and 1 and the first words
 * are a contract between releases that never changes. Its stderr is dropped: a stack can hold a path of a release.
 * @param {string} dir the temporary folder @param {App} app
 */
function updateCode(dir, app) {
  const releases = path.join(dir, 'releases.git');
  const { old, next } = judged(releases, app);
  writeScripts(releases, next, dir);
  const flags = { app: app.gitDir, main: app.main, head: app.head, releases, from: old.commit, to: next.commit };
  const args = Object.entries(flags).flatMap(([name, value]) => [`--${name}`, value]);
  const { PATH, TMPDIR } = process.env;
  const run = spawnSync(process.execPath, [path.join(dir, SHOW), ...args], {
    cwd: dir,
    env: { ...(PATH === undefined ? {} : { PATH }), ...(TMPDIR === undefined ? {} : { TMPDIR: path.dirname(dir) }) },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
  const { status, stdout } = run;
  if ((status !== 0 && status !== 1) || !stdout.startsWith('kit:update: ')) {
    throw new Refusal(
      `the update code of ${app.asked} could not finish, so there is no plan. Run it again. Still the same: look in ${RELEASE_NOTES}`,
    );
  }
  return { status, text: stdout };
}

/** @param {readonly string[]} args */
function launch(args) {
  const [tag = ''] = args;
  if (args.length !== 1 || !TAG.test(tag)) throw new Refusal(USAGE);
  const app = appOf(tag);
  const dir = temporaryFolder(app.root);
  try {
    return updateCode(dir, app);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// No `import.meta.main` around this: a Node that does not know it would do nothing and end with 0. Nothing imports this.
try {
  const { status, text } = launch(process.argv.slice(2));
  process.stdout.write(text);
  process.exitCode = status;
} catch (error) {
  // Nothing of what git or Node said.
  const message = error instanceof Refusal ? error.message : UNFINISHED;
  process.stderr.write(`✗ kit:update: ${message} Nothing was written.\n`);
  process.exitCode = 1;
}
