// Lessons #1741 and #1747: a sandbox cannot write the skill, agent and hook files, so a branch switch left them old or
// left a removed one behind, and that showed only as red tests after minutes. `stoptOpOudeBestanden` looks before the
// gates, names each file and reads only; it writes and deletes nothing. settings.json only warns: a cloud sandbox can
// hold an old one that the agent cannot replace.
// Known limit: in a shallow clone the older commit can be missing, then an old file looks new.
import { spawnSync } from 'node:child_process';
import { BESCHERMDE_BESTANDEN, BESCHERMDE_MAPPEN } from './bijhalen.mjs';

const KOP = '✗ gate:push: push refused: skill, agent or hook files differ from the commit. Nothing was pushed.';
const SLOT =
  'See "Branch switches in a sandbox" in docs/operations/agent-doorloop.md; without the owner: stop and report.';

/** The output of git, or null when it fails. @param {string} root @param {string[]} args */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/**
 * Each path under .claude that differs from HEAD, with whether it is untracked; null when git cannot read it.
 * @param {string} root
 * @returns {Map<string, boolean> | null}
 */
function afwijkend(root) {
  const args = ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--', ':(top).claude'];
  const uit = git(root, args);
  if (uit === null) return null;
  /** @type {Map<string, boolean>} */
  const paden = new Map();
  for (const veld of uit.split('\0').filter(Boolean)) {
    const pad = veld.slice(3);
    // A path can be in the list twice (removed from the index, still on disk): then it is not untracked.
    paden.set(pad, veld.startsWith('??') && paden.get(pad) !== false);
  }
  return paden;
}

/**
 * The refusal line for a path, '' for a new untracked file, or null when the history cannot be read.
 * @param {string} root @param {string} pad @param {boolean} nietGevolgd
 */
function regel(root, pad, nietGevolgd) {
  if (!nietGevolgd) return `  ${pad}: restore it (owner approval), or commit your change`;
  const eerder = git(root, ['--literal-pathspecs', 'log', '-1', '--full-history', '--format=%H', 'HEAD', '--', pad]);
  if (eerder === null) return null;
  return eerder === ''
    ? ''
    : `  ${pad}: gone from the commit, delete it (in a sandbox: the owner), or commit it if it is new`;
}

/** Reports that git could not read `wat`; the push stops. @param {string} wat @returns {true} */
function onleesbaar(wat) {
  console.error(`✗ gate:push: push refused: ${wat}. Nothing was pushed.`);
  return true;
}

/**
 * Reports the skill, agent, hook and settings files that differ from HEAD. True when the push must stop.
 * @param {string} root
 * @returns {boolean}
 */
export function stoptOpOudeBestanden(root) {
  const paden = afwijkend(root);
  if (paden === null) return onleesbaar('git status cannot be read');
  const regels = [];
  for (const [pad, nietGevolgd] of paden) {
    const beschermd = BESCHERMDE_MAPPEN.some((map) => pad.startsWith(map));
    if (!beschermd && !BESCHERMDE_BESTANDEN.includes(pad)) continue;
    const tekst = regel(root, pad, nietGevolgd);
    if (tekst === null) return onleesbaar(`git history cannot be read for ${pad}`);
    if (tekst === '') continue;
    if (beschermd) regels.push(tekst);
    else console.warn(`⚠ gate:push: ${pad} differs from the commit; the checks go on.`);
  }
  if (regels.length > 0) console.error([KOP, ...regels, SLOT].join('\n'));
  return regels.length > 0;
}
