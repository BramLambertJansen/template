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
// an app from the starter has no such line). Unreadable history or template counts as an error.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { dutchGates, templateFromGates } from '../../rails/hooks/lib/padtabel.mjs';

/** @typedef {{ path: string, name: string }} Zone `naam` is in the message about an older version. */
/** @type {readonly Zone[]} */
const ZONES = [
  { path: 'src/core', name: 'core' },
  { path: 'docs/template', name: 'template documentation' },
];
const ZONE_PATHS = ZONES.map((zone) => `${zone.path}/`).join(' and ');
const TEMPLATE_REF = 'refs/guard/template';

/**
 * The fetch URL of the template from `template.repository` (spec template-repo AC-7); without a valid key it throws.
 * @param {string} gatesJson
 */
export function templateUrl(gatesJson) {
  const template = templateFromGates(gatesJson);
  if (template === undefined) throw new Error('.claude/gates.json: template is missing');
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
    return git(root, ['rev-parse', `${commit}:${zone.path}`]);
  } catch {
    return '';
  }
}

/**
 * @param {string} root
 * @param {string} ancestor
 * @param {string} commit
 */
function isAncestor(root, ancestor, commit) {
  try {
    git(root, ['merge-base', '--is-ancestor', ancestor, commit]);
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
function coreSource(root, base, zone) {
  const source = git(root, ['rev-list', '--topo-order', '-1', base, '--', zone.path]) || base;
  if (coreTree(root, source, zone) !== coreTree(root, base, zone))
    throw new Error(`No unambiguous version of ${zone.path}/ in template history`);
  return source;
}

/** A chosen zone version must include all already imported template versions; no new version register. @param {string} root @param {{ parents: string[], template: string, tree: string, zone: Zone }} merge */
function olderCore(root, merge) {
  // Side branches that do not touch the zone carry no new version. Compare the last real change of the zone, not their tip.
  const shared = merge.parents.flatMap((parent) => templateBases(root, parent, merge.template));
  const bases = [...new Set(shared.map((base) => coreSource(root, base, merge.zone)))];
  const sources = bases.filter((base) => coreTree(root, base, merge.zone) === merge.tree);
  return bases.length > 0 && !sources.some((source) => bases.every((base) => isAncestor(root, base, source)));
}

/**
 * When the maintenance mode for this repository is in the (trusted) gates.json, under `onderhoud` or `maintenance`, this
 * is the template itself. Both names throws (D8).
 * @param {string} gatesJson
 * @param {string} repository
 */
export function isTemplateRepo(gatesJson, repository) {
  /** @type {unknown} */
  const raw = dutchGates(JSON.parse(gatesJson));
  const onderhoud = typeof raw === 'object' && raw !== null && 'onderhoud' in raw ? raw.onderhoud : undefined;
  const repo =
    typeof onderhoud === 'object' && onderhoud !== null && 'repository' in onderhoud ? onderhoud.repository : undefined;
  return typeof repo === 'string' && repo.toLowerCase() === repository.toLowerCase();
}

/**
 * Verdict on one zone in one commit with at least one parent: undefined when allowed, otherwise the reason (with the
 * zone in it).
 * @param {string} root
 * @param {{ base: string, template: string }} refs
 * @param {{ commit: string, parents: string[], zone: Zone }} testCase
 * @returns {string | undefined}
 */
function zoneError(root, refs, { commit, parents, zone }) {
  const own = coreTree(root, commit, zone);
  const [first = '', second] = parents;
  const short = commit.slice(0, 12);
  const map = `${zone.path}/`;
  const differs = parents.some((parent) => coreTree(root, parent, zone) !== own);
  if (parents.length > 2 && differs) return `${short} changes ${map} outside a template merge (octopus)`;
  if (own !== coreTree(root, first, zone)) {
    if (second === undefined || parents.length > 2) return `${short} changes ${map} outside a template merge`;
    const trusted = isAncestor(root, second, refs.template) || isAncestor(root, second, refs.base);
    if (!trusted)
      return `${short}: merge of ${second.slice(0, 12)}, which is not in template/main or main, changes ${map}`;
    if (own !== coreTree(root, second, zone))
      return `${short}: the merge changes ${map} itself (differs from ${second.slice(0, 12)})`;
  }
  const merge = { parents: parents, template: refs.template, tree: own, zone };
  if (second !== undefined && differs && olderCore(root, merge))
    return `${short}: the merge picks an older ${zone.name} (${map}) than an already imported template version`;
  return undefined;
}

/**
 * Verdict on one commit: at most one reason per zone; empty when allowed.
 * @param {string} root
 * @param {{ base: string, template: string }} refs
 * @param {string} commit
 * @returns {string[]}
 */
function commitError(root, refs, commit) {
  const parents = git(root, ['rev-list', '--parents', '-n', '1', commit]).split(' ').slice(1);
  // A root commit (orphan) in the PR has no parent to compare with; it never belongs in an app PR.
  if (parents.length === 0)
    return [`${commit.slice(0, 12)} is a commit without a parent (orphan); it can replace ${ZONE_PATHS} unseen`];
  return ZONES.map((zone) => zoneError(root, refs, { commit, parents, zone })).filter((error) => error !== undefined);
}

/**
 * @param {string} root
 * @param {{ base: string, head: string, template: string }} refs base and head of the PR, template = template/main
 * @returns {string[]}
 */
export function coreErrors(root, refs) {
  try {
    for (const ref of [refs.base, refs.head, refs.template]) git(root, ['rev-parse', '--verify', `${ref}^{commit}`]);
  } catch {
    return [`base, head or template/main (${refs.template}) cannot be read; fetch the full history`];
  }
  // Only what the app adds: not what is already on main (also with several merge-bases) and not the commits of the
  // template itself, which come along with a template merge.
  const commits = git(root, ['rev-list', '--reverse', refs.head, `^${refs.base}`, `^${refs.template}`])
    .split('\n')
    .filter(Boolean);
  return commits.flatMap((commit) => commitError(root, refs, commit));
}

/** @param {string} name */
function env(name) {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is missing`);
  return value;
}

/** @param {string} text */
function report(text) {
  console.log(text);
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary !== undefined) appendFileSync(summary, `${text}\n`);
}

/** The template URL, or `null` after a red message (spec template-repo AC-7). @param {string} gates */
function urlOrError(gates) {
  try {
    return templateUrl(gates);
  } catch {
    report('✗ check-core: template.repository is missing or invalid in .claude/gates.json');
    console.log('::error title=check-core::template.repository is missing or invalid');
    return null;
  }
}

/** @param {string} url */
function fetchTemplate(url) {
  try {
    git('.', ['fetch', '--no-tags', '--quiet', url, `+refs/heads/main:${TEMPLATE_REF}`]);
    return true;
  } catch {
    // Fails closed: without template/main no merge can be judged. The template must be fetchable without credentials.
    report(`✗ check-core: ${url} cannot be fetched (private or unreachable); without template/main the check fails`);
    console.log(`::error title=check-core::${url} cannot be fetched`);
    return false;
  }
}

function main() {
  const gates = readFileSync(path.join(import.meta.dirname, '../../.claude/gates.json'), 'utf8');
  if (isTemplateRepo(gates, env('REPO'))) {
    report('check-core: off in the template itself (onderhoud.repository, ADR 0040)');
    return;
  }
  const url = urlOrError(gates);
  if (url === null || !fetchTemplate(url)) {
    process.exitCode = 1;
    return;
  }
  // The workflow fetches the PR and main as refs/guard/{head,base} and checks them (guard.yml).
  const errors = coreErrors('.', { base: 'refs/guard/base', head: 'refs/guard/head', template: TEMPLATE_REF });
  if (errors.length === 0) {
    report(`✓ check-core: ${ZONE_PATHS} changed only through template merges`);
    return;
  }
  report(
    `✗ check-core: an app does not change ${ZONE_PATHS} (ADR 0040, ADR 0089)\n${errors.map((error) => `  - ${error}`).join('\n')}`,
  );
  console.log(`::error title=check-core::${errors.join('; ')}`);
  process.exitCode = 1;
}

if (import.meta.main) main();
