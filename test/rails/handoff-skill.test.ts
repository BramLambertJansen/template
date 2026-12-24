import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { CODESPAN } from '../../scripts/kit/markdown.mjs';

// Spec handoff/AC-1 to AC-11: the skill `handoff`, what makes it load, and the rule that points to it. The literal blocks
// of the spec are compared literally; the rest by structure and key words, over text with the line wrapping taken out.
const ROOT = path.join(import.meta.dirname, '../..');
const SKILL = '.claude/skills/handoff/SKILL.md';

const HEADINGS = ['## When', '## Before you write', '## The handover', '## Where it goes', '## Sources'];
const HANDOVER_BLOCK = [
  'Handover, true on <date and time>. First check branch, SHA and PR; the state of now counts.',
  'The decisions stand: do not ask them again. A permission to land or for a step that cannot be undone never carries over: ask it again. Nor does one that a rule asks per case (a protected file, a dependency, a weaker check or test), unless the approved plan names it.',
  'Goal: <what must be reached, and why>',
  'Decisions: <what was decided or ruled out, why, by whom; a yes on a plan card with its route and where the card is>',
  'State: <repository, folder, branch, SHA, PR; uncommitted, unpushed, unfinished or unreviewed; checks with the SHA they ran on>',
  'Failed attempts: <what did not work, and why>',
  'Next step: <one concrete action>',
  'Paths: <files, PR, spec, ticket>',
];
const FRESH_SESSION = [
  'When the PR waits for the owner, or agreed work remains after the cleanup: load the skill `handoff`, which offers a fresh session once per piece.',
  'The lesson step is done first. A handover before the landing names the cleanup as open, with any lesson in the PR that still has to be filed.',
  'Otherwise the closing sentence of the cleanup is the offer.',
].join('\n');
const HELPER_HEADINGS = ['Goal', 'Spec and ACs', 'Paths', 'Constraints and open choices', 'Checks'];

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

/** One line of text, so that a key word match does not depend on where a line wraps. */
const flat = (text: string) => text.replace(/\s+/g, ' ');

/** The prose of the section of the skill under `heading`, without its line wrapping. */
const said = (heading: string) => flat(prose(section(read(SKILL), heading)).join('\n'));

