// The update code of `pnpm kit:update` (spec kit-update): it reads the app and both releases, computes the plan and prints
// it. The launcher of an older release starts it, so its arguments, exit codes and first words never change. Only `node:`
// modules and kit files. It writes nothing but its text.
import { Buffer, isUtf8 } from 'node:buffer';
import { parseArgs } from 'node:util';
import { blobs, blobText, CARD, fileValue, gitBytes, isFile, objectIn, shown, treeEntries } from './kit-card.mjs';
import { readRelease } from './kit-compare.mjs';
import { planUpdate } from './kit-plan.mjs';
import { gitAnswer } from './kit-release.mjs';

/** @typedef {import('./kit-plan.mjs').Plan} Plan */
/** @typedef {import('./kit-plan.mjs').Tree} Tree */
/** @typedef {import('./kit-plan.mjs').Release} Release */
/** @typedef {Record<'app' | 'main' | 'head' | 'releases' | 'from' | 'to', string>} Call */

// The sections of the actions, in the order of the spec. The card is not listed: it changes at every update.
const SECTIONS = /** @type {const} */ ([
  ['Replaced', 'replaced'],
  ['Added', 'added'],
  ['Deleted', 'dropped'],
  ["Was yours, becomes the kit's", 'taken over'],
  ['Becomes yours', 'now yours'],
  ['Shared files that change', 'merged'],
]);

/** A line of the spec that ends the run before there is a plan. */
class Stop extends Error {}

/** @returns {Call} */
function calledWith() {
  const option = /** @type {const} */ ({ type: 'string' });
  const { values } = parseArgs({
    options: { app: option, main: option, head: option, releases: option, from: option, to: option },
  });
  const { app, main, head, releases, from, to } = values;
  if (!app || !main || !head || !releases || !from || !to) throw new Error('an argument is missing');
  return { app, main, head, releases, from, to };
}

/** The value of a regular file as on the birth card, or null. */
function valueIn(/** @type {string} */ gitDir, /** @type {Tree['files']} */ files) {
  return (/** @type {string} */ file) => {
    const entry = files.get(file);
    if (entry === undefined || !isFile(entry)) return null;
    const [bytes = Buffer.alloc(0)] = blobs(gitDir, [entry.oid]);
    return fileValue(bytes, entry.mode === '100755');
  };
}

/** The commit of the app. @param {string} gitDir @param {string} commit @returns {Tree} */
function appTree(gitDir, commit) {
  const files = treeEntries(gitDir, commit);
  const read = (/** @type {string} */ file) => {
    const entry = files.get(file);
    return entry !== undefined && isFile(entry) ? blobText(gitDir, entry.oid) : null;
  };
  return { files, read, value: valueIn(gitDir, files) };
}

/** A release as planUpdate() reads it. @param {string} gitDir @param {string} commit */
function releaseOf(gitDir, commit) {
  const release = readRelease(gitDir, commit);
  return { ...release, value: valueIn(gitDir, release.files) };
}

/** The new release, whole and as its own card says; anything else is N3. @param {Call} call */
function newRelease({ releases, to }) {
  try {
    const release = releaseOf(releases, to);
    if (release.fits) return release;
  } catch (error) {
    // A program that could not start, or whose output did not fit, says nothing about the release: no answer.
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') throw error;
    // Anything else is the same answer as a card that does not fit.
  }
  const card = treeEntries(releases, to, CARD).get(CARD);
  const tag = card === undefined ? undefined : objectIn(blobText(releases, card.oid))?.get('tag');
  throw new Stop(
    `kit release ${shown(String(tag))} is not whole or does not fit its own birth card. Do not use it; report it as a kit lesson.`,
  );
}

/** N1, N5 and N2: without them `HEAD` is not what landing would give. @param {Call} call */
function branchOfMain({ app, main, head }) {
  if (gitAnswer(['--git-dir', app, 'merge-base', '--is-ancestor', main, head]) === null) {
    // Without the history between them, git cannot tell that the branch holds origin/main.
    if (gitAnswer(['--git-dir', app, 'rev-parse', '--is-shallow-repository']) === 'true') {
      throw new Stop(
        'this checkout holds only a part of the history. Run git fetch --unshallow origin, then this again.',
      );
    }
    throw new Stop('this branch misses commits of origin/main. Start a new branch from it.');
  }
  const [onMain, onHead] = [main, head].map((commit) => treeEntries(app, commit, CARD).get(CARD));
  if (onMain?.mode !== onHead?.mode || onMain?.oid !== onHead?.oid) {
    throw new Stop('the birth card on this branch is not the one on origin/main. Start a new branch from origin/main.');
  }
}

