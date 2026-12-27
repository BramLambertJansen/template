// The entry of `pnpm kit:update <tag> --apply` that writes (spec kit-update-apply, "The commit"). The launcher of an older
// release starts it, so its arguments, exit codes and first words never change. Only `node:` modules and kit files.
// Up to the objects of the last step the app is only read: the commit is built and judged in the temporary repository
// of the launcher, and it gets its name in the app as the very last thing.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { blobs, blobText, gitBytes, isFile, shown, treeEntries } from './kit-card.mjs';
import { isPlain } from './kit-plan.mjs';
import { gitAnswer, withoutNamedHooks } from './kit-release.mjs';
import { prText } from './kit-pr-text.mjs';
import { answer, calledWith, comparedWith, madeAgain, newTag, planLines, planOf } from './kit-plan-read.mjs';
import { planShown, Stop } from './kit-plan-read.mjs';

/** @typedef {import('./kit-plan.mjs').Plan} Plan */
/** @typedef {import('./kit-plan.mjs').Tree} Tree */
/** @typedef {import('./kit-plan.mjs').Action} Action */
/** @typedef {import('./kit-plan-read.mjs').Call<'as'>} Call */
/** What is stored beside the branch: the tree, its files by name, and whether there is a difference. @typedef {{ tree: string, files: Map<string, { mode: string, oid: string }>, bytes: Buffer[], differs: boolean }} Text */
/** An action that leaves a file, with its mode and bytes. @typedef {{ path: string, mode: string, bytes: Buffer, oid: string }} Write */
/** @typedef {{ deletes: string[], writes: Write[] }} Changes */

const COMPARE = path.join(import.meta.dirname, 'kit-compare.mjs');
// Where the commit stands in the temporary repository.
const BUILT = 'refs/kit-update/commit';
const RULESET = '.github/ruleset.json';

/** The output of a git call as one line. @param {string} gitDir @param {string[]} args */
const lineOf = (gitDir, ...args) =>
  gitBytes(['--git-dir', gitDir, ...args])
    .toString('utf8')
    .trim();

/** N7: a branch that stands where the new one has to come. @param {string} app @param {string} name */
function noBranchInTheWay(app, name) {
  const found = lineOf(app, 'for-each-ref', '--format=%(refname)', 'refs/heads/kit-update');
  const taken = found
    .split('\n')
    .map((ref) => ref.slice('refs/heads/'.length))
    .find((branch) => branch === 'kit-update' || branch === name || branch.startsWith(`${name}/`));
  if (taken === undefined) return;
  throw new Stop(
    `the branch ${shown(taken)} is there already. Look at it first; to make the update again, rename or delete it.`,
    'No branch was made.',
  );
}

/** The bytes and mode that one action leaves. @param {Call} call @param {Tree} app @returns {(action: Exclude<Action, { do: 'delete' }>) => Write} */
const writeOf = (call, app) => (action) => {
  if (action.do === 'text') {
    const bytes = Buffer.from(action.text, 'utf8');
    const oid = gitBytes(['--git-dir', call.releases, 'hash-object', '--stdin'], bytes).toString('utf8').trim();
    return { path: action.path, mode: app.files.get(action.path)?.mode ?? '100644', bytes, oid };
  }
  const [bytes = Buffer.alloc(0)] = blobs(call.releases, [action.oid]);
  return { path: action.path, mode: action.mode, bytes, oid: action.oid };
};

/** What the commit does; a path that is not plain ends the run without an answer. @param {Call} call @returns {Changes} */
function changesOf(call, /** @type {Plan} */ { actions }, /** @type {Tree} */ app) {
  if (!actions.every((action) => isPlain(action.path))) throw new Error('an action on a path that is not plain');
  return {
    deletes: actions.flatMap((action) => (action.do === 'delete' ? [action.path] : [])),
    writes: actions.flatMap((action) => (action.do === 'delete' ? [] : [writeOf(call, app)(action)])),
  };
}

/** @param {Buffer} bytes */
const data = (bytes) => [Buffer.from(`data ${String(bytes.length)}\n`), bytes, Buffer.from('\n')];

/** The one commit, as the input of git fast-import. Its last line is done: an input that is cut off makes no commit. */
function streamOf(/** @type {Call} */ call, /** @type {Changes} */ { deletes, writes }, /** @type {string} */ tag) {
  const person = call.as;
  return Buffer.concat([
    Buffer.from(`commit ${BUILT}\nauthor ${person}\ncommitter ${person}\n`),
    ...data(Buffer.from(`chore(kit): update to ${tag}\n`)),
    Buffer.from(`from ${call.head}\n${deletes.map((file) => `D ${file}\n`).join('')}`),
    ...writes.flatMap((write) => [Buffer.from(`M ${write.mode} inline ${write.path}\n`), ...data(write.bytes)]),
    Buffer.from('\ndone\n'),
  ]);
}

