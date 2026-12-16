// Parser keyword scan of the English conversion (spec english-conversion-tools, deel F; risk map item 1 of
// docs/english-conversion.md). The kit and the hooks read Dutch keywords from documents, GitHub texts and reports; those
// literals must all be in .kit/parser-keywords.json, so phase 2 knows every parser that has to learn English and the
// language detector can mask them. The strict channel `parser-keywords` in `pnpm ratchet` scans `scripts/kit/*.mjs`
// and `rails/hooks/**/*.mjs` and is red for a Dutch parser literal that is not listed for its file, and for a listed
// literal that no longer occurs in its file. Only in the template. `node scripts/kit/parser-keywords.mjs --write`
// regenerates the file: it keeps every listed literal that still occurs and adds every Dutch literal the scan finds.
//
// A parser literal is a regex (its source without a leading `^`), the pattern of `new RegExp(...)`, a string member of
// an array or `new Set([...])`, the string argument of a matching call (`startsWith`, `includes`, `split`, `replace`,
// `get`, ...), a string compared with `===`/`!==`/`==`/`!=`, a `case` label, or a string index (`config['naam']`).
// Property names written as identifiers are code: the rename map of phase 2 renames them. A literal is Dutch when the
// deel B detector says so, or when one of its words is a Dutch word: a Dutch term of the glossary (a word of a code
// span in the Dutch column of docs/glossary.md that occurs nowhere in the English column) or a word of the frozen list
// .kit/parser-dutch-words.json. Single words are too short for the detector, the two word lists are not. Both lists are
// read from the kit itself, not from the scanned root; a missing or invalid list is red. The scan reads the working tree,
// so an untracked file under a scanned directory counts too; in pre-push and CI everything is committed.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isDutch, PARSER_KEYWORDS } from './language-detector.mjs';
import { lexSpans } from './lexer.mjs';
import { inTemplate } from './template-release.mjs';

export const CLASSES = Object.freeze(['document', 'github', 'report', 'config', 'cli']);
export const DUTCH_WORDS = '.kit/parser-dutch-words.json';
const COMPARISONS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);
const KIT_ROOT = path.join(import.meta.dirname, '../..');

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ file: string, literal: string }} Literal */
/** @typedef {{ literal: string, file: string, class: string }} Entry */

/** The words of a literal, without regex escapes such as `\s`, camelCase split (`werkmapNegeer`). @param {string} text */
function words(text) {
  return (
    text
      .replaceAll(/\\[a-zA-Z]/g, ' ')
      .replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
      .match(/\p{L}{2,}/gu) ?? []
  ).map((word) => word.toLowerCase());
}

// Words in a Dutch code span of the glossary that are technical or English, not Dutch: file extensions, tool names and
// English words that the glossary quotes as they are.
const NOT_DUTCH = new Set([
  'az',
  'za',
  'begin',
  'claude',
  'door',
  'gates',
  'json',
  'mjs',
  'pnpm',
  'prompts',
  'toe',
  'update',
]);

