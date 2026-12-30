// Spec agent-recepten (lesson #893): a command that an agent instruction or the recipe card prescribes passes the
// role gate (`decide`) and `permissions.deny`, and a `gh api` endpoint with {owner} or {repo} is in quotes.
// Called from `docsViolations` (check-docs.mjs).

import { alternation } from '../../rails/hooks/lib/bilingual.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { CODESPAN, FENCE, closingFence } from './markdown.mjs';
import { CARD, cardRows } from './recipes.mjs';
import { covers } from './without-prompt.mjs';
import { fieldOf } from './field.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {import('../../rails/hooks/lib/role-gate.mjs').Config} Config */
/** @typedef {{ config: Config, networkForms: string[], deny: string[] }} Lines */
/** `span`: from a code span outside the card (only there the exception for a bare `pnpm <script>` applies). */
/** @typedef {{ command: string, line: number, exception: boolean, span: boolean }} Candidate */

const GATES = '.claude/gates.json';
const APP = '.claude/gates.app.json';
const SETTINGS = '.claude/settings.json';
const INSTRUCTIONS = [
  /^\.claude\/skills\/.+\.md$/,
  /^\.claude\/(?:agents|rules)\/[^/]+\.md$/,
  /^\.claude\/repo\.md$/,
  /^AGENTS\.md$/,
  /^CLAUDE\.md$/,
];
const PROGRAM = /^(?:git|gh|pnpm|node) /;
const SHORTENED = /[*…]|\.\.\./;
// A refusal word in Dutch or English from the shared word table (spec english-conversion-expand, deel J).
const REJECTION = new RegExp(`(?<![\\p{L}\\p{N}_-])${alternation('refusalWord')}(?![\\p{L}\\p{N}_-])`, 'iu');
// A sentence ends at `;`, a sentence end, a blank line, a `|` without a `\` before it, or a line end before `|` or a list marker.
const SENTENCE_BOUNDARY = /;|[.!?](?=\s)|\n[ \t]*\n|(?<!\\)\||\n(?=[ \t]*(?:\||[-*][ \t]|\d+\.[ \t]))/g;
const ENDPOINT = /\{(?:owner|repo)\}/g;

/** @param {unknown} value @returns {string[]} */
function texts(value) {
  return Array.isArray(value) ? value.filter((x) => typeof x === 'string') : [];
}

/** @param {string} text @returns {boolean} */
function validJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The rules from gates.json (with the app file) and settings.json, a notice on invalid JSON, or null when the role gate
 * does not load the configuration.
 * @param {string[]} files @param {(file: string) => string} read @returns {Lines | Violation | null}
 */
function readLines(files, read) {
  const sources = [GATES, SETTINGS, ...(files.includes(APP) ? [APP] : [])];
  const broken = sources.find((file) => !validJson(read(file)));
  if (broken !== undefined) return { key: 'docs:recept-rolhek:config', message: `${broken}: no valid JSON` };
  /** @type {unknown} */
  const settings = JSON.parse(read(SETTINGS));
  try {
    const config = loadConfig(read(GATES), files.includes(APP) ? read(APP) : null);
    const deny = texts(fieldOf(fieldOf(settings, 'permissions'), 'deny')).flatMap((line) =>
      line.startsWith('Bash(') && line.endsWith(')') ? [line.slice(5, -1)] : [],
    );
    return { config, networkForms: texts(fieldOf(fieldOf(settings, 'sandbox'), 'excludedCommands')), deny };
  } catch {
    // A gates.json the role gate does not load: other sub-checks guard the shape (docs:paden), the role gate then fails closed.
    return null;
  }
}

/** The refusal of the role gate for the main session, or null. @param {Lines} lines @param {string} command */
function roleGateReason(lines, command) {
  const ctx = {
    root: '/repo',
    cwd: '/repo',
    config: lines.config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    networkForms: lines.networkForms,
    mergeTrusted: true,
    kitTrusted: true,
    runnerTrusted: true,
  };
  return decide({ tool_name: 'Bash', tool_input: { command } }, ctx).deny[0] ?? null;
}

