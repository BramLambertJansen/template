// Brief gate (spec brief-gate, `pnpm check:brief [<body-file>]`): every line under "Done when:" of the brief in the PR
// body names a test file that exists and holds a live test whose title says the line; on `Route: full` a body without a
// brief has to name an existing spec. The body is text by whoever writes the PR: it is read and printed, nothing from it
// runs, and no pattern here backtracks more than linearly over it.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TESTBESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { liveTitles } from './floor-tests.mjs';
import { lexPostgres } from './postgres-tokens.mjs';
import { routeLine } from './route.mjs';

const PREFIX = 'check:brief: ';
const LABEL =
  /^(#{3,}[ \t]+)?(\*\*)?(goal|out of scope|done when|paths|tests that change|layers|also affects|living specs|choices)/i;
const SPEC_HEADING = /^##[ \t]+spec\b/i;
const SECTION_END = /^#{1,2}(?:[ \t]|$)/;
/** What may stand before a label when the gate only asks whether there is a brief. */
const LEAD = /^[ \t]*(?:[-*] )?/;
const ITEM = /^ {0,3}[-*] (?:\[[ x]\] )?(.*)$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const SKIP_CALL = /^(?:skip|todo|todo_start)$/i;
// A spec path in backticks or as a link target (AC-12).
const SPEC_PATH =
  /`(docs\/(?:template\/)?specs\/[A-Za-z0-9-]+\.md)`|\]\((docs\/(?:template\/)?specs\/[A-Za-z0-9-]+\.md)\)/g;
const NEEDS_SPEC = 'Route: full needs a brief ("Goal:", "Done when:") or an existing spec in backticks under ## Spec';

/** @typedef {{ errors: string[], criteria: number | null, spec?: string }} Result */
/** @typedef {{ name: string, rest: string }} Label */
/** @typedef {{ mark: string, at: number }} Fence an open code block and the line that opened it */
/** @typedef {{ entries: string[], start: number, open: boolean, fence: Fence | null }} List */
/** @typedef {{ at: number, criterion: string, key: string, file: string }} Line one well-formed entry */

/** The label that a line starts with, and the text after its colon. @param {string} line @returns {Label | null} */
function labelOf(line) {
  const found = LABEL.exec(line);
  if (found === null) return null;
  const [start, heading, bold, name = ''] = found;
  const tail = line.slice(start.length);
  const colons = bold === undefined ? [':'] : [':**', '**:'];
  const colon = colons.find((mark) => tail.startsWith(mark));
  if (colon !== undefined) return { name: name.toLowerCase(), rest: tail.slice(colon.length).trim() };
  const bare = heading !== undefined && tail.trim() === (bold ?? '');
  return bare ? { name: name.toLowerCase(), rest: '' } : null;
}

