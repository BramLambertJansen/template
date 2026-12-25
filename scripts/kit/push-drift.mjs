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
import { stoptOpOudeBestanden } from './push-old-files.mjs';

/** @typedef {{ lokaal: string, sha: string, remote: string }} Uitgaand one ref that git is about to push */
/** @typedef {{ branch: string, head: string, refs: string[] }} Stand `refs`: the object per outgoing ref, in order */

const REGEL = /^(\S+) ([0-9a-f]{40,64}) (\S+) [0-9a-f]{40,64}$/;
const VERWIJDERD = /^0+$/;
const DOE =
  'Nothing was pushed. Check `git branch --show-current` and `git rev-parse HEAD`; if another session uses this checkout, push from a worktree of your own (#1517).';

/**
 * The refs from the stdin of a pre-push hook, without deletions; null when a line is not in git's form.
 * @param {string} invoer
 * @returns {Uitgaand[] | null}
 */
function uitgaandeRefs(invoer) {
  const refs = [];
  for (const regel of invoer.split('\n').filter(Boolean)) {
    const [, lokaal, sha, remote] = REGEL.exec(regel) ?? [];
    if (lokaal === undefined || sha === undefined || remote === undefined) return null;
    if (!VERWIJDERD.test(sha)) refs.push({ lokaal, sha, remote });
  }
  return refs;
}

/** The object a name points to; null when git cannot read it. @param {string} root @param {string} naam */
function object(root, naam) {
  const r = spawnSync('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', naam], {
    cwd: root,
    encoding: 'utf8',
  });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** @param {string} root @param {readonly Uitgaand[]} uitgaand @returns {Stand | null} null when something is unreadable */
function leesStand(root, uitgaand) {
  const ref = spawnSync('git', ['symbolic-ref', '--quiet', 'HEAD'], { cwd: root, encoding: 'utf8' });
  // Status 1 is a detached HEAD; every other non-zero status is an error.
  if (ref.status !== 0 && ref.status !== 1) return null;
  const head = object(root, 'HEAD^{commit}');
  const refs = uitgaand.map(({ lokaal }) => object(root, lokaal)).filter((sha) => sha !== null);
  if (head === null || refs.length !== uitgaand.length) return null;
  return { branch: ref.status === 0 ? ref.stdout.trim() : 'detached HEAD', head, refs };
}

/** @param {Stand} stand */
const toon = ({ branch, head }) => `${branch} at ${head.slice(0, 8)}`;

/**
 * Why this push must stop, or null: a branch on the remote gets a commit other than the checked HEAD, or a ref no longer
 * points to the object git announced. A tag is not compared with HEAD.
 * @param {string} root @param {readonly Uitgaand[]} uitgaand @param {Stand} stand
 */
function afwijking(root, uitgaand, stand) {
  for (const [i, { lokaal, sha, remote }] of uitgaand.entries()) {
    if (stand.refs[i] !== sha) return `${lokaal} moved during the check, away from ${sha.slice(0, 8)}`;
    if (remote.startsWith('refs/heads/') && object(root, `${sha}^{commit}`) !== stand.head)
      return `${lokaal} (${sha.slice(0, 8)}) is not the checked commit: the checkout is on ${toon(stand)}`;
  }
  return null;
}

/** @param {string} reden @returns {number} */
function weiger(reden) {
  console.error(`✗ gate:push: push refused: ${reden}. ${DOE}`);
  return 1;
}

/** @returns {string | null} */
function leesStdin() {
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
 * @param {() => Promise<number>} poort
 * @returns {Promise<number>}
 */
export async function bewaakPush(root, poort) {
  const invoer = leesStdin() ?? '?';
  const uitgaand = uitgaandeRefs(invoer);
  if (uitgaand === null) return weiger('the outgoing refs from git cannot be read');
  const voor = leesStand(root, uitgaand);
  if (voor === null) return weiger('HEAD or an outgoing ref cannot be read');
  const vooraf = afwijking(root, uitgaand, voor);
  if (vooraf !== null) return weiger(vooraf);
  // Lines on stdin but no outgoing ref: the push only deletes, so no file of this checkout goes along.
  const alleenVerwijderen = invoer !== '' && uitgaand.length === 0;
  if (!alleenVerwijderen && stoptOpOudeBestanden(root)) return 1;
  const code = await poort();
  const na = leesStand(root, uitgaand);
  if (na === null) return weiger('HEAD or an outgoing ref cannot be read any more after the check');
  if (na.branch !== voor.branch || na.head !== voor.head)
    return weiger(`the checkout moved during the check: from ${toon(voor)} to ${toon(na)}`);
  const achteraf = afwijking(root, uitgaand, na);
  return achteraf === null ? code : weiger(achteraf);
}
