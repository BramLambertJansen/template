// `pnpm check:language` (spec english-conversion-tools, deel B; ADR 0116, criterion D1): counts the Dutch text units of
// every tracked file that count (AC-39, the same rules as the shadow runner) per directory at the merge-base and at HEAD, and names each directory whose count rose. Exit 1 when
// one rose, 0 otherwise; without a merge-base it names the base it needs and exits 2. The shadow runner in
// `pnpm ratchet` (check-language.mjs) reads only the changed files.
// `pnpm check:language --units <file>` (spec english-conversion-strings, Check rule 6) prints the units of one file of
// the working tree, one line per unit `<line> <kind> <dutch|-> <text>` with a line break shown as `\n`, and exits 0; it
// only reads and needs no merge-base. A missing file exits 2.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { vergelijkingsbasis } from './basis.mjs';
import { extractUnits, perDirectory } from './check-language.mjs';
import { isDutch, readParserKeywords } from './language-detector.mjs';
import { hasRecallWord } from './parser-keywords.mjs';

const root = process.cwd();
const args = process.argv.slice(2);

/** Prints the units of one file. @param {string | undefined} file */
function printUnits(file) {
  const full = file === undefined ? '' : path.resolve(root, file);
  if (file === undefined || !existsSync(full)) {
    console.error(`check:language: no such file: ${file ?? '(none)'}; usage: pnpm check:language --units <file>`);
    process.exitCode = 2;
    return;
  }
  const keywords = readParserKeywords(root);
  const name = path.relative(root, full).split(path.sep).join('/');
  for (const unit of extractUnits(name, readFileSync(full, 'utf8'))) {
    const dutch = isDutch(unit.text, keywords);
    const text = unit.text.replaceAll('\n', '\\n');
    const location = `${String(unit.line)} ${unit.kind}`;
    console.info(`${location} ${dutch ? 'dutch' : '-'} ${text}`);
    if (!dutch && hasRecallWord(unit.text)) console.warn(`recall: ${location} ${text}`);
  }
}

/** Counts every tracked file at the base and at HEAD. */
function countAll() {
  const { basis } = vergelijkingsbasis(root);
  if (basis === null) {
    console.error('check:language: no base, run against origin/main');
    process.exitCode = 2;
    return;
  }
  const before = perDirectory(root, { ref: basis, base: basis });
  const after = perDirectory(root, { ref: 'HEAD', base: basis });
  const rose = Object.keys(after)
    .filter((dir) => (after[dir] ?? 0) > (before[dir] ?? 0))
    .sort();
  for (const dir of rose)
    console.error(`${dir}: ${String(before[dir] ?? 0)} -> ${String(after[dir] ?? 0)} (Dutch units)`);
  const total = (/** @type {Record<string, number>} */ counts) => Object.values(counts).reduce((sum, n) => sum + n, 0);
  if (rose.length > 0) process.exitCode = 1;
  else
    console.info(
      `✓ check:language: no directory rose (${String(total(before))} Dutch units at the base, ${String(total(after))} at HEAD)`,
    );
}

if (args[0] === '--units') printUnits(args[1]);
else countAll();
