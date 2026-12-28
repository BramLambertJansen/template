// `pnpm check:language` (spec english-part-tests-retired, ADR 0132): names each changed file that gained Dutch texts
// against the merge-base (check-language.mjs). On a pull request that is an error (exit 1) unless a line of the PR body
// starts with `Dutch-kept:` and gives the reason; elsewhere it is a notice. No base, a failed git call and an unreadable
// blob are errors everywhere; an app has nothing to check.
// `pnpm check:language --count` (spec english-conversion-tools, AC-39) counts the Dutch text units of every tracked file
// per directory at the merge-base and at HEAD and names each directory whose count rose. Exit 1 when one rose, 0
// otherwise; without a merge-base it names the base it needs and exits 2.
// `pnpm check:language --units <file>` (spec english-conversion-strings, Check rule 6) prints the units of one file of
// the working tree, one line per unit `<line> <kind> <dutch|-> <text>` with a line break shown as `\n`, and exits 0; it
// only reads and needs no merge-base. A missing file exits 2.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { vergelijkingsbasis } from './basis.mjs';
import { declaresLine } from './budget.mjs';
import { checkLanguage, extractUnits, perDirectory } from './check-language.mjs';
import { isDutch, readParserKeywords } from './language-detector.mjs';
import { hasRecallWord } from './parser-keywords.mjs';
import { naarSamenvatting } from './samenvatting.mjs';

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

/**
 * The lines of the findings, then once the ask.
 * @param {Awaited<ReturnType<typeof checkLanguage>>['findings']} findings
 * @param {{ strict: boolean, declared: boolean }} context
 */
function report(findings, { strict, declared }) {
  const mark = strict ? '' : 'notice: ';
  const lines = findings.flatMap(({ file, fresh, gone }) => [
    `${PREFIX}${mark}${oneLine(file)}: ${String(fresh.length)} new Dutch text(s), ${String(gone)} gone`,
    ...fresh.map(({ line, text }) => `  ${oneLine(file)}:${String(line)}: ${oneLine(text)}`),
  ]);
  return [...lines, `${PREFIX}${declared ? DECLARED : ASK}`];
}

/** The check of the branch. @param {NodeJS.ProcessEnv} env */
async function check(env) {
  const { findings, files, app, error } = await checkLanguage(root);
  if (error !== null) {
    console.error(`${PREFIX}${error}`);
    process.exitCode = 1;
  } else if (app) console.info(`${PREFIX}nothing to check, this is an app`);
  else if (findings.length === 0) console.info(`✓ ${PREFIX}no new Dutch in ${String(files)} changed file(s)`);
  else {
    const strict = env['GITHUB_EVENT_NAME'] === 'pull_request';
    const declared = declaresLine(env['PR_BODY'] ?? null, 'Dutch-kept');
    const lines = report(findings, { strict, declared });
    console.info(lines.join('\n'));
    naarSamenvatting('pnpm check:language (new Dutch)', lines);
    if (strict && !declared) process.exitCode = 1;
    // A green gate shows only its lines that start with this sign (gate-fast.mjs).
    else console.info(`⚠ ${PREFIX}new Dutch in ${findings.map(({ file }) => oneLine(file)).join(', ')}; ${LISTS}`);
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
else if (args[0] === '--count') countAll();
else await check(process.env);
