// `pnpm pr:merge <nr>` (ADR 0069 point 3, ADR 0093 point 3): the only route by which the main session merges a PR itself. Everything
// is read via GitHub's REST API, not from the local `origin/main`; every missing condition gives its own
// line and exit 1 without a write. Only when everything holds: squash merge with the head SHA as condition. The conditions: the
// mode `merge` from `.claude/gates.json` on main, the PR itself, the path check, the required checks on the head, a green main,
// the `Route:` line of the description (spec minimum-route/AC-2: ultra, or no single valid line, is the owner's) against
// `## Route` of the review package of the head (AC-13: no lower line, no ultra minimum),
// the verdict on the head that the reviewer's stop hook recorded (spec reviewer-verdict; it stops mistakes, not a forged record)
// and, read last, the review threads (spec github-route, ADR 0120 point 3: each opened by a bot and answered or outdated).
// Path check (spec agent-samenvoegen): the files of the PR against the path table on the tip of main, combined with
// `.claude/gates.app.json` when it exists; when one touches a protected path, or the list or the path table cannot be read, the
// owner merges; that also holds for a PR that touches the status line of a spec (AC-12). GitHub no longer makes that distinction (no code-owner review in the ruleset): this
// script is a safety net there, no boundary, and does not check the ruleset. Exception (spec land-own-skills, ADR 0129,
// own-skills.mjs): a PR that changes only the text of skills on `ownSkills` plus one new changelog fragment lands; those
// files drop out of the protected-path and the settings reason. Besides the `Route:` line it reads
// the description only for that `Trials:` line and for the `## Signals` section (spec signal-answers, AC-9 and AC-10: every non-zero line of the review package answered, a
// circumvention only with the owner's approving review on the head). "refused then retried: not measured" (or "none" without
// measurement data) counts only on a PR that changes only documents and only when the temporary exception lifted nothing
// (AC-15 to AC-17, ADR 0123); only then the files of the PR are read for it, and the landing prints what was not measured. That the owner merges on
// `geen test:`, `meting:`, `baseline:` or `geen baseline:` in the Leerpunt section is a convention (ADR 0078 points 1 and 2,
// revised in #696 and for `baseline:` of a skill on `ownSkills` in ADR 0129).
// TEMPORARY EXCEPTION (owner decision 2026-12-17, before 2027-01-01 00:00 UTC, see TIJDELIJK_TOT): the owner-path and
// spec-status refusals are lifted when `main()` passes `nu`; every other condition stays (docs/operations/agent-doorloop.md).
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { gitText, readAuthority } from '../../rails/hooks/lib/authority-context.mjs';
import { packageHash, readVerdicts, verdictsDir } from '../../rails/hooks/lib/review-verdict.mjs';
import { nederlandseGates, samengevoegd } from '../../rails/hooks/lib/padtabel.mjs';
import {
  answerCheck,
  headPackages,
  notMeasuredLabels,
  PACKAGE_DIR,
  readHeadPackage,
  signalsSection,
} from '../../rails/hooks/lib/signal-answers.mjs';
import { eersteGoedkeurder } from './codeowners.mjs';
import { isDocument } from './docs-lane.mjs';
import { KERN_BESTANDEN, vloerBestanden, VLOER_EIGEN } from './floor.mjs';
import { beschermdPad, specStatusGeraakt } from './merge-door.mjs';
import { alle, bestandOp, ownSkillsOutcome } from './own-skills.mjs';
import { branchVan, pakketNamen } from './reviewpakket.mjs';
import { isLower, packagedRoute, routeLine } from './route.mjs';
import { parseCheckRun, ZONDER_BIN } from './github-evidence.mjs';
import { checkProgress } from './pr-verify.mjs';
import { veld } from './veld.mjs';

const SHA = /^[0-9a-f]{40}$/;

/** @typedef {(endpoint: string) => unknown} Api */

/** @param {unknown} waarde @param {...string} sleutels */
function pad(waarde, ...sleutels) {
  return sleutels.reduce((huidig, sleutel) => veld(huidig, sleutel), waarde);
}

/** @param {unknown} waarde */
const tekst = (waarde) => (typeof waarde === 'string' ? waarde : '');

/**
 * `merge` from .claude/gates.json, also in English (`non-critical`, deel F); missing, unknown or a file with both
 * names of one key counts as `eigenaar` (ADR 0069 point 3). @param {unknown} ruw
 */
export function leesModus(ruw) {
  try {
    return veld(nederlandseGates(ruw), 'merge') === 'niet-kritiek' ? 'niet-kritiek' : 'eigenaar';
  } catch {
    return 'eigenaar';
  }
}

/** @param {unknown} decisions @returns {string[]} */
function requiredChecks(decisions) {
  const lijst = veld(decisions, 'requiredChecks');
  return Array.isArray(lijst) && lijst.every((naam) => typeof naam === 'string') ? lijst : [];
}

/**
 * The PR itself: open, no draft, base main, no fork, head equal to the local HEAD.
 * @param {unknown} raw @param {{ repo: string, head: string }} doel
 */
