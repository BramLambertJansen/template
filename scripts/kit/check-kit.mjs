// check:kit: runs in `.github/workflows/kit.yml` with the code of `main`; the PR is only git data.
// In an app (spec check-kit) a PR changes no file of the kit: this proves that the release of the birth card may be trusted
// and starts the comparison of that release (kit-compare.mjs).
// In the starter repository (spec check-kit-starter) a PR is a whole kit release: the assembler of the kit tag runs, and
// the result of the PR must be exactly the tree that it makes.
// Only `node:` modules, kit-card.mjs and kit-release.mjs, which fetches and judges a release. The messages are the tables
// "Edge cases" of the two specs.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { blobText, CARD, checkText, gitBytes, isFile, objectIn, redText, TAG, treeEntries } from './kit-card.mjs';
import { treeLines } from './kit-card.mjs';
import { cardIn, fetchReleases, gitAnswer, isRepository, releaseAt, releaseProblem } from './kit-release.mjs';
import { tagIsOlder, Unreachable, writeScripts } from './kit-release.mjs';

const PR = 'refs/check-kit/pr';
const COMPARE = 'scripts/kit/kit-compare.mjs';
const ASSEMBLE = 'scripts/kit/starter-assemble.mjs';
// Above every `.gitattributes`: the bytes of the kit and of its assembly go in and out as they are.
const AS_THEY_ARE = '* -text -filter -ident -working-tree-encoding\n';
const REPOSITORY_VARIABLES = new Set(
  ['DIR', 'WORK_TREE', 'INDEX_FILE', 'OBJECT_DIRECTORY', 'COMMON_DIR', 'NAMESPACE'].map((name) => `GIT_${name}`),
);

const REPAIR = 'The owner repairs it: docs/landing-boundary.md, "When check:kit is broken on main".';
const NO_MAIN_CARD = `main has no birth card (${CARD}), so there is no release to compare with. ${REPAIR}`;
const MAIN_UNREADABLE = `the birth card on main (${CARD}) cannot be read. ${REPAIR}`;
const STARTER_TRIAL = `main has the birth card of a trial, which names no kit release. ${REPAIR}`;
const TRIAL = 'this app was made from a trial: its birth card names no release. Start again from a release.';
const COMBINE = 'this PR cannot be combined with main. Solve the conflict and push; the check then runs again.';
const REMOVED = `this PR removes the birth card (${CARD}). Put it back as it is on main.`;
const PR_UNREADABLE = `the birth card in this PR (${CARD}) cannot be read. Put it back as it is on main.`;
const NO_TAG = 'the birth card in this PR names no kit release (template-v<x.y.z>). Put it back as it is on main.';
const UNFINISHED =
  'the check could not finish, so nothing is proven. Run it again. Still red: see docs/landing-boundary.md, "When check:kit is broken on main".';

/** A line of the spec that ends the run. */
class Refusal extends Error {}

/** @typedef {import('./kit-release.mjs').Card} MainCard */
/** @typedef {{ gitDir: string, main: string, pr: string }} App */
/** @typedef {{ gitDir: string, commit: string, files: Map<string, import('./kit-card.mjs').TreeEntry> }} Release */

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

/** The tag of the card in the result, the only part of it that is used here. @param {string} gitDir @param {string} tree @param {string} mainTag */
function resultTag(gitDir, tree, mainTag) {
  const entry = treeEntries(gitDir, tree, CARD).get(CARD);
  if (entry === undefined) throw new Refusal(REMOVED);
  const card = isFile(entry) ? objectIn(blobText(gitDir, entry.oid)) : null;
  if (card === null) throw new Refusal(PR_UNREADABLE);
  const tag = card.get('tag');
  if (typeof tag !== 'string' || !TAG.test(tag)) throw new Refusal(NO_TAG);
  if (tagIsOlder(tag, mainTag)) {
    throw new Refusal(
      `this PR goes back from kit release ${mainTag} to ${tag}. An app never goes to an older release.`,
    );
  }
  return tag;
}

/**
 * The release of a tag, in a new repository that holds nothing of the PR.
 * @param {string} dir @param {string} name the repository that holds the tag @param {string} tag @returns {Release}
 */
function fetchRelease(dir, name, tag) {
  const gitDir = path.join(dir, 'release');
  gitBytes(['init', '-q', '--bare', '--template=', gitDir]);
  const env = Object.fromEntries(Object.entries(process.env).filter(([one]) => !REPOSITORY_VARIABLES.has(one)));
  try {
    fetchReleases(gitDir, { repository: name, tags: [tag], env });
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error;
    throw new Refusal(`${name} cannot be fetched, so nothing was compared. Run the check again later.`);
  }
  const release = releaseAt(gitDir, tag);
  if (release === 'absent') throw new Refusal(`${name} has no release ${tag}.`);
  if (release === 'stray') {
    throw new Refusal(`${tag} is not in the history of main of ${name}. Nothing of it was run.`);
  }
  return { gitDir, ...release };
}