/** Whether `{owner}` or `{repo}` is anywhere outside quotes. @param {string} command */
function bareEndpoint(command) {
  if (!/^gh\s+api\s/.test(command)) return false;
  for (const hit of command.matchAll(ENDPOINT)) {
    const before = command.slice(0, hit.index);
    const single = (before.match(/'/g) ?? []).length % 2 === 1;
    const double = (before.replace(/'[^']*'/g, '').match(/"/g) ?? []).length % 2 === 1;
    if (!single && !double) return true;
  }
  return false;
}

/** The reason of a notice, or null. @param {Lines} lines @param {string} command */
function reason(lines, command) {
  const filledIn = command.replace(/<[^>]+>/g, '1');
  const roleGate = roleGateReason(lines, filledIn);
  if (roleGate !== null) return ` the role gate refuses it: ${roleGate}`;
  if (lines.deny.some((pattern) => covers(pattern, filledIn))) return ` is in permissions.deny of ${SETTINGS}`;
  if (bareEndpoint(command))
    return ': put an endpoint with {owner} or {repo} in quotes, otherwise gh api runs in the sandbox and returns 401';
  return null;
}

/** The content of a code span, when it looks like a command. @param {string} span @returns {string | null} */
function asCommand(span) {
  const content = span
    .replace(/^`+|`+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\\\|/g, '|');
  return PROGRAM.test(content) && !SHORTENED.test(content) ? content : null;
}

/** The lines of code blocks as candidates; the text outside them with empty lines in their place. @param {string} raw */
function splitBlocks(raw) {
  /** @type {Candidate[]} */
  const blockLines = [];
  /** @type {string | null} */
  let open = null;
  const text = raw.split('\n').map((line, index) => {
    if (open === null) {
      open = FENCE.exec(line)?.[1] ?? null;
      return open === null ? line : '';
    }
    if (closingFence(line, open)) open = null;
    else if (!line.trimEnd().endsWith('\\')) {
      const command = asCommand(line);
      if (command !== null) blockLines.push({ command, line: index + 1, exception: false, span: false });
    }
    return '';
  });
  return { text: text.join('\n'), blockLines };
}

/** The sentence around `index`, without code spans. @param {string} text @param {{ start: number, end: number }[]} spans @param {number} index */
function sentenceAround(text, spans, index) {
  const inside = (/** @type {number} */ i) => spans.some((span) => i >= span.start && i < span.end);
  let begin = 0;
  let end = text.length;
  for (const m of text.matchAll(SENTENCE_BOUNDARY)) {
    if (inside(m.index)) continue;
    if (m.index < index) begin = m.index + m[0].length;
    else {
      end = m.index;
      break;
    }
  }
  return spans
    .filter((span) => span.start >= begin && span.end <= end)
    .reduceRight(
      (sentence, span) => sentence.slice(0, span.start - begin) + ' ' + sentence.slice(span.end - begin),
      text.slice(begin, end),
    );
}

/** @param {string} raw @returns {Candidate[]} */
function instructionCandidates(raw) {
  const { text, blockLines } = splitBlocks(raw);
  const spans = [...text.matchAll(CODESPAN)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  const fromSpans = spans.flatMap((span) => {
    const command = asCommand(text.slice(span.start, span.end));
    if (command === null) return [];
    const line = text.slice(0, span.start).split('\n').length;
    return [
      {
        command,
        line,
        exception: REJECTION.test(sentenceAround(text, spans, span.start)),
        span: true,
      },
    ];
  });
  return [...fromSpans, ...blockLines].filter(({ exception }) => !exception);
}

/** @param {string} raw @returns {Candidate[]} */
function cardCandidates(raw) {
  return cardRows(raw).flatMap(({ local, cloud, line }) =>
    [...`${local} ${cloud}`.matchAll(CODESPAN)].flatMap((m) => {
      const command = asCommand(m[0]);
      return command === null ? [] : [{ command, line, exception: false, span: false }];
    }),
  );
}

/** A bare `pnpm <script>` that does pass the role gate with a number is a reference. @param {Lines} lines @param {string} command */
function reference(lines, command) {
  return /^pnpm [\w:-]+$/.test(command) && roleGateReason(lines, `${command} 1`) === null;
}

/**
 * Spec agent-recepten: the prescribed commands in the agent instructions and the card.
 * @param {string[]} files @param {(file: string) => string} read @returns {Violation[]}
 */
export function recipeRoleGateViolations(files, read) {
  if (!files.includes(GATES) || !files.includes(SETTINGS)) return [];
  const lines = readLines(files, read);
  if (lines === null) return [];
  if ('key' in lines) return [lines];
  const seen = new Set();
  return files
    .filter((file) => file === CARD || INSTRUCTIONS.some((re) => re.test(file)))
    .flatMap((file) => {
      const candidates = file === CARD ? cardCandidates(read(file)) : instructionCandidates(read(file));
      return candidates.flatMap(({ command, line, span }) => {
        const why = span && reference(lines, command) ? null : reason(lines, command);
        return why === null
          ? []
          : [
              {
                key: `docs:recept-rolhek:${file}:${command}`,
                message: `${file}:${String(line)}: \`${command}\`${why}`,
              },
            ];
      });
    })
    .filter((v) => !seen.has(v.key) && Boolean(seen.add(v.key)));
}