export function prRedenen(raw, { repo, head }) {
  const redenen = [];
  if (tekst(veld(raw, 'state')) !== 'open') redenen.push('the PR is not open');
  if (veld(raw, 'draft') !== false) redenen.push('the PR is a draft');
  if (tekst(pad(raw, 'base', 'ref')) !== 'main') redenen.push('the base is not main');
  if (tekst(pad(raw, 'head', 'repo', 'full_name')) !== repo) redenen.push('the head is not in this repository (fork)');
  const prHead = tekst(pad(raw, 'head', 'sha'));
  if (prHead !== head)
    redenen.push(`the head of the PR (${prHead.slice(0, 7)}) is not the local HEAD (${head.slice(0, 7)})`);
  return redenen;
}

/** All required checks on the head: the same check as `pr:verify`. @param {unknown[]} ruw @param {{ names: string[], sha: string }} vereist */
export function checkRedenen(ruw, vereist) {
  if (vereist.names.length === 0) return ['requiredChecks on main is empty or unreadable'];
  const voortgang = checkProgress(ruw.map(parseCheckRun), vereist);
  return voortgang.state === 'success' ? [] : [`required checks not green: ${voortgang.lines.join(', ')}`];
}

/**
 * `main` is green: every required check that ran on the tip of main passed, and at least one ran. The
 * guard checks run only on PRs, so missing names do not count.
 * @param {unknown[]} ruw @param {{ names: string[], sha: string }} vereist
 */
export function mainRedenen(ruw, vereist) {
  const checks = ruw
    .map(parseCheckRun)
    .filter((check) => vereist.names.includes(check.name) && check.headSha === vereist.sha);
  const laatste = vereist.names
    .map((naam) => checks.filter((check) => check.name === naam).toSorted((a, b) => b.id - a.id)[0])
    .filter((check) => check !== undefined);
  if (laatste.length === 0) return ['no required check on the tip of main'];
  const fout = laatste.filter((check) => check.status !== 'completed' || check.conclusion !== 'success');
  if (fout.length === 0) return [];
  const lijst = fout.map((c) => `${c.name} ${c.conclusion ?? c.status}`).join(', ');
  // Only running checks, and no required check ever ended red on this SHA: no red main (skill deliver, ADR 0069
  // point 5), but wait and try again. A restart after red stays red, also when the restarted check is already green and
  // another is still running: main was already red. `checks` is already limited to the required names on this SHA.
  const eerderRood = checks.some((check) => check.status === 'completed' && check.conclusion !== 'success');
  return !eerderRood && fout.every((check) => check.status !== 'completed')
    ? [`main is not green: CI on main is still running (${lijst}); no red main: wait until it is done and try again`]
    : [`main is not green: ${lijst}`];
}

const NIET_TE_LEZEN = 'the files of the PR or the path table on main cannot be read: the owner lands it';
const MAX_GENOEMD = 5;

// `beschermdPad` (the owner path, framework R-REPO-03) is in merge-door.mjs, shared with `feiten.mjs pad` (AC-13).
export { beschermdPad };

/** At most five paths, with `, en <n> meer`. @param {string[]} paden */
function genoemd(paden) {
  const meer = paden.length - MAX_GENOEMD;
  return paden.slice(0, MAX_GENOEMD).join(', ') + (meer > 0 ? `, and ${String(meer)} more` : '');
}

/**
 * `.claude/gates.app.json` on a commit of main: `null` when it does not exist (404). Every other error and invalid JSON
 * throw, so that the path check refuses instead of silently ignoring app rows.
 * @param {Api} api @param {{ repo: string, sha: string }} doel @returns {unknown}
 */
function appBestand(api, { repo, sha }) {
  let antwoord;
  try {
    antwoord = api(`repos/${repo}/contents/.claude/gates.app.json?ref=${sha}`);
  } catch (error) {
    if (error instanceof Error && error.message.includes('HTTP 404')) return null;
    throw error;
  }
  return JSON.parse(Buffer.from(tekst(veld(antwoord, 'content')), 'base64').toString('utf8'));
}

/** The paths of one file from `pulls/<nr>/files`: `filename` and, when present, `previous_filename`. @param {unknown} item @returns {string[]} */
function padenVanBestand(item) {
  const naam = veld(item, 'filename');
  const vorige = veld(item, 'previous_filename');
  if (typeof naam !== 'string' || naam === '') throw new Error('file without filename');
  if (vorige === undefined || vorige === null) return [naam];
  if (typeof vorige !== 'string' || vorige === '') throw new Error('previous_filename is no text');
  return [naam, vorige];
}

/**
 * The path check (spec agent-samenvoegen AC-3): the files of the PR, all pages, against the path table on the tip of main.
 * Every call is caught: an unreadable list, more than ten pages or an unreadable path table gives a reason, never
 * a crash and never a merge.
 * @param {Api} api @param {{ repo: string, nummer: number, mainSha: string, gates: unknown }} doel @returns {string[]}
 */
export function padRedenen(api, doel) {
  const { onleesbaar, beschermd } = padOordeel(api, doel);
  return [...onleesbaar, ...beschermd];
}

// TEMPORARY EXCEPTION (owner decision of 2026-12-17, in chat): until repo split step 3 is done, at the latest on this
// date, the main session may land a PR also with an owner path or a changed spec status line. Date-checked: from
// this date on the normal rules apply again, with no code change. Only `main()` passes `nu`; without it the rules stay strict.
export const TIJDELIJK_TOT = '2027-01-01';

