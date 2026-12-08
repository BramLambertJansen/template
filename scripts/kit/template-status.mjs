// template:status (spec template-release, ADR 0094 point 7): the state of an app or of the template against the
// template releases. Read-only and advisory: no fetch, no network, no write in the worktree or .git; it reads the
// worktree and local refs. Exit 0 when it can report something (also when behind), 1 when the template ref or .claude/gates.json
// cannot be read or `onderhoud` has an invalid shape.
//  - In an app: TEMPLATE_VERSION from the worktree, the releases from refs/remotes/template/main:docs/template-changelog.md and
//    the local tags refs/tags/template-v*. It does not read tags `v*` (those can be the app's own).
//  - In the template: TEMPLATE_VERSION, whether the tag exists locally and how many fragments wait for a release, and a
//    reference line to the toolchain check (spec toolchain-bewaking AC-11; that check fetches, this script does not).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { escape, readWords } from '../../rails/hooks/lib/bilingual.mjs';
import {
  CHANGELOG,
  FRAGMENT_MAP,
  fragmentNamen,
  isTemplate,
  releasesUit,
  isUpdateKop,
  vergelijkVersies,
  VERSIE_BESTAND,
  versieUit,
} from './template-release.mjs';

const TEMPLATE_REF = 'refs/remotes/template/main';
const TAG = 'template-v';
/** Reference line (spec toolchain-bewaking AC-11): the current state is in the issue of the workflow `toolchain`. */
const TOOLCHAIN = 'Toolchain: pnpm check:toolchain (wekelijks in de workflow toolchain)';
/**
 * The mark of a note that must land on main in its own PR before the merge (docs/template-changelog.d/README.md,
 * lesson #808); capitals and a wrapped line count. Dutch or English from the shared word table (spec
 * english-conversion-expand, deel J).
 */
const VOORAF = new RegExp(
  readWords('firstOwnPr')
    .map((woord) => woord.split(' ').map(escape).join('\\s+'))
    .join('|'),
  'i',
);
const VOORAF_KOP = 'Vóór de merge (eigen PR):';
const NA_KOP = 'Na de merge:';
const REF_ONLEESBAAR = `${TEMPLATE_REF} is niet te lezen; haal de template op met git fetch --no-tags template main`;

/** @typedef {import('./template-release.mjs').Release} Release */

/**
 * A read command of git; undefined when it fails (a ref or path that does not exist, or no git repo).
 * @param {string} root
 * @param {readonly string[]} args
 */
function gitOf(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return undefined;
  }
}

/**
 * The versions for which `template-v<versie>` exists locally.
 * @param {string} root
 * @returns {Set<string>}
 */
function lokaleTags(root) {
  const namen = gitOf(root, ['for-each-ref', '--format=%(refname:strip=2)', `refs/tags/${TAG}*`]) ?? '';
  return new Set(
    namen
      .split('\n')
      .filter(Boolean)
      .map((naam) => naam.slice(TAG.length)),
  );
}

/**
 * Whether HEAD holds template commits that are in no local release tag. An annotated tag counts as its commit.
 * @param {string} root
 * @param {ReadonlySet<string>} tags
 */
function commitsBuitenRelease(root, tags) {
  const bases = (gitOf(root, ['merge-base', '--all', 'HEAD', TEMPLATE_REF]) ?? '').split('\n').filter(Boolean);
  if (bases.length === 0) return false;
  const releases = [...tags].map((versie) => `refs/tags/${TAG}${versie}`);
  const aantal = gitOf(root, ['rev-list', '--count', ...bases, '--not', ...releases]);
  return aantal !== undefined && aantal !== '0';
}

/**
 * The warnings in an app: a release without a local tag, and template commits after its own release outside a release.
 * @param {string} root
 * @param {string} versie the TEMPLATE_VERSION of the app
 * @param {readonly Release[]} releases the releases from the version of the app on, ascending
 * @returns {string[]}
 */
function waarschuwingen(root, versie, releases) {
  const tags = lokaleTags(root);
  const zonderTag = releases
    .filter((release) => !tags.has(release.versie))
    .map(
      (release) =>
        `Let op: release ${release.versie} staat in de wijzigingenlijst van template/main, maar de tag ${TAG}${release.versie} ontbreekt lokaal; haal de tags op (stap 1 van "Een template-update binnenhalen") of wacht op de tag van de eigenaar.`,
    );
  // Without the tag of the app's own version, what is "after its release" cannot be computed.
  if (!tags.has(versie) || !commitsBuitenRelease(root, tags)) return zonderTag;
  return [
    ...zonderTag,
    `Let op: deze app bevat templatecommits na ${TAG}${versie} die in geen release zitten; hun notities staan nog niet in een release.`,
  ];
}