/** Builds the commit in the temporary repository, which reads the objects of the app and never writes there. */
function built(/** @type {Call} */ call, /** @type {Buffer} */ stream) {
  const objects = lineOf(call.app, 'rev-parse', '--path-format=absolute', '--git-path', 'objects');
  writeFileSync(path.join(call.releases, 'objects/info/alternates'), `${objects}\n`);
  // git sets core.ignorecase on a Mac, and then takes two names that differ in capitals for one file.
  const config = ['-c', 'core.ignorecase=false'];
  gitBytes([...config, '--git-dir', call.releases, 'fast-import', '--quiet', '--done'], stream);
  return lineOf(call.releases, 'rev-parse', '--verify', `${BUILT}^{commit}`);
}

/** The tree that the commit must have: that of HEAD with the changes on it. */
function wantedTree(/** @type {Call} */ call, /** @type {Changes} */ { deletes, writes }) {
  const wanted = new Map(treeEntries(call.app, call.head));
  for (const file of deletes) wanted.delete(file);
  for (const { path: file, mode, oid } of writes) wanted.set(file, { mode, oid });
  return wanted;
}

/**
 * The whole tree of the commit, as this repository holds it: the check of the kit does not see all of it.
 * @param {string} gitDir @param {string} commit @param {ReturnType<typeof wantedTree>} wanted
 */
function sameTree(gitDir, commit, wanted) {
  const found = treeEntries(gitDir, commit);
  const same = [...wanted].every(([file, { mode, oid }]) => {
    const entry = found.get(file);
    return entry?.mode === mode && entry.oid === oid;
  });
  if (!same || found.size !== wanted.size) throw new Error('the commit is not the plan');
}