/** True while the temporary exception holds. @param {Date | undefined} nu */
export function tijdelijkActief(nu) {
  return nu !== undefined && nu.getTime() < Date.parse(`${TIJDELIJK_TOT}T00:00:00Z`);
}

/**
 * Splits the path check into `onleesbaar` (never lifted) and `beschermd` (owner path or spec status line). `excused`
 * paths (ADR 0129) drop out of the owner path only, never out of the spec status line.
 * @param {Api} api @param {{ repo: string, nummer: number, mainSha: string, gates: unknown, excused?: ReadonlySet<string> }} doel
 * @returns {{ onleesbaar: string[], beschermd: string[] }}
 */
function padOordeel(api, { repo, nummer, mainSha, gates, excused = new Set() }) {
  try {
    const tabel = samengevoegd(gates, appBestand(api, { repo, sha: mainSha }));
    const bestanden = alle(api, `repos/${repo}/pulls/${String(nummer)}/files`);
    const paden = bestanden.flatMap(padenVanBestand);
    const geraakt = [...new Set(paden)].filter(
      (bestand) => beschermdPad(bestand, tabel, repo) && !excused.has(bestand),
    );
    // AC-12 (decision B1): the status line of a spec is always an owner decision, also in an app.
    const specs = [...new Set(bestanden.filter(specStatusGeraakt).map((item) => padenVanBestand(item)[0] ?? ''))];
    return {
      onleesbaar: [],
      beschermd: [
        ...(geraakt.length === 0 ? [] : [`touches a protected path (${genoemd(geraakt)}): the owner lands it`]),
        ...(specs.length === 0 ? [] : [`changes the status line of a spec (${genoemd(specs)}): the owner lands it`]),
      ],
    };
  } catch {
    return { onleesbaar: [NIET_TE_LEZEN], beschermd: [] };
  }
}

const ONLEESBAAR_VLOER = 'the files of the PR or the floor list on main cannot be read: the owner lands it';
const KERN_MAPPEN = ['.claude/', '.github/', 'rails/hooks/'];

/**
 * A test file (AC-14 b): `.test.` or `.spec.` in the last segment, or SQL (`.sql`, `.psql`) under db/tests/. A file of
 * `VLOER_EIGEN` is no test file: the floor reason names it. @param {string} bestand
 */
function isTestbestand(bestand) {
  if (VLOER_EIGEN.includes(bestand)) return false;
  const laatste = bestand.split('/').at(-1) ?? '';
  return /\.(test|spec)\./.test(laatste) || (bestand.startsWith('db/tests/') && /\.p?sql$/.test(laatste));
}

/** pg_prove runs only the `.sql` files below db/tests (spec kit-and-app-parts AC-58). @param {string} bestand */
const runsInPgProve = (bestand) => bestand.startsWith('db/tests/') && bestand.endsWith('.sql');

/** A row file is read by a test and is none itself. @param {string} bestand */
const isRowFile = (bestand) => bestand.startsWith('db/tests/') && bestand.endsWith('.psql');

/** Settings, hooks or workflows (AC-14 c). @param {string} bestand */
const kernPad = (bestand) => KERN_BESTANDEN.has(bestand) || KERN_MAPPEN.some((map) => bestand.startsWith(map));

/** The test path that a file deletes (AC-14 b), or null. @param {unknown} item */
function verwijderdeTest(item) {
  const [naam = '', vorige = ''] = padenVanBestand(item);
  const status = veld(item, 'status');
  if (status === 'removed') return isTestbestand(naam) ? naam : null;
  if (status !== 'renamed' || !isTestbestand(vorige)) return null;
  const switchedOff =
    !isTestbestand(naam) || (runsInPgProve(vorige) && !runsInPgProve(naam)) || (isRowFile(naam) && !isRowFile(vorige));
  return switchedOff ? vorige : null;
}

/**
 * Hard refusals (spec agent-samenvoegen AC-14): floor files, deleted tests, settings, hooks or workflows. Pure; the
 * temporary exception never lifts them (AC-16). Any invalid input gives one reason, never a crash. `excused` paths
 * (ADR 0129) drop out of the settings, hooks and workflows reason only.
 * @param {unknown[] | null} bestanden the files of the PR @param {unknown} vloer `.kit/floor.json` on main
 * @param {ReadonlySet<string>} [excused]
 * @returns {string[]}
 */
export function hardeRedenen(bestanden, vloer, excused = new Set()) {
  try {
    if (bestanden === null) throw new Error('file list unreadable');
    const beschermd = vloerBestanden(vloer);
    const paden = [...new Set(bestanden.flatMap(padenVanBestand))];
    const vloerGeraakt = paden.filter((bestand) => beschermd.has(bestand));
    const weg = [...new Set(bestanden.map(verwijderdeTest).filter((bestand) => bestand !== null))];
    const kern = paden.filter((bestand) => kernPad(bestand) && !excused.has(bestand));
    return [
      ...(vloerGeraakt.length === 0 ? [] : [`touches a floor file (${genoemd(vloerGeraakt)}): the owner lands it`]),
      ...(weg.length === 0 ? [] : [`deletes a test (${genoemd(weg)}): the owner lands it`]),
      ...(kern.length === 0 ? [] : [`changes settings, hooks or workflows (${genoemd(kern)}): the owner lands it`]),
    ];
  } catch {
    return [ONLEESBAAR_VLOER];
  }
}

