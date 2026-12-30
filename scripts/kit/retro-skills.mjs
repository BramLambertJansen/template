// The `Skills loaded:` line of the `## Retro` block (spec retro, AC-9; ticket 87): which skills of this repository the
// branch sessions loaded. PR texts are public, so a skill from a plugin or a user's own folder is only counted. Reads the
// parsed transcript lines that `collect` of metrics-tokens.mjs hands over. Tested in test/scripts/retro-skills.test.ts.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fieldOf } from './field.mjs';

const FILL_IN = '[fill in]';
// A typed command, in both stored forms: with or without `<command-message>` before the name.
const TYPED = /^(?:<command-message>[^<]*<\/command-message>\s*)?<command-name>\/([^<]*)<\/command-name>/;
const SKILL_FILE = /(?:^|\/)\.claude\/skills\/([^/]+)\/SKILL\.md$/;

/** The folders with a SKILL.md in `.claude/skills/` of a worktree root; none without a root. @param {string | null} root */
export function knownSkills(root) {
  if (root === null) return [];
  const dir = path.join(root, '.claude', 'skills');
  return existsSync(dir) ? readdirSync(dir).filter((name) => existsSync(path.join(dir, name, 'SKILL.md'))) : [];
}

/** @typedef {{ loaded: Set<string>, files: Set<string>, others: Set<string>, read: Set<string> }} Found */
/** @typedef {(found: Found) => void} Effect what a call adds once its result says it succeeded */

/**
 * The effect of one tool_use block, or undefined when it says nothing about a skill.
 * @param {unknown} block @param {ReadonlySet<string>} known @returns {Effect | undefined}
 */
function effectOf(block, known) {
  const input = fieldOf(block, 'input');
  if (fieldOf(block, 'name') === 'Skill') {
    const skill = fieldOf(input, 'skill');
    if (typeof skill !== 'string') return undefined;
    return (found) => (known.has(skill) ? found.loaded : found.others).add(skill);
  }
  if (fieldOf(block, 'name') !== 'Read') return undefined;
  const skill = SKILL_FILE.exec(String(fieldOf(input, 'file_path')))?.[1];
  return skill === undefined || !known.has(skill) ? undefined : (found) => found.files.add(skill);
}

/**
 * Handles one content block: remembers a tool call, and applies its effect at a result without `is_error`.
 * @param {{ found: Found, calls: Map<unknown, Effect>, known: ReadonlySet<string> }} transcript
 * @param {unknown} type the line type @param {unknown} block
 */
function addBlock({ found, calls, known }, type, block) {
  if (type === 'assistant' && fieldOf(block, 'type') === 'tool_use') {
    const effect = effectOf(block, known);
    if (effect !== undefined) calls.set(fieldOf(block, 'id'), effect);
  }
  if (type === 'user' && fieldOf(block, 'type') === 'tool_result' && fieldOf(block, 'is_error') !== true)
    calls.get(fieldOf(block, 'tool_use_id'))?.(found);
}

/**
 * Adds what one transcript shows. A call counts only with a result without `is_error`; a typed command only when its
 * name is a skill of this repository.
 * @param {Found} found @param {readonly unknown[]} lines @param {ReadonlySet<string>} known
 */
function addTranscript(found, lines, known) {
  const transcript = { found, calls: new Map(), known };
  for (const line of lines) {
    const type = fieldOf(line, 'type');
    const content = fieldOf(fieldOf(line, 'message'), 'content');
    if (Array.isArray(content)) for (const block of content) addBlock(transcript, type, block);
    else if (type === 'user' && typeof content === 'string') {
      const name = TYPED.exec(content)?.[1];
      if (name !== undefined && known.has(name)) found.loaded.add(name);
    }
  }
}

/** The parts of the line that apply. @param {Found} found @param {number} total sessions of the branch */
function lineOf({ loaded, files, others, read }, total) {
  if (read.size === 0) return FILL_IN;
  const onlyRead = [...files].filter((name) => !loaded.has(name)).sort();
  const parts = [
    ...(loaded.size === 0 ? [] : [[...loaded].sort().join(', ')]),
    ...(onlyRead.length === 0 ? [] : [`read as a file: ${onlyRead.join(', ')}`]),
    ...(others.size === 0 ? [] : [`${String(others.size)} ${others.size === 1 ? 'other' : 'others'}`]),
  ];
  const notRead = total - read.size;
  if (notRead > 0) parts.push(`${String(notRead)} of ${String(total)} sessions not read`);
  return parts.length === 0 ? 'none' : parts.join('; ');
}

/**
 * Collects over the transcripts of the branch sessions: `add` is the `onTranscript` of `collect`, `line` the value behind
 * `Skills loaded:`.
 * @param {readonly string[]} names the skills of this repository
 */
export function skillTally(names) {
  const known = new Set(names);
  /** @type {Found} */
  const found = { loaded: new Set(), files: new Set(), others: new Set(), read: new Set() };
  return {
    add: (/** @type {string} */ session, /** @type {readonly unknown[]} */ lines) => {
      found.read.add(session);
      addTranscript(found, lines, known);
    },
    line: (/** @type {number} */ total) => lineOf(found, total),
  };
}
