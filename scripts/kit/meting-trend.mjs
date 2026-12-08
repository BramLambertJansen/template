// Quality trend over the last twenty merged PRs (ADR 0065 point 4, leesbudget/AC-7): `pnpm meting --trend`.
// Per measure the average over the newest ten against the ten before; only a real step is "let op: <maat> steeg"
// (`echteStap`, ADR 0070 point 2, meting-stuurt/AC-2). Measures:
// CI red (`gh run list` per head branch, conclusion failure) and review rounds (local metrics data; without data
// "onbekend", never 0). A gh error gives "onbekend" for that PR. The PR list comes via REST
// (`gh api .../pulls?state=closed`), so it also works in cloud sessions.
// Fewer than twenty PRs: "te weinig data". Never measures more than twenty PRs; no exit code.
import { execFileSync } from 'node:child_process';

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

/** @param {unknown} x @param {string} naam */
function veld(x, naam) {
  return typeof x === 'object' && x !== null ? new Map(Object.entries(x)).get(naam) : undefined;
}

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
      `let op: ${naam} steeg: gemiddeld ${getal(maten[sleutel]?.laatste ?? 'onbekend')} over de laatste tien gemergde PR's, ${getal(maten[sleutel]?.vorige ?? 'onbekend')} over de tien daarvoor`,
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

/** Red runs on a branch. @param {GhOpties} opties @param {string} branch @returns {Waarde} */
function ciRood(opties, branch) {
  if (branch === '' || branch.startsWith('-')) return 'onbekend';
  const runs = gh(opties, ['run', 'list', `--branch=${branch}`, '--json', 'conclusion', '--limit', '100']);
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
    '[.[] | {number, head: {ref: .head.ref}, merged_at}]',
  ]);
  if (!Array.isArray(lijst)) return null;
  const prs = lijst
    .map((p) => ({
      nummer: Number(veld(p, 'number')),
      branch: String(veld(veld(p, 'head'), 'ref') ?? ''),
      t: veld(p, 'merged_at'),
    }))
    .filter(({ t }) => typeof t === 'string')
    .sort((a, b) => String(b.t).localeCompare(String(a.t)))
    .slice(0, AANTAL);
  if (prs.length < AANTAL) return prs.map(({ nummer }) => ({ nummer, ciRood: 'onbekend', reviewrondes: 'onbekend' }));
  return prs.map(({ nummer, branch }) => ({
    nummer,
    ciRood: ciRood(opties, branch),
    reviewrondes: reviewrondes(branch),
  }));
}

/** @param {ReturnType<typeof trend> | null} t */
export function trendTekst(t) {
  if (t === null) return 'meting --trend: de PR-lijst via gh api gaf geen bruikbare uitvoer; trend onbekend\n';
  if (t.teWeinigData)
    return `te weinig data: ${String(t.aantal)} gemergde PR's, de trend vraagt er ${String(AANTAL)}\n`;
  const regels = MATEN.map(({ sleutel, naam }) => {
    const m = t.maten[sleutel];
    return `${naam}: laatste tien ${getal(m?.laatste ?? 'onbekend')}, tien daarvoor ${getal(m?.vorige ?? 'onbekend')}`;
  });
  return `${[`Trend over ${String(AANTAL)} gemergde PR's (gemiddelde per PR):`, ...regels, ...t.meldingen].join('\n')}\n`;
}