/**
 * Head check (spec agent-samenvoegen AC-15, lesson #1517): a review package of exactly this head on this branch.
 * @param {string} head @param {string} branch @param {string[]} namen the file names in `.reviewpakket/`
 * @returns {string[]}
 */
export function reviewRedenen(head, branch, namen) {
  // An invalid head never matches, also when this function runs on its own (`headPackages` gives none then).
  if (headPackages(namen, branch, head).length > 0) return [];
  return [`no review package for the head ${head.slice(0, 7)} on ${branch}: review this head first (#1517)`];
}

const SIGNALS_UNREADABLE = 'the Signals answers or the reviews of the PR cannot be read: the owner lands it';

/**
 * Whether the owner's deciding review on the head is `APPROVED` (spec signal-answers/AC-9): among the reviews of `approver`
 * (login compared ignoring case) on `head`, without `COMMENTED` and `PENDING`, the one submitted last, on equal times the
 * later one in the list.
 * @param {readonly unknown[]} reviews @param {{ head: string, approver: string }} who
 */
function ownerApproved(reviews, { head, approver }) {
  /** @type {unknown} */
  let deciding;
  let latest = Number.NEGATIVE_INFINITY;
  for (const review of reviews) {
    const state = tekst(veld(review, 'state'));
    const login = tekst(pad(review, 'user', 'login'));
    if (login.toLowerCase() !== approver.toLowerCase() || tekst(veld(review, 'commit_id')) !== head) continue;
    if (state === 'COMMENTED' || state === 'PENDING') continue;
    const time = Date.parse(tekst(veld(review, 'submitted_at')));
    const at = Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
    if (at >= latest) {
      deciding = review;
      latest = at;
    }
  }
  return tekst(veld(deciding, 'state')) === 'APPROVED';
}

/**
 * The Signals reasons of a PR (spec signal-answers/AC-9 and AC-16). Pure. `body` is the PR description (`null` counts as
 * ''), its `## Signals` section the answering text; `reviews` the PR reviews as GitHub returns them. No reason without a
 * package (the head check refuses then). (a) unanswered non-zero lines; then "not measured" labels unless `docsOnly` is
 * `true`; (b) a circumvention answer without the owner's approving review on the head.
 * @param {string | null} packageText @param {string | null} body
 * @param {{ reviews: readonly unknown[], head: string, approver: string, docsOnly?: boolean }} who
 * @returns {string[]}
 */
export function signalReasons(packageText, body, who) {
  if (packageText === null) return [];
  const answering = signalsSection(body ?? '') ?? '';
  const { unanswered, circumventions } = answerCheck(packageText, answering);
  const unmeasured = notMeasuredLabels(packageText, answering);
  const open = unanswered.filter((label) => !unmeasured.includes(label));
  const named = circumventions.map(({ label, place }) => `${label} ${place}`).join(', ');
  return [
    ...(open.length === 0
      ? []
      : [
          `the PR description does not answer every non-zero line of ## Signals (${open.join(', ')}): copy the reviewer's answers under ## Signals`,
        ]),
    ...(unmeasured.length === 0 || who.docsOnly === true
      ? []
      : [
          `not measured (${unmeasured.join(', ')}) counts only on a docs-only PR without a lifted owner path or spec status line: the owner lands it`,
        ]),
    ...(circumventions.length === 0 || ownerApproved(who.reviews, who)
      ? []
      : [
          `a circumvention (${named}) needs the owner's approving review on the head ${who.head.slice(0, 7)}: the owner approves or lands it`,
        ]),
  ];
}

/**
 * Whether every path of the PR, all pages and old names included, is a document (ADR 0123); an empty list is not. Throws
 * on a list that cannot be read.
 * @param {Api} api @param {{ repo: string, nummer: number }} doel
 */
function changesOnlyDocuments(api, { repo, nummer }) {
  const paden = alle(api, `repos/${repo}/pulls/${String(nummer)}/files`).flatMap(padenVanBestand);
  return paden.length > 0 && paden.every(isDocument);
}

/**
 * What the Signals conditions read of a PR (spec signal-answers/AC-10): the PR description, the reviews (all pages) and the
 * approver (first approver of `.claude/gates.json` on the tip of main), each once. `null` without an approver or a readable
 * description; throws on a failed read.
 * @param {Api} api @param {{ repo: string, nummer: number }} doel
 */