/** Refuses a release that may not be trusted. @param {Release} release @param {MainCard} main @param {string} tag */
function judgeRelease(release, main, tag) {
  const problem = releaseProblem(release.gitDir, release, { starter: main.starter, tag, known: main });
  if (problem === 'moved') {
    throw new Refusal(
      `kit release ${tag} is no longer the one this app has: its content changed in ${main.starter}. Nothing of it was run. The owner looks at that tag.`,
    );
  }
  // Every other answer refuses, so that a new one cannot pass.
  if (problem !== null) {
    throw new Refusal(`kit release ${tag} does not fit its own birth card. Do not use it; report it as a kit lesson.`);
  }
}

/**
 * Runs the comparison of the release. The call, the exit codes 0 and 1 and the first words of its output are a contract
 * between releases. Its stderr is dropped: a stack can hold a path of the PR.
 * @param {string} dir @param {Release} release @param {App & { result: string }} app
 */
function compare(dir, release, { gitDir, main, result }) {
  if (!release.files.has(COMPARE)) return null;
  writeScripts(release.gitDir, release, dir);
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

/**
 * Writes the plain files of the commit of a kit release into a new folder, without git.
 * @param {Release} release @param {string} folder
 */
function writeKit({ gitDir, commit }, folder) {
  mkdirSync(path.join(gitDir, 'info'), { recursive: true });
  writeFileSync(path.join(gitDir, 'info/attributes'), AS_THEY_ARE);
  mkdirSync(folder);
  const inFolder = ['-c', 'core.bare=false', '--git-dir', gitDir, '--work-tree', folder];
  gitBytes([...inFolder, 'read-tree', commit]);
  gitBytes([...inFolder, 'checkout-index', '-a']);
}

/**
 * Runs the assembler of the kit release into a new folder. The call is a contract between releases. It gets no
 * environment, so also no token, and nothing that it prints is read.
 * @param {string} dir @param {Release} release @param {string} tag @returns {string} the folder of the assembly
 */
function assembly(dir, release, tag) {
  const [kit, folder] = [path.join(dir, 'kit'), path.join(dir, 'assembly')];
  writeKit(release, kit);
  mkdirSync(folder);
  const args = [path.join(kit, ASSEMBLE), folder, '--tag', tag, '--commit', release.commit];
  const { status } = spawnSync(process.execPath, args, { cwd: kit, env: {}, stdio: 'ignore' });
  if (status !== 0) throw new Refusal(UNFINISHED);
  return folder;
}

/** The tree of a folder, made in the repository of the release. @param {string} gitDir @param {string} folder */
function treeOf(gitDir, folder) {
  const inFolder = ['-C', folder, '-c', 'core.bare=false', '--git-dir', gitDir, '--work-tree', folder];
  gitBytes([...inFolder, 'read-tree', '--empty']);
  gitBytes([...inFolder, 'add', '-A', '-f', '.']);
  return gitBytes([...inFolder, 'write-tree'])
    .toString('utf8')
    .trim();
}

/**
 * The check in the starter itself ("Order of trust in the starter"). The only value of the PR that is used is the tag.
 * @param {string} dir a temporary directory @param {App} app @param {MainCard} main
 */
function checkStarter(dir, app, main) {
  const { kit, tag: mainTag } = main;
  if (!isRepository(kit)) throw new Refusal(MAIN_UNREADABLE);
  if (mainTag === null) throw new Refusal(STARTER_TRIAL);
  const result = resultTree(app);
  const tag = resultTag(app.gitDir, result, mainTag);
  const release = fetchRelease(dir, kit, tag);
  if (tag === mainTag && release.commit !== main.commit) {
    throw new Refusal(
      `kit release ${tag} is not the one on the card of main: its tag moved in ${kit}, or that card was edited. Nothing of it was run. The owner looks at both.`,
    );
  }
  const wanted = treeOf(release.gitDir, assembly(dir, release, tag));
  const files = treeEntries(release.gitDir, wanted);
  // Green is this one comparison: a list of files does not show everything that a tree can hold.
  if (result === wanted) {
    const same = `check:kit: every file is the same as in kit release ${tag} (${String(files.size)} files).`;
    return { status: 0, text: checkText('notice', [same]) };
  }
  const differences = treeLines(files, treeEntries(app.gitDir, result));
  if (differences.length === 0) throw new Refusal(UNFINISHED);
  const whatToDo = `What to do: nobody edits this repository by hand. Close this PR and make the change in ${kit}: it comes with the next kit release. Is this the release PR itself: see docs/operations/kit-release.md there, "The kit check in the starter".`;
  return { status: 1, text: redText(differences, tag, [whatToDo]) };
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
  if (process.env['REPO']?.toLowerCase() === main.starter.toLowerCase()) return checkStarter(dir, app, main);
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
    // The real path: started through a symlink, the assembler does nothing and still ends with 0.
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'check-kit-')));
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
