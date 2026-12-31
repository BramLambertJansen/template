import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { looksLikePath, pathExists } from '../../scripts/kit/check-docs.mjs';

// Spec ontwerp-overnemen, deel 5a: text checks on the design skill and the mapping template (AC-1 and
// AC-5).
// Shape of security-review-skill.test.ts (frontmatter) and deliver-skill-text.test.ts (`test.each` over terms).
// CHANGED (spec build-skills, PR 4): the skill has its English name; the spec and its ids keep theirs.
// CHANGED (spec design-skill): the skill is `design`, and taking over a design is the sheet `adopt.md` beside it.
const SKILL = '.claude/skills/design/SKILL.md';
const SHEET = '.claude/skills/design/adopt.md';
const TEMPLATE = 'docs/design/_template.md';
const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const skill = read(SKILL);
const sheet = read(SHEET);
const template = read(TEMPLATE);

// Local on purpose: test files import nothing from each other, so the same short parser as in
// security-review-skill.test.ts.
function frontmatter(text: string): Record<string, string> {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  return Object.fromEntries(
    block
      .split('\n')
      .map((line) => /^([\w-]+):\s*(.*)$/.exec(line))
      .filter((match) => match !== null)
      .map((match) => [match[1] ?? '', match[2] ?? '']),
  );
}

// Number of lines as an editor counts them: a trailing newline opens no extra line.
function lines(text: string): number {
  return text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
}

/** The check function of AC-1: an empty list means that the skill complies. */
function skillMessages(text: string): string[] {
  const meta = frontmatter(text);
  const description = meta['description'] ?? '';
  const messages: string[] = [];
  if (meta['name'] !== 'design') messages.push('name is not design');
  if (description.length < 40) messages.push('description shorter than 40 characters');
  // CHANGED (english-conversion-rulebook/AC-16): the skill is English, so the term is "image".
  for (const term of ['HTML', 'URL', 'image'])
    if (!description.includes(term)) messages.push(`description does not name ${term}`);
  if (lines(text) > 200) messages.push('more than 200 lines');
  return messages;
}

const VALID_FIXTURE = [
  '---',
  'name: design',
  // CHANGED (english-conversion-rulebook/AC-16): English fixture description.
  'description: Translate a design reference (HTML, URL, image or nothing) into theme tokens and a mapping.',
  '---',
  '',
  '# Design',
].join('\n');

describe('ontwerp-overnemen/AC-1: frontmatter and length of the skill', () => {
  // CHANGED (english-conversion-rulebook/AC-16): the AC id joins the name; the check reads "image" now.
  test('ontwerp-overnemen/AC-1 english-conversion-rulebook/AC-16: the skill exists and meets the check function', () => {
    expect(existsSync(SKILL)).toBe(true);
    expect(skillMessages(skill)).toStrictEqual([]);
  });

  test('ontwerp-overnemen/AC-1: the check function accepts a valid fixture', () => {
    expect(skillMessages(VALID_FIXTURE)).toStrictEqual([]);
  });

  test('ontwerp-overnemen/AC-1: a fixture without a name fails', () => {
    const withoutName = VALID_FIXTURE.replace('name: design\n', '');
    expect(skillMessages(withoutName)).toContain('name is not design');
  });

  test('ontwerp-overnemen/AC-1: a fixture with 201 lines fails, with 200 it does not', () => {
    const addition = (count: number) => Array.from({ length: count }, (_, i) => `line ${String(i)}`);
    const base = VALID_FIXTURE.split('\n');
    const two = [...base, ...addition(200 - base.length)].join('\n');
    const twoOne = [...base, ...addition(201 - base.length)].join('\n');

    expect(lines(two)).toBe(200);
    expect(skillMessages(two)).toStrictEqual([]);
    expect(lines(twoOne)).toBe(201);
    expect(skillMessages(twoOne)).toContain('more than 200 lines');
  });

  // CHANGED (english-conversion-rulebook/AC-16): "image" replaces "afbeelding" in the samples.
  test('ontwerp-overnemen/AC-1 english-conversion-rulebook/AC-16: a too short description or one without image fails', () => {
    const short = VALID_FIXTURE.replace(/^description: .*$/m, 'description: HTML, URL, image');
    const withoutImage = VALID_FIXTURE.replace('image', 'picture');

    expect(skillMessages(short)).toContain('description shorter than 40 characters');
    expect(skillMessages(withoutImage)).toContain('description does not name image');
  });
});

describe('ontwerp-overnemen/AC-5: mapping template and paths', () => {
  // CHANGED (spec design-skill): five headings, "Proposed variants" is gone; a new part stands in the table of the PR.
  test('ontwerp-overnemen/AC-5: the template has the five headings in order', () => {
    const headings = [...template.matchAll(/^## .+$/gm)].map((match) => match[0].trim());

    // CHANGED (ontwerp-overnemen/AC-5, AC text holds): the template headings are English (ADR 0116); was the
    // six Dutch headings of the base eb57d97 in the same order ('## Tokens' unchanged).
    expect(headings).toStrictEqual(['## Source', '## Tokens', '## Components', '## Fonts', '## Deliberately left out']);
  });

  // The same rule as check-docs (`pnpm ratchet`), also with files not yet committed: every path in backticks exists.
  test('ontwerp-overnemen/AC-5: every path in backticks in the skill and the sheet exists', () => {
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter((line) => line !== '');
    const paths = [skill, sheet]
      .flatMap((text) => [...text.matchAll(/`([^`\n]+)`/g)])
      .map((match) => match[1] ?? '')
      .filter(looksLikePath);

    expect(skill.length).toBeGreaterThan(0);
    expect(sheet.length).toBeGreaterThan(0);
    expect(paths.filter((path) => !pathExists(path, files))).toStrictEqual([]);
  });
});
