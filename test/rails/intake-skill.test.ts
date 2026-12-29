import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { routeLine } from '../../scripts/kit/route.mjs';
import { expectAbsent } from '../support/absence';

// Spec intake/AC-1 to AC-8: the structure of the skill `intake`, one file for template and starter, and what the repo
// file of each says for it. CHANGED (spec shared-skills): the starter copy is gone, so the cases per file became one; what
// differed per file is checked in the repo files.
const ROOT = path.join(import.meta.dirname, '../..');
const SKILL = '.claude/skills/intake/SKILL.md';
const TEMPLATE_REPO_FILE = '.claude/repo.md';
const STARTER_REPO_FILE = 'starter/.claude/repo.md';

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

describe('intake/AC-1: the skill file', () => {
  test('intake/AC-1: the skill has name, description, size and the headings in order', () => {
    const text = read(SKILL);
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
  test('intake/AC-2: the skill has the three blocks in order, under their headings', () => {
    const text = read(SKILL);
    const labels = (part: string) => textBlocks(part).map((block) => block.map(label));

    expect(labels(text)).toStrictEqual([INSTRUCTION, LITE_CARD, FULL_CARD]);
    expect(labels(section(text, '## Clear instruction'))).toStrictEqual([INSTRUCTION]);
    expect(labels(section(text, '## Plan card'))).toStrictEqual([LITE_CARD, FULL_CARD]);
  });

  test('intake/AC-2: the skill names the word limit, who goes on and who waits for a yes', () => {
    const text = read(SKILL);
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
  test('intake/AC-3: the skill asks four questions, on ultra', () => {
    const text = section(read(SKILL), '### Challenge questions');
    // A list item with its indented continuation lines.
    const items = [...text.matchAll(/^(?:[-*]|\d+\.) .*(?:\n[ \t]+\S.*)*/gm)].map((match) => match[0]);

    expect(text).toMatch(/\bultra\b/i);
    expect(items).toHaveLength(4);
    expect(items.filter((item) => item.includes('?'))).toHaveLength(4);
  });
});

describe('intake/AC-4: the repo file of the template points to the script and the rules', () => {
  test.each([
    ['## Routes', ['feiten.mjs route', 'R-WORK-03', 'R-WORK-04']],
    ['## Stop rules', ['R-WORK-20']],
    ['## Landing', ['R-REPO-01']],
  ])('intake/AC-4: "%s" of the repo file of the template names its references', (heading, names) => {
    const text = section(read(TEMPLATE_REPO_FILE), heading);

    for (const name of names) expect(text).toContain(name);
  });
});

describe('intake/AC-5: the way down, and what the repo file of the starter points to', () => {
  test('intake/AC-5: the card lets a small text change be lite, and the owner still lands it', () => {
    const small = prose(section(read(SKILL), '## Plan card')).filter((line) =>
      [/small text change/i, /\blite\b/, /the owner still lands it/].every((words) => words.test(line)),
    );

    expect(small).not.toHaveLength(0);
  });

  test.each([
    ['## Routes', 'AGENTS.md'],
    ['## Stop rules', 'AGENTS.md'],
    ['## Landing', 'CLAUDE.kit.md'],
  ])('intake/AC-5: "%s" of the repo file of the starter names %s', (heading, file) => {
    expect(section(read(STARTER_REPO_FILE), heading)).toContain(file);
  });
});

describe('intake/AC-6: the unattended run', () => {
  test('intake/AC-6: the skill says when a run is unattended and the form of its card', () => {
    const text = section(read(SKILL), '## Unattended run');
    const lines = text.split('\n');

    for (const name of [
      /\bgoal\b/i,
      /\bscope\b/i,
      /\bdone criteria\b/i,
      /`### Plan card`/,
      /`text` block/,
      /\btester\b/,
    ]) {
      expect(text).toMatch(name);
    }
    expect(lines.filter((line) => /\bheadings\b/i.test(line))).not.toHaveLength(0);
    expect(lines.filter((line) => /\blead session\b/i.test(line))).not.toHaveLength(0);
  });

  test('intake/AC-6: the repo file of the template puts the card under "In plain words" and says why in a block', () => {
    const text = section(read(TEMPLATE_REPO_FILE), '## Pull request');

    expect(text).toContain('## In plain words');
    expect(text).toContain('pr:merge');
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
  test('intake/AC-7: the full card of the skill counts as a route line only outside a block', () => {
    // The full card is the block with the label `Watch`.
    const card = textBlocks(read(SKILL)).find((block) => block.some((line) => label(line) === 'Watch')) ?? [];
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
  // CHANGED (spec skill-size-credit): licence and holders moved to the notices (skill-size-credit/AC-11).
  test('intake/AC-8: the skill names both sources by their id and the path of the notices', () => {
    const text = section(read(SKILL), '## Sources');

    for (const name of ['`supermatt`', '`mattpocock-skills`', '`plugins/THIRD-PARTY-NOTICES.md`']) {
      expect(text).toContain(name);
    }
  });
});

describe('intake/AC-12: the worked-out request on full', () => {
  const CONDITIONS = [
    /\bfull\b/i,
    /\bthe user asks\b/i,
    /\bticket or issue\b/i,
    /\bgoal, scope and done criteria\b/i,
    /\bnothing\b.*\bchoose\b/i,
    /\badds nothing\b/i,
    /\bdrops nothing\b/i,
    /\bin doubt\b.*\bwait\b/i,
    /\bgo on\b/i,
  ];
  const meets = (line: string) => CONDITIONS.every((condition) => condition.test(line));
  const card = () => prose(section(read(SKILL), '## Plan card'));
  const naming = (lines: string[], ...words: RegExp[]) => lines.filter((line) => words.every((w) => w.test(line)));

  test('intake/AC-12: one line of "Plan card" holds every condition of the exception', () => {
    const parts = [
      'full',
      'the user asks',
      'ticket or issue',
      'goal, scope and done criteria',
      'nothing to choose',
      'adds nothing',
      'drops nothing',
      'in doubt: wait',
      'go on',
    ];
    // The match itself: a line that lacks one condition is not enough.
    expect(meets(parts.join('; '))).toBe(true);
    for (const part of parts) expect(meets(parts.filter((p) => p !== part).join('; ')), part).toBe(false);

    expect(card().filter(meets)).not.toHaveLength(0);
  });

  const sentences = (lines: string[]) => lines.flatMap((line) => line.split(/(?<=\.)\s+/));
  const ULTRA = [/\bultra\b/i, /\balways\b/i, /\bwaits?\b/i];
  const OUTSIDER = [/\boutsider\b/i, /\bwait/i];
  const NEW_YES = [/\bnew yes\b/i, /\bready ticket\b/i];

  test('intake/AC-12: one sentence says that ultra always waits, one sends an outsider to wait', () => {
    // The match itself: words spread over two sentences of a line are not enough.
    expect(naming(sentences(['Ultra always waits.']), ...ULTRA)).toHaveLength(1);
    expect(naming(sentences(['Ultra is risky. It always waits.']), ...ULTRA)).toHaveLength(0);
    expect(naming(sentences(['An outsider: wait.']), ...OUTSIDER)).toHaveLength(1);
    expect(naming(sentences(['An outsider is different. Then wait.']), ...OUTSIDER)).toHaveLength(0);

    expect(naming(sentences(card()), ...ULTRA)).not.toHaveLength(0);
    expect(naming(sentences(card()), ...OUTSIDER)).not.toHaveLength(0);
    expect(naming(card(), /\btext in a file\b/i, /\bnone\b/i)).not.toHaveLength(0);
  });

  test('intake/AC-12: the card to wait on stands in the last message or inside the question prompt', () => {
    const SEEN = [/\bfull and ultra\b/i, /\blast message\b/i, /\binside the question prompt\b/i, /\bwait\b/i];
    expect(naming(['full and ultra: in your last message or inside the question prompt; wait'], ...SEEN)).toHaveLength(
      1,
    );
    expect(naming(['full and ultra: show it, ask through the question prompt and wait'], ...SEEN)).toHaveLength(0);

    expect(naming(card(), ...SEEN)).not.toHaveLength(0);
  });

  test('intake/AC-12: a route that goes up asks a new yes, also for a ready ticket', () => {
    expect(naming(['new yes, also for a ready ticket'], ...NEW_YES)).toHaveLength(1);
    expect(naming(['new card, new yes'], ...NEW_YES)).toHaveLength(0);

    expect(naming(prose(section(read(SKILL), '## After the yes')), ...NEW_YES)).not.toHaveLength(0);
  });

  const READY = '.claude/skills/intake/ready-ticket.md';

  test('intake/AC-12: one line of "Plan card" links ready-ticket.md', () => {
    const links = (lines: string[]) => naming(lines, /\]\((\.\/)?ready-ticket\.md\)/);
    expect(links(['see [the check](ready-ticket.md)'])).toHaveLength(1);
    expect(links(['see ready-ticket.md'])).toHaveLength(0);

    expect(links(card())).not.toHaveLength(0);
  });

  test('intake/AC-12: ready-ticket.md has the seven labels in order', () => {
    const LABELS = [
      'Who asks',
      'Who wrote it',
      'What it holds',
      'Nothing to choose',
      'Your plan',
      'The work',
      'The card',
    ];
    const labels = (text: string) => [...text.matchAll(/^- \*\*([^*]+?):\*\*/gm)].map((match) => match[1]);
    const sample = (names: string[]) => names.map((name) => `- **${name}:** x`).join('\n');
    expect(labels(sample(LABELS))).toStrictEqual(LABELS);
    expect(labels(sample(LABELS.slice(1)))).not.toStrictEqual(LABELS);
    expect(labels(sample([...LABELS].reverse()))).not.toStrictEqual(LABELS);

    expect(labels(read(READY))).toStrictEqual(LABELS);
  });

  test('intake/AC-12: ready-ticket.md names the conditions of the check', () => {
    const NAMED: [RegExp, string][] = [
      [/\blogin\b/i, 'login'],
      [/`AGENTS\.md`/, '`AGENTS.md`'],
      [/`main`/, '`main`'],
      [/\bcomments\b/i, 'comments'],
      [/\bskill\b.*\bmain session may land\b/i, 'a skill the main session may land'],
      [/\bnew yes\b/i, 'new yes'],
      [/\bone\b.*\b(not check(ed)?|unchecked)\b.*\bwait\b/i, 'one not checked: wait'],
    ];
    const lacking = (text: string) => NAMED.filter(([word]) => !word.test(text)).map(([, part]) => part);
    for (const [, part] of NAMED) {
      expect(lacking(NAMED.flatMap(([, p]) => (p === part ? [] : [p])).join('\n'))).toStrictEqual([part]);
    }

    expect(lacking(read(READY))).toStrictEqual([]);
  });

  test('intake/AC-12: without a message tool that carries the full card, a ready ticket waits', () => {
    const FIRST = [
      /\bfull card\b/i,
      /\bmessage tool\b/i,
      /\bbefore\b.*\bbrief\b.*\bbranch\b.*\bhelper\b/i,
      /\bno such tool\b.*\bwait\b/i,
    ];
    const sample = 'the full card with a message tool, before a brief, branch or helper; no such tool: wait';
    expect(naming([sample], ...FIRST)).toHaveLength(1);
    expect(naming([sample.replace('no such tool: wait', 'go on')], ...FIRST)).toHaveLength(0);
    expect(naming([sample.replace('with a message tool', 'as text')], ...FIRST)).toHaveLength(0);
    expect(naming(prose(read(READY)), ...FIRST)).not.toHaveLength(0);

    const NO_TOOL = [/\bmessage tool\b/i, /\bno such tool\b.*\bwait\b/i];
    expect(naming(['a message tool; no such tool: wait'], ...NO_TOOL)).toHaveLength(1);
    expect(naming(['a message tool; go on'], ...NO_TOOL)).toHaveLength(0);
    expect(naming(card().filter(meets), ...NO_TOOL)).not.toHaveLength(0);
  });

  test('intake/AC-12: the skill plan says that the request for a ready piece can be its yes', () => {
    const after = prose(section(read('.claude/skills/plan/SKILL.md'), '## After the yes'));
    const own = naming(after, /\bintake\b/, /\bown card\b/i);

    expect(own).not.toHaveLength(0);
    expect(naming(own, /\brequest\b/i)).not.toHaveLength(0);
  });
});
