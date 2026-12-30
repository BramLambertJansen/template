// Entry for the workflow hooks (framework §8): `node rails/hooks/workflow.mjs <post-edit|stop|subagent-stop|session-start|toolchain-repair>`.
// The decisions are in lib/workflow.mjs (tested in test/hooks/workflow.test.ts); here only stdin, commands and output.
// Root: the git root of `cwd` from the payload (a worktree), fallback CLAUDE_PROJECT_DIR and then process.cwd() (lib/root.mjs).
// An error in the hook: on stop and subagent-stop it blocks with the error, on post-edit it reports it with exit 2 (visible
// to Claude, the edit stays), on session-start only on stderr; those never block anything. `toolchain-repair` (ADR 0112)
// puts every error as a line on stdout, so that it lands in the context of the start, and ends with exit 0 (spec
// cloud-toolchain-zelfherstel/AC-13). `toolchain-herstel` is the same event.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { metricsFile } from './lib/metrics.mjs';
import { payloadCwd, projectRoot } from './lib/root.mjs';
import { branchFrom, PACKAGE_DIR, readHeadPackage } from './lib/signal-answers.mjs';
import { gitText, trustedBase } from './lib/authority-context.mjs';
import { verdictsDir, writeVerdict } from './lib/review-verdict.mjs';
import { worktreeChanges } from './lib/worktree-changes.mjs';
import { roleGateContext } from './lib/role-gate-context.mjs';
import { createRun } from './lib/run.mjs';
import { completeHistory } from './lib/git-history.mjs';
import { toolchainRepair } from './lib/toolchain-repair.mjs';
import { changedFiles, postEdit, sessionStart, stop, subagentStop } from './lib/workflow.mjs';

const event = process.argv[2] ?? '';

/**
 * The review package of the head (spec signal-answers/AC-5): the newest of the packages of this head on this branch in
 * `.reviewpakket/`, name and text; null without one and on any read error (then the stop only gives the notice).
 * @param {string} root
 * @returns {{ name: string, text: string } | null}
 */
function reviewPackage(root) {
  try {
    // stdout only: a warning of git glued to the head or the branch would hide the package.
    const head = gitText(root, ['rev-parse', 'HEAD']);
    if (head === null) return null;
    const branch = branchFrom((_git, args) => {
      const output = gitText(root, [...args]);
      return output === null ? { code: 1, output: '' } : { code: 0, output };
    });
    return readHeadPackage(path.join(root, PACKAGE_DIR), branch, head.trim()) ?? null;
  } catch {
    return null;
  }
}

/**
 * Appends one metrics line to the session file of the payload (as `recordRefusals` in role-gate.mjs); swallows every error.
 * @param {unknown} payload @param {Record<string, unknown>} line
 */
