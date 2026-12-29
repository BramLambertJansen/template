// Reads real CI evidence on the current PR commit; never makes a check status itself (ADR 0046).
import { readAuthority, gitText } from '../../rails/hooks/lib/authority-context.mjs';
import { checkedCommit, expectedCheckAppId, requiredProofChecks } from '../../rails/hooks/lib/built-evidence.mjs';
import { pullRequest, checkRuns } from './github-evidence.mjs';
import { setTimeout } from 'node:timers/promises';
import { unchangedHead } from './status-git.mjs';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import { worktreeChanges } from '../../rails/hooks/lib/worktree-changes.mjs';

/** @param {import('../../rails/hooks/lib/built-evidence.mjs').CheckRun[]} checks @param {{ names: string[], sha: string }} required */
function codeqlAnalysisPending(checks, required) {
  return required.names
    .filter((name) => name.startsWith('codeql ('))
    .some((name) => {
      const latest = checks
        .filter((check) => check.name === name && check.headSha === required.sha)
        .toSorted((left, right) => right.id - left.id)[0];
      return latest?.status !== 'completed';
    });
}

/** @param {import('../../rails/hooks/lib/built-evidence.mjs').CheckRun[]} checks @param {{ names: string[], sha: string }} required */
export function checkProgress(checks, required) {
  const names = requiredProofChecks(checks, required);
  if (checkedCommit(checks, required)) return { state: 'success', lines: names.map((name) => `${name}: success`) };
  if (required.names.length === 0 || !/^[0-9a-f]{40}$/.test(required.sha))
    throw new Error('No trusted required checks or valid commit');
  const entries = names.map((name) => {
    const matching = checks.filter((check) => check.name === name && check.headSha === required.sha);
    if (matching.some((check) => check.appId !== expectedCheckAppId(name)))
      return { failed: true, line: `${name}: invalid check identity` };
    const latest = matching.toSorted((left, right) => right.id - left.id)[0];
    const waitingForAnalysis =
      name === 'CodeQL' && latest?.conclusion === 'neutral' && codeqlAnalysisPending(checks, required);
    return {
      failed: !waitingForAnalysis && latest?.status === 'completed' && latest.conclusion !== 'success',
      line: `${name}: ${latest === undefined ? 'missing' : (latest.conclusion ?? latest.status)}`,
    };
  });
  return {
    state: entries.some((entry) => entry.failed) ? 'failure' : 'pending',
    lines: entries.map((entry) => entry.line),
  };
}

export { unknownWorktreeFiles, werkmapNegeer } from '../../rails/hooks/lib/worktree-changes.mjs';

const FLAGS = ['--watch', '--zonder-werkmap'];

/**
 * The flags with `--without-worktree` as `--zonder-werkmap` (spec english-conversion-expand, AC-19). Both names together
 * become the Dutch flag twice (D23), which the duplicate check of argumentsFor refuses as today.
 * @param {string[]} flags @returns {string[]}
 */
function flagsDutch(flags) {
  return dutchFlags('pr-verify.mjs', flags, ['prVerifyFlags']);
}

/**
 * The number first, then `--watch` and `--zonder-werkmap` each at most once, in any order. `--zonder-werkmap`
 * only in a cloud session (spec cloud-werkmap-herstel AC-6).
 * @param {string[]} args
 * @param {boolean} cloud cloud session
 * @returns {{ number: number, watch: boolean, withoutWorktree: boolean }}
 */
export function argumentsFor(args, cloud) {
  const [number, ...raw] = args;
  const flags = flagsDutch(raw);
  if (
    !/^[1-9]\d*$/.test(number ?? '') ||
    args.length > 3 ||
    flags.some((flag) => !FLAGS.includes(flag)) ||
    new Set(flags).size !== flags.length
  )
    throw new Error('Usage: pnpm pr:verify <nummer> [--watch] [--zonder-werkmap]');
  const withoutWorktree = flags.includes('--zonder-werkmap');
  if (withoutWorktree && !cloud)
    throw new Error('--zonder-werkmap works only in a cloud session (CLAUDE_CODE_REMOTE=true)');
  return { number: Number(number), watch: flags.includes('--watch'), withoutWorktree };
}

