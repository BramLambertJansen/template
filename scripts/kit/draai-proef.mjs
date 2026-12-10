// The trial in a temporary copy (docs/template/specs/een-proefkopie.md, ADR 0073): in the template first `app:init`,
// then (with `genereer`) the generator, and after that the fast suite once. So a test that passes only in the template
// (lesson #334) or generated code that fails gate:fast turns the template CI red instead of the first app.
// `check:new-resource` calls `draaiProef` with the real generator; this module itself has no CLI any more (build PR 2 of
// ADR 0073 removed `check:app-init`). No pnpm, no network, no Docker.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { nederlandseGates } from '../../rails/hooks/lib/padtabel.mjs';
import { bijSignaal, git, kopie, ruimOp, script, start } from './proef-kopie.mjs';

/**
 * @typedef {object} Opties
 * @property {boolean} [bewaar] do not clean up the copy
 * @property {(root: string) => Promise<void>} genereer the generator step
 * @property {string} [naam] the name of the check in the messages
 * @property {string} [onderwerp] what passes gate:fast, in the closing line
 * @property {string} [deel] the part of the suite (ADR 0076), for the closing line
 * @property {Readonly<Record<string, readonly string[]>>} [args] extra arguments per script, such as `--shard=1/2`
 */

/**
 * @typedef {{ naam: string, onderwerp: string, wat: string, stappen: string, genereer: Opties['genereer'],
 *   args: Readonly<Record<string, readonly string[]>> }} Vorm
 */

/** The only prefix of the copy (spec een-proefkopie AC-8). */
const PREFIX = 'new-resource-';

/** An app has no `onderhoud` (or `maintenance`) in .claude/gates.json (ADR 0045). */
function isTemplate(/** @type {string} */ bron) {
  const gates = nederlandseGates(JSON.parse(readFileSync(path.join(bron, '.claude/gates.json'), 'utf8')));
  return typeof gates === 'object' && gates !== null && 'onderhoud' in gates;
}

/**
 * Name and messages; the message for a red gate names the steps that ran in the copy.
 * @param {Opties} opties
 * @param {boolean} template
 * @returns {Vorm}
 */
function vorm(opties, template) {
  return {
    naam: opties.naam ?? 'check:new-resource',
    onderwerp: opties.onderwerp ?? 'time-entries',
    wat: opties.deel === undefined ? 'gate:fast' : `part ${opties.deel} of gate:fast`,
    stappen: template ? 'app:init and new:resource (see lesson #334)' : 'new:resource',
    genereer: opties.genereer,
    args: opties.args ?? {},
  };
}

/**
 * app:init as a CLI (so main() takes part too, with --owner for the widest init), then the state of an app after the init PR.
 * @param {string} doel
 * @param {string} naam
 * @returns {Promise<boolean>}
 */
async function initialiseer(doel, naam) {
  git(doel, ['update-ref', 'refs/remotes/template/main', 'HEAD']);
  const args = ['scripts/kit/app-init.mjs', 'proef-app', 'Proef-app', '--owner', 'proef-eigenaar'];
  if ((await start(doel, 'node', args)) !== 0) {
    console.error(`✗ ${naam}: app:init failed in the copy`);
    return false;
  }
  git(doel, ['add', '-A']);
  git(doel, ['commit', '-q', '-m', 'chore: rename to proef-app']);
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
 * @param {{ v: Vorm, template: boolean }} context
 * @returns {Promise<number>}
 */
async function proefIn(doel, scripts, { v, template }) {
  if (template && !(await initialiseer(doel, v.naam))) return 1;
  if (!(await genereerIn(doel, v))) return 1;
  for (const naam of scripts) {
    try {
      await script(doel, naam, v.args[naam] ?? []);
    } catch (error) {
      if (error instanceof Error) console.error(error.message);
      console.error(`✗ ${v.naam}: ${naam} fails after ${v.stappen}`);
      return 1;
    }
  }
  console.log(`${v.naam}: ${v.onderwerp} passes ${v.wat}${template ? ' after app:init' : ''}`);
  return 0;
}

/**
 * Stops before copying: no gates.json or no node_modules.
 * @param {string} bron
 * @param {Opties} opties
 * @returns {{ code: number } | { template: boolean }}
 */
function voorcontrole(bron, opties) {
  const naam = opties.naam ?? 'check:new-resource';
  if (!existsSync(path.join(bron, '.claude/gates.json'))) {
    console.error(`✗ ${naam}: .claude/gates.json is missing`);
    return { code: 1 };
  }
  const template = isTemplate(bron);
  if (!existsSync(path.join(bron, 'node_modules'))) {
    console.error(`✗ ${naam}: node_modules is missing; run pnpm install first`);
    return { code: 1 };
  }
  return { template };
}

/**
 * @param {string} bron
 * @param {readonly string[]} scripts the scripts from package.json that run after init and generator
 * @param {Opties} opties
 * @returns {Promise<number>} exit code
 */
export async function draaiProef(bron, scripts, opties) {
  const controle = voorcontrole(bron, opties);
  if ('code' in controle) return controle.code;
  const v = vorm(opties, controle.template);
  const bewaar = opties.bewaar === true;
  const signaal = bijSignaal(PREFIX, bewaar);
  /** @type {string | undefined} */
  let doel;
  try {
    doel = kopie(bron, PREFIX);
    signaal.zet(doel);
    return await proefIn(doel, scripts, { v, template: controle.template });
  } finally {
    signaal.ontkoppel();
    if (doel !== undefined && bewaar) console.log(`${v.naam}: kopie bewaard in ${doel}`);
    else if (doel !== undefined) ruimOp(doel, PREFIX);
  }
}
