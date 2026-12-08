// Reads real CI evidence on the current PR commit; never makes a check status itself (ADR 0046).
import { readAuthority, gitText } from '../../rails/hooks/lib/authority-context.mjs';
import { checkedCommit, expectedCheckAppId, requiredProofChecks } from '../../rails/hooks/lib/built-evidence.mjs';
import { pullRequest, checkRuns, jobLog, logLines } from './github-evidence.mjs';
import { setTimeout } from 'node:timers/promises';
import { unchangedHead } from './status-git.mjs';
import { SANDBOX_LEEG, isNulApparaat } from '../../rails/hooks/lib/sandbox-plaatshouders.mjs';
import { lstatSync } from 'node:fs';
import { nederlandseGates } from '../../rails/hooks/lib/padtabel.mjs';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import path from 'node:path';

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
    throw new Error('Geen vertrouwde verplichte checks of geldige commit');
  const entries = names.map((name) => {
    const matching = checks.filter((check) => check.name === name && check.headSha === required.sha);
    if (matching.some((check) => check.appId !== expectedCheckAppId(name)))
      return { failed: true, line: `${name}: ongeldige check-identiteit` };
    const latest = matching.toSorted((left, right) => right.id - left.id)[0];
    const waitingForAnalysis =
      name === 'CodeQL' && latest?.conclusion === 'neutral' && codeqlAnalysisPending(checks, required);
    return {
      failed: !waitingForAnalysis && latest?.status === 'completed' && latest.conclusion !== 'success',
      line: `${name}: ${latest === undefined ? 'ontbreekt' : (latest.conclusion ?? latest.status)}`,
    };
  });
  return {
    state: entries.some((entry) => entry.failed) ? 'failure' : 'pending',
    lines: entries.map((entry) => entry.line),
  };
}

const VLAGGEN = ['--watch', '--zonder-werkmap'];

/**
 * The flags with `--without-worktree` as `--zonder-werkmap` (spec english-conversion-expand, AC-19). Both names together
 * become the Dutch flag twice (D23), which the duplicate check of argumentsFor refuses as today.
 * @param {string[]} flags @returns {string[]}
 */
function vlaggenNederlands(flags) {
  return dutchFlags('pr-verify.mjs', flags, ['prVerifyFlags']);
}

/**
 * The number first, then `--watch` and `--zonder-werkmap` each at most once, in any order. `--zonder-werkmap`
 * only in a cloud session (spec cloud-werkmap-herstel AC-6).
 * @param {string[]} args
 * @param {boolean} cloud cloud session
 * @returns {{ number: number, watch: boolean, zonderWerkmap: boolean }}
 */
export function argumentsFor(args, cloud) {
  const [number, ...ruw] = args;
  const flags = vlaggenNederlands(ruw);
  if (
    !/^[1-9]\d*$/.test(number ?? '') ||
    args.length > 3 ||
    flags.some((flag) => !VLAGGEN.includes(flag)) ||
    new Set(flags).size !== flags.length
  )
    throw new Error('Gebruik: pnpm pr:verify <nummer> [--watch] [--zonder-werkmap]');
  const zonderWerkmap = flags.includes('--zonder-werkmap');
  if (zonderWerkmap && !cloud)
    throw new Error('--zonder-werkmap werkt alleen in een cloudsessie (CLAUDE_CODE_REMOTE=true)');
  return { number: Number(number), watch: flags.includes('--watch'), zonderWerkmap };
}

/**
 * Whether the PR matches the checked commit: open, `pr.branch === branch` and `pr.headSha === head`, with `head` as
 * recorded at the start (spec cloud-werkmap-herstel AC-7).
 * @param {{ state: string, branch: string, headSha: string }} pr
 * @param {{ branch: string, head: string }} verwacht
 * @returns {boolean}
 */
export function prHeadKlopt(pr, { branch, head }) {
  return pr.state === 'open' && pr.branch === branch && pr.headSha === head;
}

/** @param {string} pad @param {readonly string[]} negeer */
function valtOnderNegeer(pad, negeer) {
  if (pad.split('/').includes('..')) return false;
  return negeer.some((entry) => (entry.endsWith('/') ? pad.startsWith(entry) : pad === entry));
}

/**
 * The paths from `git status --porcelain` that block pr:verify: everything except untracked files under `negeer`
 * (ADR 0045 point 23). A tracked change, rename or path with `..` always blocks.
 * @param {string} statusPorcelain @param {readonly string[]} negeer
 * @returns {string[]}
 */
export function onbekendeWerkmapBestanden(statusPorcelain, negeer) {
  return statusPorcelain
    .split('\n')
    .filter((regel) => regel !== '')
    .filter((regel) => !(regel.startsWith('?? ') && valtOnderNegeer(regel.slice(3), negeer)))
    .map((regel) => regel.slice(3));
}