/** N4: a merge of a shared file that is no UTF-8 would change its bytes. */
function utf8(/** @type {string} */ gitDir, /** @type {Tree} */ app, /** @type {Release[]} */ releases) {
  const shared = releases.flatMap((release) => [...release.classes].filter(([, cls]) => cls === 'merged'));
  for (const file of [...new Set(shared.map(([name]) => name))].sort()) {
    const entry = app.files.get(file);
    if (entry === undefined || !isFile(entry)) continue;
    if (!blobs(gitDir, [entry.oid]).every((bytes) => isUtf8(bytes))) {
      throw new Stop(
        `${shown(file)} is not in UTF-8, so it cannot be merged. Save it as UTF-8, commit, and run this again.`,
      );
    }
  }
}

/** A section with its count, left out when it has no line. @param {string} title @param {string[]} lines */
const section = (title, lines) => (lines.length === 0 ? [] : [`${title} (${String(lines.length)}):`, ...lines]);

/** @param {Plan} plan @param {{ head: string, main: string }} commits */
function printed({ from, to, actions, blocks, notes, seeds, generated }, { head, main }) {
  const fits = blocks.length === 0 ? 'fits this app' : `does not fit this app yet (blocks: ${String(blocks.length)})`;
  const sha = (/** @type {string} */ commit) => commit.slice(0, 7);
  const listed = (/** @type {string[]} */ files) => files.map((file) => `- ${shown(file)}`);
  const made = generated.map(({ files, command }) => `- ${files.join(', ')}: ${command}`);
  return [
    `kit:update: ${shown(from)} to ${shown(to)} ${fits}. Nothing was written.`,
    `Compared: commit ${sha(head)} of this app, with origin/main at ${sha(main)} as last fetched. Changes that are not committed do not count.`,
    '',
    // A line of a block or a note is safe already.
    ...section(
      'Blocks',
      blocks.map((block) => `- ${block.line}`),
    ),
    ...SECTIONS.flatMap(([title, why]) =>
      section(title, listed(actions.filter((action) => action.why === why).map((action) => action.path))),
    ),
    ...section(
      'To know',
      notes.map((note) => `- ${note.line}`),
    ),
    ...section('Yours, and changed in the kit; they stay as they are', listed(seeds)),
    'Make again after the update:',
    ...made,
    '',
    blocks.length === 0
      ? 'This only shows the update. It says nothing about the checks of the app: they run after it.'
      : 'What to do: solve the blocks on this branch, commit, and run this again.',
  ];
}

/** @param {Call} call */
function show(call) {
  // A commit that is not there is no answer, not a release that does not fit.
  for (const commit of [call.from, call.to])
    gitBytes(['--git-dir', call.releases, 'cat-file', '-e', `${commit}^{commit}`]);
  branchOfMain(call);
  const next = newRelease(call);
  const old = releaseOf(call.releases, call.from);
  const app = appTree(call.app, call.head);
  utf8(call.app, app, [old, next]);
  const mainCard = appTree(call.app, call.main).read(CARD);
  if (mainCard === null) throw new Error('no birth card on main');
  const plan = planUpdate({ old, next, app, mainCard });
  return { status: plan.blocks.length === 0 ? 0 : 1, lines: printed(plan, call) };
}

/** The answer: the text of a plan, or why there is none. */
function answer() {
  const call = calledWith();
  try {
    return show(call);
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return { status: 1, lines: [`kit:update: ${error.message} Nothing was written.`] };
  }
}

// No `import.meta.main`: the Node of the app can be older than this release. Nothing imports this file.
try {
  // The whole text first, then one write: a crash on the way never looks like an answer.
  const { status, lines } = answer();
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exitCode = status;
} catch {
  process.exitCode = 2;
}