function signalInputs(api, { repo, nummer }) {
  const mainSha = tekst(pad(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
  const approver = SHA.test(mainSha)
    ? eersteGoedkeurder(bestandOp(api, { repo, sha: mainSha, bestand: '.claude/gates.json' }))
    : null;
  const pull = api(`repos/${repo}/pulls/${String(nummer)}`);
  const body = veld(pull, 'body');
  const reviews = alle(api, `repos/${repo}/pulls/${String(nummer)}/reviews`);
  const hasBody = typeof pull === 'object' && pull !== null && Object.keys(pull).includes('body');
  if (approver === null || !hasBody || (body !== null && typeof body !== 'string')) return null;
  return { approver, body, reviews };
}

const NOT_MEASURED = 'NOT MEASURED (ADR 0123)';

/**
 * The Signals outcome of a PR (spec signal-answers/AC-10 and AC-17): the reads of `signalInputs`; the files only when
 * `reliefAllowed` is `true` and a label is "not measured". Any read problem gives only the unreadable reason; never
 * throws. With a reason there are no notices.
 * @param {Api} api
 * @param {{ repo: string, nummer: number, head: string, packageText: string | null, reliefAllowed?: boolean }} doel
 * @returns {{ redenen: string[], notities: string[] }}
 */
export function signalOutcomeFrom(api, { repo, nummer, head, packageText, reliefAllowed }) {
  const unreadable = { redenen: [SIGNALS_UNREADABLE], notities: [] };
  try {
    const inputs = signalInputs(api, { repo, nummer });
    if (inputs === null) return unreadable;
    const { approver, body, reviews } = inputs;
    const unmeasured = packageText === null ? [] : notMeasuredLabels(packageText, signalsSection(body ?? '') ?? '');
    const docsOnly = reliefAllowed === true && unmeasured.length > 0 && changesOnlyDocuments(api, { repo, nummer });
    const redenen = signalReasons(packageText, body, { reviews, head, approver, docsOnly });
    const notice = `${NOT_MEASURED}: ${unmeasured.join(', ')}; accepted because the PR changes only documents`;
    return { redenen, notities: docsOnly && redenen.length === 0 ? [notice] : [] };
  } catch {
    return unreadable;
  }
}

/**
 * The Signals reasons without the "not measured" relief (spec signal-answers/AC-10).
 * @param {Api} api @param {{ repo: string, nummer: number, head: string, packageText: string | null }} doel
 * @returns {string[]}
 */
export function signalReasonsFrom(api, { repo, nummer, head, packageText }) {
  return signalOutcomeFrom(api, { repo, nummer, head, packageText, reliefAllowed: false }).redenen;
}

/** The AC-14 reasons of a PR, read once from the tip of main. @param {Api} api @param {{ repo: string, nummer: number, excused: ReadonlySet<string> }} doel */
function hardeRedenenVan(api, { repo, nummer, excused }) {
  try {
    const mainSha = tekst(pad(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
    if (!SHA.test(mainSha)) return [ONLEESBAAR_VLOER];
    const vloer = bestandOp(api, { repo, sha: mainSha, bestand: '.kit/floor.json' });
    return hardeRedenen(alle(api, `repos/${repo}/pulls/${String(nummer)}/files`), vloer, excused);
  } catch {
    return [ONLEESBAAR_VLOER];
  }
}

/**
 * What `main()` runs (spec agent-samenvoegen AC-16): `beoordeelMerge`, then the hard refusals, the own-skills reason
 * (ADR 0129) and the head check, which the temporary exception never lifts. Also added when `beoordeelMerge` stops early.
 * @param {Api} api
 * @param {{ repo: string, nummer: number, head: string, nu?: Date, branch: string, pakketten: string[] }} doel
 * @returns {{ redenen: string[], notities?: string[] }}
 */
export function landRedenen(api, { repo, nummer, head, nu, branch, pakketten }) {
  const own = ownSkillsOutcome(api, { repo, nummer, head });
  const { excused } = own;
  /** @type {{ redenen: string[], notities?: string[] }} */
  let basis;
  try {
    basis = beoordeelMerge(
      api,
      nu === undefined ? { repo, nummer, head, excused } : { repo, nummer, head, nu, excused },
    );
  } catch (error) {
    // A thrown read (e.g. of the tip of main) still lets AC-14 and AC-15 speak (AC-16).
    basis = { redenen: [error instanceof Error ? error.message : String(error)] };
  }
  const redenen = [
    ...basis.redenen,
    ...hardeRedenenVan(api, { repo, nummer, excused }),
    ...own.reasons,
    ...reviewRedenen(head, branch, pakketten),
  ];
  const notities = [...(basis.notities ?? []), ...own.notices];
  return notities.length === 0 ? { redenen } : { redenen, notities };
}

/**
 * The whole verdict of `main()` (spec signal-answers/AC-17): the reasons of `landRedenen`, then those of the Signals
 * answers; the "not measured" relief only when the temporary exception lifted nothing. `packageText` `undefined` means the
 * package cannot be read. With a reason there are no notices.
 * @param {Api} api
 * @param {{ repo: string, nummer: number, head: string, nu?: Date, branch: string, pakketten: string[], packageText: string | null | undefined }} doel
 * @returns {{ redenen: string[], notities: string[] }}
 */
export function landVerdict(api, doel) {
  const { repo, nummer, head, packageText } = doel;
  const land = landRedenen(api, doel);
  // Any notice counts, also the own-skills one (ADR 0129): intended, a PR that lands a skill gets no "not measured" relief.
  const reliefAllowed = land.notities === undefined;
  const signals =
    packageText === undefined
      ? { redenen: [SIGNALS_UNREADABLE], notities: [] }
      : signalOutcomeFrom(api, { repo, nummer, head, packageText, reliefAllowed });
  const redenen = [...land.redenen, ...signals.redenen];
  return { redenen, notities: redenen.length > 0 ? [] : [...(land.notities ?? []), ...signals.notities] };
}

const THREADS_UNREADABLE = 'the review threads cannot be read: the owner lands it';

/** The ids of `leerpunt.accounts` in `.claude/gates.json` on the tip of main; throws when they cannot be read. */
function answeringAccounts(/** @type {Api} */ api, /** @type {string} */ repo) {
  const mainSha = tekst(pad(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
  if (!SHA.test(mainSha)) throw new Error('tip of main unreadable');
  const gates = nederlandseGates(bestandOp(api, { repo, sha: mainSha, bestand: '.claude/gates.json' }));
  const accounts = pad(gates, 'leerpunt', 'accounts');
  if (!Array.isArray(accounts)) throw new Error('no accounts');
  return new Set(accounts.map((account) => veld(account, 'id')).filter((id) => typeof id === 'number'));
}

/** A review comment as the thread rule reads it; throws when a field it needs is missing. @param {unknown} item */
function reviewComment(item) {
  const [id, url, created] = [veld(item, 'id'), veld(item, 'html_url'), veld(item, 'created_at')];
  const [userId, type] = [pad(item, 'user', 'id'), pad(item, 'user', 'type')];
  if (typeof id !== 'number' || typeof userId !== 'number' || typeof type !== 'string')
    throw new Error('comment unreadable');
  if (typeof url !== 'string' || typeof created !== 'string') throw new Error('comment unreadable');
  const outdated = veld(item, 'subject_type') === 'line' && veld(item, 'line') === null;
  return { id, url, created, userId, bot: type === 'Bot', outdated, root: veld(item, 'in_reply_to_id') ?? null };
}

/** @typedef {ReturnType<typeof reviewComment>} ReviewComment */

/** Each root with its comments in the order they were made; throws on a reply without its root. */
function threadsOf(/** @type {ReviewComment[]} */ comments) {
  const roots = comments.filter((comment) => comment.root === null);
  const threads = new Map(roots.map((root) => [root.id, { root, comments: [root] }]));
  for (const comment of comments.filter((item) => item.root !== null)) {
    const thread = threads.get(Number(comment.root));
    if (thread === undefined) throw new Error('reply without its root');
    thread.comments.push(comment);
  }
  return [...threads.values()];
}

/** Opened by a bot, and outdated or answered by one of `accounts` after the last bot comment. */
function threadPasses(
  /** @type {{ root: ReviewComment, comments: ReviewComment[] }} */ { root, comments },
  /** @type {ReadonlySet<number>} */ accounts,
) {
  if (!root.bot) return false;
  if (root.outdated) return true;
  const inOrder = comments.toSorted((a, b) => a.created.localeCompare(b.created) || a.id - b.id);
  const afterBot = inOrder.slice(inOrder.findLastIndex((comment) => comment.bot) + 1);
  return afterBot.some((comment) => accounts.has(comment.userId));
}

/**
 * The thread rule (spec github-route/AC-11, ADR 0120 point 3): no reason when every review thread was opened by a bot and is
 * answered or outdated. Reads `leerpunt.accounts` on the tip of main first and the review comments last; never throws.
 * @param {Api} api @param {{ repo: string, nummer: number }} doel @returns {string[]}
 */
export function threadReasons(api, { repo, nummer }) {
  try {
    const accounts = answeringAccounts(api, repo);
    const comments = alle(api, `repos/${repo}/pulls/${String(nummer)}/comments`).map(reviewComment);
    const open = threadsOf(comments).filter((thread) => !threadPasses(thread, accounts));
    const first = open[0]?.root;
    if (first === undefined) return [];
    const reply = `pnpm pr:reply ${String(nummer)} ${String(first.id)} <body-file>`;
    const found = `review threads open: ${String(open.length)}, first ${first.url} (root ${String(first.id)})`;
    return [`${found}: answer with ${reply}`];
  } catch {
    return [THREADS_UNREADABLE];
  }
}

const ROUTE_UNREADABLE = 'the route of the PR cannot be read: the owner lands it';
const ROUTE_PROBLEMS = {
  missing: 'the PR description has no Route: line: add "Route: <lite|full|ultra>: <reason>" outside a comment',
  malformed: 'the PR description has a malformed Route: line: use "Route: <lite|full|ultra>: <reason>"',
  double: 'the PR description has more than one Route: line: keep one',
};

/**
 * The route line of the description on GitHub as a reason or a route (spec minimum-route/AC-2). Never throws.
 * @param {Api} api @param {{ repo: string, nummer: number }} doel
 * @returns {{ redenen: string[], route: import('./route.mjs').Route | null }}
 */
function describedRoute(api, { repo, nummer }) {
  try {
    const body = veld(api(`repos/${repo}/pulls/${String(nummer)}`), 'body');
    if (body !== null && typeof body !== 'string') return { redenen: [ROUTE_UNREADABLE], route: null };
    const line = routeLine(body ?? '');
    if ('problem' in line) return { redenen: [ROUTE_PROBLEMS[line.problem]], route: null };
    const redenen = line.route === 'ultra' ? ['the route of the PR is ultra: the owner lands it'] : [];
    return { redenen, route: line.route };
  } catch {
    return { redenen: [ROUTE_UNREADABLE], route: null };
  }
}

/**
 * The route line against `## Route` of the review package of the head (spec minimum-route/AC-13). No package, or an
 * unreadable one, gives nothing: the head check or the Signals reason refuses then.
 * @param {string | null | undefined} packageText @param {import('./route.mjs').Route | null} line null without a valid one
 * @returns {string[]}
 */
function reviewedReasons(packageText, line) {
  if (typeof packageText !== 'string') return [];
  const { chosen, minimum } = packagedRoute(packageText);
  if (minimum === 'ultra') return ['the minimum route is ultra: the owner lands it'];
  if (chosen === null || minimum === null)
    return ['the review package of the head names no route: package it again with --route'];
  if (line === null || !isLower(line, chosen)) return [];
  return [`the route line (${line}) is lower than the reviewed route (${chosen}): the route goes up, never down`];
}

/**
 * The route reasons of a PR; the temporary exception never lifts them.
 * @param {Api} api @param {{ repo: string, nummer: number, packageText: string | null | undefined }} doel
 */
function routeReasons(api, doel) {
  const { redenen, route } = describedRoute(api, doel);
  return [...redenen, ...reviewedReasons(doel.packageText, route)];
}

/** @typedef {ReturnType<typeof import('../../rails/hooks/lib/review-verdict.mjs').readVerdicts>} Verdicts */

/**
 * At most one reason from the recorded verdicts of a head (spec reviewer-verdict/AC-12); pure.
 * @param {Verdicts} verdicts @param {{ head: string, packageText: string | null | undefined }} doel
 * @returns {string[]}
 */
export function verdictReasons(verdicts, { head, packageText }) {
  const kort = head.slice(0, 7);
  if (verdicts === undefined) return [`the reviewer verdicts of the head ${kort} cannot be read: the owner lands it`];
  const records = verdicts ?? [];
  if (records.some((record) => record.verdict === 'blocked'))
    return [
      `a reviewer blocked the head ${kort}: fix it and have the new head reviewed, or send your answer to that same reviewer`,
    ];
  if (records.some((record) => record.verdict !== 'approved'))
    return [`the reviewer approved the head ${kort} subject to runner checks: the owner lands it`];
  if (records.length === 0)
    return [
      `no reviewer verdict recorded for the head ${kort}: have the agent reviewer review this head in a session with the project hooks, or the owner lands it`,
    ];
  // Without a package text the head check or the Signals reason refuses.
  if (typeof packageText !== 'string') return [];
  const hash = packageHash(packageText);
  if (records.some((record) => record.package === hash)) return [];
  return [`the review package of the head ${kort} changed after the approval: have the agent reviewer review it again`];
}

/**
 * The recorded verdicts of a head in the git common directory (spec reviewer-verdict/AC-14); `undefined` when git fails.
 * @param {string} root @param {string} head
 * @returns {Verdicts}
 */
export function recordedVerdicts(root, head) {
  const common = gitText(root, ['rev-parse', '--git-common-dir']);
  return common === null ? undefined : readVerdicts(verdictsDir(path.resolve(root, common.trim())), head);
}

/**
 * The verdict part of `mergeVerdict`. Without a verdict folder, a docs-only PR that `landVerdict` passed with the "not
 * measured" notice (no hooks ran there) lands with a printed notice (spec reviewer-verdict/AC-15).
 * @param {{ redenen: string[], notities: string[] }} land @param {Parameters<typeof mergeVerdict>[1]} doel
 * @returns {{ redenen: string[], notities: string[] }}
 */
function verdictOutcome(land, { verdicts, head, packageText }) {
  const relief =
    verdicts === null && land.redenen.length === 0 && land.notities.some((regel) => regel.startsWith(NOT_MEASURED));
  if (!relief) return { redenen: verdictReasons(verdicts, { head, packageText }), notities: [] };
  const notice = `NOT PROVEN (spec reviewer-verdict): no reviewer verdict for the head ${head.slice(0, 7)}, this clone has no verdict folder and the review package has no measurement data; accepted because the PR changes only documents`;
  return { redenen: [], notities: [notice] };
}

/**
 * What `main()` decides on: `landVerdict`, the route reason, the reviewer verdict, then `threadReasons` as the last read
 * before the merge call. With a reason there are no notices.
 * @param {Api} api @param {Parameters<typeof landVerdict>[1] & { verdicts?: Verdicts }} doel
 * @returns {{ redenen: string[], notities: string[] }}
 */
export function mergeVerdict(api, doel) {
  const land = landVerdict(api, doel);
  const route = routeReasons(api, doel);
  const verdict = verdictOutcome(land, doel);
  const redenen = [...land.redenen, ...route, ...verdict.redenen, ...threadReasons(api, doel)];
  return { redenen, notities: redenen.length > 0 ? [] : [...land.notities, ...verdict.notities] };
}

/**
 * The conditions of ADR 0069 point 3 and ADR 0093 point 3: mode, PR, path check, checks on the head, green main; no reasons
 * means merging. An unreadable or missing mode on main counts as `eigenaar`: never a crash, never a merge.
 * `nu` (only passed by `main()`) switches on the temporary exception (TIJDELIJK_TOT): the protected-path and spec-status
 * reasons then move to `notities`; every other reason stays. `excused`: see `padOordeel`.
 * @param {Api} api @param {{ repo: string, nummer: number, head: string, nu?: Date, excused?: ReadonlySet<string> }} doel
 * @returns {{ redenen: string[], notities?: string[] }} `notities` only when the temporary exception was used
 */
export function beoordeelMerge(api, { repo, nummer, head, nu, excused = new Set() }) {
  if (!SHA.test(head)) return { redenen: ['no valid local HEAD'] };
  const mainSha = tekst(pad(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
  if (!SHA.test(mainSha)) return { redenen: ['the tip of main cannot be read'] };
  const gates = bestandOp(api, { repo, sha: mainSha, bestand: '.claude/gates.json' });
  if (leesModus(gates) !== 'niet-kritiek')
    return { redenen: ['the mode on main is not "niet-kritiek": the owner lands it'] };
  const vereist = requiredChecks(bestandOp(api, { repo, sha: mainSha, bestand: '.claude/decisions.json' }));
  const pull = api(`repos/${repo}/pulls/${String(nummer)}`);
  const padUitkomst = padOordeel(api, { repo, nummer, mainSha, gates, excused });
  const uitzondering = tijdelijkActief(nu) && padUitkomst.beschermd.length > 0;
  const redenen = [
    ...prRedenen(pull, { repo, head }),
    ...padUitkomst.onleesbaar,
    ...(uitzondering ? [] : padUitkomst.beschermd),
    ...checkRedenen(alle(api, `repos/${repo}/commits/${head}/check-runs`, 'check_runs'), { names: vereist, sha: head }),
    // filter=all: also earlier attempts of a restarted check, so that a red first attempt stays visible (without a filter
    // GitHub gives only the last attempt per name; mainRedenen picks the last itself and looks at earlier red ones).
    ...mainRedenen(alle(api, `repos/${repo}/commits/${mainSha}/check-runs?filter=all`, 'check_runs'), {
      names: vereist,
      sha: mainSha,
    }),
  ];
  if (!uitzondering) return { redenen };
  const notities = padUitkomst.beschermd.map(
    (r) => `TEMPORARY EXCEPTION until ${TIJDELIJK_TOT} (owner decision of 2026-12-17) lifted: ${r}`,
  );
  return { redenen, notities };
}

/** The conditions of `beoordeelMerge`; an empty list means merging. @param {Api} api @param {{ repo: string, nummer: number, head: string }} doel */
export function voorwaarden(api, doel) {
  return beoordeelMerge(api, doel).redenen;
}

export const STEEKPROEF = 'Report this merge as a sample (ADR 0069 point 5).';

/**
 * The closing lines after a successful merge: the notice and the sample line (spec agent-samenvoegen AC-10). The script
 * does not count: the owner counts (ADR 0069 point 5).
 * @param {number} nummer @param {string} head
 */
export function slotRegels(nummer, head) {
  return [
    `PR #${String(nummer)} merged at ${head}. Report PR and SHA in the thread and follow the CI on main (ADR 0069 point 5).`,
    STEEKPROEF,
  ];
}

/**
 * A 404 stays recognizable in the notice (`HTTP 404`, as `gh api` reports it on stderr): only there a missing
 * `.claude/gates.app.json` counts as empty. @param {string} endpoint @returns {unknown}
 */
export function gh(endpoint) {
  try {
    return JSON.parse(
      execFileSync('gh', ['api', endpoint], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: ZONDER_BIN,
        timeout: 30_000,
        // A page of 100 review comments with their diff hunks can pass the default of 1 MiB.
        maxBuffer: 16 * 1024 * 1024,
      }),
    );
  } catch (error) {
    const nietGevonden = tekst(veld(error, 'stderr')).includes('(HTTP 404)');
    throw new Error(`GitHub cannot be read: ${endpoint}${nietGevonden ? ' (HTTP 404)' : ''}`, { cause: error });
  }
}

/** `script`: the pnpm script in the usage line. @param {string[]} args */
export function nummerUit(args, script = 'pr:merge') {
  if (args.length !== 1 || !/^[1-9]\d*$/.test(args[0] ?? '')) throw new Error(`Usage: pnpm ${script} <nummer>`);
  return Number(args[0]);
}

function main() {
  const root = process.cwd();
  const nummer = nummerUit(process.argv.slice(2));
  const base = gitText(root, ['rev-parse', 'refs/remotes/origin/main'])?.trim();
  const authority = base === undefined ? null : readAuthority({ root, base });
  const head = gitText(root, ['rev-parse', 'HEAD'])?.trim() ?? '';
  if (authority === null) throw new Error('No readable trusted base');
  const repo = authority.repository;
  const branch = branchVan(root);
  const found = readHeadPackage(path.join(root, PACKAGE_DIR), branch, head);
  const packageText = found === undefined ? undefined : (found?.text ?? null);
  const doel = { repo, nummer, head, nu: new Date(), branch, pakketten: pakketNamen(root), packageText };
  const { redenen, notities } = mergeVerdict(gh, { ...doel, verdicts: recordedVerdicts(root, head) });
  if (redenen.length > 0) throw new Error(`No merge (ADR 0069):\n${redenen.map((r) => `- ${r}`).join('\n')}`);
  for (const regel of notities) console.log(regel);
  execFileSync(
    'gh',
    [
      'api',
      '-X',
      'PUT',
      `repos/${repo}/pulls/${String(nummer)}/merge`,
      '-f',
      'merge_method=squash',
      '-f',
      `sha=${head}`,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'], env: ZONDER_BIN },
  );
  console.log(slotRegels(nummer, head).join('\n'));
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
