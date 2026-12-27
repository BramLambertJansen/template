// The launcher of `pnpm kit:update <tag> [--apply]` in an app (specs kit-update and kit-update-apply): it finds, fetches and
// judges the release that the app has and the one that is asked for, and starts the update code of the new one. It holds only what has to happen before code
// of that release may run. Only `node:` modules, kit-card.mjs and kit-release.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { blobText, CARD, gitBytes, isFile, STARTER, TAG, treeEntries } from './kit-card.mjs';
import { cardIn, fetchReleases, programPath, releaseAt, releaseProblem } from './kit-release.mjs';
import { tagIsOlder, Unreachable, writeScripts } from './kit-release.mjs';

/** @typedef {import('./kit-release.mjs').Card} Card */
/** @typedef {import('./kit-release.mjs').Release} Release */
/**
 * @typedef {object} App
 * @property {string} root
 * @property {string} gitDir
 * @property {string} head
 * @property {string} main
 * @property {Card & { tag: string }} card
 * @property {string} asked
 * @property {{ words: string[], identity: string } | null} apply null when the plan is only shown
 */

const SHOW = 'scripts/kit/kit-plan-show.mjs';
const APPLY = 'scripts/kit/kit-plan-apply.mjs';
// Who makes the commit is read as `git commit` reads it: from the configuration of the user and the app, never a token.
const IDENTITY_VARIABLES = ['PATH', 'HOME', 'XDG_CONFIG_HOME'];
const IDENTITY = /^[^<>\n]+ <[^<>\n]+> \d+ [+-]\d{4}$/;
const NO_IDENTITY = 'git has no name and email for the commit. Set user.name and user.email, and run this again.';
const BAD_WORDS =
  'behind --apply go at most 40 words of at most 200 characters, none of them empty and none with a control character.';
// All that the fetch gets from the environment: no token, and no `GIT_CONFIG_*` that could change the address.
const FETCH_VARIABLES = [
  ...['PATH', 'HOME', 'XDG_CONFIG_HOME', 'TMPDIR'],
  ...['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'].flatMap((name) => [name, name.toUpperCase()]),
  ...['GIT_SSL_CAINFO', 'GIT_SSL_CAPATH', 'SSL_CERT_FILE', 'SSL_CERT_DIR'],
];
const RELEASE_NOTES = `.kit/release-notes.md of ${STARTER} whether another release has to come first; otherwise report it as a kit lesson.`;
const USAGE =
  'give one kit release: pnpm kit:update template-v<x.y.z>. With --apply behind it, the update is put on a new branch.';
const NO_CHECKOUT =
  'this is not a checkout of an app with a commit and origin/main. Run git fetch origin main, then this again. Still the same: is the folder yours? git refuses one of another user.';
const NO_CARD = `origin/main has no birth card that can be read (${CARD}). See docs/landing-boundary.md, "When check:kit is broken on main".`;
const TRIAL = 'this app was made from a trial: its birth card names no release. Start again from a release.';
const UNFINISHED =
  'the command could not finish: is git there, and can a temporary folder be made outside this checkout? Run it again. Still the same: report it as a kit lesson.';

/** A line of the spec that ends the run. */
class Refusal extends Error {
  /** @param {string} message @param {string} [end] what the line says about the app, when it can say that */
  constructor(message, end = ' Nothing was written.') {
    super(message);
    this.end = end;
  }
}

/** The variables of this run that have one of these names. @param {readonly string[]} names */
const only = (names) =>
  Object.fromEntries(names.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])));

/** `<name> <<email>> <seconds> <zone>` for the commit. Without `useConfigOnly` git takes the account of the machine. */
function committer(/** @type {string} */ root) {
  const args = ['-c', 'user.useConfigOnly=true', '-C', root, 'var', 'GIT_COMMITTER_IDENT'];
  let said = '';
  try {
    const env = only(IDENTITY_VARIABLES);
    said = execFileSync('git', args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\n$/, '');
  } catch {
    // No answer is the same as one in another form.
  }
  if (!IDENTITY.test(said)) throw new Refusal(NO_IDENTITY);
  return said;
}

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
 * @param {string} tag @param {string[] | null} words those behind `--apply`, or null without it
 * @returns {App}
 */
