// Lesson #1517: in a shared checkout another session can move the branch during the minutes the pre-push gate runs. Over
// HTTPS git resolves the pushed ref by name again after the hook, so the push then takes a commit nobody checked.
// `bewaakPush` compares HEAD and the outgoing refs (the hook's stdin) before the gates and again after them.
// Known limits: it cannot lock the checkout, so the moment between the second look and git's own push stays open, and it
// does not see which process moved the branch. A checkout that moved away and back between the two looks is not seen
// either. Without outgoing refs (git has nothing to push, or a terminal on stdin) only HEAD is guarded. The head check of
// `pnpm pr:merge` (agent-samenvoegen/AC-15) stays.
// Before the gates it also refuses old skill, agent or hook files (scripts/kit/push-old-files.mjs).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isatty } from 'node:tty';
import { stopsOnOldFiles } from './push-old-files.mjs';

/** @typedef {{ local: string, sha: string, remote: string }} Outgoing one ref that git is about to push */
/** @typedef {{ branch: string, head: string, refs: string[] }} Stand `refs`: the object per outgoing ref, in order */

const LINE = /^(\S+) ([0-9a-f]{40,64}) (\S+) [0-9a-f]{40,64}$/;
const REMOVED = /^0+$/;
const DO =
  'Nothing was pushed. Check `git branch --show-current` and `git rev-parse HEAD`; if another session uses this checkout, push from a worktree of your own (#1517).';

/**
 * The refs from the stdin of a pre-push hook, without deletions; null when a line is not in git's form.
 * @param {string} input
 * @returns {Outgoing[] | null}
 */
function outgoingRefs(input) {
  const refs = [];
  for (const line of input.split('\n').filter(Boolean)) {
    const [, local, sha, remote] = LINE.exec(line) ?? [];
    if (local === undefined || sha === undefined || remote === undefined) return null;
    if (!REMOVED.test(sha)) refs.push({ local, sha, remote });
  }
  return refs;
}

/** The object a name points to; null when git cannot read it. @param {string} root @param {string} name */
function object(root, name) {
  const r = spawnSync('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', name], {
    cwd: root,
    encoding: 'utf8',
  });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** @param {string} root @param {readonly Outgoing[]} outgoing @returns {Stand | null} null when something is unreadable */
function readState(root, outgoing) {
  const ref = spawnSync('git', ['symbolic-ref', '--quiet', 'HEAD'], { cwd: root, encoding: 'utf8' });
  // Status 1 is a detached HEAD; every other non-zero status is an error.
  if (ref.status !== 0 && ref.status !== 1) return null;
  const head = object(root, 'HEAD^{commit}');
  const refs = outgoing.map(({ local }) => object(root, local)).filter((sha) => sha !== null);
  if (head === null || refs.length !== outgoing.length) return null;
  return { branch: ref.status === 0 ? ref.stdout.trim() : 'detached HEAD', head, refs };
}

/** @param {Stand} stand */
const show = ({ branch, head }) => `${branch} at ${head.slice(0, 8)}`;

/**
 * Why this push must stop, or null: a branch on the remote gets a commit other than the checked HEAD, or a ref no longer
 * points to the object git announced. A tag is not compared with HEAD.
 * @param {string} root @param {readonly Outgoing[]} outgoing @param {Stand} stand
 */
function deviation(root, outgoing, stand) {
  for (const [i, { local, sha, remote }] of outgoing.entries()) {
    if (stand.refs[i] !== sha) return `${local} moved during the check, away from ${sha.slice(0, 8)}`;
    if (remote.startsWith('refs/heads/') && object(root, `${sha}^{commit}`) !== stand.head)
      return `${local} (${sha.slice(0, 8)}) is not the checked commit: the checkout is on ${show(stand)}`;
  }
  return null;
}

/** @param {string} reason @returns {number} */
function refuse(reason) {
  console.error(`✗ gate:push: push refused: ${reason}. ${DO}`);
  return 1;
}

/** @returns {string | null} */
function readStdin() {
  // Not `process.stdin.isTTY`: that opens the pipe as a non-blocking stream, and the read can then fail with EAGAIN.
  if (isatty(0)) return '';
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Runs the gates between two looks at the checkout; a refusal gives exit code 1, also when the gates are green.
 * @param {string} root
 * @param {() => Promise<number>} gate
 * @returns {Promise<number>}
 */
export async function guardPush(root, gate) {
  const input = readStdin() ?? '?';
  const outgoing = outgoingRefs(input);
  if (outgoing === null) return refuse('the outgoing refs from git cannot be read');
  const before = readState(root, outgoing);
  if (before === null) return refuse('HEAD or an outgoing ref cannot be read');
  const beforehand = deviation(root, outgoing, before);
  if (beforehand !== null) return refuse(beforehand);
  // Lines on stdin but no outgoing ref: the push only deletes, so no file of this checkout goes along.
  const onlyRemovals = input !== '' && outgoing.length === 0;
  if (!onlyRemovals && stopsOnOldFiles(root)) return 1;
  const code = await gate();
  const after = readState(root, outgoing);
  if (after === null) return refuse('HEAD or an outgoing ref cannot be read any more after the check');
  if (after.branch !== before.branch || after.head !== before.head)
    return refuse(`the checkout moved during the check: from ${show(before)} to ${show(after)}`);
  const afterwards = deviation(root, outgoing, after);
  return afterwards === null ? code : refuse(afterwards);
}
