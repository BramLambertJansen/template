// Learning loop with evidence (ADR 0078, spec leerlus-bewijs; ADR 0081, spec leerlus-herzien): pure functions for the
// issue check (AC-5, AC-6) and the close verdict it gives from the section `## Leerpunt` in a PR description. Without
// dependencies: the workflow `leerpunt` runs this from main without install, like the guard (only `node:` and relative
// imports).
// English GitHub text (spec english-conversion-expand, deel H, AC-21/AC-22) is read through the shared word table and
// mapped to its Dutch form before any comparison (D2): returned values and messages stay Dutch.
import { alternation, canonical, conceptOf, pairAlternation } from '../../rails/hooks/lib/bilingual.mjs';
import { veld } from './veld.mjs';

export { veld } from './veld.mjs';

/** @typedef {{ label: string, verplicht: boolean, opties: string[] }} Veld */

export const LADDER = ['Type', 'Check', 'Gouden pad of generator', 'Skill', 'Padregel', 'AGENTS.md'];
/** The place next to the ladder for dropping, simplifying or speeding up (ADR 0081 point 1); the choice list is `PLEKKEN`. */
export const PLEK_SCHRAPPEN = 'Schrappen of vereenvoudigen';
export const PLEKKEN = [PLEK_SCHRAPPEN, ...LADDER];
/** The three mandatory parts of `Onderbouwing` for `PLEK_SCHRAPPEN` (ADR 0081 point 2). */
export const ONDERBOUWING = ['Meting', 'Overname', 'Terugval'];
const KOP_PLEK = 'Voorstel voor de plek';
const KOP_ONDERBOUWING = 'Onderbouwing';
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
  `^\\s*[-*]\\s+#(\\d+):\\s*${pairAlternation('lessonSection', 'trede')}\\s+.+?;\\s*${pairAlternation('lessonSection', 'bewijs')}\\s+.+?\\s*$`,
);
/** `## Leerpunt` or `## Lesson`, exactly. */
const KOP_LEERPUNT = new RegExp(`^##\\s+${pairAlternation('lessonSection', 'Leerpunt')}\\s*$`);

/**
 * The lines from the section `## Leerpunt` of a PR description: `- #<nr>: trede <trede>; bewijs <evidence>`, for the
 * issue check.
 * @param {string} body @returns {{ nummer: number }[]}
 */
export function leesLeerpuntSectie(body) {
  const regels = body.replaceAll('\r\n', '\n').split('\n');
  const start = regels.findIndex((regel) => KOP_LEERPUNT.test(regel));
  if (start === -1) return [];
  /** @type {{ nummer: number }[]} */
  const uit = [];
  for (const regel of regels.slice(start + 1)) {
    if (/^#{1,2}\s/.test(regel)) break;
    const m = REGEL.exec(regel);
    if (m !== null) uit.push({ nummer: Number(m[1]) });
  }
  return uit;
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

/** @param {unknown} waarde @returns {unknown[]} */
export function lijst(waarde) {
  return Array.isArray(waarde) ? waarde : [];
}
