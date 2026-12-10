// Entry for the workflow hooks (framework §8): `node rails/hooks/werkstraat.mjs <post-edit|stop|subagent-stop|session-start|toolchain-herstel>`.
// The decisions are in lib/werkstraat.mjs (tested in test/hooks/werkstraat.test.ts); here only stdin, commands and output.
// Root: the git root of `cwd` from the payload (a worktree), fallback CLAUDE_PROJECT_DIR and then process.cwd() (lib/root.mjs).
// An error in the hook: on stop and subagent-stop it blocks with the error, on post-edit it reports it with exit 2 (visible
// to Claude, the edit stays), on session-start only on stderr; those never block anything. `toolchain-herstel` (ADR 0112)
// puts every error as a line on stdout, so that it lands in the context of the start, and ends with exit 0 (spec
// cloud-toolchain-zelfherstel/AC-13).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { payloadCwd, projectRoot } from './lib/root.mjs';
import { rolhekContext } from './lib/rolhek-context.mjs';
import { createRun } from './lib/run.mjs';
import { toolchainHerstel } from './lib/toolchain-herstel.mjs';
import { changedFiles, postEdit, sessionStart, stop, subagentStop } from './lib/werkstraat.mjs';

const event = process.argv[2] ?? '';

/** @param {string} root */
function makeDeps(root) {
  const run = createRun(root);
  return {
    run,
    changed: () => changedFiles(run, (rel) => existsSync(path.join(root, rel))),
    read: (/** @type {string} */ rel) => {
      try {
        return readFileSync(path.join(root, rel), 'utf8');
      } catch {
        return null;
      }
    },
    onthoud: (/** @type {string} */ sleutel) => onthoud(run, root, sleutel),
    // Spec cloud-netwerkvorm/AC-10: the Cloud line of session-start reads `CLAUDE_CODE_REMOTE` from this environment.
    env: process.env,
    // Spec rolhek-leerpunten/AC-7: only session-start reads this, so only on use.
    get netwerkvormen() {
      return netwerkvormen(root);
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
    return rolhekContext(root, root).config.testpaden;
  } catch {
    return undefined;
  }
}

/**
 * The patterns from the anchor (as the role gate reads them) and from the settings in `CLAUDE_PROJECT_DIR`. Fail-open: if
 * reading the anchor fails, no comparison and no notice.
 * @param {string} root
 */
function netwerkvormen(root) {
  try {
    const ctx = rolhekContext(root, root);
    return { anker: ctx.netwerkvormen, lokaal: ctx.lokaleNetwerkvormen };
  } catch {
    return undefined;
  }
}

/**
 * Records a key under `<git common dir>/werkstraat/` (outside git tracking, like the metrics hook); true if it was new.
 * Fail-open: if it fails, the key counts as new.
 * @param {(command: string, args: readonly string[]) => { code: number, output: string }} run
 * @param {string} root
 * @param {string} sleutel
 */
function onthoud(run, root, sleutel) {
  try {
    const common = run('git', ['rev-parse', '--git-common-dir']);
    if (common.code !== 0) return true;
    const map = path.resolve(root, common.output.trim(), 'werkstraat');
    const bestand = path.join(map, sleutel.replace(/[^\w-]/g, '_'));
    mkdirSync(map, { recursive: true });
    // 'wx': create and check in one step (no race between existing and writing).
    writeFileSync(bestand, '', { flag: 'wx' });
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
  const deps = makeDeps(root);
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

/** SessionStart `toolchain-herstel`: async, and every error as one line on stdout with exit 0 (the session always starts). */
async function toolchainHerstelEntry() {
  // Outside the cloud never any output, not even with a broken payload (spec cloud-toolchain-zelfherstel/AC-1).
  if (process.env['CLAUDE_CODE_REMOTE'] !== 'true') process.exit(0);
  let tekst;
  try {
    const payload = readPayload();
    const root = projectRoot(payloadCwd(payload), process.cwd());
    tekst = (await toolchainHerstel(payload, { root, env: process.env })).stdout ?? '';
  } catch (error) {
    const melding = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim();
    tekst = `✗ toolchain-herstel failed: ${melding} (report this; the session starts as usual)\n`;
  }
  await new Promise((klaar) => process.stdout.write(tekst, klaar));
  process.exit(0);
}

if (event === 'toolchain-herstel') await toolchainHerstelEntry();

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
