// Quality trend over the last twenty merged PRs (ADR 0065 point 4, leesbudget/AC-7): `pnpm meting --trend`.
// Per measure the average over the newest ten against the ten before; only a real step is "let op: <maat> steeg"
// (`echteStap`, ADR 0070 point 2, meting-stuurt/AC-2). Measures:
// CI red (the runs of the head branch from the opening of the PR to its merge, via `gh api`, conclusion failure) and
// review rounds (local metrics data; without data "onbekend", never 0). A gh error gives "onbekend" for that PR. The PR list comes via REST
// (`gh api .../pulls?state=closed`), so it also works in cloud sessions.
// Fewer than twenty PRs: "too little data". Never measures more than twenty PRs; no exit code.
import { execFileSync } from 'node:child_process';
import { runsArgs } from './ci-runs.mjs';
import { veld } from './veld.mjs';

const AANTAL = 20;
const HELFT = 10;

/** @typedef {number | 'onbekend'} Waarde */
/** @typedef {{ nummer: number, ciRood: Waarde, reviewrondes: Waarde }} Pr */
/** @typedef {{ gh: string, timeout: number }} GhOpties */

/** @type {readonly { sleutel: 'ciRood' | 'reviewrondes', naam: string }[]} */
const MATEN = [
  { sleutel: 'ciRood', naam: 'CI-rood' },
  { sleutel: 'reviewrondes', naam: 'reviewrondes' },
];

/** Average of the known values; without a known value "onbekend". @param {readonly Waarde[]} waarden @returns {Waarde} */
function gemiddelde(waarden) {
  const bekend = waarden.filter((w) => typeof w === 'number');
  return bekend.length === 0 ? 'onbekend' : bekend.reduce((a, b) => a + b, 0) / bekend.length;
}

/** @param {Waarde} w */
function getal(w) {
  return typeof w === 'number' ? String(Math.round(w * 100) / 100) : w;
}

/**
 * A real step up (meting-stuurt/AC-2): rounded to two decimals and compared in hundredths at least 0,5 higher and, with
 * a previous average above 0, also at least 25 % higher. Absolute and relative together ignore noise for small and large
 * averages.
 * @param {number} laatste @param {number} vorige
 */
export function echteStap(laatste, vorige) {
  const nu = Math.round(laatste * 100);
  const was = Math.round(vorige * 100);
  return nu - was >= 50 && (was <= 0 || nu * 4 >= was * 5);
}

/**
 * The trend over the newest twenty PRs (newest first).
 * @param {readonly Pr[]} prs
 */
export function trend(prs) {
  const lijst = prs.slice(0, AANTAL);
  const teWeinigData = lijst.length < AANTAL;
  const maten = Object.fromEntries(
    MATEN.map(({ sleutel }) => {
      const laatste = gemiddelde(lijst.slice(0, HELFT).map((p) => p[sleutel]));
      const vorige = gemiddelde(lijst.slice(HELFT).map((p) => p[sleutel]));
      const steeg =
        !teWeinigData && typeof laatste === 'number' && typeof vorige === 'number' && echteStap(laatste, vorige);
      return [sleutel, { laatste, vorige, steeg }];
    }),
  );
  const meldingen = MATEN.filter(({ sleutel }) => maten[sleutel]?.steeg === true).map(
    ({ sleutel, naam }) =>
      `let op: ${naam} rose: on average ${getal(maten[sleutel]?.laatste ?? 'onbekend')} over the last ten merged PRs, ${getal(maten[sleutel]?.vorige ?? 'onbekend')} over the ten before`,
  );
  return { aantal: lijst.length, teWeinigData, maten, meldingen };
}

/** JSON output of `<gh> <args>` (without a shell, with a timeout), or null on an error. @param {GhOpties} opties @param {readonly string[]} args */
function gh({ gh: bin, timeout }, args) {
  try {
    /** @type {unknown} */
    const uit = JSON.parse(execFileSync(bin, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] }));
    return uit;
  } catch {
    return null;
  }
}

/**
 * Red runs of a PR: those on its branch from its opening to its merge, over the newest hundred.
 * @param {GhOpties} opties @param {string} branch @param {{ from: string, to: string }} period @returns {Waarde}
 */
function ciRood(opties, branch, period) {
  if (branch === '' || branch.startsWith('-') || period.from === '') return 'onbekend';
  const runs = gh(opties, runsArgs(branch, 1, period));
  return Array.isArray(runs) ? runs.filter((r) => veld(r, 'conclusion') === 'failure').length : 'onbekend';
}

/**
 * The newest twenty merged PRs with their measures; null when the list fails. Via REST (`gh api`), not `gh pr list`:
 * that goes via GraphQL and is refused in cloud sessions. One call fetches the hundred most recently updated closed
 * PRs, reduced with `--jq` to the fields that count (the full list is larger than the buffer of execFileSync); of
 * those the twenty newest merges count, sorted by `merged_at`. A merge updates `updated_at`; only when more than eighty
 * other closed PRs were updated after the twentieth merge (bulk labels, bots) do merges fall outside the window. With
 * fewer than twenty no further gh calls follow.
 * @param {GhOpties} opties
 * @param {(branch: string) => Waarde} reviewrondes
 * @returns {Pr[] | null}
 */
export function prsUitGh(opties, reviewrondes) {
  const lijst = gh(opties, [
    'api',
    'repos/{owner}/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100',
    '--jq',
    '[.[] | {number, head: {ref: .head.ref}, created_at, merged_at}]',
  ]);
  if (!Array.isArray(lijst)) return null;
  const prs = lijst
    .map((p) => ({
      nummer: Number(veld(p, 'number')),
      branch: String(veld(veld(p, 'head'), 'ref') ?? ''),
      van: String(veld(p, 'created_at') ?? ''),
      t: veld(p, 'merged_at'),
    }))
    .filter(({ t }) => typeof t === 'string')
    .sort((a, b) => String(b.t).localeCompare(String(a.t)))
    .slice(0, AANTAL);
  if (prs.length < AANTAL) return prs.map(({ nummer }) => ({ nummer, ciRood: 'onbekend', reviewrondes: 'onbekend' }));
  return prs.map(({ nummer, branch, van, t }) => ({
    nummer,
    ciRood: ciRood(opties, branch, { from: van, to: String(t) }),
    reviewrondes: reviewrondes(branch),
  }));
}

/** @param {ReturnType<typeof trend> | null} t */
export function trendTekst(t) {
  if (t === null) return 'meting --trend: the PR list via gh api gave no usable output; trend unknown\n';
  if (t.teWeinigData) return `too little data: ${String(t.aantal)} merged PRs, the trend needs ${String(AANTAL)}\n`;
  const regels = MATEN.map(({ sleutel, naam }) => {
    const m = t.maten[sleutel];
    return `${naam}: last ten ${getal(m?.laatste ?? 'onbekend')}, ten before ${getal(m?.vorige ?? 'onbekend')}`;
  });
  return `${[`Trend over ${String(AANTAL)} merged PRs (average per PR):`, ...regels, ...t.meldingen].join('\n')}\n`;
}