/**
 * Whether the PR matches the checked commit: open, `pr.branch === branch` and `pr.headSha === head`, with `head` as
 * recorded at the start (spec cloud-werkmap-herstel AC-7).
 * @param {{ state: string, branch: string, headSha: string }} pr
 * @param {{ branch: string, head: string }} expected
 * @returns {boolean}
 */
export function prHeadMatches(pr, { branch, head }) {
  return pr.state === 'open' && pr.branch === branch && pr.headSha === head;
}

/** @param {{ root: string, base: string }} context */
export function verifyWorktree({ root, base }) {
  const blocked = worktreeChanges({ root, base });
  if (blocked === null)
    throw new Error('Working tree status cannot be read; check Git access and fetch the evidence again');
  if (blocked.length > 0)
    throw new Error(
      `Working tree holds blocking changes:\n${blocked.map((file) => `- ${file}`).join('\n')}\nCheck the working tree and index; fetch the evidence again`,
    );
}

/**
 * Stops early when the PR is merged (spec ci-bewijs/AC-8), before the head and branch comparison.
 * @param {{ merged: boolean, mergeSha: string | null }} pr @param {number} number
 */
function stopIfMerged(pr, number) {
  if (pr.merged)
    throw new Error(
      `PR #${String(number)} is already merged (merge commit ${String(pr.mergeSha)}); start new work from origin/main`,
    );
}

/** @param {{ root: string, head: string, base: string, authority: import('../../rails/hooks/lib/task-authority.mjs').Authority, number: number }} context */
function verifyHead(context) {
  const pr = pullRequest(context.authority.repository, context.number);
  stopIfMerged(pr, context.number);
  if (
    pr.headSha !== context.head ||
    pr.branch !== context.authority.branch ||
    pr.state !== 'open' ||
    !unchangedHead(context.root, { head: context.head, branch: context.authority.branch, base: context.base })
  )
    throw new Error('PR, branch or working tree differs from the checked commit; fetch the evidence again');
  verifyWorktree(context);
}

/**
 * The notice on red CI, with the command that shows the errors per red job (spec ci-bewijs/AC-7).
 * @param {number} number
 */
export function redMessage(number) {
  return `CI is red; fix the cause and check the new commit (errors per red job: pnpm pr:log ${String(number)})`;
}

/** @typedef {{ state: string, lines: string[] }} Progress */
/** @typedef {{ read: typeof checkRuns, wait: () => Promise<unknown>, now: () => number, print: (text: string) => void }} WatchDeps */

/**
 * What changed since the round before (spec ci-bewijs/AC-9).
 * @param {ReadonlyMap<string, string>} previous @param {Progress} progress
 * @returns {{ states: Map<string, string>, lines: string[] }}
 */
export function watchRound(previous, progress) {
  const states = new Map(progress.lines.map((line) => checkState(line, progress.state === 'pending')));
  const lines = [...states]
    .filter(([name, state]) => (previous.get(name) ?? 'pending') !== state)
    .map(([name, state]) => `${name}: ${state}`);
  return { states, lines };
}

const STILL_RUNNING = new Set(['missing', 'queued', 'in_progress', 'waiting', 'requested', 'pending']);

/**
 * Name and state of a progress line. In a pending round only `success` is settled (CodeQL is `neutral` while its
 * analysis runs).
 * @param {string} line @param {boolean} pending
 * @returns {[string, string]}
 */
function checkState(line, pending) {
  const separator = line.lastIndexOf(': ');
  const state = line.slice(separator + 2);
  const open = pending ? state !== 'success' : STILL_RUNNING.has(state);
  return [line.slice(0, separator), open ? 'pending' : state];
}