function appOf(tag, words) {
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
  const apply = words === null ? null : { words, identity: committer(root) };
  return { root, gitDir, head, main, card, asked: tag, apply };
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
  try {
    fetchReleases(gitDir, { repository: STARTER, tags, env: only(FETCH_VARIABLES) });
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
function judged(gitDir, { card, asked: tag, apply }) {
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
  const entry = apply === null ? SHOW : APPLY;
  if (!next.files.has(entry)) {
    throw new Refusal(`kit release ${tag} does not hold the update code. Take a newer release.`);
  }
  return { old, next, entry };
}

/** The end of a run whose update code gave no answer. With `--apply` nobody knows here whether the branch was made. */
function noAnswer(/** @type {App} */ { asked: tag, apply }) {
  const look = `Still the same: look in ${RELEASE_NOTES}`;
  if (apply === null) {
    return new Refusal(`the update code of ${tag} could not finish, so there is no plan. Run it again. ${look}`);
  }
  return new Refusal(
    `the update code of ${tag} could not finish. A branch kit-update/${tag} that was not there before is whole: look with git branch --list "kit-update/*". Not there: see that git can write in this repository and that git fsck finds no error, and run this again. ${look}`,
    '',
  );
}

/**
 * Starts the update code of the new release. The call, the short environment, the exit codes 0 and 1 and the first words
 * are a contract between releases that never changes. Its stderr is dropped: a stack can hold a path of a release.
 * @param {string} dir the temporary folder @param {App} app
 */
function updateCode(dir, app) {
  const releases = path.join(dir, 'releases.git');
  const { old, next, entry } = judged(releases, app);
  writeScripts(releases, next, dir);
  const flags = { app: app.gitDir, main: app.main, head: app.head, releases, from: old.commit, to: next.commit };
  const args = Object.entries(flags).flatMap(([name, value]) => [`--${name}`, value]);
  // With `=`, because a name can start with `-`.
  if (app.apply !== null) args.push(`--as=${app.apply.identity}`, '--', ...app.apply.words);
  const { PATH, TMPDIR } = process.env;
  const run = spawnSync(process.execPath, [path.join(dir, entry), ...args], {
    cwd: dir,
    env: { ...(PATH === undefined ? {} : { PATH }), ...(TMPDIR === undefined ? {} : { TMPDIR: path.dirname(dir) }) },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
  const { error, status, stdout } = run;
  if (error !== undefined || (status !== 0 && status !== 1) || !stdout.startsWith('kit:update: ')) throw noAnswer(app);
  return { status, text: stdout };
}

/** A word that can go to a release as it is. What it means is for that release; this rule stays the same for good. */
const isWord = (/** @type {string} */ word) => word !== '' && [...word].length <= 200 && !/\p{Cc}/u.test(word);

/** The tag, and the words behind `--apply` or null without it; anything else ends before git starts. */
function askedFor(/** @type {readonly string[]} */ args) {
  const [tag = '', flag, ...words] = args;
  if (!TAG.test(tag) || (flag !== undefined && flag !== '--apply')) throw new Refusal(USAGE);
  if (words.length > 40 || !words.every(isWord)) throw new Refusal(BAD_WORDS);
  return { tag, words: flag === undefined ? null : words };
}

/** @param {readonly string[]} args */
function launch(args) {
  const { tag, words } = askedFor(args);
  const app = appOf(tag, words);
  const dir = temporaryFolder(app.root);
  try {
    return { ...updateCode(dir, app), app };
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // A folder that stays behind must not turn the answer into "Nothing was written": a branch may be there.
    }
  }
}

/** One line on stderr, and exit code 1. */
function refuse(/** @type {Refusal} */ { message, end }) {
  process.stderr.write(`✗ kit:update: ${message}${end}\n`);
  process.exitCode = 1;
}

// No `import.meta.main` around this: a Node that does not know it would do nothing and end with 0. Nothing imports this.
try {
  const { status, text, app } = launch(process.argv.slice(2));
  process.exitCode = status;
  // Nobody reads it, or the disk behind it is full: the answer is lost, which is the same as none.
  process.stdout.on('error', () => refuse(noAnswer(app)));
  process.stdout.write(text);
} catch (error) {
  // Nothing of what git or Node said.
  refuse(error instanceof Refusal ? error : new Refusal(UNFINISHED));
}