describe('handoff skill', () => {
  test('handoff/AC-1: the skill has its name, description, size and exactly the five headings', () => {
    const text = read(SKILL);
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
    const headings = prose(text)
      .filter((line) => line.startsWith('## '))
      .map((line) => line.trimEnd());

    expect(/^name: *(.*)$/m.exec(frontmatter)?.[1]).toBe('handoff');
    expect(/^description: *([\s\S]*?)(?=\n\S|$)/m.exec(frontmatter)?.[1] ?? '').toContain('Main session only');
    expect(frontmatter.split('\n').filter((line) => line.startsWith('disable-model-invocation'))).toStrictEqual([]);
    expect(text.split(/\s+/).filter((word) => word !== '').length).toBeLessThanOrEqual(640);
    expect(headings).toStrictEqual(HEADINGS);
  });

  test('handoff/AC-2: "When" says on request at any moment, by itself once, and never halfway or for length', () => {
    const text = said('## When');

    expect(text).toMatch(/\b(asked for|on request)\b[^.]*\bany moment\b/i);
    expect(text).toMatch(/\bby (itself|yourself)\b[^.]*\bonce\b/i);
    expect(text).toMatch(/\bfinished\b/i);
    expect(text).toMatch(/\bnot (yet )?started\b/i);
    expect(text).toMatch(/\bnever halfway\b/i);
    expect(text).toMatch(/\bnever\b[^.]*\b(long|length)\b/i);
  });

  test('handoff/AC-3: "Before you write" looks up the state, pushes the own branch and names what is lost', () => {
    const text = said('## Before you write');

    for (const word of [/\bbranch\b/i, /\bSHA\b/, /\buncommitted\b/i, /\bunpushed\b/i, /\bPR\b/]) {
      expect(text).toMatch(word);
    }
    expect(text).toMatch(/\bcommit\b[^.]*\bby name\b/i);
    expect(text).toMatch(/\bpush\b[^.]*\bown work branch\b/i);
    expect(text).toMatch(/\bnever\b[^.]{0,20}\bmain\b/i);
    expect(text).toMatch(/\bnamed as lost\b|\blost\b[^.]*\bnamed\b|\bname[sd]?\b[^.]*\blost\b/i);
    expect(text).toMatch(/\bunfinished work\b[^.]*\bonly after a yes\b/i);
    expect(text).toMatch(/\bkeep this session open\b/i);
  });

  test('handoff/AC-4: "The handover" has the one block of the spec and the maximum of 25 lines', () => {
    expect(textBlocks(section(read(SKILL), '## The handover'))).toStrictEqual([HANDOVER_BLOCK]);
    expect(said('## The handover')).toMatch(/\b25 lines\b/);
  });

  test('handoff/AC-5: outside the block no secrets or personal data, and a permission does not travel', () => {
    const text = said('## The handover');

    expect(text).toMatch(/\bno\b[^.]*\bsecrets\b[^.]*\bpersonal data\b/i);
    expect(text).toMatch(
      /\bpermission to land\b[^.]*\bcannot be undone\b[^.]*\b(does not|never travels|never carries over)\b/i,
    );
    expect(text).toMatch(/\brule asks per case\b[^.]*\bunless the approved plan names it\b/i);
    expect(text).toMatch(/\bissue\b[^.]*\btool\b[^.]*\bnever a decision\b/i);
    expect(text).toMatch(/\b(asks?( it| for it)? again|asked again)\b/i);
  });

  test('handoff/AC-6: outside the block a large read goes to a helper, tied to "Next step"', () => {
    const text = said('## The handover');

    expect(text).toMatch(/\bseveral files\b[^.]*\blong log\b[^.]*\bhelper\b[^.]*\bonly the conclusion\b/i);
    expect(text).toContain('`Next step`');
  });

  test("handoff/AC-7: on the user's own computer a file in the temporary folder and two blocks", () => {
    const text = said('## Where it goes');
    const spans = [...prose(read(SKILL)).join('\n').matchAll(CODESPAN)].map(([span]) => span);

    expect(text).toMatch(/\bown computer\b/i);
    expect(text).toMatch(/\bprivate folder\b[^.]*\btemporary folder\b/i);
    expect(text).toMatch(/\boutside the worktree\b/i);
    expect(textBlocks(section(read(SKILL), '## Where it goes'))).toStrictEqual([
      ['/clear'],
      ['Read <full path> and go on with <next step>'],
    ]);
    expect(spans.filter((span) => span.includes('/clear'))).toStrictEqual([]);
  });

  test('handoff/AC-8: the cloud, a project thread and doubt get the whole handover in the message', () => {
    const paragraphs = prose(section(read(SKILL), '## Where it goes'))
      .join('\n')
      .split(/\n\s*\n/)
      .map(flat);
    const inMessage = paragraphs.filter((part) => /\bwhole handover\b/i.test(part) && /\bmessage\b/i.test(part));
    const text = inMessage.join(' ');

    expect(inMessage).toHaveLength(1);
    expect(text).toMatch(/\bcloud\b/i);
    expect(text).toMatch(/\bproject thread\b/i);
    expect(text).toMatch(/\bin doubt\b/i);
  });
});

describe('handoff: what makes it load', () => {
  test('handoff/AC-9: "deliver" has "Fresh session" with the text of the spec, directly before Sources', () => {
    const text = read('.claude/skills/deliver/SKILL.md');
    const headings = prose(text).filter((line) => line.startsWith('## '));
    // CHANGED (handoff/AC-9 as changed by deliver/AC-9, R-TEST-02): was between Merging and Cleanup of `opleveren`.
    const from = headings.indexOf('## Fresh session');

    expect(headings.slice(from)).toStrictEqual(['## Fresh session', '## Sources']);
    expect(section(text, '## Fresh session').trim()).toBe(FRESH_SESSION);
  });

  test('handoff/AC-10: "Skills" of the starter names the skill', () => {
    expect(section(read('starter/CLAUDE.kit.md'), '## Skills (`.claude/skills/`)')).toContain('`handoff`');
  });

  test('handoff/AC-11: R-WORK-14 names the skill for a fresh session and keeps the headings for a helper', () => {
    const rule =
      read('docs/framework.md')
        .split('\n')
        .find((line) => line.startsWith('- **R-WORK-14**')) ?? '';
    const helper = /\bTo a helper:(.*)$/.exec(rule)?.[1] ?? '';

    expect(rule).toMatch(/\bfresh session\b[^.]*\bskill `handoff`/i);
    for (const heading of HELPER_HEADINGS) expect(helper).toContain(`\`${heading}\``);
  });
});
