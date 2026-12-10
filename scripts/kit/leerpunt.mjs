// Learning loop with evidence (ADR 0078, spec leerlus-bewijs; ADR 0081, spec leerlus-herzien): pure functions for the
// issue check (AC-5, AC-6), the section `## Leerpunt` in a PR description (AC-1, AC-2, AC-4) and the verdict on the
// evidence runs (AC-3). Without dependencies: the workflows run this from main without install, like the guard (only
// `node:` and relative imports).
// English GitHub text (spec english-conversion-expand, deel H, AC-21/AC-22) is read through the shared word table and
// mapped to its Dutch form before any comparison (D2): returned values and messages stay Dutch.
import { alternation, canonical, conceptOf, pairAlternation } from '../../rails/hooks/lib/bilingual.mjs';
import { veld } from './veld.mjs';

export { veld } from './veld.mjs';

/** @typedef {{ label: string, verplicht: boolean, opties: string[] }} Veld */
/** @typedef {{ nummer: number, trede: string, pad: string | null, reden: string | null, meting: string | null, baseline: string | null, geenBaseline: string | null }} Regel */
/** @typedef {{ status: string, assertieFouten: number, laadFout: boolean }} RunUitslag */

export const LADDER = ['Type', 'Check', 'Gouden pad of generator', 'Skill', 'Padregel', 'AGENTS.md'];
/** The place next to the ladder for dropping, simplifying or speeding up (ADR 0081 point 1); the choice list is `PLEKKEN`. */
export const PLEK_SCHRAPPEN = 'Schrappen of vereenvoudigen';
export const PLEKKEN = [PLEK_SCHRAPPEN, ...LADDER];
/** The three mandatory parts of `Onderbouwing` for `PLEK_SCHRAPPEN` (ADR 0081 point 2). */
export const ONDERBOUWING = ['Meting', 'Overname', 'Terugval'];
const KOP_PLEK = 'Voorstel voor de plek';
const KOP_ONDERBOUWING = 'Onderbouwing';
/** Text steps: the evidence is `baseline: …` or `geen baseline: <reden>` (ADR 0107, spec gedragsbaseline). */
export const TEKSTTREDEN = ['Skill', 'Padregel', 'AGENTS.md'];
/** Paths of which a baseline asks for at least one in the diff (ADR 0107 point 1): directories and exact files. */
export const TEKSTPADEN = ['.claude/agents/', '.claude/skills/', '.claude/rules/'];
const TEKSTBESTANDEN = ['AGENTS.md', 'CLAUDE.md'];
export const GEEN_ANTWOORD = '_No response_';
export const COMMENT_ONVOLLEDIG = 'Dit leerpunt volgt het sjabloon niet:';
export const COMMENT_ZONDER_BEWIJS =
  'Closed without closing evidence (ADR 0078): no merged PR with a section Leerpunt for this issue and no comment "achterhaald: <reden>".';

/** The Dutch word of a word of the concept, or the word itself (D2). @param {string} naam @param {string} woord */
const nl = (naam, woord) => canonical(naam, woord) ?? woord;

/** @param {string} waarde */
function ontquote(waarde) {
  const t = waarde.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t;
}

/**
 * The fields of `.github/ISSUE_TEMPLATE/leerpunt.yml` in the fixed layout that `leerpunt-sjabloon.test.ts` guards: per
 * field the label, whether it is mandatory and the options of a choice list. An English label or option is returned in its
 * Dutch form (D2; spec english-conversion-strings, part Z), so a form in either language checks bodies in both.
 * @param {string} tekst @returns {Veld[]}
 */
export function leesSjabloon(tekst) {
  /** @type {Veld[]} */
  const velden = [];
  let inOpties = false;
  for (const regel of tekst.split('\n')) {
    const huidig = velden.at(-1);
    if (/^ {2}- type: /.test(regel)) velden.push({ label: '', verplicht: false, opties: [] });
    else if (huidig === undefined) continue;
    else if (/^ {6}options:\s*$/.test(regel)) inOpties = true;
    else if (inOpties && /^ {8}- /.test(regel)) huidig.opties.push(ontquote(regel.replace(/^ {8}- /, '')));
    else {
      inOpties = false;
      const label = /^ {6}label: (.+)$/.exec(regel);
      if (label !== null) huidig.label = ontquote(label[1] ?? '');
      if (/^ {6}required: true\s*$/.test(regel)) huidig.verplicht = true;
    }
  }
  return velden.map(({ label, verplicht, opties }) => {
    const dutch = nl('issueFormHeading', label);
    const keuze = KEUZEWOORDEN.get(dutch);
    return { label: dutch, verplicht, opties: keuze === undefined ? opties : opties.map((optie) => nl(keuze, optie)) };
  });
}

