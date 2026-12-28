// The trial of check:new-resource (docs/template/specs/old-app-route-removed.md, ADR 0133): a temporary copy that is the
// assembled starter, then (with `genereer`) the generator, and after that the fast checks once. So a test that passes only
// in the template (lesson #334) or generated code that fails a check turns the template CI red instead of the first app.
// `check:new-resource` calls `draaiProef` with the real generator; this module itself has no CLI any more (build PR 2 of
// ADR 0073 removed `check:app-init`). No pnpm, no network, no Docker.
import { existsSync, mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bijSignaal, git, ruimOp, script } from './proef-kopie.mjs';
import { assemble, AssembleError } from './starter-assemble.mjs';

/**
 * @typedef {object} Opties
 * @property {boolean} [bewaar] do not clean up the copy
 * @property {(root: string) => Promise<void>} genereer the generator step
 * @property {string} [naam] the name of the check in the messages
 * @property {string} [onderwerp] what passes the checks, in the closing line
 * @property {string} [deel] the part of the suite (ADR 0076), for the closing line
 * @property {Readonly<Record<string, readonly string[]>>} [args] extra arguments per script, such as `--shard=1/2`
 */

/**
 * @typedef {{ naam: string, onderwerp: string, wat: string, genereer: Opties['genereer'],
 *   args: Readonly<Record<string, readonly string[]>> }} Vorm
 */

/** The only prefix of the copy (spec een-proefkopie AC-8). */
const PREFIX = 'new-resource-';

/**
 * Name and messages.
 * @param {Opties} opties
 * @returns {Vorm}
 */
function vorm(opties) {
  return {
    naam: opties.naam ?? 'check:new-resource',
    onderwerp: opties.onderwerp ?? 'time-entries',
    wat: opties.deel === undefined ? 'the fast checks' : `part ${opties.deel} of the fast checks`,
    genereer: opties.genereer,
    args: opties.args ?? {},
  };
}

/**
 * Fills the empty directory with the assembled starter as a git repo. It reads the files on disk, so uncommitted work
 * takes part. check:migrations compares with origin/main: the copy before the generator is that base.
 * @param {string} bron
 * @param {string} doel
 * @param {string} naam
 * @returns {boolean} false when the starter cannot be assembled
 */
function vul(bron, doel, naam) {
  try {
    assemble(doel, { trial: true, repo: bron });
  } catch (error) {
    if (!(error instanceof AssembleError)) throw error;
    console.error(`✗ ${naam}: the starter cannot be assembled: ${error.message}`);
    return false;
  }
  symlinkSync(path.resolve(bron, 'node_modules'), path.join(doel, 'node_modules'), 'dir');
  git(doel, ['init', '-q', '-b', 'main']);
  git(doel, ['add', '-A']);
  git(doel, ['commit', '-q', '-m', 'basis']);
  git(doel, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  return true;
}

/**
 * @param {string} doel
 * @param {Vorm} v
 * @returns {Promise<boolean>}
 */
async function genereerIn(doel, v) {
  try {
    await v.genereer(doel);
    return true;
  } catch (error) {
    console.error(`✗ ${v.naam}: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

/**
 * @param {string} doel
 * @param {readonly string[]} scripts
 * @param {Vorm} v
 * @returns {Promise<number>}
 */
async function proefIn(doel, scripts, v) {
  if (!(await genereerIn(doel, v))) return 1;
  for (const naam of scripts) {
    try {
      await script(doel, naam, v.args[naam] ?? []);
    } catch (error) {
      if (error instanceof Error) console.error(error.message);
      console.error(`✗ ${v.naam}: ${naam} fails after new:resource in the starter`);
      return 1;
    }
  }
  return 0;
}

/**
 * @param {string} bron
 * @param {readonly string[]} scripts the scripts of the starter's package.json that run after the generator
 * @param {Opties} opties
 * @returns {Promise<number>} exit code
 */
export async function draaiProef(bron, scripts, opties) {
  const v = vorm(opties);
  if (!existsSync(path.join(bron, 'node_modules'))) {
    console.error(`✗ ${v.naam}: node_modules is missing; run pnpm install first`);
    return 1;
  }
  let bewaar = opties.bewaar === true;
  const signaal = bijSignaal(PREFIX, bewaar);
  /** @type {string | undefined} */
  let doel;
  let code = 1;
  try {
    doel = mkdtempSync(path.join(tmpdir(), PREFIX));
    signaal.zet(doel);
    if (vul(bron, doel, v.naam)) code = await proefIn(doel, scripts, v);
    // Half a copy is nothing to look into: it goes, also with --bewaar.
    else bewaar = false;
  } finally {
    signaal.ontkoppel();
    if (doel !== undefined && bewaar) console.log(`${v.naam}: kopie bewaard in ${doel}`);
    else if (doel !== undefined) ruimOp(doel, PREFIX);
  }
  // Last, so a truncated or kept run still ends on the verdict.
  if (code === 0) console.log(`${v.naam}: ${v.onderwerp} passes ${v.wat} of the starter`);
  return code;
}
