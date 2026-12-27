// What the two entries of the update code share (spec kit-update-apply, "The modules"): the arguments, the three trees,
// the plan, the sections of its text and the one write at the end. Only `node:` modules and kit files.
import { Buffer, isUtf8 } from 'node:buffer';
import { parseArgs } from 'node:util';
import { blobs, blobText, CARD, fileValue, gitBytes, isFile, objectIn, shown, treeEntries } from './kit-card.mjs';
import { readRelease } from './kit-compare.mjs';
import { firstNotPlain, planUpdate } from './kit-plan.mjs';
import { gitAnswer } from './kit-release.mjs';

/** @typedef {import('./kit-plan.mjs').Plan} Plan */
/** @typedef {import('./kit-plan.mjs').Tree} Tree */
/** @typedef {import('./kit-plan.mjs').Release} Release */
/**
 * The six arguments of the contract, those in `K`, and `words`: what stands behind `--`.
 * @template {string} [K=never]
 * @typedef {Record<'app' | 'main' | 'head' | 'releases' | 'from' | 'to' | K, string> & { words: string[] }} Call
 */
/** What an entry answers: the exit code and the lines of its text. @typedef {{ status: number, lines: string[] }} Answer */

const ARGUMENTS = /** @type {const} */ (['app', 'main', 'head', 'releases', 'from', 'to']);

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
export class Stop extends Error {
  /** @param {string} message @param {string} [end] what the line says about the app */
  constructor(message, end = 'Nothing was written.') {
    super(message);
    this.end = end;
  }
}

/**
 * The arguments of the entry; one that is missing throws.
 * @template {string} K
 * @param {readonly K[]} more the arguments beside the six
 * @returns {Call<K>}
 */
export function calledWith(more) {
  const given = process.argv.slice(2);
  const end = given.indexOf('--');
  const names = [...ARGUMENTS, ...more];
  const { values } = parseArgs({
    args: end === -1 ? given : given.slice(0, end),
    options: Object.fromEntries(names.map((name) => [name, { type: /** @type {const} */ ('string') }])),
  });
  if (!allGiven(values, names)) throw new Error('an argument is missing');
  return { ...values, words: end === -1 ? [] : given.slice(end + 1) };
}

/**
 * @template {string} N
 * @param {Record<string, unknown>} values @param {readonly N[]} names
 * @returns {values is Record<N, string>}
 */
const allGiven = (values, names) => names.every((name) => typeof values[name] === 'string' && values[name] !== '');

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

/** The tag on the card of the new release, ready to print; all that is read of it before its plan. */
export function newTag(/** @type {Call} */ { releases, to }) {
  const card = treeEntries(releases, to, CARD).get(CARD);
  const tag = card === undefined ? undefined : objectIn(blobText(releases, card.oid))?.get('tag');
  return shown(String(tag));
}

/** An error of a program, not an answer: it has a code of the system, or no exit status. @param {unknown} error */
const saysNothing = (error) =>
  error instanceof Error &&
  (('code' in error && typeof error.code === 'string') || ('status' in error && error.status === null));

/** The new release, whole and as its own card says; anything else is N3. @param {Call} call */
function newRelease(call) {
  try {
    const release = releaseOf(call.releases, call.to);
    if (release.fits) return release;
  } catch (error) {
    // A program that could not start, whose output did not fit or that a signal stopped says nothing about the release.
    if (saysNothing(error)) throw error;
    // Anything else is the same answer as a card that does not fit.
  }
  throw new Stop(
    `kit release ${newTag(call)} is not whole or does not fit its own birth card. Do not use it; report it as a kit lesson.`,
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

/** N6: a name that not every disk can hold would not arrive as the kit has it. @param {Release} next */
function plainNames({ tag, files }) {
  const file = firstNotPlain([...files.keys()]);
  if (file === undefined) return;
  throw new Stop(
    `kit release ${shown(tag)} holds ${shown(file)}, a name that not every disk can hold. Do not use it; report it as a kit lesson.`,
  );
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

/**
 * The plan of the update, or a Stop.
 * @param {Call} call
 * @returns {{ plan: Plan, app: Tree, next: Release }}
 */
export function planOf(call) {
  // A commit that is not there is no answer, not a release that does not fit.
  for (const commit of [call.from, call.to])
    gitBytes(['--git-dir', call.releases, 'cat-file', '-e', `${commit}^{commit}`]);
  branchOfMain(call);
  const next = newRelease(call);
  plainNames(next);
  const old = releaseOf(call.releases, call.from);
  const app = appTree(call.app, call.head);
  utf8(call.app, app, [old, next]);
  const mainCard = appTree(call.app, call.main).read(CARD);
  if (mainCard === null) throw new Error('no birth card on main');
  return { plan: planUpdate({ old, next, app, mainCard }), app, next };
}

/**
 * The two short commits of the second line.
 * @param {Call} call
 * @returns {{ head: string, main: string }}
 */
export function comparedWith({ head, main }) {
  return { head: head.slice(0, 7), main: main.slice(0, 7) };
}

/** A section with its count, left out when it has no line. @param {string} title @param {string[]} lines */
const section = (title, lines) => (lines.length === 0 ? [] : [`${title} (${String(lines.length)}):`, ...lines]);

/**
 * The sections, from "Blocks" to "Yours, and changed in the kit".
 * @param {Plan} plan
 * @returns {string[]}
 */
export function planLines({ actions, blocks, notes, seeds }) {
  const listed = (/** @type {string[]} */ files) => files.map((file) => `- ${shown(file)}`);
  return [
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
  ];
}

/** What has to be made again after the update, behind the sections. @param {Plan} plan */
export const madeAgain = ({ generated }) => [
  'Make again after the update:',
  ...generated.map(({ files, command }) => `- ${files.join(', ')}: ${command}`),
];

/**
 * The plan as it is shown: without `--apply`, and with it when there is a block.
 * @param {Call} call @param {Plan} plan
 * @returns {Answer}
 */
export function planShown(call, plan) {
  const { from, to, blocks } = plan;
  const fits = blocks.length === 0 ? 'fits this app' : `does not fit this app yet (blocks: ${String(blocks.length)})`;
  const { head, main } = comparedWith(call);
  const lines = [
    `kit:update: ${shown(from)} to ${shown(to)} ${fits}. Nothing was written.`,
    `Compared: commit ${head} of this app, with origin/main at ${main} as last fetched. Changes that are not committed do not count.`,
    '',
    ...planLines(plan),
    ...madeAgain(plan),
    '',
    blocks.length === 0
      ? `This only shows the update. To put it on a new branch: pnpm kit:update ${shown(to)} --apply. The checks of the app run after it.`
      : 'What to do: solve the blocks on this branch, commit, and run this again.',
  ];
  return { status: blocks.length === 0 ? 0 : 1, lines };
}

/** The answer of the run, or why there is none. @param {() => Answer} run @returns {Answer} */
function answered(run) {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return { status: 1, lines: [`kit:update: ${error.message} ${error.end}`] };
  }
}

/**
 * Runs, writes the whole text once and sets the exit code; anything but a Stop is exit 2.
 * @param {() => Answer} run
 * @returns {void}
 */
export function answer(run) {
  try {
    // The whole text first, then one write: a crash on the way never looks like an answer.
    const { status, lines } = answered(run);
    process.stdout.write(`${lines.join('\n')}\n`);
    process.exitCode = status;
  } catch {
    process.exitCode = 2;
  }
}
