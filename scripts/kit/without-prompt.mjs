// Spec zonder-prompt (lesson #873): a document that names a command outside the sandbox "zonder prompt" agrees with
// `permissions.allow`, `ask` and `deny` in .claude/settings.json. Called from `docsViolations` (check-docs.mjs).

import { adrStatus } from '../../rails/hooks/lib/ac-coverage.mjs';
import { canonical, escape, readWords } from '../../rails/hooks/lib/bilingual.mjs';
import { CODESPAN, FENCE, closingFence } from './markdown.mjs';
import { fieldOf } from './field.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ allow: string[], ask: string[], deny: string[], excluded: string[], autoAllow: boolean }} Lines */

const SETTINGS = '.claude/settings.json';
const RANGE = [
  /^docs\/framework\.md$/,
  /^docs\/ENVIRONMENT\.md$/,
  /^docs\/operations\/.+\.md$/,
  /^docs\/(?:template\/)?adr\/[^/]+\.md$/,
  /^AGENTS\.md$/,
  /^CLAUDE\.md$/,
  /^\.claude\/(?:rules|agents)\/.+\.md$/,
];
const ADR = /^docs\/(?:template\/)?adr\//;
// An ADR that is proposed or accepted, in Dutch or English (spec english-conversion-expand/AC-8).
const ADR_VALID = new Set(['voorgesteld', 'geaccepteerd']);
/**
 * The Dutch word of `noPrompt` and its English word as a regex group source, any run of whitespace between the words
 * (spec english-conversion-expand, deel J: the claim words come from the shared word table).
 * @param {string} dutch
 */
const words = (dutch) =>
  `(?:${readWords('noPrompt')
    .filter((word) => canonical('noPrompt', word) === dutch)
    .map((word) => word.split(' ').map(escape).join('\\s+'))
    .join('|')})`;
const CLAIM = new RegExp(`(?<![\\p{L}\\p{N}_-])${words('zonder prompt')}(?![\\p{L}\\p{N}_-])`, 'giu');
const HOOK_SENTENCE = new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${words('rolhek')}|hooks?)(?![\\p{L}\\p{N}_-])`, 'iu');
const SENTENCE_BOUNDARY = /;|[.!?](?=\s)|\n[ \t]*\n/g;
// Separator inside an enumeration: comma, "en", "of" and whitespace, but no blank line (that ends the paragraph).
const SEPARATOR = new RegExp(`^(?:[ \\t,]|\\n(?![ \\t]*\\n)|\\b${words('en')}\\b|\\b${words('of')}\\b)*$`);
const COMMAND = /^[a-z]\S*\s+\S/;

/** @param {unknown} value @returns {string[]} */
function texts(value) {
  return Array.isArray(value) ? value.filter((x) => typeof x === 'string') : [];
}

/** @param {string[]} lines @returns {string[]} the patterns inside `Bash(…)` */
function bash(lines) {
  return lines.flatMap((line) => (line.startsWith('Bash(') && line.endsWith(')') ? [line.slice(5, -1)] : []));
}

/** @param {string} text @returns {Lines | null} */
function readLines(text) {
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const permissions = fieldOf(data, 'permissions');
  const sandbox = fieldOf(data, 'sandbox');
  return {
    allow: bash(texts(fieldOf(permissions, 'allow'))),
    ask: bash(texts(fieldOf(permissions, 'ask'))),
    deny: bash(texts(fieldOf(permissions, 'deny'))),
    excluded: texts(fieldOf(sandbox, 'excludedCommands')),
    autoAllow: fieldOf(sandbox, 'autoAllowBashIfSandboxed') === true,
  };
}

/**
 * Whether a permission pattern covers the command, as in Claude Code: `*` is any text, a closing ` *` also covers the
 * bare command. The command is tested literally.
 * @param {string} pattern @param {string} command
 */
export function covers(pattern, command) {
  const bare = pattern.endsWith(' *') ? pattern.slice(0, -2) : pattern;
  const source = bare
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}${pattern.endsWith(' *') ? '(?: .*)?' : ''}$`, 's').test(command);
}

