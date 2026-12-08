// check-core (ADR 0040 "Afdwingen", ADR 0089, .claude/rules/core.md): a PR in an app does not change the zones
// `src/core/` and `docs/template/`; updates come only through the merge of a `template-v<x.y.z>` tag (ADR 0094). Runs in
// guard.yml with the scripts of main.
// Per commit in the PR (head without what is already on main or template/main) and per zone (ZONES), each judged
// separately: a plain commit leaves the zone equal to its parent; a merge that changes the zone counts only when its
// second parent P2 is an ancestor of `template/main` (fetched from `templateUrl`: `template.repository` in the
// `.claude/gates.json` of main, spec template-repo) or is already on main (a `git merge origin/main`
// in the branch), and the zone in the merge equals the one in P2 (no own change in the merge itself).
// A commit without a parent (orphan) always fails. Every message names the zone.
// In the template itself the check is off: there `onderhoud.repository` is in the trusted `.claude/gates.json` (ADR 0045;
// `pnpm app:init` removes that line in an app). Unreadable history or template counts as an error.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { nederlandseGates, templateUitGates } from '../../rails/hooks/lib/padtabel.mjs';

/** @typedef {{ pad: string, naam: string }} Zone `naam` is in the message about an older version. */
/** @type {readonly Zone[]} */
const ZONES = [
  { pad: 'src/core', naam: 'core' },
  { pad: 'docs/template', naam: 'templatedocumentatie' },
];
const ZONE_PADEN = ZONES.map((zone) => `${zone.pad}/`).join(' en ');
const TEMPLATE_REF = 'refs/guard/template';

/**
 * The fetch URL of the template from `template.repository` (spec template-repo AC-7); without a valid key it throws.
 * @param {string} gatesJson
 */
export function templateUrl(gatesJson) {
  const template = templateUitGates(gatesJson);
  if (template === undefined) throw new Error('.claude/gates.json: template ontbreekt');
  return `https://github.com/${template.repository}.git`;
}

/**
 * @param {string} root
 * @param {readonly string[]} args
 */
function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/**
 * The tree hash of a zone in a commit ('' when the directory is missing).
 * @param {string} root
 * @param {string} commit
 * @param {Zone} zone
 */
function coreTree(root, commit, zone) {
  try {
    return git(root, ['rev-parse', `${commit}:${zone.pad}`]);
  } catch {
    return '';
  }
}

/**
 * @param {string} root
 * @param {string} voorouder
 * @param {string} commit
 */
function isVoorouder(root, voorouder, commit) {
  try {
    git(root, ['merge-base', '--is-ancestor', voorouder, commit]);
    return true;
  } catch {
    return false;
  }
}

/** The already imported template history per parent, also with several merge-bases. @param {string} root @param {string} parent @param {string} template */
function templateBases(root, parent, template) {
  try {
    return git(root, ['merge-base', '--all', parent, template]).split('\n').filter(Boolean);
  } catch (error) {
    // No shared history can occur at the one-time app connection. Other read errors fail closed.
    if (typeof error === 'object' && error !== null && 'status' in error && error.status === 1) return [];
    throw error;
  }
}

/** @param {string} root @param {string} base @param {Zone} zone */
function coreBron(root, base, zone) {
  const bron = git(root, ['rev-list', '--topo-order', '-1', base, '--', zone.pad]) || base;
  if (coreTree(root, bron, zone) !== coreTree(root, base, zone))
    throw new Error(`Geen eenduidige versie van ${zone.pad}/ in templategeschiedenis`);
  return bron;
}

/** A chosen zone version must include all already imported template versions; no new version register. @param {string} root @param {{ parents: string[], template: string, tree: string, zone: Zone }} merge */
function oudereCore(root, merge) {
  // Side branches that do not touch the zone carry no new version. Compare the last real change of the zone, not their tip.
  const gedeeld = merge.parents.flatMap((parent) => templateBases(root, parent, merge.template));
  const bases = [...new Set(gedeeld.map((base) => coreBron(root, base, merge.zone)))];
  const bronnen = bases.filter((base) => coreTree(root, base, merge.zone) === merge.tree);
  return bases.length > 0 && !bronnen.some((bron) => bases.every((base) => isVoorouder(root, base, bron)));
}

/**
 * When the maintenance mode for this repository is in the (trusted) gates.json, under `onderhoud` or `maintenance`, this
 * is the template itself. Both names throws (D8).
 * @param {string} gatesJson
 * @param {string} repository
 */
export function isTemplateRepo(gatesJson, repository) {
  /** @type {unknown} */
  const ruw = nederlandseGates(JSON.parse(gatesJson));
  const onderhoud = typeof ruw === 'object' && ruw !== null && 'onderhoud' in ruw ? ruw.onderhoud : undefined;
  const repo =
    typeof onderhoud === 'object' && onderhoud !== null && 'repository' in onderhoud ? onderhoud.repository : undefined;
  return typeof repo === 'string' && repo.toLowerCase() === repository.toLowerCase();
}

/**
 * Verdict on one zone in one commit with at least one parent: undefined when allowed, otherwise the reason (with the
 * zone in it).
 * @param {string} root
 * @param {{ base: string, template: string }} refs
 * @param {{ commit: string, ouders: string[], zone: Zone }} geval
 * @returns {string | undefined}
 */
