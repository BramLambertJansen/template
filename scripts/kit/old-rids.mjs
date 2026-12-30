// Strict channel `old-rids` (spec english-conversion-contract, rule 3): a line added against the comparison base may not
// cite an R-id with a prefix from before the English names. The old prefixes come from the alias lines of
// docs/normen-vervallen.md (`old id → new id` with another prefix), the permanent table of ADR 0116, point 4. Each hit
// names the new id. Only in the template; outside it the channel returns nothing.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { comparisonBase } from './base.mjs';
import { addedLinesSince } from './glossary.mjs';
import { LIST } from './norms.mjs';
import { inTemplate } from './template-release.mjs';

/** @typedef {{ key: string, message: string }} Violation */

/** Files that keep old ids on purpose: the alias list and released history. */
const EXCLUDED = Object.freeze([LIST, 'docs/template-changelog.md']);

/** A whole R-id: no word character or hyphen on either side, an optional letter suffix (`R-WORK-7a`). */
const RID = /(?<![\w-])R-([A-Z]+)-(\d+[a-z]?)(?![\w-])/g;
const ALIAS = /^- R-([A-Z]+)-\d+[a-z]? → R-([A-Z]+)-\d+[a-z]?\s*$/gm;

/** @param {string} reason @param {string} message @returns {Violation} */
const violation = (reason, message) => ({ key: `old-rids:${reason}`, message });

/** Old prefix → new prefix, from the alias lines with two prefixes. @param {string} text @returns {Map<string, string>} */
export function oldPrefixes(text) {
  /** @type {Map<string, string>} */
  const prefixes = new Map();
  for (const [, old = '', fresh = ''] of text.replaceAll('\r\n', '\n').matchAll(ALIAS))
    if (old !== fresh) prefixes.set(old, fresh);
  return prefixes;
}

/**
 * Every old R-id in a line added against the comparison base. In the template a missing list, or one without alias lines,
 * and a missing base are red, never a skip.
 * @param {string} root
 * @returns {Violation[]}
 */
export function oldRidsViolations(root) {
  if (!inTemplate(root)) return [];
  const file = path.join(root, LIST);
  const old = oldPrefixes(existsSync(file) ? readFileSync(file, 'utf8') : '');
  if (old.size === 0) return [violation('no-aliases', `old-rids: ${LIST} is missing or has no alias lines`)];
  const { baseRef, error } = comparisonBase(root);
  if (error !== null) return [violation('no-base', 'old-rids: no merge-base, cannot compare')];
  if (baseRef === null) return [];
  const result = addedLinesSince(root, baseRef);
  if ('error' in result) return [violation('git-diff', `old-rids: git diff failed (${result.error})`)];
  return result.lines
    .filter((line) => !EXCLUDED.includes(line.file))
    .flatMap(({ file: name, line, text }) =>
      [...new Map([...text.matchAll(RID)].map((match) => [match[0], match])).values()]
        .filter(([, prefix = '']) => old.has(prefix))
        .map(([id, prefix = '', number = '']) => {
          const at = `${name}:${String(line)}`;
          return violation(`${at}:${id}`, `${at}: old R-id ${id}, use R-${old.get(prefix) ?? ''}-${number}`);
        }),
    );
}

// Run on its own this file would report nothing and exit 0; only the ratchet calls the check (lesson #752).
if (import.meta.main) {
  console.error('✗ old-rids runs only through the ratchet (strict channel): use `pnpm ratchet`.');
  process.exitCode = 1;
}