/**
 * The note blocks per release, ascending; a release without notes gets "geen notities".
 * @param {readonly Release[]} releases
 * @returns {string[]}
 */
function notitieBlokken(releases) {
  return releases.flatMap(({ versie, notities }) =>
    notities.length === 0
      ? [`Bij een update naar ${versie}: geen notities.`]
      : [`Bij een update naar ${versie}:`, ...notities.map((notitie) => `- ${notitie}`)],
  );
}

/**
 * @param {readonly Release[]} open the pending releases, ascending
 * @returns {string[]}
 */
function openstaand(open) {
  if (open.length === 0) return ['Bijgewerkt: geen openstaande releases.'];
  const kop = [`Openstaande releases: ${open.map((release) => release.versie).join(', ')}`, ''];
  const vooraf = open
    .map((release) => ({ ...release, notities: release.notities.filter((notitie) => VOORAF.test(notitie)) }))
    .filter((release) => release.notities.length > 0);
  if (vooraf.length === 0) return [...kop, ...notitieBlokken(open)];
  const na = open.map((release) => ({ ...release, notities: release.notities.filter((n) => !VOORAF.test(n)) }));
  return [...kop, VOORAF_KOP, ...notitieBlokken(vooraf), '', NA_KOP, ...notitieBlokken(na)];
}

/**
 * @param {string} root
 * @param {string} versie the TEMPLATE_VERSION of the app
 * @returns {string[]} the lines of the output
 */
function appStatus(root, versie) {
  const changelog = gitOf(root, ['show', `${TEMPLATE_REF}:${CHANGELOG}`]);
  if (changelog === undefined) throw new Error(REF_ONLEESBAAR);
  const releases = releasesUit(changelog);
  const oplopend = releases.toSorted((a, b) => vergelijkVersies(a.versie, b.versie));
  const nieuwste = oplopend.at(-1);
  const open = oplopend.filter((release) => vergelijkVersies(release.versie, versie) > 0);
  const vanafEigen = oplopend.filter((release) => vergelijkVersies(release.versie, versie) >= 0);
  const letOp = waarschuwingen(root, versie, vanafEigen);
  return [
    `Templateversie van deze app: ${versie}`,
    ...(nieuwste === undefined
      ? []
      : [`Nieuwste release: ${nieuwste.versie} (${TAG}${nieuwste.versie}, ${nieuwste.datum})`]),
    ...openstaand(open),
    ...(letOp.length === 0 ? [] : ['', ...letOp]),
  ];
}

/**
 * @param {string} root
 * @param {string} versie the TEMPLATE_VERSION of the template
 * @returns {string[]} the lines of the output
 */
function templateStatus(root, versie) {
  const tag = `${TAG}${versie}`;
  const aanwezig = gitOf(root, ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`]) !== undefined;
  const fragmenten = fragmentNamen(root).map((naam) => readFileSync(path.join(root, FRAGMENT_MAP, naam), 'utf8'));
  const metNotitie = fragmenten.filter((tekst) => tekst.split('\n').some(isUpdateKop)).length;
  return [
    `Templateversie: ${versie}`,
    aanwezig
      ? `Tag: ${tag} (lokaal aanwezig)`
      : `Tag: ${tag} ontbreekt lokaal; de eigenaar tagt de squash-commit van de release-PR op main.`,
    `Wachtend op een release: ${String(fragmenten.length)} fragmenten, waarvan ${String(metNotitie)} met "Bij een update".`,
    TOOLCHAIN,
  ];
}

/**
 * @param {string} [root]
 * @returns {string[]} the lines of the output; throws on an unreadable template ref or gates.json
 */
export function templateStand(root = '.') {
  const template = isTemplate(root);
  const versie = versieUit(readFileSync(path.join(root, VERSIE_BESTAND), 'utf8'));
  return template ? templateStatus(root, versie) : appStatus(root, versie);
}

if (import.meta.main) {
  try {
    console.info(templateStand().join('\n'));
  } catch (error) {
    console.error(`✗ template:status: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
