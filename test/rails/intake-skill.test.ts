import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { routeLine } from '../../scripts/kit/route.mjs';
import { expectAbsent } from '../support/absence';

// Spec intake/AC-1 to AC-8: the structure of the skill `intake`, in the template and in the starter.
const ROOT = path.join(import.meta.dirname, '../..');
const TEMPLATE = '.claude/skills/intake/SKILL.md';
const STARTER = 'starter/.claude/skills/intake/SKILL.md';
const BOTH = [TEMPLATE, STARTER] as const;

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** Each line with whether it is part of a code fence: a `#` line in a fence is no heading. */
function marked(text: string): { line: string; fenced: boolean }[] {
  let fenced = false;
  return text.split('\n').map((line) => {
    const fence = line.startsWith('```');
    const inside = fenced || fence;
    if (fence) fenced = !fenced;
    return { line, fenced: inside };
  });
}

const level = (line: string) => /^(#{1,6}) /.exec(line)?.[1]?.length ?? 0;

/** The text under `heading` up to the next heading of the same or a higher level; '' when the heading is absent. */
function section(text: string, heading: string): string {
  const lines = marked(text);
  const from = lines.findIndex(({ line, fenced }) => !fenced && line.trimEnd() === heading);
  if (from === -1) return '';
  const rest = lines.slice(from + 1);
  const end = rest.findIndex(({ line, fenced }) => !fenced && level(line) > 0 && level(line) <= level(heading));
  return (end === -1 ? rest : rest.slice(0, end)).map(({ line }) => line).join('\n');
}

/** The lines of a text outside code fences. */
const prose = (text: string) =>
  marked(text)
    .filter(({ fenced }) => !fenced)
    .map(({ line }) => line);

/** Of each `text` block the non-empty lines. */
const textBlocks = (text: string) =>
  [...text.matchAll(/^```text\n([\s\S]*?)^```$/gm)].map((match) =>
    (match[1] ?? '').split('\n').filter((line) => line.trim() !== ''),
  );

/** The label of a `<label>: <hint>` line; a line of another shape stays whole, so that it shows in the diff. */
const label = (line: string) => /^([A-Z][A-Za-z ]*): \S/.exec(line)?.[1] ?? line;

const LITE_CARD = ['What', 'Why', 'Route'];
const FULL_CARD = ['What', 'Why', 'You will see', 'Left out', 'Watch', 'Route'];
const INSTRUCTION = ['Goal', 'Context', 'Scope', 'Constraints', 'Done criteria', 'Assumptions'];
const HEADINGS = [
  '## When',
  '## Route first',
  '## Facts and questions',
  '### Challenge questions',
  '## Clear instruction',
  '## Plan card',
  '## After the yes',
  '## Unattended run',
  '## Sources',
];

describe('intake/AC-1: the skill files', () => {
  test.each(BOTH)('intake/AC-1: %s has name, description, size and the headings in order', (file) => {
    const text = read(file);
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
    const description = /^description: *(.*)$/m.exec(frontmatter)?.[1] ?? '';
    const headings = prose(text)
      .map((line) => line.trimEnd())
      .filter((line) => HEADINGS.includes(line));

    expect(/^name: *(.*)$/m.exec(frontmatter)?.[1]).toBe('intake');
    expect(description).toMatch(/\bmain session\b/i);
    expect(Buffer.byteLength(description)).toBeLessThanOrEqual(200);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(5120);
    expect(headings).toStrictEqual(HEADINGS);
  });
});

describe('intake/AC-2: the blocks and the plan card', () => {
  test('intake/AC-2: both files have the same three text blocks', () => {
    const template = textBlocks(read(TEMPLATE));

    expect(template).toHaveLength(3);
    expect(textBlocks(read(STARTER))).toStrictEqual(template);
  });

  test.each(BOTH)('intake/AC-2: %s has the three blocks in order, under their headings', (file) => {
    const text = read(file);
    const labels = (part: string) => textBlocks(part).map((block) => block.map(label));

    expect(labels(text)).toStrictEqual([INSTRUCTION, LITE_CARD, FULL_CARD]);
    expect(labels(section(text, '## Clear instruction'))).toStrictEqual([INSTRUCTION]);
    expect(labels(section(text, '## Plan card'))).toStrictEqual([LITE_CARD, FULL_CARD]);
  });

  test.each(BOTH)('intake/AC-2: %s names the word limit, who goes on and who waits for a yes', (file) => {
    const text = read(file);
    const card = prose(section(text, '## Plan card'));
    const goesOn = card.filter((line) =>
      [/\blite\b/, /\bgo(es)? on\b/i, /closing report/i].every((word) => word.test(line)),
    );
    const waits = card.filter((line) => [/\bfull\b/, /\bultra\b/, /\byes\b/i].every((word) => word.test(line)));
    const instruction = prose(section(text, '## Clear instruction')).filter(
      (line) => /only the instruction/i.test(line) && /\bno card\b/i.test(line),
    );

    expect(card.join('\n')).toMatch(/\b20 words\b/);
    expect(goesOn).not.toHaveLength(0);
    expect(waits).not.toHaveLength(0);
    expect(instruction).not.toHaveLength(0);
  });
});

describe('intake/AC-3: the challenge questions', () => {
  test.each(BOTH)('intake/AC-3: %s asks four questions, on ultra', (file) => {
    const text = section(read(file), '### Challenge questions');
    // A list item with its indented continuation lines.
    const items = [...text.matchAll(/^(?:[-*]|\d+\.) .*(?:\n[ \t]+\S.*)*/gm)].map((match) => match[0]);

    expect(text).toMatch(/\bultra\b/i);
    expect(items).toHaveLength(4);
    expect(items.filter((item) => item.includes('?'))).toHaveLength(4);
  });
});

describe('intake/AC-4: the template points to the script and the rules', () => {
  test.each([
    ['## Plan card', ['feiten.mjs route', 'R-WORK-03', 'R-WORK-04', 'the owner still lands it']],
    ['## After the yes', ['R-WORK-20', 'R-REPO-01']],
  ])('intake/AC-4: "%s" of the template names its references', (heading, names) => {
    const text = section(read(TEMPLATE), heading);

    for (const name of names) expect(text).toContain(name);
  });
});

describe('intake/AC-5: the starter file stands without the script and the rulebook', () => {
  test('intake/AC-5: the starter card names AGENTS.md and lets a small text change be lite', () => {
    const card = section(read(STARTER), '## Plan card');
    const small = prose(card).filter((line) => /small text change/i.test(line) && /\blite\b/.test(line));

    expect(card).toContain('AGENTS.md');
    expect(card).toContain('the owner still lands it');
    expect(small).not.toHaveLength(0);
  });

  test('intake/AC-5: the starter file names no feiten.mjs and no R-id', () => {
    const text = read(STARTER);

    // Without the file the absence would pass for the wrong reason.
    expect(text).toContain('## Plan card');
    expectAbsent(text, /feiten\.mjs/, { recognizes: ['node scripts/kit/feiten.mjs route', 'feiten.mjs specs'] });
    expectAbsent(text, /\bR-[A-Z]+-\d+/, {
      recognizes: ['(R-WORK-03)', 'R-REPO-01', 'R-PRIN-05'],
      allows: ['(D48)', 'ADR 0126'],
    });
  });
});

describe('intake/AC-6: the unattended run', () => {
  test.each(BOTH)('intake/AC-6: %s says when a run is unattended and where its card goes', (file) => {
    const text = section(read(file), '## Unattended run');
    const lines = text.split('\n');

    for (const name of [/\bgoal\b/i, /\bscope\b/i, /\bdone criteria\b/i, /`### Plan card`/, /\btester\b/]) {
      expect(text).toMatch(name);
    }
    expect(lines.filter((line) => /\bheadings\b/i.test(line))).not.toHaveLength(0);
    expect(lines.filter((line) => /\blead session\b/i.test(line))).not.toHaveLength(0);
  });

  test('intake/AC-6: the template puts the card under "In plain words"', () => {
    expect(section(read(TEMPLATE), '## Unattended run')).toContain('## In plain words');
  });

  test('intake/AC-6: "In plain words" of the PR template names the card heading, only in its comment', () => {
    const text = section(read('.github/pull_request_template.md'), '## In plain words');
    // Text up to the first opening mark is outside; each later piece is a comment up to its closing mark.
    const [before = '', ...pieces] = text.split('<!--');
    const comments = pieces.map((piece) => piece.split('-->')[0] ?? '').join('\n');
    const outside = [before, ...pieces.map((piece) => piece.split('-->').slice(1).join('\n'))].join('\n');

    expect(comments).toContain('### Plan card');
    expectAbsent(outside, /### Plan card/, { recognizes: ['### Plan card'] });
  });
});

describe('intake/AC-7: the route line of a PR body with the card in it', () => {
  test.each(BOTH)('intake/AC-7: the full card of %s counts as a route line only outside a block', (file) => {
    // The full card is the block with the label `Watch`.
    const card = textBlocks(read(file)).find((block) => block.some((line) => label(line) === 'Watch')) ?? [];
    const filled = card.map((line) => (label(line) === 'Route' ? 'Route: ultra: x' : `${label(line)}: filled`));
    const body = (open: string, close: string) =>
      [
        '## In plain words',
        'Words.',
        '### Plan card',
        ...[open, ...filled, close, open, ...filled, close],
        '## What and why',
        'Route: ultra: x',
      ].join('\n');

    expect(filled).toContain('Route: ultra: x');
    expect(routeLine(body('```text', '```'))).toStrictEqual({ route: 'ultra', reason: 'x' });
    expect(routeLine(body('', ''))).toStrictEqual({ problem: 'double' });
  });
});

describe('intake/AC-8: the sources', () => {
  test.each(BOTH)('intake/AC-8: %s names both sources, the licence and both holders', (file) => {
    const text = section(read(file), '## Sources');

    for (const name of [/supermatt/i, /mattpocock|Pocock\W+grilling/i, /\bMIT\b/, /Matt Pocock/, /Leonid Svyatov/]) {
      expect(text).toMatch(name);
    }
  });
});
