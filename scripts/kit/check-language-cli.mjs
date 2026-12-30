// `pnpm check:language` (specs english-part-tests-retired and english-conversion-contract, ADR 0132): names each changed file that gained Dutch texts or
// names against the merge-base (check-language.mjs). On a pull request that is an error (exit 1) unless a line of the PR body
// starts with `Dutch-kept:` and gives the reason; elsewhere it is a notice. No base, a failed git call and an unreadable
// blob are errors everywhere; an app has nothing to check.
// `pnpm check:language --all` lists every Dutch text, name and path in the files tracked at HEAD, outside the exceptions of
// check-language.mjs. Exit 1 when there is one, when a file cannot be read or without a merge-base, 0 otherwise.
// `pnpm check:language --units <file>` prints the units of one file of
// the working tree, one line per unit `<line> <kind> <dutch|-> <text>` with a line break shown as `\n`, and on standard
// error one line `<line> identifier <dutch|-> <name>` per name the file chooses; it exits 0, only reads and needs no
// merge-base. A missing file exits 2.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { declaresLine } from './budget.mjs';
import { chosenNames, isDutchName } from './check-language-names.mjs';
import { checkLanguage, dutchInTree, extractUnits } from './check-language.mjs';
import { hasRecallWord, isDutch } from './language-detector.mjs';
import { toSummary } from './summary.mjs';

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
  const name = path.relative(root, full).split(path.sep).join('/');
  const source = readFileSync(full, 'utf8');
  for (const unit of extractUnits(name, source)) {
    const dutch = isDutch(unit.text);
    const text = unit.text.replaceAll('\n', '\\n');
    const location = `${String(unit.line)} ${unit.kind}`;
    console.info(`${location} ${dutch ? 'dutch' : '-'} ${text}`);
    if (!dutch && hasRecallWord(unit.text)) console.warn(`recall: ${location} ${text}`);
  }
  // On stderr, like the recall lines: standard output stays the stream of text units.
  for (const { line, text } of chosenNames(name, source))
    console.warn(`${String(line)} identifier ${isDutchName(text) ? 'dutch' : '-'} ${text}`);
}

/** Lists every Dutch text, name and path of the tree. */
function listAll() {
  try {
    const { texts, names, paths, files } = dutchInTree(root);
    const lines = [
      ...texts.map((found) => ({ ...found, what: 'text' })),
      ...names.map((found) => ({ ...found, what: 'name' })),
      ...paths.map((found) => ({ ...found, what: 'path name' })),
    ].map(({ file, line, text, what }) => `${oneLine(file)}:${String(line)}: ${what}: ${oneLine(text)}`);
    if (lines.length === 0) console.info(`✓ ${PREFIX}no Dutch in ${String(files)} file(s)`);
    else {
      const totals = `${String(texts.length)} text(s), ${String(names.length)} name(s), ${String(paths.length)} path name(s)`;
      console.info([...lines, `${PREFIX}Dutch in the tree: ${totals}`].join('\n'));
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`${PREFIX}${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (args[0] === '--units') printUnits(args[1]);
else if (args[0] === '--all') listAll();
else if (args[0] !== undefined) {
  console.error(`check:language: unknown flag ${args[0]}`);
  process.exitCode = 2;
} else await check(process.env);
