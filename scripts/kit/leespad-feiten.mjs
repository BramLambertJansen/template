// The facts calls of a reading path (meting-stuurt/AC-4): derived from the files of the scenario itself, so a new call
// counts by itself. Counts: every injection !`node scripts/kit/feiten.mjs <secties>` and the first call in backticks in
// a line that starts with "1. Begin met de feiten" (agent files) or "- Begin met taakrelevante feiten" (AGENTS.md).
// A shared agent keeps the call in its last section: then the line "- Facts:" counts for the step (shared-agents/AC-12).
// `hoofdstuk <n>` and a bare call do not count (leespad.mjs counts the rulebook itself). The sections of all calls
// together count once; one `--alle` applies to the whole. `specs`, `adr` and `fase` come from the reader (worktree or
// base), the sections from code and the line `volgende` of `adr` always from the worktree, so they drop out of the
// difference with the base.
// Tested in test/rails/meting-stuurt-leespad.test.ts.
import { Buffer } from 'node:buffer';
import { canonical, pairAlternation } from '../../rails/hooks/lib/bilingual.mjs';

const INJECTIE = /!`node scripts\/kit\/feiten\.mjs([^`]*)`/g;
const AANROEP = /`node scripts\/kit\/feiten\.mjs([^`]*)`/;
// The facts line in Dutch or English, from the shared word table (spec english-conversion-expand, AC-45).
const BEGIN = new RegExp(
  `^(?:\\d+\\. ${pairAlternation('factsStart', 'Begin met de feiten')}|- ${pairAlternation('factsStart', 'Begin met taakrelevante feiten')})`,
);
/** The line of the last section of a shared agent that holds the call of its facts step. */
const FACTS_LINE = /^- Facts: /;

/** @typedef {{ secties: string[], alle: boolean }} Aanroep */
/** @typedef {import('./feiten-secties.mjs').Lezer} Lezer */

/**
 * A word of a call in its Dutch form (D2, english-conversion-expand/AC-37): an English section, subcommand or flag
 * counts as the Dutch one, so the English copy gives the same result. Every other word stays as it is.
 * @param {string} woord
 */
const nederlands = (woord) => canonical(woord.startsWith('-') ? 'factsFlags' : 'factsSubcommands', woord) ?? woord;

/** A recognised call; `hoofdstuk <n>` and a bare call count as recognised, without sections. @param {string} args @returns {Aanroep} */
function aanroep(args) {
  const woorden = args.trim().split(/\s+/).filter(Boolean).map(nederlands);
  if (woorden[0] === 'hoofdstuk') return { secties: [], alle: false };
  return { secties: woorden.filter((woord) => !woord.startsWith('-')), alle: woorden.includes('--alle') };
}

/**
 * The calls in a text, and the lines that ask for a call but yield none (a call outside backticks).
 * @param {string} tekst
 * @returns {{ aanroepen: Aanroep[], zonder: number[] }}
 */
export function feitenAanroepen(tekst) {
  /** @type {Aanroep[]} */
  const aanroepen = [];
  /** @type {number[]} */
  const zonder = [];
  const regels = tekst.split('\n');
  const sectie = regels.find((regel) => FACTS_LINE.test(regel)) ?? '';
  regels.forEach((regel, index) => {
    const injecties = [...regel.matchAll(INJECTIE)].map(([, args = '']) => aanroep(args));
    const begin = BEGIN.test(regel) ? (AANROEP.exec(regel) ?? AANROEP.exec(sectie)) : null;
    const gevonden = [...injecties, ...(begin === null ? [] : [aanroep(begin[1] ?? '')])];
    const vraagt = BEGIN.test(regel) || regel.includes('!`node scripts/kit/feiten');
    for (const a of gevonden) if (a.secties.length > 0) aanroepen.push(a);
    if (vraagt && gevonden.length === 0) zonder.push(index + 1);
  });
  return { aanroepen, zonder };
}

/**
 * The merged call of a scenario over its files, in order of first appearance.
 * @param {readonly string[]} paden @param {(pad: string) => string | Buffer | null} lees
 * @returns {Aanroep & { zonder: string[] }}
 */
export function scenarioFeiten(paden, lees) {
  /** @type {Set<string>} */
  const secties = new Set();
  let alle = false;
  /** @type {string[]} */
  const zonder = [];
  for (const pad of paden) {
    const inhoud = lees(pad);
    if (inhoud === null) continue;
    const uit = feitenAanroepen(inhoud.toString());
    for (const a of uit.aanroepen) {
      for (const sectie of a.secties) secties.add(sectie);
      alle ||= a.alle;
    }
    zonder.push(...uit.zonder.map((regel) => `${pad}:${String(regel)}`));
  }
  return { secties: [...secties], alle, zonder };
}

/**
 * The worktree side of the facts (sections from code and the next ADR number), computed once and shared by worktree and
 * base. An error comes back as a reason, never as 0 bytes.
 */
export function werkmapCode() {
  /** @type {Map<string, Promise<unknown>>} */
  const cache = new Map();
  /** @param {string} sleutel @param {() => Promise<unknown>} maak */
  const eens = (sleutel, maak) => {
    if (!cache.has(sleutel)) cache.set(sleutel, maak());
    return /** @type {Promise<unknown>} */ (cache.get(sleutel));
  };
  return {
    /** @param {string} naam */
    sectie: (naam) =>
      eens(naam, async () => {
        const { codeSecties } = await import('./feiten-secties.mjs');
        const laad = codeSecties[naam];
        if (laad === undefined) throw new Error(`onbekende sectie ${naam}`);
        const { kop, inhoud } = await laad();
        return kop === undefined ? { inhoud } : { kop, inhoud };
      }),
    /** @param {boolean} alle */
    volgende: (alle) =>
      eens(`volgende:${String(alle)}`, async () => {
        const { gereserveerdeAdrNummers, lezerSecties, werkmap } = await import('./feiten-secties.mjs');
        const adr = lezerSecties(werkmap, { alle, gereserveerd: await gereserveerdeAdrNummers() }).adr();
        return /** @type {{ volgende: string }} */ (adr).volgende;
      }),
  };
}

/**
 * Bytes of the facts output of a call, as `node scripts/kit/feiten.mjs <secties>` prints it.
 * @param {Aanroep} a @param {Lezer} lezer @param {ReturnType<typeof werkmapCode>} code
 * @returns {Promise<{ bytes: number } | { bytes: null, reden: string }>}
 */
export async function feitenBytes({ secties, alle }, lezer, code) {
  if (secties.length === 0) return { bytes: 0 };
  try {
    const [{ specsTekst, toText }, { lezerSecties, LEZER_SECTIES }] = await Promise.all([
      import('./feiten-tekst.mjs'),
      import('./feiten-secties.mjs'),
    ]);
    const volgende = secties.includes('adr') ? String(await code.volgende(alle)) : undefined;
    const uitLezer = lezerSecties(lezer, { alle, ...(volgende === undefined ? {} : { volgende }) });
    const delen = await Promise.all(
      secties.map(async (naam) => {
        const eigen = /** @type {Record<string, () => unknown>} */ (uitLezer)[naam];
        // The text form of `specs` shows only name and status, as feiten.mjs prints it (ADR 0104).
        if (LEZER_SECTIES.some((s) => s === naam) && eigen !== undefined)
          return { naam, inhoud: naam === 'specs' ? specsTekst(eigen()) : eigen() };
        return { naam, .../** @type {{ kop?: string, inhoud: unknown }} */ (await code.sectie(naam)) };
      }),
    );
    // console.info in feiten.mjs ends with a line break.
    return { bytes: Buffer.byteLength(`${toText(delen)}\n`) };
  } catch (fout) {
    return { bytes: null, reden: fout instanceof Error ? fout.message : String(fout) };
  }
}