/** The closing line of `--watch` (spec ci-bewijs/AC-9). @param {Progress} progress @returns {string} */
export function resultLine(progress) {
  if (progress.state === 'success') return `Result: success (${String(progress.lines.length)} required checks)`;
  if (progress.state === 'failure') return 'Result: failure';
  const open = progress.lines
    .map((line) => checkState(line, true))
    .filter(([, state]) => state !== 'success')
    .map(([name]) => name);
  return `Result: pending (${open.join(', ')})`;
}

/** @type {WatchDeps} */
const WATCH_DEPS = {
  read: checkRuns,
  wait: () => setTimeout(10000),
  now: () => Date.now(),
  print: (text) => {
    console.log(text);
  },
};

/**
 * Reads the checks until they pass or fail; `bewaak` runs before and after every round. On red it throws `roodMelding(nummer)`.
 * @param {{ repository: string, number: number, required: { names: string[], sha: string }, heading: string, watch: boolean, guard: () => void }} ronde
 * @param {WatchDeps} [deps]
 */
export async function followChecks({ repository, number, required, heading, watch, guard }, deps = WATCH_DEPS) {
  const deadline = deps.now() + 30 * 60 * 1000;
  /** @type {Map<string, string> | null} the states of the round before; null before the first */
  let states = null;
  while (true) {
    guard();
    const checks = deps.read(repository, required.sha);
    const progress = checkProgress(checks, required);
    guard();
    if (watch) {
      const round = watchRound(states ?? new Map(), progress);
      const lines = states === null ? [heading, ...round.lines] : round.lines;
      if (lines.length > 0) deps.print(lines.join('\n'));
      states = round.states;
    } else deps.print(`${heading}\n${progress.lines.join('\n')}`);
    const done = progress.state !== 'pending' || !watch || deps.now() >= deadline;
    if (done && watch) deps.print(resultLine(progress));
    if (progress.state === 'success') return;
    if (progress.state === 'failure') throw new Error(redMessage(number));
    if (done) throw new Error('CI is missing or still running; no successful delivery');
    await deps.wait();
  }
}

/**
 * `--zonder-werkmap` (spec cloud-werkmap-herstel): the head SHA comes from the PR once and is fixed after that; the
 * worktree and the local HEAD are not checked.
 * @param {{ authority: import('../../rails/hooks/lib/task-authority.mjs').Authority, number: number, watch: boolean }} target
 */
async function verifyWithoutWorktree({ authority, number, watch }) {
  const expected = { branch: authority.branch, head: pullRequest(authority.repository, number).headSha };
  if (!/^[0-9a-f]{40}$/.test(expected.head)) throw new Error('No trusted required checks or valid commit');
  const guard = () => {
    const pr = pullRequest(authority.repository, number);
    stopIfMerged(pr, number);
    if (!prHeadMatches(pr, expected))
      throw new Error('PR, branch or head differs from the checked commit; fetch the evidence again');
  };
  await followChecks({
    repository: authority.repository,
    number: number,
    required: { names: authority.registry.requiredChecks, sha: expected.head },
    heading: `PR #${String(number)} · ${expected.head} (only CI evidence on the PR head; working tree not checked)`,
    watch,
    guard,
  });
}

async function main() {
  const root = process.cwd();
  const target = argumentsFor(process.argv.slice(2), process.env['CLAUDE_CODE_REMOTE'] === 'true');
  const base = gitText(root, ['rev-parse', 'refs/remotes/origin/main'])?.trim();
  const authority = base === undefined ? null : readAuthority({ root, base });
  if (target.withoutWorktree) {
    if (authority === null) throw new Error('No readable trusted base or HEAD');
    await verifyWithoutWorktree({ authority, number: target.number, watch: target.watch });
    return;
  }
  const head = gitText(root, ['rev-parse', 'HEAD'])?.trim();
  if (authority === null || head === undefined || base === undefined)
    throw new Error('No readable trusted base or HEAD');
  const context = { root, head, base, authority, number: target.number };
  await followChecks({
    repository: authority.repository,
    number: target.number,
    required: { names: authority.registry.requiredChecks, sha: head },
    heading: `PR #${String(target.number)} · ${head}`,
    watch: target.watch,
    guard: () => verifyHead(context),
  });
}

if (import.meta.main)
  await main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
