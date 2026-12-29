// The trial of check:new-resource (docs/template/specs/old-app-route-removed.md, ADR 0133): a temporary copy that is the
// assembled starter, then (with `generate`) the generator, and after that the fast checks once. So a test that passes only
// in the template (lesson #334) or generated code that fails a check turns the template CI red instead of the first app.
// `check:new-resource` calls `runTrial` with the real generator; this module itself has no CLI (ADR 0073). No pnpm,
// no network, no Docker.
import { existsSync, mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { onSignal, git, cleanUp, script } from './trial-copy-core.mjs';
import { assemble, AssembleError } from './starter-assemble.mjs';

/**
 * @typedef {object} Options
 * @property {boolean} [keep] do not clean up the copy
 * @property {(root: string) => Promise<void>} generate the generator step
 * @property {string} [name] the name of the check in the messages
 * @property {string} [subject] what passes the checks, in the closing line
 * @property {string} [part] the part of the suite (ADR 0076), for the closing line
 * @property {Readonly<Record<string, readonly string[]>>} [args] extra arguments per script, such as `--shard=1/2`
 */

/**
 * @typedef {{ name: string, subject: string, what: string, generate: Options['generate'],
 *   args: Readonly<Record<string, readonly string[]>> }} Form
 */

/** The only prefix of the copy (spec een-proefkopie AC-8). */
const PREFIX = 'new-resource-';

/**
 * Name and messages.
 * @param {Options} options
 * @returns {Form}
 */
function form(options) {
  return {
    name: options.name ?? 'check:new-resource',
    subject: options.subject ?? 'time-entries',
    what: options.part === undefined ? 'the fast checks' : `part ${options.part} of the fast checks`,
    generate: options.generate,
    args: options.args ?? {},
  };
}

/**
 * Fills the empty directory with the assembled starter as a git repo. It reads the files on disk, so uncommitted work
 * takes part. check:migrations compares with origin/main: the copy before the generator is that base.
 * @param {string} source
 * @param {string} target
 * @param {string} name
 * @returns {boolean} false when the starter cannot be assembled
 */
function fill(source, target, name) {
  try {
    assemble(target, { trial: true, repo: source });
  } catch (error) {
    if (!(error instanceof AssembleError)) throw error;
    console.error(`✗ ${name}: the starter cannot be assembled: ${error.message}`);
    return false;
  }
  symlinkSync(path.resolve(source, 'node_modules'), path.join(target, 'node_modules'), 'dir');
  git(target, ['init', '-q', '-b', 'main']);
  git(target, ['add', '-A']);
  git(target, ['commit', '-q', '-m', 'basis']);
  git(target, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  return true;
}

/**
 * @param {string} target
 * @param {Form} v
 * @returns {Promise<boolean>}
 */
async function generateIn(target, v) {
  try {
    await v.generate(target);
    return true;
  } catch (error) {
    console.error(`✗ ${v.name}: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

/**
 * @param {string} target
 * @param {readonly string[]} scripts
 * @param {Form} v
 * @returns {Promise<number>}
 */
async function trialIn(target, scripts, v) {
  if (!(await generateIn(target, v))) return 1;
  for (const name of scripts) {
    try {
      await script(target, name, v.args[name] ?? []);
    } catch (error) {
      if (error instanceof Error) console.error(error.message);
      console.error(`✗ ${v.name}: ${name} fails after new:resource in the starter`);
      return 1;
    }
  }
  return 0;
}

/**
 * @param {string} source
 * @param {readonly string[]} scripts the scripts of the starter's package.json that run after the generator
 * @param {Options} options
 * @returns {Promise<number>} exit code
 */
export async function runTrial(source, scripts, options) {
  const v = form(options);
  if (!existsSync(path.join(source, 'node_modules'))) {
    console.error(`✗ ${v.name}: node_modules is missing; run pnpm install first`);
    return 1;
  }
  let keep = options.keep === true;
  const signal = onSignal(PREFIX, keep);
  /** @type {string | undefined} */
  let target;
  let code = 1;
  try {
    target = mkdtempSync(path.join(tmpdir(), PREFIX));
    signal.put(target);
    if (fill(source, target, v.name)) code = await trialIn(target, scripts, v);
    // Half a copy is nothing to look into: it goes, also with --bewaar.
    else keep = false;
  } finally {
    signal.unlink();
    if (target !== undefined && keep) console.log(`${v.name}: kopie bewaard in ${target}`);
    else if (target !== undefined) cleanUp(target, PREFIX);
  }
  // Last, so a truncated or kept run still ends on the verdict.
  if (code === 0) console.log(`${v.name}: ${v.subject} passes ${v.what} of the starter`);
  return code;
}
