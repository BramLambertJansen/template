// `pnpm check:language` (spec english-part-tests-retired, ADR 0132): names each changed file that gained Dutch texts or
// names against the merge-base (check-language.mjs). On a pull request that is an error (exit 1) unless a line of the PR body
// starts with `Dutch-kept:` and gives the reason; elsewhere it is a notice. No base, a failed git call and an unreadable
// blob are errors everywhere; an app has nothing to check.
// `pnpm check:language --count` (spec english-conversion-tools, AC-39) counts the Dutch text units of every tracked file
// per directory at the merge-base and at HEAD and names each directory whose count rose, and the Dutch names apart from
// those (spec english-conversion-identifiers, AC-39). Exit 1 when one rose, 0 otherwise; without a merge-base it names
// the base it needs and exits 2.
// `pnpm check:language --units <file>` (spec english-conversion-strings, Check rule 6) prints the units of one file of
// the working tree, one line per unit `<line> <kind> <dutch|-> <text>` with a line break shown as `\n`, and on standard
// error one line `<line> identifier <dutch|-> <name>` per name the file chooses; it exits 0, only reads and needs no
// merge-base. A missing file exits 2.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { comparisonBase } from './basis.mjs';
import { declaresLine } from './budget.mjs';
import { chosenNames, isDutchName } from './check-language-names.mjs';
import { checkLanguage, countsPerDirectory, extractUnits } from './check-language.mjs';
import { isDutch, readParserKeywords } from './language-detector.mjs';
import { hasRecallWord } from './parser-keywords.mjs';
import { toSummary } from './samenvatting.mjs';

const root = process.cwd();
const args = process.argv.slice(2);

const PREFIX = 'check:language: ';
const ASK =
  'write it in English, or name why it stays in the PR body on a line that starts with Dutch-kept: and gives the reason';
const DECLARED = 'the PR body declares it with a Dutch-kept: line';
const LISTS = 'pnpm check:language lists it';
const MAX_TEXT = 160;

/** A text from the repository on one line: control and format characters escaped, at most 160 characters. @param {string} text */
function oneLine(text) {
  const escaped = text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (char) =>
    char === '\n' ? '\\n' : `\\u${(char.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`,
  );
  const chars = [...escaped];
  return chars.length > MAX_TEXT ? `${chars.slice(0, MAX_TEXT - 1).join('')}…` : escaped;
}

/** @typedef {Awaited<ReturnType<typeof checkLanguage>>} Result */

/**
 * The lines of the findings in texts and names, then once the ask.
 * @param {Result} result
 * @param {{ strict: boolean, declared: boolean }} context
 */
function report({ findings, names, paths }, { strict, declared }) {
  const mark = strict ? '' : 'notice: ';
  const section = (/** @type {Result['findings']} */ found, /** @type {string} */ what) =>
    found.flatMap(({ file, fresh, gone }) => [
      `${PREFIX}${mark}${oneLine(file)}: ${String(fresh.length)} new Dutch ${what}(s), ${String(gone)} gone`,
      ...fresh.map(({ line, text }) => `  ${oneLine(file)}:${String(line)}: ${oneLine(text)}`),
    ]);
  const found = [...section(findings, 'text'), ...section(names, 'name'), ...section(paths, 'path name')];
  return [...found, `${PREFIX}${declared ? DECLARED : ASK}`];
}

/** The check of the branch. @param {NodeJS.ProcessEnv} env */
async function check(env) {
  const result = await checkLanguage(root);
  const { findings, names, paths, files, app, error } = result;
  const flagged = [...new Set([...findings, ...names, ...paths].map(({ file }) => file))];
  if (error !== null) {
    console.error(`${PREFIX}${error}`);
    process.exitCode = 1;
  } else if (app) console.info(`${PREFIX}nothing to check, this is an app`);
  else if (flagged.length === 0) console.info(`✓ ${PREFIX}no new Dutch in ${String(files)} changed file(s)`);
  else {
    const strict = env['GITHUB_EVENT_NAME'] === 'pull_request';
    const declared = declaresLine(env['PR_BODY'] ?? null, 'Dutch-kept');
    const lines = report(result, { strict, declared });
    console.info(lines.join('\n'));
    toSummary('pnpm check:language (new Dutch)', lines);
    if (strict && !declared) process.exitCode = 1;
    // A green gate shows only its lines that start with this sign (gate-fast.mjs).
    else console.info(`⚠ ${PREFIX}new Dutch in ${flagged.map(oneLine).join(', ')}; ${LISTS}`);
  }
}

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
  const source = readFileSync(full, 'utf8');
  for (const unit of extractUnits(name, source)) {
    const dutch = isDutch(unit.text, keywords);
    const text = unit.text.replaceAll('\n', '\\n');
    const location = `${String(unit.line)} ${unit.kind}`;
    console.info(`${location} ${dutch ? 'dutch' : '-'} ${text}`);
    if (!dutch && hasRecallWord(unit.text)) console.warn(`recall: ${location} ${text}`);
  }
  // On stderr, like the recall lines: standard output stays the stream of text units.
  for (const { line, text } of chosenNames(name, source))
    console.warn(`${String(line)} identifier ${isDutchName(text) ? 'dutch' : '-'} ${text}`);
}

/** Counts every tracked file at the base and at HEAD. */
function countAll() {
  const { baseRef } = comparisonBase(root);
  if (baseRef === null) {
    console.error('check:language: no base, run against origin/main');
    process.exitCode = 2;
    return;
  }
  let before;
  let after;
  try {
    before = countsPerDirectory(root, { ref: baseRef, base: baseRef });
    after = countsPerDirectory(root, { ref: 'HEAD', base: baseRef });
  } catch (error) {
    console.error(`${PREFIX}${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }
  const units = compareCounts(before.texts, after.texts, 'Dutch units');
  const names = compareCounts(before.names, after.names, 'Dutch names');
  const rose = units.rose || names.rose;
  if (rose) process.exitCode = 1;
  const verdict = rose ? 'check:language: a directory rose' : '✓ check:language: no directory rose';
  console.info(`${verdict} (${units.totals})`);
  console.info(`${rose ? '' : '✓ '}check:language: ${names.totals}`);
}

/**
 * Prints each directory whose count rose; gives the totals of both sides.
 * @param {Record<string, number>} before @param {Record<string, number>} after @param {string} what
 */
function compareCounts(before, after, what) {
  const rose = Object.keys(after)
    .filter((dir) => (after[dir] ?? 0) > (before[dir] ?? 0))
    .sort();
  for (const dir of rose) console.error(`${dir}: ${String(before[dir] ?? 0)} -> ${String(after[dir] ?? 0)} (${what})`);
  const total = (/** @type {Record<string, number>} */ counts) => Object.values(counts).reduce((sum, n) => sum + n, 0);
  return {
    rose: rose.length > 0,
    totals: `${String(total(before))} ${what} at the base, ${String(total(after))} at HEAD`,
  };
}

if (args[0] === '--units') printUnits(args[1]);
else if (args[0] === '--count') countAll();
else await check(process.env);
