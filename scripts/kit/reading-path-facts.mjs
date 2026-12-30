// The facts calls of a reading path (meting-stuurt/AC-4): derived from the files of the scenario itself, so a new call
// counts by itself. Counts: every injection !`node scripts/kit/facts.mjs <secties>` and the first call in backticks in
// a line that starts with "1. Begin met de feiten" (agent files) or "- Begin met taakrelevante feiten" (AGENTS.md).
// A shared agent keeps the call in its last section: then the line "- Facts:" counts for the step (shared-agents/AC-12).
// `hoofdstuk <n>` and a bare call do not count (reading-path.mjs counts the rulebook itself). The sections of all calls
// together count once; one `--all` applies to the whole. `specs`, `adr` and `phase` come from the reader (worktree or
// base), the sections from code and the line `next` of `adr` always from the worktree, so they drop out of the
// difference with the base.
// Tested in test/rails/metrics-steer-reading-path.test.ts.
import { Buffer } from 'node:buffer';
import { canonical, pairAlternation } from '../../rails/hooks/lib/bilingual.mjs';

// Under both names: the base of a comparison can be from before the rename.
const INJECTION = /!`node scripts\/kit\/(?:facts|feiten)\.mjs([^`]*)`/g;
const CALL = /`node scripts\/kit\/(?:facts|feiten)\.mjs([^`]*)`/;
const INJECTION_START = /!`node scripts\/kit\/(?:facts|feiten)/;
// The facts line in Dutch or English, from the shared word table (spec english-conversion-expand, AC-45).
const BEGIN = new RegExp(
  `^(?:\\d+\\. ${pairAlternation('factsStart', 'Begin met de feiten')}|- ${pairAlternation('factsStart', 'Begin met taakrelevante feiten')})`,
);
/** The line of the last section of a shared agent that holds the call of its facts step. */
const FACTS_LINE = /^- Facts: /;

/** @typedef {{ sections: string[], all: boolean }} Call */
/** @typedef {import('./facts-sections.mjs').Reader} Reader */

/**
 * A word of a call in its Dutch form (D2, english-conversion-expand/AC-37): an English section, subcommand or flag
 * counts as the Dutch one, so the English copy gives the same result. Every other word stays as it is.
 * @param {string} word
 */
const dutch = (word) => canonical(word.startsWith('-') ? 'factsFlags' : 'factsSubcommands', word) ?? word;

/** A recognised call; `hoofdstuk <n>` and a bare call count as recognised, without sections. @param {string} args @returns {Call} */
function call(args) {
  const words = args.trim().split(/\s+/).filter(Boolean).map(dutch);
  if (words[0] === 'hoofdstuk') return { sections: [], all: false };
  return { sections: words.filter((word) => !word.startsWith('-')), all: words.includes('--alle') };
}

/**
 * The calls in a text, and the lines that ask for a call but yield none (a call outside backticks).
 * @param {string} text
 * @returns {{ calls: Call[], without: number[] }}
 */
export function factsCalls(text) {
  /** @type {Call[]} */
  const calls = [];
  /** @type {number[]} */
  const without = [];
  const lines = text.split('\n');
  const section = lines.find((line) => FACTS_LINE.test(line)) ?? '';
  lines.forEach((line, index) => {
    const injections = [...line.matchAll(INJECTION)].map(([, args = '']) => call(args));
    const begin = BEGIN.test(line) ? (CALL.exec(line) ?? CALL.exec(section)) : null;
    const found = [...injections, ...(begin === null ? [] : [call(begin[1] ?? '')])];
    const asks = BEGIN.test(line) || INJECTION_START.test(line);
    for (const a of found) if (a.sections.length > 0) calls.push(a);
    if (asks && found.length === 0) without.push(index + 1);
  });
  return { calls, without };
}

/**
 * The merged call of a scenario over its files, in order of first appearance.
 * @param {readonly string[]} paths @param {(path: string) => string | Buffer | null} read
 * @returns {Call & { without: string[] }}
 */
export function scenarioFacts(paths, read) {
  /** @type {Set<string>} */
  const sections = new Set();
  let all = false;
  /** @type {string[]} */
  const without = [];
  for (const path of paths) {
    const content = read(path);
    if (content === null) continue;
    const out = factsCalls(content.toString());
    for (const a of out.calls) {
      for (const section of a.sections) sections.add(section);
      all ||= a.all;
    }
    without.push(...out.without.map((line) => `${path}:${String(line)}`));
  }
  return { sections: [...sections], all, without };
}

/**
 * The worktree side of the facts (sections from code and the next ADR number), computed once and shared by worktree and
 * base. An error comes back as a reason, never as 0 bytes.
 */
export function worktreeCode() {
  /** @type {Map<string, Promise<unknown>>} */
  const cache = new Map();
  /** @param {string} key @param {() => Promise<unknown>} make */
  const once = (key, make) => {
    if (!cache.has(key)) cache.set(key, make());
    return /** @type {Promise<unknown>} */ (cache.get(key));
  };
  return {
    /** @param {string} name */
    section: (name) =>
      once(name, async () => {
        const { codeSections } = await import('./facts-sections.mjs');
        const load = codeSections[name];
        if (load === undefined) throw new Error(`onbekende sectie ${name}`);
        const { heading, content } = await load();
        return heading === undefined ? { content } : { heading, content };
      }),
    /** @param {boolean} all */
    next: (all) =>
      once(`next:${String(all)}`, async () => {
        const { reservedAdrNumbers, readerSections, worktree } = await import('./facts-sections.mjs');
        const adr = readerSections(worktree, { all, reserved: await reservedAdrNumbers() }).adr();
        return /** @type {{ next: string }} */ (adr).next;
      }),
  };
}

/**
 * Bytes of the facts output of a call, as `node scripts/kit/facts.mjs <secties>` prints it.
 * @param {Call} a @param {Reader} reader @param {ReturnType<typeof worktreeCode>} code
 * @returns {Promise<{ bytes: number } | { bytes: null, reason: string }>}
 */
export async function factsBytes({ sections, all }, reader, code) {
  if (sections.length === 0) return { bytes: 0 };
  try {
    const [{ specsText, toText }, { readerSections, READER_SECTIONS }] = await Promise.all([
      import('./facts-text.mjs'),
      import('./facts-sections.mjs'),
    ]);
    const next = sections.includes('adr') ? String(await code.next(all)) : undefined;
    const fromReader = readerSections(reader, { all, ...(next === undefined ? {} : { next }) });
    const parts = await Promise.all(
      sections.map(async (name) => {
        const own = /** @type {Record<string, () => unknown>} */ (fromReader)[name];
        // The text form of `specs` shows only name and status, as facts.mjs prints it (ADR 0104).
        if (READER_SECTIONS.some((s) => s === name) && own !== undefined)
          return { name, content: name === 'specs' ? specsText(own()) : own() };
        return { name, .../** @type {{ heading?: string, content: unknown }} */ (await code.section(name)) };
      }),
    );
    // console.info in facts.mjs ends with a line break.
    return { bytes: Buffer.byteLength(`${toText(parts)}\n`) };
  } catch (error) {
    return { bytes: null, reason: error instanceof Error ? error.message : String(error) };
  }
}
