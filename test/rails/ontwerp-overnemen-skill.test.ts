import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { looksLikePath, pathExists } from '../../scripts/kit/check-docs.mjs';

// Spec ontwerp-overnemen, deel 5a: text checks on the skill `adopt-design` and the mapping template (AC-1 and
// AC-5).
// Shape of security-review-skill.test.ts (frontmatter) and opleveren-skill.test.ts (`test.each` over terms).
// CHANGED (spec build-skills, PR 4): the skill has its English name, `adopt-design`; the spec and its ids keep theirs.
const SKILL = '.claude/skills/adopt-design/SKILL.md';
const SJABLOON = 'docs/ontwerp/_template.md';
const lees = (pad: string) => (existsSync(pad) ? readFileSync(pad, 'utf8') : '');
const skill = lees(SKILL);
const sjabloon = lees(SJABLOON);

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
function regels(text: string): number {
  return text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
}

/** The check function of AC-1: an empty list means that the skill complies. */
function skillMeldingen(text: string): string[] {
  const meta = frontmatter(text);
  const description = meta['description'] ?? '';
  const meldingen: string[] = [];
  if (meta['name'] !== 'adopt-design') meldingen.push('name is not adopt-design');
  if (description.length < 40) meldingen.push('description shorter than 40 characters');
  // GEWIJZIGD (english-conversion-rulebook/AC-16): the skill is English, so the term is "image".
  for (const term of ['HTML', 'URL', 'image'])
    if (!description.includes(term)) meldingen.push(`description does not name ${term}`);
  if (regels(text) > 200) meldingen.push('more than 200 lines');
  return meldingen;
}

const GELDIGE_FIXTURE = [
  '---',
  'name: adopt-design',
  // GEWIJZIGD (english-conversion-rulebook/AC-16): English fixture description.
  'description: Translate a design reference (HTML, URL, image or nothing) into theme tokens and a mapping.',
  '---',
  '',
  '# Adopt design',
].join('\n');

describe('ontwerp-overnemen/AC-1: frontmatter and length of the skill', () => {
  // GEWIJZIGD (english-conversion-rulebook/AC-16): the AC id joins the name; the check reads "image" now.
  test('ontwerp-overnemen/AC-1 english-conversion-rulebook/AC-16: the skill exists and meets the check function', () => {
    expect(existsSync(SKILL)).toBe(true);
    expect(skillMeldingen(skill)).toStrictEqual([]);
  });

  test('ontwerp-overnemen/AC-1: the check function accepts a valid fixture', () => {
    expect(skillMeldingen(GELDIGE_FIXTURE)).toStrictEqual([]);
  });

  test('ontwerp-overnemen/AC-1: a fixture without a name fails', () => {
    const zonderName = GELDIGE_FIXTURE.replace('name: adopt-design\n', '');
    expect(skillMeldingen(zonderName)).toContain('name is not adopt-design');
  });

  test('ontwerp-overnemen/AC-1: a fixture with 201 lines fails, with 200 it does not', () => {
    const aanvulling = (aantal: number) => Array.from({ length: aantal }, (_, i) => `line ${String(i)}`);
    const basis = GELDIGE_FIXTURE.split('\n');
    const twee = [...basis, ...aanvulling(200 - basis.length)].join('\n');
    const tweeEen = [...basis, ...aanvulling(201 - basis.length)].join('\n');

    expect(regels(twee)).toBe(200);
    expect(skillMeldingen(twee)).toStrictEqual([]);
    expect(regels(tweeEen)).toBe(201);
    expect(skillMeldingen(tweeEen)).toContain('more than 200 lines');
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-16): "image" replaces "afbeelding" in the samples.
  test('ontwerp-overnemen/AC-1 english-conversion-rulebook/AC-16: a too short description or one without image fails', () => {
    const kort = GELDIGE_FIXTURE.replace(/^description: .*$/m, 'description: HTML, URL, image');
    const zonderImage = GELDIGE_FIXTURE.replace('image', 'picture');

    expect(skillMeldingen(kort)).toContain('description shorter than 40 characters');
    expect(skillMeldingen(zonderImage)).toContain('description does not name image');
  });
});

describe('ontwerp-overnemen/AC-5: mapping template and paths', () => {
  test('ontwerp-overnemen/AC-5: the template has the six headings in order', () => {
    const koppen = [...sjabloon.matchAll(/^## .+$/gm)].map((match) => match[0].trim());

    // CHANGED (ontwerp-overnemen/AC-5): the template headings are English (spec english-conversion-strings, part Z); was the
    // six Dutch headings of the base eb57d97 in the same order ('## Tokens' unchanged).
    expect(koppen).toStrictEqual([
      '## Source',
      '## Tokens',
      '## Components',
      '## Proposed variants',
      '## Fonts',
      '## Deliberately left out',
    ]);
  });

  // The same rule as check-docs (`pnpm ratchet`), also with files not yet committed: every path in backticks exists.
  test('ontwerp-overnemen/AC-5: every path in backticks in the skill exists', () => {
    const bestanden = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter((regel) => regel !== '');
    const paden = [...skill.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '').filter(looksLikePath);

    expect(skill.length).toBeGreaterThan(0);
    expect(paden.filter((pad) => !pathExists(pad, bestanden))).toStrictEqual([]);
  });
});