/** @param {Lines} lines @param {string} command @returns {string | null} the reason, or null when the claim holds */
function reason(lines, command) {
  for (const list of /** @type {const} */ (['deny', 'ask'])) {
    if (lines[list].some((p) => covers(p, command))) return `is in permissions.${list}`;
  }
  const outside = !lines.autoAllow || lines.excluded.some((p) => covers(p, command));
  return outside && !lines.allow.some((p) => covers(p, command)) ? 'is not in permissions.allow' : null;
}

/** Code blocks between fences become empty lines; the line numbers stay the same. @param {string} text */
function withoutBlocks(text) {
  /** @type {string | null} */
  let open = null;
  return text
    .split('\n')
    .map((line) => {
      if (open === null) {
        open = FENCE.exec(line)?.[1] ?? null;
        return open === null ? line : '';
      }
      if (closingFence(line, open)) open = null;
      return '';
    })
    .join('\n');
}

/** @param {{ start: number, end: number }[]} spans @param {number} index */
function inSpan(spans, index) {
  return spans.some((span) => index >= span.start && index < span.end);
}

/** The sentence around `index`, with code spans left out. @param {string} text @param {{ start: number, end: number }[]} spans @param {number} index */
function sentenceAround(text, spans, index) {
  let begin = 0;
  let end = text.length;
  for (const m of text.matchAll(SENTENCE_BOUNDARY)) {
    if (inSpan(spans, m.index)) continue;
    if (m.index < index) begin = m.index + m[0].length;
    else if (m.index > index) {
      end = m.index;
      break;
    }
  }
  return spans.reduce(
    (sentence, span) =>
      span.start >= begin && span.end <= end ? sentence.replace(text.slice(span.start, span.end), ' ') : sentence,
    text.slice(begin, end),
  );
}

/** The commands in the enumeration right before `index`. @param {string} text @param {{ start: number, end: number }[]} spans @param {number} index */
function enumeration(text, spans, index) {
  /** @type {string[]} */
  const commands = [];
  let position = index;
  for (const span of [...spans].reverse()) {
    if (span.end > position) continue;
    if (!SEPARATOR.test(text.slice(span.end, position))) break;
    const content = text
      .slice(span.start, span.end)
      .replace(/^`+|`+$/g, '')
      .trim();
    if (COMMAND.test(content)) commands.unshift(content);
    position = span.start;
  }
  return commands;
}

/** @param {string} file @param {string} raw @param {Lines} lines @returns {Violation[]} */
function fileViolations(file, raw, lines) {
  const text = withoutBlocks(raw);
  const spans = [...text.matchAll(CODESPAN)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  /** @type {Violation[]} */
  const out = [];
  for (const claim of text.matchAll(CLAIM)) {
    if (inSpan(spans, claim.index) || HOOK_SENTENCE.test(sentenceAround(text, spans, claim.index))) continue;
    const line = text.slice(0, claim.index).split('\n').length;
    for (const command of enumeration(text, spans, claim.index)) {
      const why = reason(lines, command);
      if (why === null) continue;
      out.push({
        key: `docs:zonder-prompt:${file}:${command}`,
        message: `${file}:${String(line)}: \`${command}\` is called zonder prompt, but ${why} of ${SETTINGS}`,
      });
    }
  }
  return out;
}

/**
 * Spec zonder-prompt: every claim "zonder prompt" in the normative documents against .claude/settings.json.
 * @param {string[]} files @param {(file: string) => string} read @returns {Violation[]}
 */
export function withoutPromptViolations(files, read) {
  if (!files.includes(SETTINGS)) return [];
  const lines = readLines(read(SETTINGS));
  if (lines === null) return [{ key: 'docs:zonder-prompt:settings', message: `${SETTINGS}: no valid JSON` }];
  const seen = new Set();
  return files
    .filter((file) => RANGE.some((re) => re.test(file)))
    .flatMap((file) => {
      const raw = read(file);
      return ADR.test(file) && !ADR_VALID.has(adrStatus(raw) ?? '') ? [] : fileViolations(file, raw, lines);
    })
    .filter((v) => !seen.has(v.key) && Boolean(seen.add(v.key)));
}
