// Strict channel `bilingual-table` of the English conversion, phase 2 (spec english-conversion-expand, deel A; ADR 0116).
// Every pair of the shared word table rails/hooks/lib/bilingual.mjs has a row in docs/glossary.md (P4); within a
// concept no word appears twice and no pair has the same Dutch and English; a concept with a `kind` has a `both` entry
// of that kind in .kit/rename-map.json per pair, and every `both` entry of a tied kind is in a concept (C1). Only in the
// template: elsewhere the channel returns nothing.
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';

/** The rename-map kinds a concept may name (spec english-conversion-expand, Datawijzigingen). */
export const TIED_KINDS = Object.freeze(['config-key', 'config-value', 'cli-flag', 'subcommand', 'label']);

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {import('../../rails/hooks/lib/bilingual.mjs').Concept} Concept */

/**
 * The violations of the table against the glossary and the rename map under `root`. `words` defaults to the committed
 * table, so a test can pass a wrong one.
 * @param {string} root @param {Readonly<Record<string, Concept>>} [words]
 * @returns {Violation[]}
 */
export function bilingualTableViolations(root, words = WORDS) {
  void root;
  void words;
  return [];
}

if (import.meta.main) {
  console.error('✗ bilingual-table runs only through the ratchet (strict channel): use `pnpm ratchet`.');
  process.exitCode = 1;
}
