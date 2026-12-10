// Spec agent-recepten: the recipe card docs/operations/recepten.md as the facts section `recepten` and as the source for
// the check docs:recept-rolhek (recept-rolhek.mjs). Pure: the caller reads the file.

import { canonical, pairAlternation } from '../../rails/hooks/lib/bilingual.mjs';

export const KAART = 'docs/operations/recepten.md';
// Each column takes only its own Dutch or English word from the shared word table (spec english-conversion-expand, deel J).
const KOP = new RegExp(
  `^\\|\\s*${pairAlternation('recipeTable', 'Taak')}\\s*\\|\\s*${pairAlternation('recipeTable', 'Lokaal')}\\s*\\|\\s*Cloud\\s*\\|\\s*$`,
);
const SCHEIDING = /^\|[\s:|-]+\|\s*$/;

/** @typedef {{ taak: string, lokaal: string, cloud: string, regel: number }} Rij */
/** @typedef {{ json: unknown, kop: string, inhoud: unknown }} Sectie */

/**
 * The cells of a table line, as in GFM: only a `|` without a `\` before it separates; `\|` becomes a literal `|`.
 * @param {string} regel @returns {string[]}
 */
export function cellen(regel) {
  const binnen = regel
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '');
  return binnen.split(/(?<!\\)\|/).map((cel) => cel.replace(/\\\|/g, '|').trim());
}

/**
 * The rows of the card with their line number (1-based); `idem` in Cloud is the value of Lokaal. Without a heading no rows.
 * @param {string} tekst @returns {Rij[]}
 */
export function kaartRijen(tekst) {
  const regels = tekst.split('\n');
  const start = regels.findIndex((regel) => KOP.test(regel));
  if (start === -1) return [];
  /** @type {Rij[]} */
  const rijen = [];
  for (let index = start + 1; index < regels.length; index += 1) {
    const regel = regels[index] ?? '';
    if (!regel.trimStart().startsWith('|')) break;
    if (SCHEIDING.test(regel)) continue;
    const [taak = '', lokaal = '', cloud = ''] = cellen(regel);
    rijen.push({ taak, lokaal, cloud: canonical('recipeTable', cloud) === 'idem' ? lokaal : cloud, regel: index + 1 });
  }
  return rijen;
}

/** @param {string} tekst @returns {{ taak: string, lokaal: string, cloud: string }[]} */
export function receptRijen(tekst) {
  return kaartRijen(tekst).map(({ taak, lokaal, cloud }) => ({ taak, lokaal, cloud }));
}

/**
 * The facts section: per row the cell of the current runtime, with `alle` both columns.
 * @param {string | null} tekst @param {{ cloud: boolean, alle: boolean }} opties @returns {Sectie}
 */
export function receptenSectie(tekst, { cloud, alle }) {
  const kop = `runtime ${cloud ? 'cloud' : 'lokaal'} (CLAUDE_CODE_REMOTE); source ${KAART}; --alle shows both columns`;
  const rijen = tekst === null ? [] : receptRijen(tekst);
  /** @type {unknown[]} */
  let inhoud;
  if (tekst === null) inhoud = [`${KAART} is missing`];
  else if (rijen.length === 0) inhoud = [`${KAART}: no table with | Taak | Lokaal | Cloud |`];
  else inhoud = alle ? rijen : rijen.map((rij) => ({ taak: rij.taak, commando: cloud ? rij.cloud : rij.lokaal }));
  return { json: inhoud, kop, inhoud };
}