/**
 * The `### ` headings of an issue body with their value, in order.
 * @param {string} body @returns {{ kop: string, waarde: string }[]}
 */
export function bodyKoppen(body) {
  const delen = body.replaceAll('\r\n', '\n').split(/^### /m).slice(1);
  return delen.map((deel) => {
    const [kop = '', ...rest] = deel.split('\n');
    return { kop: kop.trim(), waarde: rest.join('\n').trim() };
  });
}

/** The issue-form headings whose value is a choice with English options (AC-22), and the concept of those options. */
const KEUZEWOORDEN = new Map([
  ['Soort', 'lessonKind'],
  [KOP_PLEK, 'lessonPlace'],
]);

/**
 * The `### ` headings of an issue body with English headings, kind options and place values in their Dutch form (D2);
 * `bron` keeps the heading as written.
 * @param {string} body @returns {{ kop: string, waarde: string, bron: string }[]}
 */
function canoniekeKoppen(body) {
  return bodyKoppen(body).map(({ kop, waarde }) => {
    const dutch = nl('issueFormHeading', kop);
    const keuze = KEUZEWOORDEN.get(dutch);
    return { kop: dutch, waarde: keuze === undefined ? waarde : nl(keuze, waarde), bron: kop };
  });
}

/**
 * One error per issue-form heading given in both its Dutch and its English form (D23). The spec message names the issue
 * (`issue #<n>: …`); the check passes the number, and a caller without one (a unit test) gets `issue: …`.
 * @param {{ bron: string }[]} koppen @param {number} [nummer] @returns {string[]}
 */
function dubbeleKoppen(koppen, nummer) {
  const bronnen = new Set(koppen.map(({ bron }) => bron));
  const issue = nummer === undefined ? 'issue' : `issue #${String(nummer)}`;
  return conceptOf('issueFormHeading')
    .pairs.filter(([dutch, english]) => bronnen.has(dutch) && bronnen.has(english))
    .map(([dutch, english]) => `${issue}: heading "### ${dutch}" and "### ${english}" both present`);
}

/** @param {string} waarde */
function leeg(waarde) {
  return waarde === '' || waarde === GEEN_ANTWOORD;
}

/**
 * The errors of a lesson issue against the template (AC-5): missing heading, empty mandatory value, unknown value in a
 * choice list, wrong order. Empty = the issue holds. English headings and options count as their Dutch form; a
 * heading in both forms is an error (spec english-conversion-expand, AC-22, D23).
 * @param {string} body @param {Veld[]} velden @param {number} [nummer] the issue number for the D23 message
 * @returns {string[]}
 */
export function toetsBody(body, velden, nummer) {
  const koppen = canoniekeKoppen(body);
  const namen = koppen.map(({ kop }) => kop);
  /** @type {string[]} */
  const fouten = [];
  let vorige = -1;
  for (const veld of velden) {
    const index = namen.indexOf(veld.label);
    const gevonden = koppen[index];
    if (gevonden === undefined) {
      if (veld.verplicht) fouten.push(`missing: ${veld.label}`);
      continue;
    }
    if (index < vorige) fouten.push(`order: ${veld.label}`);
    vorige = Math.max(vorige, index);
    if (veld.verplicht && leeg(gevonden.waarde)) fouten.push(`empty: ${veld.label}`);
    else if (veld.opties.length > 0 && !leeg(gevonden.waarde) && !veld.opties.includes(gevonden.waarde))
      fouten.push(`unknown value for ${veld.label}: ${gevonden.waarde}`);
  }
  return [...dubbeleKoppen(koppen, nummer), ...fouten, ...onderbouwingFouten(koppen)];
}

/** @param {{ kop: string, waarde: string }[]} koppen @param {string} naam */
function waardeVan(koppen, naam) {
  return koppen.find(({ kop }) => kop === naam)?.waarde ?? '';
}

/** The place from an issue body, or '' (spec leerlus-herzien AC-3). @param {string} body */
export function plekVan(body) {
  return waardeVan(canoniekeKoppen(body), KOP_PLEK);
}

/** A rationale part at the start of a line, Dutch or English (`Metrics:`, `Takeover:`, `Fallback:`). */
const DEEL = new RegExp(`^${alternation('rationalePart')}`);

/**
 * With place `Schrappen of vereenvoudigen`, `Onderbouwing` must have a line `<deel>: <tekst>` per part, also after `- `
 * or with `**` or after `1. ` (spec leerlus-herzien AC-2). With another place: no requirement.
 * @param {{ kop: string, waarde: string }[]} koppen @returns {string[]}
 */
function onderbouwingFouten(koppen) {
  if (waardeVan(koppen, KOP_PLEK) !== PLEK_SCHRAPPEN) return [];
  const regels = waardeVan(koppen, KOP_ONDERBOUWING)
    .split('\n')
    .map((regel) =>
      regel
        .replace(/^\s*(?:[-*]|\d+\.)\s+/, '')
        .replaceAll('**', '')
        .trim()
        .replace(DEEL, (deel) => nl('rationalePart', deel)),
    );
  const heeft = (/** @type {string} */ deel) =>
    regels.some((regel) => regel.startsWith(`${deel}:`) && regel.slice(deel.length + 1).trim() !== '');
  return ONDERBOUWING.filter((deel) => !heeft(deel)).map((deel) => `rationale missing: ${deel}`);
}

/** @param {string[]} fouten @param {Veld[]} [velden] for a hint per choice field with an unknown value */
export function commentOnvolledig(fouten, velden = []) {
  return [COMMENT_ONVOLLEDIG, '', ...fouten.map((fout) => `- ${fout}`), ...keuzeHints(fouten, velden)].join('\n');
}

/**
 * Per choice field with an unknown value one hint with the allowed options (lesson #759): agents added an explanation
 * after the value or chose a place value as Soort, and the error line alone did not say what was allowed.
 * @param {string[]} fouten @param {Veld[]} velden @returns {string[]}
 */
function keuzeHints(fouten, velden) {
  // The error line in either language: English from toetsBody, Dutch from before phase 6 (spec
  // english-conversion-strings, D8 K1: no phase 6 part removes a Dutch form from a reader).
  const onbekend = (/** @type {string} */ f, /** @type {string} */ label) =>
    [`unknown value for ${label}: `, `onbekende waarde bij ${label}: `].some((kop) => f.startsWith(kop));
  return velden
    .filter((veld) => veld.opties.length > 0 && fouten.some((f) => onbekend(f, veld.label)))
    .map(
      (veld) =>
        `For ${veld.label} choose exactly one of: ${veld.opties.map((o) => `\`${o}\``).join(', ')}; put an explanation under Bron or Onderbouwing, not after the value.`,
    );
}

const REGEL = new RegExp(
  `^\\s*[-*]\\s+#(\\d+):\\s*${pairAlternation('lessonSection', 'trede')}\\s+(.+?);\\s*${pairAlternation('lessonSection', 'bewijs')}\\s+(.+?)\\s*$`,
);
/** `## Leerpunt` or `## Lesson`, exactly. */
const KOP_LEERPUNT = new RegExp(`^##\\s+${pairAlternation('lessonSection', 'Leerpunt')}\\s*$`);
/** The evidence forms with a value, Dutch or English: `geen test:`, `meting:`, `geen baseline:`. */
const BEWIJSVORM = (/** @type {string} */ woord) => new RegExp(`^${pairAlternation('lessonEvidence', woord)}\\s*(.*)$`);
const GEEN_TEST = BEWIJSVORM('geen test:');
const MET_METING = BEWIJSVORM('meting:');
const GEEN_BASELINE = BEWIJSVORM('geen baseline:');