/** The words of the code spans of a cell: three letters or more, or a whole span. @param {string} cell */
const spanWords = (cell) =>
  (cell.match(/`[^`]+`/g) ?? []).flatMap((span) => {
    const found = words(span);
    return found.filter((word) => word.length >= 3 || found.length === 1);
  });

/**
 * The Dutch glossary terms, from the glossary next to this kit (fixed, not of the scanned root): the words of the code
 * spans in the Dutch column that occur nowhere in the English column, of three letters or more unless the word is a
 * whole code span (`Nu`).
 * @returns {{ words: Set<string> } | { error: string }}
 */
function glossaryTerms() {
  const file = path.join(KIT_ROOT, 'docs/glossary.md');
  if (!existsSync(file)) return { error: 'docs/glossary.md missing' };
  /** @type {Set<string>} */
  const dutch = new Set();
  /** @type {Set<string>} */
  const english = new Set();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const [left = '', right = ''] = line.trim().replace(/^\|/, '').split('|');
    for (const word of spanWords(left)) dutch.add(word);
    for (const word of words(right)) english.add(word);
  }
  return { words: new Set([...dutch].filter((word) => !english.has(word) && !NOT_DUTCH.has(word))) };
}

/** The frozen Dutch parser words of the kit. @returns {{ words: Set<string> } | { error: string }} */
function frozenWords() {
  const file = path.join(KIT_ROOT, DUTCH_WORDS);
  if (!existsSync(file)) return { error: `${DUTCH_WORDS} missing` };
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { error: `${DUTCH_WORDS} not valid JSON` };
  }
  const list = typeof data === 'object' && data !== null ? Reflect.get(data, 'words') : undefined;
  if (Reflect.get(Object(data), 'version') !== 1 || !Array.isArray(list) || !list.every((w) => typeof w === 'string'))
    return { error: `${DUTCH_WORDS} not version 1 with a list of words` };
  return { words: new Set(list.map((word) => String(word).toLowerCase())) };
}

const frozen = frozenWords();
const SOURCES = [glossaryTerms(), frozen];

/** The independent recall list used by the translation part tests, without glossary terms. @param {string} text */
export function hasRecallWord(text) {
  if ('error' in frozen) throw new Error(frozen.error);
  return words(text).some((word) => frozen.words.has(word));
}

/** Why the Dutch words cannot be read, if they cannot. */
const WORD_ERRORS = SOURCES.flatMap((source) => ('error' in source ? [source.error] : []));
const DUTCH = new Set(SOURCES.flatMap((source) => ('words' in source ? [...source.words] : [])));

/** Whether a lowercase word is a Dutch word of the two lists (glossary terms or the frozen list). @param {string} word */
export const dutchWord = (word) => DUTCH.has(word);

/** @param {string} text */
export function isDutchLiteral(text) {
  return isDutch(text, []) || words(text).some(dutchWord);
}

// A text fragment of the parse tree (a string, or one text part of a template) with more space-separated parts than
// this is a message, not a keyword: the longest keyword of the independent audit (a spec heading such as `Rollen en wie
// wat ziet`) has five. Regexes, also those of `new RegExp(...)`, have no limit.
const MAX_PARTS = 6;

/**
 * The text of a string or template literal as the shared lexer reads it, so the stale check finds it again: a string
 * cooked, a template raw, one fragment per text part of a template (the parts around `${...}` are what the source holds).
 * @param {ts.Node | undefined} node
 * @returns {string[] | undefined}
 */
function fragments(node) {
  if (node === undefined) return undefined;
  if (ts.isStringLiteral(node)) return [node.text];
  if (ts.isNoSubstitutionTemplateLiteral(node)) return [node.rawText ?? node.text];
  if (ts.isTemplateExpression(node))
    return [node.head, ...node.templateSpans.map((span) => span.literal)].map((part) => part.rawText ?? part.text);
  return undefined;
}

/**
 * The literal fragments of string nodes; a fragment longer than MAX_PARTS parts is a message and skipped, unless it is
 * a pattern. A template counts per text part around `${...}`, so a short keyword beside a long one is still scanned.
 * @param {readonly (ts.Node | undefined)[]} nodes
 * @param {boolean} [pattern]
 */
const texts = (nodes, pattern = false) =>
  nodes.flatMap((node) => {
    const parts = fragments(node) ?? [];
    return parts.filter((part) => part.trim() !== '' && (pattern || part.trim().split(/\s+/).length <= MAX_PARTS));
  });

// Calls that only write text out: their arguments are messages, not keywords. The Dutch names are the message helpers
// of the kit (`fout(...)`, `v.fout(...)`, `geweigerd(...)`).
const OUTPUT = new Set([
  'log',
  'info',
  'warn',
  'error',
  'debug',
  'write',
  'push',
  'fail',
  'exit',
  'naarSamenvatting',
  'fout',
  'geweigerd',
  'meld',
  'waarschuw',
]);

/** Whether a call only writes text out (`console.error(...)`, `process.stdout.write(...)`, `lines.push(...)`). @param {ts.Expression} callee */
function outputCall(callee) {
  const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : '';
  return OUTPUT.has(name);
}

/** The strings an expression matches against: call arguments, `new RegExp`, comparisons and `in`. @param {ts.Node} node */
function expressionLiterals(node) {
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'RegExp')
    return texts([node.arguments?.[0]], true);
  if (ts.isCallExpression(node)) return outputCall(node.expression) ? [] : texts(node.arguments);
  if (!ts.isBinaryExpression(node)) return [];
  if (COMPARISONS.has(node.operatorToken.kind)) return texts([node.left, node.right]);
  return node.operatorToken.kind === ts.SyntaxKind.InKeyword ? texts([node.left]) : [];
}

