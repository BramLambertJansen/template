// check:docs-drift (AGENTS.md "the doc goes along in the same PR", framework §8): when src/ changes against the fork
// point with origin/main without docs/ or CHANGELOG.md changing along, a warning follows. Never a block (exit 0): not
// every change touches behaviour, API or conventions; the reviewer judges that. An unreadable base is also only a
// warning.
//
// Only in the template (`onderhoud` in .claude/gates.json, spec template-release AC-10): when a path outside docs/ and
// test/ that is no test file and not generated changes, without a changelog fragment in docs/template-changelog.d/, a
// second warning follows. That one never blocks either; a missing or invalid gates.json counts as an app.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { FRAGMENT_MAP, isTemplate } from './template-release.mjs';

const BASE = 'refs/remotes/origin/main';
const GEGENEREERD = new Set(['src/web/routeTree.gen.ts', 'src/api/db/schema.ts']);
const TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;

/**
 * The existing warning: src/ changes without docs.
 * @param {readonly string[]} paden
 */
function srcWaarschuwing(paden) {
  const code = paden.filter((pad) => pad.startsWith('src/') && !TEST.test(pad) && !GEGENEREERD.has(pad));
  const docs = paden.some((pad) => pad.startsWith('docs/') || pad === 'CHANGELOG.md');
  if (code.length === 0 || docs) return null;
  return `src/ wijzigt (${code.length} bestand${code.length === 1 ? '' : 'en'}) zonder wijziging in docs/ of CHANGELOG.md; raakt dit gedrag, API of conventies, werk dan de doc in deze PR bij`;
}

/**
 * In the template: a change outside docs/ and test/ without a changelog fragment.
 * @param {readonly string[]} paden
 */
function fragmentWaarschuwing(paden) {
  const merkbaar = paden.some(
    (pad) => !pad.startsWith('docs/') && !pad.startsWith('test/') && !TEST.test(pad) && !GEGENEREERD.has(pad),
  );
  if (!merkbaar || paden.some((pad) => pad.startsWith(`${FRAGMENT_MAP}/`))) return null;
  return `geen changelogfragment in ${FRAGMENT_MAP}/; voeg er een toe als een app of gebruiker deze wijziging merkt`;
}

/**
 * @param {readonly string[]} paden changed paths against the fork point
 * @param {{ template?: boolean }} [opties] `template`: the repo is the template itself; app behaviour by default
 * @returns {string | null} the warning (two joined with `; `, the one about src/ first), or null when there is nothing to report
 */
export function driftWaarschuwing(paden, { template = false } = {}) {
  const meldingen = [srcWaarschuwing(paden), template ? fragmentWaarschuwing(paden) : null].filter(
    (melding) => melding !== null,
  );
  return meldingen.length === 0 ? null : meldingen.join('; ');
}

/**
 * Advisory: a missing, unreadable or invalid `.claude/gates.json` counts as an app. Separate from reading the base, so a
 * broken gates.json never gives the message "origin/main is niet te lezen".
 * @param {string} root
 */
function templateOfApp(root) {
  try {
    return isTemplate(root);
  } catch {
    return false;
  }
}

/**
 * @param {string} [root]
 * @param {string} [base]
 * @returns {string | null}
 */
export function driftVanRepo(root = '.', base = BASE) {
  const template = templateOfApp(root);
  try {
    const git = (/** @type {string[]} */ args) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const afsplitsing = git(['merge-base', base, 'HEAD']).trim();
    return driftWaarschuwing(git(['diff', '--name-only', '-z', afsplitsing]).split('\0').filter(Boolean), { template });
  } catch {
    return `${base.replace(/^refs\/remotes\//, '')} is niet te lezen; docs-drift niet gecontroleerd (git fetch origin main of fetch-depth: 0)`;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const waarschuwing = driftVanRepo();
  if (waarschuwing === null) console.info('✓ check:docs-drift: docs sluiten aan op de wijziging in src/');
  else
    console.warn(
      process.env['GITHUB_ACTIONS'] === 'true' ? `::warning::${waarschuwing}` : `⚠ check:docs-drift: ${waarschuwing}`,
    );
}