function record(payload, line) {
  try {
    const file = metricsFile(payload, process.env);
    if (file === null) return;
    mkdirSync(path.dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(line)}\n`);
  } catch {
    // A metrics line never blocks a stop.
  }
}

/**
 * Writes the reviewer's verdict into the git common directory (spec reviewer-verdict/AC-10): null, or the cause.
 * @param {string} root
 * @param {import('./lib/review-verdict.mjs').VerdictRecord} verdict
 */
function recordVerdict(root, verdict) {
  try {
    const common = gitText(root, ['rev-parse', '--git-common-dir']);
    if (common === null) return 'writing failed (the git common directory cannot be read)';
    writeVerdict(verdictsDir(path.resolve(root, common.trim())), verdict);
    return null;
  } catch (error) {
    const cause = error instanceof Error ? ('code' in error ? String(error.code) : error.message) : String(error);
    return `writing failed (${cause})`;
  }
}

/**
 * The blocking changes against the trusted base; null without a base or a status, and when git cannot give the files of
 * the branch: then nobody knows which runner checks to ask. @param {string} root
 */
function changesFromBase(root) {
  const base = trustedBase(root, undefined);
  if (base === null || gitText(root, ['diff', '--name-only', 'refs/remotes/origin/main...HEAD']) === null) return null;
  return worktreeChanges({ root, base: base.sha });
}

/** @param {string} root @param {unknown} payload */
function makeDeps(root, payload) {
  const run = createRun(root);
  return {
    run,
    reviewPackage: () => reviewPackage(root),
    record: (/** @type {Record<string, unknown>} */ line) => record(payload, line),
    recordVerdict: (/** @type {import('./lib/review-verdict.mjs').VerdictRecord} */ verdict) => recordVerdict(root, verdict),
    worktreeChanges: () => changesFromBase(root),
    changed: () => changedFiles(run, (rel) => existsSync(path.join(root, rel))),
    read: (/** @type {string} */ rel) => {
      try {
        return readFileSync(path.join(root, rel), 'utf8');
      } catch {
        return null;
      }
    },
    remember: (/** @type {string} */ key) => remember(run, root, key),
    // Spec cloud-netwerkvorm/AC-10: the Cloud line of session-start reads `CLAUDE_CODE_REMOTE` from this environment.
    env: process.env,
    // Spec rolhek-leerpunten/AC-7: only session-start reads this, so only on use.
    get networkForms() {
      return networkForms(root);
    },
    // Spec rolhek-weigerroute ("Ontwerp" point 4): only the tester stop reads this, so only on use.
    root,
    get testpaden() {
      return testpaden(root);
    },
  };
}

/**
 * The test paths from the anchor, as the role gate reads them. If that fails, `undefined`: the tester stop then blocks on
 * every red tsc or eslint (closed, the old behaviour).
 * @param {string} root
 */
function testpaden(root) {
  try {
    return roleGateContext(root, root).config.testpaden;
  } catch {
    return undefined;
  }
}

/**
 * The patterns from the anchor (as the role gate reads them) and from the settings in `CLAUDE_PROJECT_DIR`. Fail-open: if
 * reading the anchor fails, no comparison and no notice.
 * @param {string} root
 */
function networkForms(root) {
  try {
    const ctx = roleGateContext(root, root);
    return { anchor: ctx.networkForms, local: ctx.localNetworkForms };
  } catch {
    return undefined;
  }
}

/**
 * Records a key under `<git common dir>/werkstraat/` (outside git tracking, like the metrics hook); true if it was new.
 * Fail-open: if it fails, the key counts as new.
 * @param {(command: string, args: readonly string[]) => { code: number, output: string }} run
 * @param {string} root
 * @param {string} key
 */
function remember(run, root, key) {
  try {
    const common = run('git', ['rev-parse', '--git-common-dir']);
    if (common.code !== 0) return true;
    const map = path.resolve(root, common.output.trim(), 'werkstraat');
    const file = path.join(map, key.replace(/[^\w-]/g, '_'));
    mkdirSync(map, { recursive: true });
    // 'wx': create and check in one step (no race between existing and writing).
    writeFileSync(file, '', { flag: 'wx' });
    return true;
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'EEXIST');
  }
}

/** Empty stdin (session-start can come without a payload) counts as `{}`; broken JSON is an error. */
function readPayload() {
  const text = readFileSync(0, 'utf8');
  /** @type {unknown} */
  const payload = text.trim() === '' ? {} : JSON.parse(text);
  return payload;
}

/** @param {unknown} payload */
function handle(payload) {
  const root = projectRoot(payloadCwd(payload), process.cwd());
  const deps = makeDeps(root, payload);
  switch (event) {
    case 'post-edit':
      return postEdit(payload, { root, deps });
    case 'stop':
      return stop(payload, deps);
    case 'subagent-stop':
      return subagentStop(payload, deps);
    case 'session-start':
      return sessionStart(deps);
    default:
      throw new Error(`onbekende hook "${event}"`);
  }
}

/** SessionStart `toolchain-repair`: async; a toolchain line and a history line at most, every error too, with exit 0. */
async function toolchainRepairEntry() {
  // Outside the cloud never any output, not even with a broken payload (spec cloud-toolchain-zelfherstel/AC-1).
  if (process.env['CLAUDE_CODE_REMOTE'] !== 'true') process.exit(0);
  let text;
  let history = '';
  try {
    const payload = readPayload();
    const root = projectRoot(payloadCwd(payload), process.cwd());
    const deps = { root, env: process.env };
    // Also after a failed toolchain part (spec cloud-toolchain-zelfherstel/AC-14).
    const toolchain = await toolchainRepair(payload, deps).finally(() => {
      history = completeHistory(payload, deps);
    });
    text = toolchain.stdout ?? '';
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim();
    text = `✗ toolchain-herstel failed: ${message} (report this; the session starts as usual)\n`;
  }
  await new Promise((done) => process.stdout.write(text + history, done));
  process.exit(0);
}

if (event === 'toolchain-repair' || event === 'toolchain-herstel') await toolchainRepairEntry();

try {
  const result = handle(readPayload());
  if (result.stdout !== undefined) process.stdout.write(result.stdout);
  if (result.stderr !== undefined) process.stderr.write(`${result.stderr}\n`);
  process.exit(result.exit ?? 0);
} catch (error) {
  const message = `werkstraat-hook ${event}: ${error instanceof Error ? error.message : String(error)}`;
  if (event === 'stop' || event === 'subagent-stop') {
    process.stdout.write(JSON.stringify({ decision: 'block', reason: `${message} (report this; the hook itself fails)` }));
    process.exit(0);
  }
  process.stderr.write(`${message}\n`);
  process.exit(event === 'post-edit' ? 2 : 0);
}