/**
 * The lines from the section `## Leerpunt` of a PR description (AC-1): `- #<nr>: trede <trede>; bewijs <pad>` or
 * `- #<nr>: trede <trede>; bewijs geen test: <reden>`. The parser of the evidence job and the issue check.
 * @param {string} body @returns {Regel[]}
 */
export function leesLeerpuntSectie(body) {
  const regels = body.replaceAll('\r\n', '\n').split('\n');
  const start = regels.findIndex((regel) => KOP_LEERPUNT.test(regel));
  if (start === -1) return [];
  /** @type {Regel[]} */
  const uit = [];
  for (const regel of regels.slice(start + 1)) {
    if (/^#{1,2}\s/.test(regel)) break;
    const m = REGEL.exec(regel);
    if (m === null) continue;
    const bewijs = (m[3] ?? '').replace(/^`|`$/g, '');
    const vorm = (/** @type {RegExp} */ re) => {
      const v = re.exec(bewijs);
      return v === null ? null : (v[1] ?? '').trim();
    };
    const reden = vorm(GEEN_TEST);
    const meting = vorm(MET_METING);
    const baseline = nederlandseBaseline(vorm(/^baseline:\s*(.*)$/));
    const geenBaseline = vorm(GEEN_BASELINE);
    const zonderPad = [reden, meting, baseline, geenBaseline].some((waarde) => waarde !== null);
    uit.push({
      nummer: Number(m[1]),
      trede: nl('lessonPlace', (m[2] ?? '').trim()),
      pad: zonderPad ? null : bewijs,
      reden,
      meting,
      baseline,
      geenBaseline,
    });
  }
  return uit;
}

/** @param {string} pad */
export function soortBewijs(pad) {
  if (pad.startsWith('e2e/') || pad.endsWith('.int.test.ts')) return 'integratie';
  if (/\.test-d\.ts$/.test(pad)) return 'type';
  if (/\.test\.tsx?$/.test(pad)) return 'unit';
  return null;
}

/**
 * Checks one line against step, diff and kind of evidence (AC-2, AC-4). `geen test: <reden>` is allowed at every step
 * except the text steps when the reason names an integration or e2e test that the PR adds or changes; for Skill, Padregel
 * and AGENTS.md the evidence is `baseline:` or `geen baseline:` (spec gedragsbaseline AC-5). Returns an error or null.
 * @param {Regel} regel @param {Set<string>} diff
 */
export function regelFout(regel, diff) {
  const naam = `#${String(regel.nummer)}`;
  if (!PLEKKEN.includes(regel.trede)) return `${naam}: unknown step "${regel.trede}"`;
  if (regel.baseline !== null || regel.geenBaseline !== null) return baselineFout(regel, diff, naam);
  if (regel.trede === PLEK_SCHRAPPEN || regel.meting !== null) return metingFout(regel, naam);
  return testFout(regel, diff, naam);
}

/** @param {Regel} regel @param {Set<string>} diff @param {string} naam */
function testFout(regel, diff, naam) {
  const tekst = TEKSTTREDEN.includes(regel.trede);
  const alleen = `${naam}: at step ${regel.trede} the evidence is "baseline: …" or "geen baseline: <reden>"`;
  if (regel.reden !== null) {
    if (regel.reden === '') return `${naam}: "geen test" without a reason`;
    if (tekst) return `${alleen}, not "geen test:"`;
    const integratie = regel.reden.split(/[\s`,;()]+/).filter((woord) => soortBewijs(woord) === 'integratie');
    if (integratie.some((pad) => diff.has(pad))) return null;
    return `${naam}: "geen test" is allowed at step ${regel.trede} only with an integration or e2e test from the diff in the reason`;
  }
  if (tekst) return `${alleen}, not a test path`;
  const pad = regel.pad ?? '';
  const soort = soortBewijs(pad);
  if (soort === null || soort === 'integratie')
    return `${naam}: ${pad} is not a unit or type test (integration or e2e: "geen test: <reden>")`;
  if (soort === 'type' && regel.trede !== 'Type') return `${naam}: a type test belongs to step Type`;
  if (!diff.has(pad)) return `${naam}: ${pad} is not added or changed in the diff`;
  return null;
}

/** `zonder <a>/3, met <b>/3 (<model>)` (spec gedragsbaseline): `baselineFout` checks the counts separately. */
const BASELINE = /^zonder\s+([0-3])\/3,\s*met\s+([0-3])\/3\s*\(\s*(\S[^()]*?)\s*\)$/;

/** `zonder`/`without` at the start and `met`/`with` after the comma of a baseline value. */
const BASELINE_WOORDEN = new RegExp(
  `^${pairAlternation('lessonEvidence', 'zonder')}(?=\\s)|(?<=,\\s*)${pairAlternation('lessonEvidence', 'met')}(?=\\s)`,
  'g',
);

/**
 * A baseline value with its words in Dutch (D2), each read on its own, so `without 1/3, met 3/3 (m)` reads as
 * `zonder 1/3, met 3/3 (m)`; a value that does not then have the baseline form stays as written, for the message.
 * @param {string | null} waarde @returns {string | null}
 */
function nederlandseBaseline(waarde) {
  if (waarde === null) return null;
  const dutch = waarde.replace(BASELINE_WOORDEN, (woord) => nl('lessonEvidence', woord));
  return BASELINE.test(dutch) ? dutch : waarde;
}

/** @param {string} pad */
function isTekstpad(pad) {
  return TEKSTBESTANDEN.includes(pad) || TEKSTPADEN.some((map) => pad.startsWith(map));
}

/**
 * Checks `baseline:` and `geen baseline:` (spec gedragsbaseline AC-3, AC-5): first the step, then the reason or the form,
 * then `met`, then `zonder`, then the diff. `geen baseline:` asks only for a reason (owner decision 2026-11-22, OV-1b).
 * @param {Regel} regel @param {Set<string>} diff @param {string} naam
 */
function baselineFout(regel, diff, naam) {
  const soort = regel.baseline !== null ? 'baseline:' : 'geen baseline:';
  if (!TEKSTTREDEN.includes(regel.trede))
    return `${naam}: "${soort}" belongs only to step Skill, Padregel or AGENTS.md`;
  if (regel.geenBaseline !== null)
    return regel.geenBaseline === '' ? `${naam}: "geen baseline" without a reason` : null;
  const m = BASELINE.exec(regel.baseline ?? '');
  if (m === null)
    return `${naam}: baseline "${regel.baseline ?? ''}" does not have the form zonder <a>/3, met 3/3 (<model>)`;
  if (m[2] !== '3') return `${naam}: met ${m[2] ?? ''}/3: all three runs with the change must answer ja`;
  if (m[1] === '3')
    return `${naam}: zonder 3/3: the scenario does not reproduce; do not change the text, the owner decides on the lesson`;
  if (![...diff].some(isTekstpad))
    return `${naam}: no path under .claude/agents/, .claude/skills/, .claude/rules/, AGENTS.md or CLAUDE.md added or changed in the diff`;
  return null;
}

const SCENARIO_LABELS = ['Prompt', 'Beginstand', 'Criterium'];
/** `Prompt:` is the same in both languages; `Start state:` and `Criterion:` read as `Beginstand:` and `Criterium:`. */
const LABEL = new RegExp(`^(Prompt:|${alternation('lessonScenario')})\\s*(.*)$`);
const RUNSOORT = `${pairAlternation('lessonEvidence', 'zonder')}|${pairAlternation('lessonEvidence', 'met')}`;
const RUNANTWOORD = `${pairAlternation('lessonEvidence', 'ja')}|${pairAlternation('lessonEvidence', 'nee')}`;
const RUNREGEL = new RegExp(`^(${RUNSOORT})\\s+([1-3]):\\s*(${RUNANTWOORD})\\s*[—–-]\\s*\\S.*$`, 'i');
const RUNSTART = new RegExp(`^(?:${RUNSOORT})\\s+\\d`, 'i');
/** The Dutch run word of a run-line word in any case (`Without` → `zonder`, `yes` → `ja`). @param {string | undefined} woord */
const runWoord = (woord) => nl('lessonEvidence', (woord ?? '').toLowerCase());

/** A line without bullet, number or `**` (like `onderbouwingFouten`). @param {string} regel */
function kaal(regel) {
  return regel
    .replace(/^\s*(?:[-*]|\d+\.)\s+/, '')
    .replaceAll('**', '')
    .trim();
}

/**
 * The lines of the block `### Scenario #<nr>` inside `## Leerpunt`, up to the next heading of level 1 to 3, or null.
 * @param {string} body @param {number} nummer @returns {string[] | null}
 */
function scenarioBlok(body, nummer) {
  const regels = body.replaceAll('\r\n', '\n').split('\n');
  const start = regels.findIndex((regel) => KOP_LEERPUNT.test(regel));
  if (start === -1) return null;
  const sectie = regels.slice(start + 1);
  const eind = sectie.findIndex((regel) => /^#{1,2}\s/.test(regel));
  const binnen = eind === -1 ? sectie : sectie.slice(0, eind);
  const kop = binnen.findIndex((regel) => {
    const m = /^###\s+Scenario\s+#(\d+)\s*$/.exec(regel);
    return m !== null && Number(m[1]) === nummer;
  });
  if (kop === -1) return null;
  const rest = binnen.slice(kop + 1);
  const volgende = rest.findIndex((regel) => /^#{1,3}\s/.test(regel));
  return (volgende === -1 ? rest : rest.slice(0, volgende)).map(kaal);
}

/** The labels without a value: a value runs on up to the next label or the first run line. @param {string[]} blok */
function legeLabels(blok) {
  /** @type {Map<string, string>} */
  const waarden = new Map();
  let huidig = '';
  for (const regel of blok) {
    const label = LABEL.exec(regel);
    if (label !== null) {
      huidig = nl('lessonScenario', label[1] ?? '').slice(0, -1);
      waarden.set(huidig, label[2] ?? '');
    } else if (RUNSTART.test(regel)) huidig = '';
    else if (huidig !== '') waarden.set(huidig, `${waarden.get(huidig) ?? ''} ${regel}`);
  }
  return SCENARIO_LABELS.filter((label) => (waarden.get(label) ?? '').trim() === '');
}

/**
 * The number of yes per kind from exactly one run line per `zonder 1-3` and `met 1-3`, or null when that does not hold.
 * @param {string[]} blok @returns {{ zonder: number, met: number } | null}
 */
function runTellingen(blok) {
  const kandidaten = blok.filter((regel) => RUNSTART.test(regel));
  const runs = kandidaten.map((regel) => RUNREGEL.exec(regel));
  if (kandidaten.length !== 6 || runs.some((m) => m === null)) return null;
  // One run in both languages (`zonder 1:` and `without 1:`) is one key twice: the Dutch duplicate error (AC-21).
  const sleutels = new Set(runs.map((m) => `${runWoord(m?.[1])} ${m?.[2] ?? ''}`));
  if (sleutels.size !== 6) return null;
  const ja = (/** @type {string} */ soort) =>
    runs.filter((m) => runWoord(m?.[1]) === soort && runWoord(m?.[3]) === 'ja').length;
  return { zonder: ja('zonder'), met: ja('met') };
}

/**
 * Checks the scenario block for a `baseline:` line (spec gedragsbaseline AC-4): first the heading, then the labels (one
 * error per label), then the run lines, then the counts against the evidence line.
 * @param {string} body @param {Regel} regel @returns {string[]}
 */
export function scenarioFout(body, regel) {
  const naam = `#${String(regel.nummer)}`;
  const blok = scenarioBlok(body, regel.nummer);
  if (blok === null) return [`${naam}: no block "### Scenario ${naam}" in the section ## Leerpunt`];
  const leeg = legeLabels(blok);
  if (leeg.length > 0) return leeg.map((label) => `${naam}: scenario without ${label}`);
  const tel = runTellingen(blok);
  if (tel === null) return [`${naam}: scenario does not have exactly one run line for zonder 1-3 and met 1-3`];
  const m = BASELINE.exec(regel.baseline ?? '');
  const a = Number(m?.[1] ?? '0');
  const b = Number(m?.[2] ?? '0');
  if (tel.zonder === a && tel.met === b) return [];
  return [
    `${naam}: run lines give zonder ${String(tel.zonder)}/3, met ${String(tel.met)}/3; the evidence line says zonder ${String(a)}/3, met ${String(b)}/3`,
  ];
}

/** `<voor> → <na> (<bron>)`: before and after start with a digit, the source is not empty (spec leerlus-herzien AC-3). */
const METING = /^\d[^→>]*?\s*(?:→|->)\s*\d[^→>]*\(\s*\S[^()]*\)\s*$/;

/** @param {Regel} regel @param {string} naam */
function metingFout(regel, naam) {
  if (regel.trede !== PLEK_SCHRAPPEN) return `${naam}: "meting:" belongs only to step ${PLEK_SCHRAPPEN}`;
  if (regel.meting === null) return `${naam}: at ${PLEK_SCHRAPPEN} the evidence is "meting: <voor> → <na> (<bron>)"`;
  if (!METING.test(regel.meting))
    return `${naam}: meting "${regel.meting}" does not have the form <voor> → <na> (<bron>), with numbers before and after`;
  return null;
}

/**
 * The plan of the evidence job (AC-1, AC-2, AC-4): which lessons the PR closes, whether each has a valid line, and which
 * test files run on base and head.
 * With step `Schrappen of vereenvoudigen` the issue itself must have that place (spec leerlus-herzien AC-3).
 * @param {{ gesloten: { nummer: number, labels: string[], body?: string }[], body: string, diff: string[] }} invoer
 */
export function bewijsPlan({ gesloten, body, diff }) {
  const issues = gesloten.filter(({ labels }) => labels.includes('leerpunt'));
  const leerpunten = issues.map(({ nummer }) => nummer);
  const regels = leesLeerpuntSectie(body);
  const set = new Set(diff);
  /** @type {string[]} */
  const fouten = [];
  /** @type {{ pad: string, soort: string }[]} */
  const runs = [];
  for (const nummer of leerpunten) {
    const regel = regels.find((r) => r.nummer === nummer);
    if (regel === undefined) {
      fouten.push(`#${String(nummer)}: no line "- #${String(nummer)}: …" in the section ## Leerpunt`);
      continue;
    }
    const issueBody = issues.find((issue) => issue.nummer === nummer)?.body ?? '';
    const fout =
      regelFout(regel, set) ??
      (regel.trede === PLEK_SCHRAPPEN && plekVan(issueBody) !== PLEK_SCHRAPPEN
        ? `#${String(nummer)}: the issue has another place than ${PLEK_SCHRAPPEN}`
        : null);
    if (fout !== null) fouten.push(fout);
    else if (regel.baseline !== null) fouten.push(...scenarioFout(body, regel));
    else if (regel.pad !== null && !runs.some((run) => run.pad === regel.pad))
      runs.push({ pad: regel.pad, soort: soortBewijs(regel.pad) ?? 'unit' });
  }
  // Lesson #717: a line for an issue that the PR does not close runs no trial and does not close the issue at the merge.
  const sluit = new Set(gesloten.map(({ nummer }) => nummer));
  for (const { nummer } of regels.filter((r) => !sluit.has(r.nummer)))
    fouten.push(
      `#${String(nummer)}: is in ## Leerpunt, but the PR does not close it; add "Closes #${String(nummer)}" to the description`,
    );
  return { leerpunten, fouten, runs };
}

/** @param {unknown} test */
function isAssertie(test) {
  const melding = String(lijst(veld(test, 'failureMessages'))[0] ?? '');
  return /^AssertionError\b/.test(melding);
}

/**
 * Result of one vitest run from the JSON report, only for the evidence file (vitest filters on a substring, so
 * `a.test.ts` also takes `a.test.tsx`). A failed test counts as an assertion only with an `AssertionError`; every other
 * error is a load error. So a missing export on the base (`TypeError: … is not a function`, vite gives `undefined`
 * instead of an import error) does not count as evidence (spec edge case "nieuwe helper die op de basis niet bestaat").
 * @param {unknown} verslag @param {string} pad @returns {RunUitslag}
 */
export function leesVitest(verslag, pad) {
  const resultaten = lijst(veld(verslag, 'testResults')).filter((r) => {
    const naam = String(veld(r, 'name') ?? '').replaceAll('\\', '/');
    return naam === pad || naam.endsWith(`/${pad}`);
  });
  let assertieFouten = 0;
  let geslaagd = 0;
  let laadFout = resultaten.length === 0;
  for (const bestand of resultaten) {
    const tests = lijst(veld(bestand, 'assertionResults'));
    geslaagd += tests.filter((a) => veld(a, 'status') === 'passed').length;
    const gefaald = tests.filter((a) => veld(a, 'status') === 'failed');
    const asserties = gefaald.filter(isAssertie).length;
    assertieFouten += asserties;
    if (asserties < gefaald.length || (veld(bestand, 'status') === 'failed' && gefaald.length === 0)) laadFout = true;
  }
  // Everything skipped is not green: at least one test must really pass.
  if (!laadFout && assertieFouten === 0 && geslaagd === 0) laadFout = true;
  return { status: laadFout ? 'laadfout' : assertieFouten > 0 ? 'rood' : 'groen', assertieFouten, laadFout };
}

/** tsc codes for a missing file or a missing export: no evidence (AC-3). */
export const TYPE_LAADFOUT = /\berror TS(2305|2307|2614|2724|2792|6053)\b/;

/** tsc codes of an unusable project configuration (path does not exist, unreadable, no input): no evidence (#814). */
const TYPE_CONFIGFOUT = new Set(['5058', '5083', '18003']);

/**
 * Result of a type test from the exit status and output of `tsc` (AC-3): 0 is green; a missing file or a missing export
 * is a load error; a compiler that did not start, an output without an `error TS` diagnostic or only configuration
 * errors too (lesson #814); every other compile error is red.
 * @param {number | null} status @param {string} uitvoer @returns {RunUitslag}
 */
export function typeUitslag(status, uitvoer) {
  if (status === 0) return { status: 'groen', assertieFouten: 0, laadFout: false };
  const laadfout = { status: 'laadfout', assertieFouten: 0, laadFout: true };
  if (status === null || TYPE_LAADFOUT.test(uitvoer)) return laadfout;
  const codes = [...uitvoer.matchAll(/\berror TS(\d+)\b/g)].map(([, code = '']) => code);
  if (codes.every((code) => TYPE_CONFIGFOUT.has(code))) return laadfout;
  return { status: 'rood', assertieFouten: 1, laadFout: false };
}

/**
 * The verdict on one evidence file (AC-3): on the base red on an assertion (for a type test: red), on the head green.
 * @param {{ pad: string, soort: string }} run @param {{ basis: RunUitslag, head: RunUitslag }} uitslag
 * @returns {string | null} error or null
 */
export function runOordeel(run, { basis, head }) {
  const beide = `base ${basis.status}, head ${head.status}`;
  if (head.status !== 'groen') return `${run.pad}: fails on the head (${beide})`;
  if (basis.status === 'groen') return `${run.pad}: also passes on the base (${beide})`;
  if (basis.laadFout)
    return `${run.pad}: fails on the base on loading, not on an assertion (${beide}); if the evidence test imports something that is not on the base yet, put a new helper in the test file itself (spec leerlus-bewijs, lesson #892)`;
  return null;
}

/** @typedef {{ body: string, association: string, id?: unknown }} Comment */

/**
 * The GitHub id of one element of `leerpunt.accounts` (spec leerlus-bewijs AC-22), or null when the element is not
 * exactly `{ id: <positief geheel getal>, login: <tekst> }`.
 * @param {unknown} element @returns {number | null}
 */
function accountId(element) {
  if (typeof element !== 'object' || element === null || Array.isArray(element)) return null;
  if (Object.keys(element).sort().join(',') !== 'id,login') return null;
  const id = veld(element, 'id');
  if (typeof veld(element, 'login') !== 'string' || typeof id !== 'number') return null;
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * The owner ids from `leerpunt.accounts` of .claude/gates.json (AC-22), or null when the list is missing, empty or has
 * one invalid element. Shared by the issue check (fail closed) and `check-docs` (shape rule).
 * @param {unknown} accounts @returns {Set<number> | null}
 */
export function eigenaarIds(accounts) {
  if (!Array.isArray(accounts) || accounts.length === 0) return null;
  /** @type {Set<number>} */
  const ids = new Set();
  for (const element of accounts) {
    const id = accountId(element);
    if (id === null) return null;
    ids.add(id);
  }
  return ids;
}

/**
 * Does this comment count as one from an owner account (AC-22)? Only `id` (`user.id`) decides; `association` does not.
 * @param {Set<number> | null} ids from `eigenaarIds` @param {Comment} comment
 */
export function vanEigenaar(ids, comment) {
  return ids !== null && typeof comment.id === 'number' && ids.has(comment.id);
}

/** `achterhaald: <reden>` or `outdated: <reden>` (spec english-conversion-expand, AC-22), in any case. */
const ACHTERHAALD = new RegExp(`^\\s*${pairAlternation('ownerComment', 'achterhaald:')}\\s*\\S`, 'i');

/**
 * The close verdict (AC-6): a merged PR that closes the issue with a line for this number in `## Leerpunt`, or a comment
 * `achterhaald: <reden>` from an owner account in `accounts` (AC-22).
 * @param {number} nummer
 * @param {{ prs: { merged: boolean, body: string }[], comments: Comment[], accounts?: unknown }} bron
 * @returns {'bewijs' | 'achterhaald' | 'zonder-bewijs'}
 */
export function sluitOordeel(nummer, { prs, comments, accounts }) {
  const metBewijs = prs.some(
    ({ merged, body }) => merged && leesLeerpuntSectie(body).some((regel) => regel.nummer === nummer),
  );
  if (metBewijs) return 'bewijs';
  const ids = eigenaarIds(accounts);
  const achterhaald = comments.some((c) => ACHTERHAALD.test(c.body) && vanEigenaar(ids, c));
  return achterhaald ? 'achterhaald' : 'zonder-bewijs';
}

/**
 * The `data` part of a GraphQL response, or an error. On an error GitHub often gives HTTP 200 with `errors`; without this
 * check missing data would count as an empty list and a mandatory check would pass silently.
 * @param {unknown} antwoord @param {string[]} pad keys under `data` that must be there @returns {unknown}
 */
export function graphqlData(antwoord, pad) {
  const fouten = lijst(veld(antwoord, 'errors'));
  if (fouten.length > 0)
    throw new Error(`GraphQL: ${fouten.map((f) => String(veld(f, 'message') ?? 'fout')).join('; ')}`);
  let deel = veld(antwoord, 'data');
  for (const sleutel of pad) {
    deel = veld(deel, sleutel);
    if (typeof deel !== 'object' || deel === null) throw new Error(`GraphQL: no ${sleutel} in the response`);
  }
  return veld(antwoord, 'data');
}

/**
 * A vitest result together with the exit status: green counts only with status 0. A run that fails without a failed
 * assertion (e.g. an unhandled error) is no evidence on the base and no green on the head: load error.
 * @param {RunUitslag} uitslag @param {number | null} status @returns {RunUitslag}
 */
export function metExit(uitslag, status) {
  return status !== 0 && uitslag.status === 'groen' ? { ...uitslag, status: 'laadfout', laadFout: true } : uitslag;
}

/** @param {unknown} waarde @returns {unknown[]} */
export function lijst(waarde) {
  return Array.isArray(waarde) ? waarde : [];
}