/** The parser literals a node holds directly (its children are visited on their own). @param {ts.Node} node */
function nodeLiterals(node) {
  if (ts.isArrayLiteralExpression(node)) return texts(node.elements);
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /^[A-Z][A-Z0-9_]*$/.test(node.name.text))
    return texts([node.initializer]);
  if (ts.isCaseClause(node)) return texts([node.expression]);
  if (ts.isElementAccessExpression(node)) return texts([node.argumentExpression]);
  return expressionLiterals(node);
}

/**
 * Every parser literal of a file, Dutch or not: regexes from the shared lexer (never in a comment), the other forms
 * from the parse tree, those that are no pattern up to MAX_PARTS parts.
 * @param {string} text
 * @param {string} file
 * @returns {string[]}
 */
function fileLiterals(text, file) {
  const regexes = lexSpans(text, { file })
    .filter((span) => span.kind === 'regex')
    .map((span) => span.text.replace(/^\^/, ''));
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  /** @type {string[]} */
  const found = [];
  /** @param {ts.Node} node */
  const visit = (node) => {
    found.push(...nodeLiterals(node));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...regexes, ...found];
}

/** The scanned files of a root, relative and sorted. @param {string} root */
function scannedFiles(root) {
  /** @type {string[]} */
  const files = [];
  const kit = path.join(root, 'scripts/kit');
  if (existsSync(kit))
    for (const entry of readdirSync(kit, { withFileTypes: true }))
      if (entry.isFile() && entry.name.endsWith('.mjs')) files.push(`scripts/kit/${entry.name}`);
  const hooks = path.join(root, 'rails/hooks');
  if (existsSync(hooks))
    for (const entry of readdirSync(hooks, { withFileTypes: true, recursive: true }))
      if (entry.isFile() && entry.name.endsWith('.mjs'))
        files.push(path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
  return files.sort();
}

/** @param {Literal} a @param {Literal} b */
const byFileThenLiteral = (a, b) =>
  a.file === b.file ? (a.literal < b.literal ? -1 : a.literal > b.literal ? 1 : 0) : a.file < b.file ? -1 : 1;

/**
 * The Dutch parser literals of the scanned files, one per distinct (file, literal), sorted by file then literal.
 * @param {string} root
 * @returns {Literal[]}
 */
export function parserLiterals(root) {
  return [...scannedLiterals(root)]
    .flatMap(([file, literals]) => [...literals].filter(isDutchLiteral).map((literal) => ({ file, literal })))
    .sort(byFileThenLiteral);
}

/** Every scanned literal per scanned file, Dutch or not. @param {string} root @returns {Map<string, Set<string>>} */
function scannedLiterals(root) {
  return new Map(
    scannedFiles(root).map((file) => [file, new Set(fileLiterals(readFileSync(path.join(root, file), 'utf8'), file))]),
  );
}

/**
 * Every whole string, template or regex text per scanned file, in any position (also an object property value).
 * @param {string} root
 * @returns {Map<string, Set<string>>}
 */
function spanTexts(root) {
  return new Map(
    scannedFiles(root).map((file) => [
      file,
      new Set(
        lexSpans(readFileSync(path.join(root, file), 'utf8'), { file })
          .filter((span) => span.kind !== 'comment')
          .map((span) => span.text),
      ),
    ]),
  );
}

/**
 * A listed literal that another scanned file holds as a whole string, template or regex in any position, but that is
 * not listed verbatim for that file: a code shared by a producing and a consuming parser (`{ code: 'X' }` in one,
 * `['X', …]` in the other) must be listed on both sides, whatever its words.
 * @param {string} root
 * @param {readonly Entry[]} entries
 * @returns {Entry[]}
 */
function sharedUnlisted(root, entries) {
  const own = new Set(entries.map((entry) => `${entry.file}\n${entry.literal}`));
  /** @type {Map<string, Entry>} */
  const found = new Map();
  for (const [file, literals] of spanTexts(root))
    for (const entry of entries) {
      const key = `${file}\n${entry.literal}`;
      if (entry.file !== file && literals.has(entry.literal) && !own.has(key) && !found.has(key))
        found.set(key, { ...entry, file });
    }
  return [...found.values()].sort(byFileThenLiteral);
}

/**
 * One entry of the keyword file, or why it is invalid.
 * @param {unknown} entry
 * @returns {Entry | string}
 */
function readEntry(entry) {
  if (typeof entry !== 'object' || entry === null) return 'not an object';
  const literal = Reflect.get(entry, 'literal');
  const owner = Reflect.get(entry, 'file');
  const kind = Reflect.get(entry, 'class');
  if (typeof literal !== 'string' || typeof owner !== 'string' || typeof kind !== 'string')
    return 'entry without literal, file or class';
  if (!CLASSES.includes(kind)) return `unknown class "${kind}"`;
  return { literal, file: owner, class: kind };
}

/**
 * The valid entries of the keyword file with the reasons of the invalid ones, or the reason the file cannot be read.
 * @param {string} root
 * @returns {{ entries: Entry[], invalid: string[] } | { error: string }}
 */
function readEntries(root) {
  const file = path.join(root, PARSER_KEYWORDS);
  if (!existsSync(file)) return { error: 'missing' };
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { error: 'not valid JSON' };
  }
  if (typeof data !== 'object' || data === null || Reflect.get(data, 'version') !== 1)
    return { error: 'not version 1' };
  const list = Reflect.get(data, 'entries');
  if (!Array.isArray(list)) return { error: 'not version 1' };
  /** @type {Entry[]} */
  const entries = [];
  /** @type {string[]} */
  const invalid = [];
  list.forEach((/** @type {unknown} */ raw, index) => {
    const entry = readEntry(raw);
    if (typeof entry === 'string') invalid.push(`entry ${String(index)}: ${entry}`);
    else entries.push(entry);
  });
  return { entries, invalid };
}