/** The lines under the first `## Spec` heading, without HTML comments. @param {string} body */
function specSection(body) {
  const lines = body
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replaceAll('\r\n', '\n')
    .split('\n');
  const start = lines.findIndex((line) => SPEC_HEADING.test(line));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => SECTION_END.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * Follows the code blocks. True when `line` closes a block that was opened before the current list.
 * @param {List} list @param {string} line @param {number} at
 */
function closesOuterFence(list, line, at) {
  const [, mark, after = ''] = FENCE.exec(line) ?? [];
  // A backtick fence has no backtick after it: ```code``` on one line opens nothing.
  if (mark === undefined || (mark.startsWith('`') && after.includes('`'))) return false;
  if (list.fence === null) {
    list.fence = { mark, at };
    return false;
  }
  if (!mark.startsWith(list.fence.mark) || after.trim() !== '') return false;
  const outer = list.fence.at < list.start;
  list.fence = null;
  return outer;
}

/** A non-blank line under "Done when": an item, a continuation or a line kept with `? `. @param {List} list @param {string} line */
function addLine(list, line) {
  const item = ITEM.exec(line)?.[1];
  const last = list.entries.length - 1;
  if (item !== undefined) list.entries.push(item.trim());
  else if (/^[ \t]/.test(line) && !FENCE.test(line) && last >= 0) list.entries[last] += ` ${line.trim()}`;
  else list.entries.push(`? ${line.trim()}`);
}

/** @param {List} list @param {string} line @param {number} at */
function readLine(list, line, at) {
  if (closesOuterFence(list, line, at) && list.open) {
    list.open = false;
    return;
  }
  const label = labelOf(line);
  if (label !== null) {
    list.open = label.name === 'done when';
    if (!list.open) return;
    list.start = at;
    if (label.rest !== '') list.entries.push(`? ${label.rest}`);
  } else if (list.open && line.trim() !== '') addLine(list, line);
}

/**
 * The entries under "Done when:" of the brief (AC-1, AC-2); null when the body holds no brief.
 * @param {string | null} body @returns {string[] | null}
 */
export function briefItems(body) {
  const section = specSection(body ?? '');
  const isBrief = section.some((line) => {
    const name = labelOf(line.replace(LEAD, ''))?.name;
    return name === 'goal' || name === 'done when';
  });
  if (!isBrief) return null;
  /** @type {List} */
  const list = { entries: [], start: 0, open: false, fence: null };
  for (const [at, line] of section.entries()) readLine(list, line, at);
  return list.entries;
}

/**
 * Splits `<criterion> — `<file>` (new).` from the end (AC-3); null for any other shape.
 * @param {string} entry
 */
function splitEntry(entry) {
  let text = entry.trimEnd();
  if (text.endsWith('.')) text = text.slice(0, -1).trimEnd();
  if (text.endsWith('(new)')) text = text.slice(0, -'(new)'.length).trimEnd();
  const open = text.lastIndexOf('`', text.length - 2);
  if (!text.endsWith('`') || open === -1) return null;
  const file = text.slice(open + 1, -1);
  const before = text.slice(0, open);
  const dashed = before.trimEnd();
  const dash = /(?:—|–|--|-)$/.exec(dashed)?.[0];
  if (file === '' || dash === undefined || dashed === before) return null;
  const head = dashed.slice(0, -dash.length);
  const criterion = head.trim();
  return criterion === '' || head === head.trimEnd() ? null : { criterion, file };
}

/** @param {string} file */
const isTestPath = (file) =>
  !path.isAbsolute(file) &&
  !file.split('/').includes('..') &&
  path.posix.normalize(file) === file &&
  /\.(?:tsx?|sql)$/.test(file) &&
  TESTBESTAND.test(file);

/** A criterion or title as they are compared (AC-5). @param {string} text */
function comparable(text) {
  const plain = text.replace(/[`*]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return plain.endsWith('.') ? plain.slice(0, -1).trimEnd() : plain;
}

/**
 * The plain strings of a SQL file outside `skip(…)`, `todo(…)` and `todo_start(…)` (AC-7); null when it cannot be read.
 * @param {string} sql
 */
function sqlTitles(sql) {
  const { tokens, fout } = lexPostgres(sql);
  if (fout !== null) return null;
  const code = tokens.filter((token) => token.soort !== 'comment');
  /** @type {string[]} */
  const titles = [];
  let depth = 0; // above 0 inside the arguments of a skip or todo call
  for (const [at, { soort, tekst }] of code.entries()) {
    const opensSkip = depth === 0 && tekst === '(' && SKIP_CALL.test(code[at - 1]?.tekst ?? '');
    if (opensSkip || (depth > 0 && tekst === '(')) depth += 1;
    else if (depth > 0 && tekst === ')') depth -= 1;
    else if (depth === 0 && soort === 'string') titles.push(tekst.slice(1, -1).replaceAll("''", "'"));
  }
  return titles;
}

/** @param {string} file @param {string} text */
function titlesOf(file, text) {
  const titles = file.endsWith('.sql') ? sqlTitles(text) : [...liveTitles(text, file, { testsOnly: true })];
  return titles?.map(comparable) ?? null;
}

/**
 * Gives each line of one file its own title: first the equal ones, then those that end in `: <criterion>` (AC-8).
 * @param {Line[]} lines @param {string[]} titles @returns {{ at: number, error: string }[]}
 */
function unproven(lines, titles) {
  /** @type {Set<number>} */
  const taken = new Set();
  let open = lines;
  const equal = (/** @type {string} */ title, /** @type {string} */ key) => title === key;
  const suffix = (/** @type {string} */ title, /** @type {string} */ key) => title.endsWith(`: ${key}`);
  for (const matches of [equal, suffix]) {
    open = open.filter(({ key }) => {
      const found = titles.findIndex((title, i) => !taken.has(i) && matches(title, key));
      if (found !== -1) taken.add(found);
      return found === -1;
    });
  }
  return open.map(({ at, criterion, key, file }) => {
    const used = titles.some((title) => equal(title, key) || suffix(title, key));
    const error = used
      ? `"${criterion}": its test in ${file} already proves another line`
      : `"${criterion}": no live test in ${file} has this title`;
    return { at, error };
  });
}

/**
 * The errors of all lines that name one file (AC-4 to AC-8).
 * @param {string} file @param {Line[]} lines @param {(file: string) => string | null} read
 */
function fileErrors(file, lines, read) {
  const every = (/** @type {string} */ what) =>
    lines.map(({ at, criterion }) => ({ at, error: `"${criterion}": ${file} ${what}` }));
  if (!isTestPath(file)) return every('is not a test file');
  const text = read(file);
  if (text === null) return every('does not exist');
  const titles = titlesOf(file, text);
  return titles === null ? every('cannot be parsed') : unproven(lines, titles);
}

/**
 * A body without a brief: on full an existing spec under `## Spec` has to take its place (AC-11, AC-12).
 * @param {string} body @param {(file: string) => string | null} read @returns {Result}
 */
function withoutBrief(body, read) {
  const route = routeLine(body);
  if (!('route' in route) || route.route !== 'full') return { errors: [], criteria: null };
  const section = specSection(body);
  // "Living specs" belongs to a brief: its other labels are written in a form that the gate cannot read.
  const broken = section.some((line) => labelOf(line.replace(LEAD, ''))?.name === 'living specs');
  const named = broken ? [] : section.join('\n').matchAll(SPEC_PATH);
  for (const [, ticked, linked] of named) {
    const file = ticked ?? linked ?? '';
    if (read(file) !== null) return { errors: [], criteria: null, spec: file };
  }
  return { errors: [NEEDS_SPEC], criteria: null };
}

/**
 * The errors of the brief in a PR body, without prefix, and the number of its entries (null without a brief).
 * @param {{ body: string | null, read: (file: string) => string | null }} input @returns {Result}
 */
export function briefGate({ body, read }) {
  const entries = briefItems(body);
  if (entries === null) return withoutBrief(body ?? '', read);
  if (entries.length === 0) return { errors: ['the brief has no criteria under "Done when:"'], criteria: 0 };
  /** @type {{ at: number, error: string }[]} */
  const errors = [];
  /** @type {Map<string, Line[]>} */
  const files = new Map();
  for (const [at, entry] of entries.entries()) {
    const marked = entry.startsWith('? ');
    const split = marked ? null : splitEntry(entry);
    if (split === null) {
      const line = marked ? entry.slice(2) : entry;
      errors.push({ at, error: `"${line}": write it as - <criterion> — <test file in backticks>` });
      continue;
    }
    const { criterion, file } = split;
    files.set(file, [...(files.get(file) ?? []), { at, criterion, key: comparable(criterion), file }]);
  }
  for (const [file, lines] of files) errors.push(...fileErrors(file, lines, read));
  return { errors: errors.sort((a, b) => a.at - b.at).map(({ error }) => error), criteria: entries.length };
}

/** A line of output: a control character from the body is printed escaped (AC-9). @param {string} line */
const output = (line) =>
  `${PREFIX}${line.replace(/\p{Cc}/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`;

/**
 * What `check:brief` prints for a body: the lines, and whether they are errors.
 * @param {string} body @param {(file: string) => string | null} read
 */
export function briefLines(body, read) {
  if (body === '') return { lines: [output('no PR body, nothing to check')], failed: false };
  const { errors, criteria, spec } = briefGate({ body, read });
  if (errors.length > 0) return { lines: errors.map(output), failed: true };
  const without = spec === undefined ? 'nothing to check' : `a spec instead: ${spec}`;
  const done =
    criteria === null ? `no brief under ## Spec, ${without}` : `${String(criteria)} done criteria, each with its test`;
  return { lines: [output(done)], failed: false };
}

/** @param {string} file */
function textOf(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** @param {string[]} args @param {NodeJS.ProcessEnv} env */
function main([bodyFile], env) {
  const body = bodyFile === undefined ? (env['PR_BODY'] ?? '') : textOf(bodyFile);
  const { lines, failed } =
    body === null ? { lines: [output(`${bodyFile ?? ''}: cannot be read`)], failed: true } : briefLines(body, textOf);
  (failed ? process.stderr : process.stdout).write(lines.join(''));
  if (failed) process.exitCode = 1;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2), process.env);