/**
 * `werkmapNegeer` from .claude/gates.json on the trusted base (never from the worktree); an invalid shape gives [].
 * @param {string} root @param {string} base
 * @returns {string[]}
 */
export function werkmapNegeer(root, base) {
  try {
    /** @type {unknown} */
    const gates = nederlandseGates(JSON.parse(gitText(root, ['show', `${base}:.claude/gates.json`]) ?? ''));
    const lijst = typeof gates === 'object' && gates !== null && 'werkmapNegeer' in gates ? gates.werkmapNegeer : null;
    return Array.isArray(lijst) && lijst.every((pad) => typeof pad === 'string') ? lijst.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * An untracked status line for a sandbox placeholder (ADR 0084 point 2, ADR 0091 point 2): a path on `SANDBOX_LEEG`
 * that is an empty regular file without an execute bit or a character device 1,3. An error is no placeholder (closed).
 * @param {string} root @param {string} regel
 */
function isPlaatshouderRegel(root, regel) {
  if (!regel.startsWith('?? ') || !SANDBOX_LEEG.includes(regel.slice(3))) return false;
  try {
    const stat = lstatSync(path.join(root, regel.slice(3)));
    return isNulApparaat(stat) || (stat.isFile() && stat.size === 0 && (stat.mode & 0o7111) === 0);
  } catch {
    return false;
  }
}

/** @param {{ root: string, base: string }} context */
export function verifyWorktree({ root, base }) {
  const status = gitText(root, ['status', '--porcelain', '--untracked-files=all', '--', '.', ':!node_modules']);
  if (status === null)
    throw new Error('Werkmapstatus is niet leesbaar; controleer Git-toegang en haal het bewijs opnieuw op');
  const regels = status.split('\n').filter((regel) => regel !== '' && !isPlaatshouderRegel(root, regel));
  const blocked = onbekendeWerkmapBestanden(regels.join('\n'), werkmapNegeer(root, base));
  if (blocked.length > 0)
    throw new Error(
      `Werkmap bevat blokkerende wijzigingen:\n${blocked.map((file) => `- ${file}`).join('\n')}\nControleer werkmap en index; haal het bewijs opnieuw op`,
    );
}

/**
 * Stops early when the PR is merged (spec ci-bewijs/AC-8), before the head and branch comparison.
 * @param {{ merged: boolean, mergeSha: string | null }} pr @param {number} number
 */
function stopAlsGemerged(pr, number) {
  if (pr.merged)
    throw new Error(
      `PR #${String(number)} is already merged (merge commit ${String(pr.mergeSha)}); start new work from origin/main`,
    );
}

/** @param {{ root: string, head: string, base: string, authority: import('../../rails/hooks/lib/task-authority.mjs').Authority, number: number }} context */
function verifyHead(context) {
  const pr = pullRequest(context.authority.repository, context.number);
  stopAlsGemerged(pr, context.number);
  if (
    pr.headSha !== context.head ||
    pr.branch !== context.authority.branch ||
    pr.state !== 'open' ||
    !unchangedHead(context.root, { head: context.head, branch: context.authority.branch, base: context.base })
  )
    throw new Error('PR, branch of werkmap wijkt af van de gecontroleerde commit; bewijs opnieuw ophalen');
  verifyWorktree(context);
}

/**
 * The notice on red CI, with the command that shows the errors per red job (spec ci-bewijs/AC-7).
 * @param {number} nummer
 */
export function roodMelding(nummer) {
  return `CI is rood; herstel de oorzaak en controleer de nieuwe commit (fouten per rode job: pnpm pr:log ${String(nummer)})`;
}

const GATE_FAST_PART = /^gate:fast \(.+\)$/;
const SHADOW_PREFIX = 'schaduw: ';

/**
 * The parts of gate:fast on `sha` (spec schaduwmodus/AC-22): per name `gate:fast (<part>)` from GitHub Actions, the
 * latest completed run (highest id), sorted by name.
 * @param {import('../../rails/hooks/lib/built-evidence.mjs').CheckRun[]} checks @param {string} sha
 * @returns {{ id: number, name: string }[]}
 */
export function gateFastParts(checks, sha) {
  /** @type {Map<string, { id: number, name: string }>} */
  const latest = new Map();
  for (const check of checks) {
    if (!GATE_FAST_PART.test(check.name) || check.headSha !== sha || check.status !== 'completed') continue;
    if (check.appId !== expectedCheckAppId(check.name)) continue;
    const known = latest.get(check.name);
    if (known === undefined || check.id > known.id) latest.set(check.name, { id: check.id, name: check.name });
  }
  return [...latest.values()].toSorted((left, right) => left.name.localeCompare(right.name));
}

/**
 * The shadow-hit lines of a job log, normalised by `logLines`, that start with `schaduw: `.
 * @param {string} log @returns {string[]}
 */
export function shadowLines(log) {
  return logLines(log).filter((line) => line.startsWith(SHADOW_PREFIX));
}

/**
 * The shadow report after green CI (spec schaduwmodus/AC-22): each hit once in log order, or why there is none. Never
 * throws for an unreadable log: the hits are then unknown, and the output says so.
 * @param {import('../../rails/hooks/lib/built-evidence.mjs').CheckRun[]} checks @param {string} sha
 * @param {(id: number) => string} readLog
 * @returns {string[]}
 */
export function shadowReport(checks, sha, readLog) {
  const parts = gateFastParts(checks, sha);
  if (parts.length === 0) return [`Shadow hits unknown: no gate:fast part on ${sha}.`];
  /** @type {string[]} */
  const unknown = [];
  const hits = new Set(
    parts.flatMap((part) => {
      try {
        return shadowLines(readLog(part.id));
      } catch {
        unknown.push(`Shadow hits unknown: the log of ${part.name} is not readable.`);
        return [];
      }
    }),
  );
  if (hits.size === 0 && unknown.length === 0) return ['No shadow hits in the gate:fast log.'];
  return [...hits, ...unknown];
}

/**
 * Reads the checks until they pass or fail; `bewaak` runs before and after every round. On red it throws `roodMelding(nummer)`.
 * On green the shadow hits from the log of the parts of gate:fast follow (spec schaduwmodus/AC-22).
 * @param {{ repository: string, nummer: number, required: { names: string[], sha: string }, kop: string, watch: boolean, bewaak: () => void }} ronde
 */
async function volgChecks({ repository, nummer, required, kop, watch, bewaak }) {
  const deadline = Date.now() + 30 * 60 * 1000;
  while (true) {
    bewaak();
    const checks = checkRuns(repository, required.sha);
    const progress = checkProgress(checks, required);
    bewaak();
    console.log(`${kop}\n${progress.lines.join('\n')}`);
    if (progress.state === 'success') {
      console.log(shadowReport(checks, required.sha, (id) => jobLog(repository, id)).join('\n'));
      return;
    }
    if (progress.state === 'failure') throw new Error(roodMelding(nummer));
    if (!watch || Date.now() >= deadline) throw new Error('CI ontbreekt of loopt nog; geen geslaagde oplevering');
    await setTimeout(10000);
  }
}

/**
 * `--zonder-werkmap` (spec cloud-werkmap-herstel): the head SHA comes from the PR once and is fixed after that; the
 * worktree and the local HEAD are not checked.
 * @param {{ authority: import('../../rails/hooks/lib/task-authority.mjs').Authority, number: number, watch: boolean }} doel
 */
async function verifyZonderWerkmap({ authority, number, watch }) {
  const verwacht = { branch: authority.branch, head: pullRequest(authority.repository, number).headSha };
  if (!/^[0-9a-f]{40}$/.test(verwacht.head)) throw new Error('Geen vertrouwde verplichte checks of geldige commit');
  const bewaak = () => {
    const pr = pullRequest(authority.repository, number);
    stopAlsGemerged(pr, number);
    if (!prHeadKlopt(pr, verwacht))
      throw new Error('PR, branch of head wijkt af van de gecontroleerde commit; bewijs opnieuw ophalen');
  };
  await volgChecks({
    repository: authority.repository,
    nummer: number,
    required: { names: authority.registry.requiredChecks, sha: verwacht.head },
    kop: `PR #${String(number)} · ${verwacht.head} (alleen CI-bewijs op de PR-head; werkmap niet getoetst)`,
    watch,
    bewaak,
  });
}

async function main() {
  const root = process.cwd();
  const target = argumentsFor(process.argv.slice(2), process.env['CLAUDE_CODE_REMOTE'] === 'true');
  const base = gitText(root, ['rev-parse', 'refs/remotes/origin/main'])?.trim();
  const authority = base === undefined ? null : readAuthority({ root, base });
  if (target.zonderWerkmap) {
    if (authority === null) throw new Error('Geen leesbare vertrouwde basis of HEAD');
    await verifyZonderWerkmap({ authority, number: target.number, watch: target.watch });
    return;
  }
  const head = gitText(root, ['rev-parse', 'HEAD'])?.trim();
  if (authority === null || head === undefined || base === undefined)
    throw new Error('Geen leesbare vertrouwde basis of HEAD');
  const context = { root, head, base, authority, number: target.number };
  await volgChecks({
    repository: authority.repository,
    nummer: target.number,
    required: { names: authority.registry.requiredChecks, sha: head },
    kop: `PR #${String(target.number)} · ${head}`,
    watch: target.watch,
    bewaak: () => verifyHead(context),
  });
}

if (import.meta.main)
  await main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