/** Match whole words while allowing punctuation and regex fragments. @param {readonly string[]} texts @param {string} literal */
function containsKeyword(texts, literal) {
  const left = /^\p{L}/u.test(literal) ? '(?<!\\p{L})' : '';
  const right = /\p{L}$/u.test(literal) ? '(?!\\p{L})' : '';
  const pattern = new RegExp(left + literal.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&') + right, 'u');
  return texts.some((text) => pattern.test(text));
}

/**
 * Keep the original source for registered regex fragments. Also expose word boundaries after escape tokens,
 * consuming paired backslashes first so a literal backslash followed by a letter stays intact.
 * @param {import('./lexer.mjs').Span} span
 */
function keywordTexts(span) {
  if (span.kind !== 'regex') return [span.text];
  const separated = span.text.replaceAll(/\\\\|\\[bBdDsSwWfnrtv]/g, (token) => (token === '\\\\' ? token : '\0'));
  return separated === span.text ? [span.text] : [span.text, ...separated.split('\0')];
}

/**
 * Whether a listed literal still occurs in its file: inside a string, template or regex of that file, never only in a
 * comment. A file that is gone has no literals.
 * @param {string} root
 * @param {Entry} entry
 * @param {Map<string, string[]>} cache
 */
function occurs(root, entry, cache) {
  let texts = cache.get(entry.file);
  if (texts === undefined) {
    const file = path.join(root, entry.file);
    texts = existsSync(file)
      ? lexSpans(readFileSync(file, 'utf8'), { file: entry.file })
          .filter((span) => span.kind !== 'comment')
          .flatMap(keywordTexts)
      : [];
    cache.set(entry.file, texts);
  }
  return containsKeyword(texts, entry.literal);
}

/**
 * Whether a found literal is listed for its file: verbatim, or each of its Dutch words (glossary terms and the frozen
 * list) is in a literal listed for that file, so a known keyword inside a larger regex (`/^Toets:\s*(\S+)/`) is covered
 * and a new Dutch word (a word of the lists) beside it (`/^Toets:\s*(\S+) \(deels\)/`) is not. A word of neither list
 * does not count. A literal that is Dutch only by the detector, with no Dutch word of the lists, must be listed verbatim.
 * @param {Literal} found
 * @param {readonly Entry[]} entries
 */
function listed(found, entries) {
  const own = entries.filter((entry) => entry.file === found.file);
  if (own.some((entry) => entry.literal === found.literal)) return true;
  const dutch = words(found.literal).filter(dutchWord);
  const covered = new Set(own.flatMap((entry) => words(entry.literal)));
  return dutch.length > 0 && dutch.every((word) => covered.has(word));
}

/**
 * Strict channel `parser-keywords`. Outside the template: `[]`.
 * @param {string} root
 * @returns {Violation[]}
 */
export function parserKeywordsViolations(root) {
  if (!inTemplate(root)) return [];
  if (WORD_ERRORS.length > 0)
    return WORD_ERRORS.map((error) => ({
      key: `parser-keywords:words:${error}`,
      message: `parser keywords: ${error}; without it single Dutch words go unseen`,
    }));
  const read = readEntries(root);
  if ('error' in read)
    return [{ key: `parser-keywords:${read.error}`, message: `parser keywords: ${PARSER_KEYWORDS} ${read.error}` }];
  const invalid = read.invalid.map((reason) => ({
    key: `parser-keywords:invalid:${reason}`,
    message: `parser keywords: ${PARSER_KEYWORDS} ${reason}`,
  }));
  const missing = parserLiterals(root)
    .filter((found) => !listed(found, read.entries))
    .map(({ file, literal }) => ({
      key: `parser-keywords:not-listed:${file}:${literal}`,
      message: `${file}: Dutch parser literal "${literal}" is not in ${PARSER_KEYWORDS}`,
    }));
  /** @type {Map<string, string[]>} */
  const cache = new Map();
  const stale = read.entries
    .filter((entry) => !occurs(root, entry, cache))
    .map(({ file, literal }) => ({
      key: `parser-keywords:stale:${file}:${literal}`,
      message: `${file}: Dutch parser literal "${literal}" listed but no longer in ${file}`,
    }));
  const shared = sharedUnlisted(root, read.entries).map(({ file, literal }) => ({
    key: `parser-keywords:shared:${file}:${literal}`,
    message: `${file}: parser literal "${literal}" is listed for another file but not for ${file} in ${PARSER_KEYWORDS}`,
  }));
  return [...invalid, ...missing, ...stale, ...shared];
}

/** The files a listed literal may move to: the scanned files and `.claude/hooks/*.mjs`. @param {string} root */
function candidateFiles(root) {
  const hooks = path.join(root, '.claude/hooks');
  const own = existsSync(hooks)
    ? readdirSync(hooks)
        .filter((name) => name.endsWith('.mjs'))
        .map((name) => `.claude/hooks/${name}`)
    : [];
  return [...scannedFiles(root), ...own];
}

/**
 * A listed entry that still occurs in its file stays; one that no longer does moves to every candidate file that has it
 * inside a parser literal (a literal listed under the wrong file keeps masking it; a message that only mentions it does
 * not count), or goes. Move a standalone word only to an exact parser literal to avoid spreading it to unrelated phrases.
 * @param {string} root
 * @param {readonly Entry[]} entries
 * @returns {Entry[]}
 */
function keptEntries(root, entries) {
  /** @type {Map<string, string[]>} */
  const cache = new Map();
  const parsers = candidateFiles(root).map((file) => ({
    file,
    literals: fileLiterals(readFileSync(path.join(root, file), 'utf8'), file),
  }));
  /** @type {Map<string, Entry>} */
  const kept = new Map();
  for (const entry of entries) {
    const homes = occurs(root, entry, cache)
      ? [entry.file]
      : parsers
          .filter(({ literals }) =>
            /^\p{L}+$/u.test(entry.literal)
              ? literals.includes(entry.literal)
              : containsKeyword(literals, entry.literal),
          )
          .map(({ file }) => file);
    for (const file of homes) kept.set(`${file}\n${entry.literal}`, { ...entry, file });
  }
  return [...kept.values()];
}

/**
 * The class of a new entry: `cli` for a flag, else the class of the other entries of its file, else `document`.
 * @param {Literal} found
 * @param {readonly Entry[]} kept
 */
const newClass = (found, kept) =>
  found.literal.startsWith('--') ? 'cli' : (kept.find((entry) => entry.file === found.file)?.class ?? 'document');

/**
 * The regenerated entries: every listed entry, in the file where it occurs, plus every unlisted Dutch literal.
 * @param {string} root
 * @returns {Entry[]}
 */
export function regeneratedEntries(root) {
  const read = readEntries(root);
  const kept = 'error' in read ? [] : keptEntries(root, read.entries);
  const added = parserLiterals(root)
    .filter((found) => !listed(found, kept))
    .map((found) => ({ literal: found.literal, file: found.file, class: newClass(found, kept) }));
  const listedNow = [...kept, ...added];
  return [...listedNow, ...sharedUnlisted(root, listedNow)];
}

if (import.meta.main) {
  if (process.argv.includes('--write')) {
    const entries = regeneratedEntries(process.cwd());
    mkdirSync(path.join(process.cwd(), path.dirname(PARSER_KEYWORDS)), { recursive: true });
    writeFileSync(path.join(process.cwd(), PARSER_KEYWORDS), `${JSON.stringify({ version: 1, entries }, null, 2)}\n`);
    console.info(`✓ parser-keywords: ${String(entries.length)} entries written to ${PARSER_KEYWORDS}`);
  } else {
    console.error('✗ parser-keywords: run through pnpm ratchet (strict channel).');
    process.exitCode = 1;
  }
}
