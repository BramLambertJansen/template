// Derives the two starter overlays that are copies of a template file with a small cut, so that they cannot drift:
//   starter/eslint.config.js.overlay  <- eslint.config.js (without the KIT-ONLY block and the constant only it used)
//   starter/scripts/kit/kooi.mjs      <- scripts/kit/kooi.mjs (without the lazy import of the Dutch flag table)
// test/scripts/starter-overlays.test.ts asserts the committed overlays equal the derivation.
// Regenerate: node scripts/kit/starter-overlays.mjs --write
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const OVERLAYS = /** @type {const} */ ([
  { source: 'eslint.config.js', overlay: 'starter/eslint.config.js.overlay' },
  { source: 'scripts/kit/kooi.mjs', overlay: 'starter/scripts/kit/kooi.mjs' },
]);

const ESLINT_HEADER =
  '// Starter overlay of eslint.config.js (scripts/kit/starter-assemble.mjs): the template config without its KIT-ONLY block\n' +
  '// (the ac-sjabloon rule, which names the AC coverage that stays in the kit). Derived by scripts/kit/starter-overlays.mjs.\n';
const KOOI_HEADER =
  '// Starter overlay of scripts/kit/kooi.mjs (scripts/kit/starter-assemble.mjs): the template file without the lazy import of\n' +
  '// rails/hooks/lib/bilingual.mjs (Dutch flag names). Derived by scripts/kit/starter-overlays.mjs.\n';

/** @param {string} text @param {string} part @returns {number} */
function occurrences(text, part) {
  return text.split(part).length - 1;
}

/**
 * Replaces `part` with `by`; throws unless `part` occurs exactly once, so a changed template fails loudly.
 * @param {string} text @param {[string, string]} cut the text to cut and what replaces it @param {string} file
 */
function replaceOnce(text, [part, by], file) {
  const count = occurrences(text, part);
  if (count !== 1)
    throw new Error(`${file}: expected the text to cut exactly once, found ${String(count)}: ${part.trim()}`);
  return text.replace(part, () => by);
}

/** The index of the only line that satisfies `test`; throws unless there is exactly one. @param {string[]} lines @param {(line: string) => boolean} test @param {string} what */
function onlyLine(lines, test, what) {
  const found = lines.flatMap((line, index) => (test(line) ? [index] : []));
  if (found.length !== 1 || found[0] === undefined) {
    throw new Error(`eslint.config.js: expected exactly one ${what}, found ${String(found.length)}`);
  }
  return found[0];
}

/** @param {string} source the template eslint.config.js @returns {string} */
export function deriveEslintOverlay(source) {
  const lines = source.split('\n');
  const start = onlyLine(lines, (line) => line.includes('// KIT-ONLY (repo split, S2)'), 'KIT-ONLY start marker');
  const end = onlyLine(lines, (line) => line.includes('// END KIT-ONLY (ac-sjabloon)'), 'KIT-ONLY end marker');
  if (end <= start) throw new Error('eslint.config.js: the KIT-ONLY end marker comes before its start marker');
  const entry = onlyLine(
    lines,
    (line) => line.includes("'ac-sjabloon',") && line.includes('KIT-ONLY'),
    "'ac-sjabloon' ruleNames entry",
  );
  const constant = onlyLine(lines, (line) => line.startsWith('const TESTFUNCTIE ='), 'const TESTFUNCTIE line');
  const kept = lines.filter((_, index) => index !== entry && index !== constant && (index < start || index > end));
  return ESLINT_HEADER + kept.join('\n');
}

/** @param {string} source the template scripts/kit/kooi.mjs @returns {string} */
export function deriveKooiOverlay(source) {
  const file = 'scripts/kit/kooi.mjs';
  /** @type {[string, string][]} */
  const cuts = [
    ["    const { dutchFlags, refuseBothNames } = await import('../../rails/hooks/lib/bilingual.mjs');\n", ''],
    [
      '    // kooi refuses a repeated flag (`--proef` stands alone, a second `--streng` is not `--werkmap`), so it also refuses\n' +
        '    // a boolean flag under both names (D23), before the proof can start.\n',
      '',
    ],
    ["    refuseBothNames('kooi.mjs', ruw, ['sandboxCageFlags']);\n", ''],
    ["const argv = dutchFlags('kooi.mjs', ruw, ['sandboxCageFlags']);", 'const argv = ruw;'],
    [
      ' * CLI: `--proef`, or `[--streng] --werkmap <map> -- <commando>`; dutchFlags reads the English names from the shared word\n' +
        ' * table (sandboxCageFlags, AC-19). The table loads only here, so inKooi stays importable without rails/.\n',
      ' * CLI: `--proef`, or `[--streng] --werkmap <map> -- <commando>` (English flag names only in the starter).\n',
    ],
  ];
  const text = cuts.reduce((acc, cut) => replaceOnce(acc, cut, file), source);
  return KOOI_HEADER + text;
}

const DERIVE = { 'eslint.config.js': deriveEslintOverlay, 'scripts/kit/kooi.mjs': deriveKooiOverlay };

/** The derived text for each overlay: `{ overlay, text }`. @param {string} [repo] */
export function derivedOverlays(repo = REPO) {
  return OVERLAYS.map(({ source, overlay }) => ({
    overlay,
    text: DERIVE[source](readFileSync(path.join(repo, source), 'utf8')),
  }));
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes('--write')) {
    console.error('usage: node scripts/kit/starter-overlays.mjs --write');
    process.exit(2);
  }
  for (const { overlay, text } of derivedOverlays()) {
    writeFileSync(path.join(REPO, overlay), text);
    console.log(`wrote ${overlay}`);
  }
}
