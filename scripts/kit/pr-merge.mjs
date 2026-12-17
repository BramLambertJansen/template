// `pnpm pr:merge <nr>` (ADR 0069 point 3, ADR 0093 point 3): the only route by which the main session merges a PR itself. Everything
// is read via GitHub's REST API, not from the local `origin/main`; every missing condition gives its own
// line and exit 1 without a write. Only when everything holds: squash merge with the head SHA as condition. The conditions: the
// mode `merge` from `.claude/gates.json` on main, the PR itself, the path check, the required checks on the head and a green main.
// Path check (spec agent-samenvoegen): the files of the PR against the path table on the tip of main, combined with
// `.claude/gates.app.json` when it exists; when one touches a protected path, or the list or the path table cannot be read, the
// owner merges; that also holds for a PR that touches the status line of a spec (AC-12). GitHub no longer makes that distinction (no code-owner review in the ruleset): this
// script is a safety net there, no boundary, and does not check the ruleset. It does not read the description: that
// the owner merges on `geen test:`, `meting:`, `baseline:` or `geen baseline:` in the Leerpunt section is a convention (ADR 0078 points 1 and 2, revised in #696).
// TEMPORARY EXCEPTION (owner decision 2026-12-17, before 2027-01-01 00:00 UTC, see TIJDELIJK_TOT): the owner-path and
// spec-status refusals are lifted when `main()` passes `nu`; every other condition stays (docs/operations/agent-doorloop.md).
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { gitText, readAuthority } from '../../rails/hooks/lib/authority-context.mjs';
import { nederlandseGates, samengevoegd } from '../../rails/hooks/lib/padtabel.mjs';
import { beschermdPad, specStatusGeraakt } from './merge-door.mjs';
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

/** A list over pages; `sleutel` when the items are under a field. @param {Api} api @param {string} endpoint @param {string} [sleutel] */
function alle(api, endpoint, sleutel) {
  /** @type {unknown[]} */
  const items = [];
  for (let pagina = 1; pagina <= 10; pagina += 1) {
    const scheiding = endpoint.includes('?') ? '&' : '?';
    const antwoord = api(`${endpoint}${scheiding}per_page=100&page=${String(pagina)}`);
    const deel = sleutel === undefined ? antwoord : veld(antwoord, sleutel);
    if (!Array.isArray(deel)) throw new Error(`GitHub answer is no list: ${endpoint}`);
    items.push(...deel);
    if (deel.length < 100) return items;
  }
  throw new Error(`Too many items: ${endpoint}`);
}

/** A file on a commit of main, via the contents API. @param {Api} api @param {{ repo: string, sha: string, bestand: string }} doel */
export function bestandOp(api, { repo, sha, bestand }) {
  try {
    const inhoud = tekst(veld(api(`repos/${repo}/contents/${bestand}?ref=${sha}`), 'content'));
    return JSON.parse(Buffer.from(inhoud, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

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
  // Only running checks, and no required check ever ended red on this SHA: no red main (opleveren, ADR 0069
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
// date, the main session may land any PR, also one with an owner path or a changed spec status line. Date-checked: from
// this date on the normal rules apply again, with no code change. Only `main()` passes `nu`; without it the rules stay strict.
export const TIJDELIJK_TOT = '2027-01-01';

/** True while the temporary exception holds. @param {Date | undefined} nu */
export function tijdelijkActief(nu) {
  return nu !== undefined && nu.getTime() < Date.parse(`${TIJDELIJK_TOT}T00:00:00Z`);
}

/**
 * Splits the path check into `onleesbaar` (never lifted) and `beschermd` (owner path or spec status line).
 * @param {Api} api @param {{ repo: string, nummer: number, mainSha: string, gates: unknown }} doel
 * @returns {{ onleesbaar: string[], beschermd: string[] }}
 */
function padOordeel(api, { repo, nummer, mainSha, gates }) {
  try {
    const tabel = samengevoegd(gates, appBestand(api, { repo, sha: mainSha }));
    const bestanden = alle(api, `repos/${repo}/pulls/${String(nummer)}/files`);
    const paden = bestanden.flatMap(padenVanBestand);
    const geraakt = [...new Set(paden)].filter((bestand) => beschermdPad(bestand, tabel, repo));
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

/**
 * The conditions of ADR 0069 point 3 and ADR 0093 point 3: mode, PR, path check, checks on the head, green main; no reasons
 * means merging. An unreadable or missing mode on main counts as `eigenaar`: never a crash, never a merge.
 * `nu` (only passed by `main()`) switches on the temporary exception (TIJDELIJK_TOT): the protected-path and spec-status
 * reasons then move to `notities`; every other reason stays.
 * @param {Api} api @param {{ repo: string, nummer: number, head: string, nu?: Date }} doel
 * @returns {{ redenen: string[], notities?: string[] }} `notities` only when the temporary exception was used
 */
export function beoordeelMerge(api, { repo, nummer, head, nu }) {
  if (!SHA.test(head)) return { redenen: ['no valid local HEAD'] };
  const mainSha = tekst(pad(api(`repos/${repo}/branches/main`), 'commit', 'sha'));
  if (!SHA.test(mainSha)) return { redenen: ['the tip of main cannot be read'] };
  const gates = bestandOp(api, { repo, sha: mainSha, bestand: '.claude/gates.json' });
  if (leesModus(gates) !== 'niet-kritiek')
    return { redenen: ['the mode on main is not "niet-kritiek": the owner lands it'] };
  const vereist = requiredChecks(bestandOp(api, { repo, sha: mainSha, bestand: '.claude/decisions.json' }));
  const pull = api(`repos/${repo}/pulls/${String(nummer)}`);
  const padUitkomst = padOordeel(api, { repo, nummer, mainSha, gates });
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
      execFileSync('gh', ['api', endpoint], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: ZONDER_BIN }),
    );
  } catch (error) {
    const nietGevonden = tekst(veld(error, 'stderr')).includes('(HTTP 404)');
    throw new Error(`GitHub cannot be read: ${endpoint}${nietGevonden ? ' (HTTP 404)' : ''}`, { cause: error });
  }
}

/** `script`: the pnpm script in the usage line (`pnpm pr:resolve` reuses this, ADR 0098). @param {string[]} args */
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
  const { redenen, notities = [] } = beoordeelMerge(gh, { repo, nummer, head, nu: new Date() });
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