function zoneFout(root, refs, { commit, ouders, zone }) {
  const eigen = coreTree(root, commit, zone);
  const [eerste = '', tweede] = ouders;
  const kort = commit.slice(0, 12);
  const map = `${zone.pad}/`;
  const verschilt = ouders.some((parent) => coreTree(root, parent, zone) !== eigen);
  if (ouders.length > 2 && verschilt) return `${kort} wijzigt ${map} buiten een template-merge (octopus)`;
  if (eigen !== coreTree(root, eerste, zone)) {
    if (tweede === undefined || ouders.length > 2) return `${kort} wijzigt ${map} buiten een template-merge`;
    const vertrouwd = isVoorouder(root, tweede, refs.template) || isVoorouder(root, tweede, refs.base);
    if (!vertrouwd)
      return `${kort}: merge van ${tweede.slice(0, 12)}, dat niet in template/main of main staat, wijzigt ${map}`;
    if (eigen !== coreTree(root, tweede, zone))
      return `${kort}: de merge wijzigt ${map} zelf (verschilt van ${tweede.slice(0, 12)})`;
  }
  const merge = { parents: ouders, template: refs.template, tree: eigen, zone };
  if (tweede !== undefined && verschilt && oudereCore(root, merge))
    return `${kort}: de merge kiest een oudere ${zone.naam} (${map}) dan een reeds geïmporteerde templateversie`;
  return undefined;
}

/**
 * Verdict on one commit: at most one reason per zone; empty when allowed.
 * @param {string} root
 * @param {{ base: string, template: string }} refs
 * @param {string} commit
 * @returns {string[]}
 */
function commitFout(root, refs, commit) {
  const ouders = git(root, ['rev-list', '--parents', '-n', '1', commit]).split(' ').slice(1);
  // A root commit (orphan) in the PR has no parent to compare with; it never belongs in an app PR.
  if (ouders.length === 0)
    return [`${commit.slice(0, 12)} is een commit zonder ouder (orphan); die kan ${ZONE_PADEN} ongezien vervangen`];
  return ZONES.map((zone) => zoneFout(root, refs, { commit, ouders, zone })).filter((fout) => fout !== undefined);
}

/**
 * @param {string} root
 * @param {{ base: string, head: string, template: string }} refs base and head of the PR, template = template/main
 * @returns {string[]}
 */
export function coreFouten(root, refs) {
  try {
    for (const ref of [refs.base, refs.head, refs.template]) git(root, ['rev-parse', '--verify', `${ref}^{commit}`]);
  } catch {
    return [`base, head of template/main (${refs.template}) is niet te lezen; haal de geschiedenis volledig op`];
  }
  // Only what the app adds: not what is already on main (also with several merge-bases) and not the commits of the
  // template itself, which come along with a template merge.
  const commits = git(root, ['rev-list', '--reverse', refs.head, `^${refs.base}`, `^${refs.template}`])
    .split('\n')
    .filter(Boolean);
  return commits.flatMap((commit) => commitFout(root, refs, commit));
}

/** @param {string} naam */
function env(naam) {
  const waarde = process.env[naam];
  if (waarde === undefined || waarde === '') throw new Error(`${naam} ontbreekt`);
  return waarde;
}

/** @param {string} tekst */
function meld(tekst) {
  console.log(tekst);
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary !== undefined) appendFileSync(summary, `${tekst}\n`);
}

/** The template URL, or `null` after a red message (spec template-repo AC-7). @param {string} gates */
function urlOfFout(gates) {
  try {
    return templateUrl(gates);
  } catch {
    meld('✗ check-core: template.repository ontbreekt of is ongeldig in .claude/gates.json');
    console.log('::error title=check-core::template.repository ontbreekt of is ongeldig');
    return null;
  }
}

/** @param {string} url */
function haalTemplate(url) {
  try {
    git('.', ['fetch', '--no-tags', '--quiet', url, `+refs/heads/main:${TEMPLATE_REF}`]);
    return true;
  } catch {
    // Fails closed: without template/main no merge can be judged. The template must be fetchable without credentials.
    meld(`✗ check-core: ${url} is niet op te halen (privé of onbereikbaar); zonder template/main faalt de check`);
    console.log(`::error title=check-core::${url} is niet op te halen`);
    return false;
  }
}

function main() {
  const gates = readFileSync(path.join(import.meta.dirname, '../../.claude/gates.json'), 'utf8');
  if (isTemplateRepo(gates, env('REPO'))) {
    meld('check-core: uit in de template zelf (onderhoud.repository, ADR 0040)');
    return;
  }
  const url = urlOfFout(gates);
  if (url === null || !haalTemplate(url)) {
    process.exitCode = 1;
    return;
  }
  // The workflow fetches the PR and main as refs/guard/{head,base} and checks them (guard.yml).
  const fouten = coreFouten('.', { base: 'refs/guard/base', head: 'refs/guard/head', template: TEMPLATE_REF });
  if (fouten.length === 0) {
    meld(`✓ check-core: ${ZONE_PADEN} alleen gewijzigd via template-merges`);
    return;
  }
  meld(
    `✗ check-core: een app wijzigt ${ZONE_PADEN} niet (ADR 0040, ADR 0089)\n${fouten.map((fout) => `  - ${fout}`).join('\n')}`,
  );
  console.log(`::error title=check-core::${fouten.join('; ')}`);
  process.exitCode = 1;
}

if (import.meta.main) main();