/** check:kit of the new release on the commit, started as a process, as the app would run it. */
function judged(/** @type {Call} */ call, /** @type {string} */ commit) {
  const result = lineOf(call.releases, 'rev-parse', '--verify', `${commit}^{tree}`);
  const flags = { app: call.releases, main: call.main, result, release: call.releases, commit: call.to };
  const args = Object.entries(flags).flatMap(([name, value]) => [`--${name}`, value]);
  const run = spawnSync(process.execPath, [COMPARE, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error !== undefined || run.status !== 0 || !run.stdout.startsWith('check:kit: '))
    throw new Error('check:kit does not pass the commit');
}

/** The seed files that the kit changed: the difference between the two releases, and the lines of each. */
function seedDifference(/** @type {Call} */ call, /** @type {string[]} */ seeds) {
  // Without a path git would give the difference of every file.
  if (seeds.length === 0) return { diff: Buffer.alloc(0), counted: [] };
  const form = ['--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/'];
  const between = (/** @type {string[]} */ ...more) =>
    gitBytes(
      ['--literal-pathspecs', '--git-dir', call.releases, 'diff-tree', '-r', ...form, ...more].concat(
        [call.from, call.to, '--'],
        seeds,
      ),
    );
  const counted = between('--numstat', '-z')
    .toString('utf8')
    .split('\0')
    .filter((entry) => entry !== '')
    .map((entry) => {
      const [added = '', removed = '', ...file] = entry.split('\t');
      const count = (/** @type {string} */ value) => (value === '-' ? null : Number(value));
      return { path: file.join('\t'), added: count(added), removed: count(removed) };
    });
  return { diff: between('-p'), counted };
}

/** The text of a regular file in a commit, or null. */
function textIn(/** @type {string} */ gitDir, /** @type {string} */ commit, /** @type {string} */ file) {
  const entry = treeEntries(gitDir, commit, file).get(file);
  return entry !== undefined && isFile(entry) ? blobText(gitDir, entry.oid) : null;
}

/** `pr.md` and `seed-files.diff` as one tree in the temporary repository. @returns {Text} */
function textOf(
  /** @type {Call} */ call,
  /** @type {Plan} */ plan,
  /** @type {{ next: import('./kit-plan.mjs').Release, commit: string }} */ { next, commit },
) {
  const { diff, counted } = seedDifference(call, plan.seeds);
  const releaseNotes = next.read('.kit/release-notes.md');
  const [from, to] = [shown(plan.from), shown(plan.to)];
  const ruleset = {
    main: textIn(call.app, call.main, RULESET),
    branch: textIn(call.releases, commit, RULESET),
  };
  const text = prText({ from, to, notes: plan.notes, seeds: counted, releaseNotes, ruleset });
  const bytes = [Buffer.from(text), diff];
  const write = (/** @type {string[]} */ args, /** @type {string | Buffer} */ input) =>
    gitBytes(['--git-dir', call.releases, ...args], input)
      .toString('utf8')
      .trim();
  const files = new Map(
    ['pr.md', 'seed-files.diff'].map((name, at) => [
      name,
      { mode: '100644', oid: write(['hash-object', '-w', '--stdin'], bytes[at] ?? '') },
    ]),
  );
  const entries = [...files].map(([name, { mode, oid }]) => `${mode} blob ${oid}\t${name}\n`);
  return { tree: write(['mktree'], entries.join('')), files, bytes, differs: diff.length > 0 };
}

/** The objects of the commit and of the text, packed there and unpacked here. Either call that fails ends the run. */
function brought(
  /** @type {Call} */ call,
  /** @type {{ commit: string, text: Text }} */ made,
  /** @type {Changes} */ { writes },
) {
  const wanted = `${made.commit}\n${made.text.tree}\n^${call.head}\n`;
  const pack = gitBytes(['--git-dir', call.releases, 'pack-objects', '-q', '--revs', '--stdout'], wanted);
  gitBytes(['-c', 'core.fsync=all', '--git-dir', call.app, 'unpack-objects', '-q'], pack);
  // unpack-objects skips an object that is there already, also one that an earlier crash left damaged.
  const oids = [...writes.map((write) => write.oid), ...[...made.text.files.values()].map((file) => file.oid)];
  const bytes = [...writes.map((write) => write.bytes), ...made.text.bytes];
  const held = blobs(call.app, oids);
  if (!bytes.every((one, at) => held[at]?.equals(one))) throw new Error('the app holds other content');
  sameTree(call.app, made.text.tree, made.text.files);
}

/**
 * The branch and the text beside it, in one transaction: the branch only created, so git refuses when it is there; a
 * text of an earlier try is overwritten.
 */
function named(
  /** @type {string} */ app,
  /** @type {string} */ tag,
  /** @type {{ commit: string, tree: string }} */ made,
) {
  const name = `kit-update/${tag}`;
  const [branch, text] = [`refs/heads/${name}`, `refs/kit-update-text/${tag}`];
  const at = (/** @type {string} */ ref) => gitAnswer(['--git-dir', app, 'rev-parse', '--verify', '-q', ref]);
  const both = () => at(branch) === made.commit && at(text) === made.tree;
  const off = withoutNamedHooks({}, (query) => gitBytes(['--git-dir', app, ...query]));
  const input = ['start', `create ${branch} ${made.commit}`, `update ${text} ${made.tree}`, 'prepare', 'commit', ''];
  try {
    gitBytes(['--git-dir', app, 'update-ref', '--stdin', '--no-deref'], input.join('\n'), off);
    // An input that is cut off ends the transaction, and git still exits 0.
    if (!both()) throw new Error('update-ref made neither name');
  } catch (error) {
    // The call can fail after it wrote both names.
    if (both()) return;
    if (at(branch) !== made.commit) noBranchInTheWay(app, name);
    throw error;
  }
}

/** @param {Call} call @param {Plan} plan @param {{ commit: string, text: Text }} made @returns {string[]} */
function madeText(call, plan, { commit, text }) {
  const [from, to] = [shown(plan.from), shown(plan.to)];
  const { head, main } = comparedWith(call);
  const read = `git show refs/kit-update-text/${to}`;
  return [
    `kit:update: ${from} to ${to} is on the new branch kit-update/${to}, commit ${commit.slice(0, 7)}. Your own branch and files are as they were.`,
    `Made from: commit ${head} of this app, with origin/main at ${main} as last fetched. Changes that are not committed did not come along.`,
    '',
    ...planLines(plan),
    ...madeAgain(plan),
    '',
    `Not finished yet. In a terminal of your own: git switch kit-update/${to}. Then run the commands above, from top to bottom, and commit what they change.`,
    `Open a PR with the text of: ${read}:pr.md`,
    ...(text.differs ? [`What the kit changed in files that are yours: ${read}:seed-files.diff`] : []),
    'What the checks still say is solved in a commit of your own on that branch; the owner lands it.',
  ];
}

/** @returns {import('./kit-plan-read.mjs').Answer} */
function apply() {
  const call = calledWith(/** @type {const} */ (['as']));
  const [word] = call.words;
  // This release knows no word behind `--apply`.
  if (word !== undefined) throw new Stop(`kit release ${newTag(call)} does not know ${shown(word)} behind --apply.`);
  const { plan, app, next } = planOf(call);
  const name = `kit-update/${plan.to}`;
  noBranchInTheWay(call.app, name);
  if (plan.blocks.length > 0) return planShown(call, plan);
  const changes = changesOf(call, plan, app);
  const commit = built(call, streamOf(call, changes, plan.to));
  const wanted = wantedTree(call, changes);
  sameTree(call.releases, commit, wanted);
  judged(call, commit);
  const text = textOf(call, plan, { next, commit });
  brought(call, { commit, text }, changes);
  // The folders too: unpack-objects also skips a damaged one.
  sameTree(call.app, commit, wanted);
  // Before the branch: after it nothing may fail any more.
  const lines = madeText(call, plan, { commit, text });
  named(call.app, plan.to, { commit, tree: text.tree });
  return { status: 0, lines };
}

// No `import.meta.main`: the Node of the app can be older than this release. Nothing imports this file.
answer(apply);
