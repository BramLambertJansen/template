// Spec retro (docs/template/specs/retro.md) AC-16: the texts "Rulebook", "Docs" and "Starter" stand in their files.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

/** Backticks removed and whitespace collapsed (line breaks in markdown). */
const flat = (text: string): string => text.replace(/`/g, '').replace(/\s+/g, ' ');
const read = (file: string): string => readFileSync(file, 'utf8');

const framework = read('docs/framework.md');
/** The text of one rule, up to the next rule or heading. */
function rule(id: string): string {
  const from = framework.search(new RegExp(`\\*\\*${id}\\b`));
  if (from === -1) return '';
  const rest = framework.slice(from + 2);
  const next = rest.search(/\*\*R-[A-Z]+-\d+\b|\n#/);
  return flat(next === -1 ? rest : rest.slice(0, next));
}

/** The four questions of the form, in the order of AC-9. */
const QUESTIONS = ['the agents', 'the way of working', 'the use of subagents', 'the interaction with the owner'];
const inOrder = (text: string): boolean => {
  const at = QUESTIONS.map((question) => text.indexOf(question));
  return at.every((index, i) => index > (at[i - 1] ?? -1));
};

const row = (text: string, first: string): string =>
  text.split('\n').find((line) => line.startsWith(`| ${first}`)) ?? '';

describe('retro/AC-16 the rulebook', () => {
  test('retro/AC-16: R-WORK-13 keeps a one-off in the PR and names 0127', () => {
    expect(rule('R-WORK-13')).toContain(
      'a one-off stays a - signal: line under ## Retro of its PR; a lesson issue only at the second occurrence, or at once in the cases of 0127 point 2; a weakness that opens a running app or its data, also in template code that apps run, goes to the owner directly, never in public text; ',
    );
    expect(rule('R-WORK-13').match(/0127/g)?.length).toBeGreaterThan(1);
  });

  test('retro/AC-16: R-PRIN-12 counts friction that came back and names 0127', () => {
    expect(rule('R-PRIN-12')).toContain(
      'friction that came back counts as a trigger (R-PRIN-08), a one-off stays in the PR; in an app a proposal about the template follows R-WORK-13 (fw, 0127)',
    );
    expect(rule('R-PRIN-12')).not.toContain('measured friction in the session counts');
  });
});

describe('retro/AC-16 the docs', () => {
  const how = read('docs/how-it-works.md');

  test('retro/AC-16: the Retro row of how-it-works names the four questions in order', () => {
    const retro = flat(row(how, '**Retro**'));
    // CHANGED (owner decision 25 December 2026): the question about what was read but not used is gone.
    expect(retro).toContain('First: was the ticket needed. Then four questions');
    expect(inOrder(retro)).toBe(true);
    expect(flat(row(how, '**Lesson**'))).toContain('what went wrong twice, or once when it is serious (ADR 0127)');
    expect(row(how, '**Learning loop**')).toContain('leerpunten-voorsorteren.md#learning-loop');
  });

  test('retro/AC-16: the learning loop is its own last section, outside the prompt', () => {
    const doc = read('docs/operations/leerpunten-voorsorteren.md');
    const headings = [...doc.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
    expect(headings.at(-1)).toBe('Learning loop');
    const section = flat(doc.slice(doc.indexOf('\n## Learning loop\n')));
    // CHANGED (ticket 87): the skill does the grouping; the section points to it and keeps the rule.
    expect(section).toContain('The skill skill-sharpen (.claude/skills/skill-sharpen/SKILL.md) does this');
    expect(section).toContain('What came back at least twice becomes a change in the lowest form that holds');
    expect(section).toContain('This is not part of the weekly routine above.');
  });

  test('retro/AC-16: the recipe card has the search and names the lesson form', () => {
    const card = read('docs/operations/recepten.md');
    const search = card.split('\n').find((line) => line.startsWith('| Search a signal name')) ?? '';
    expect(search).toContain('node scripts/kit/signal-search.mjs <name>');
    expect(search).toContain('not a full search');
    expect(flat(row(card, 'Create a lesson'))).toContain('Lesson: <kind>: <one sentence>');
    const refuses = 'refuses a title or body that does not follow the lesson form and names what is missing';
    expect(card.split('\n').filter((line) => flat(line).includes(refuses))).toHaveLength(2);
  });

  test('retro/AC-16: agent-doorloop names the form and the Not measured lines', () => {
    const doc = read('docs/operations/agent-doorloop.md');
    const paragraph = doc.split('\n\n').find((part) => part.startsWith('`node scripts/kit/retro.mjs')) ?? '';
    expect(paragraph).toContain('form');
    expect(paragraph).toContain('Not measured:');
  });
});

describe('retro/AC-16 the starter', () => {
  test('retro/AC-16: at most three lines, the four questions in order, no signal-search', () => {
    const lines = read('starter/AGENTS.md').split('\n');
    const from = lines.findIndex((line) => line.startsWith('- Every PR ends with'));
    const rest = lines.slice(from + 1);
    const until = rest.findIndex((line) => line === '' || line.startsWith('- ') || line.startsWith('#'));
    const bullet = [lines[from] ?? '', ...rest.slice(0, until === -1 ? rest.length : until)];
    expect(from).toBeGreaterThan(-1);
    expect(bullet.length).toBeLessThanOrEqual(3);
    expect(inOrder(flat(bullet.join(' ')))).toBe(true);
    expect(flat(bullet.join(' '))).toContain('never in a PR or issue, also not as a gap in a protection.');
    expect(read('starter/AGENTS.md')).not.toContain('signal-search');
  });
});
