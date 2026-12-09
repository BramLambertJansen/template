import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { looksLikePath, pathExists } from '../../scripts/kit/check-docs.mjs';

// Spec ontwerp-overnemen, deel 5a: text checks on the skill `ontwerp-overnemen` and the mapping template (AC-1 and
// AC-5).
// Shape of security-review-skill.test.ts (frontmatter) and opleveren-skill.test.ts (`test.each` over terms).
const SKILL = '.claude/skills/ontwerp-overnemen/SKILL.md';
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
  if (meta['name'] !== 'ontwerp-overnemen') meldingen.push('name is niet ontwerp-overnemen');
  if (description.length < 40) meldingen.push('description korter dan 40 tekens');
  // GEWIJZIGD (english-conversion-rulebook/AC-16): the skill is English, so the term is "image".
  for (const term of ['HTML', 'URL', 'image'])
    if (!description.includes(term)) meldingen.push(`description noemt ${term} niet`);
  if (regels(text) > 200) meldingen.push('meer dan 200 regels');
  return meldingen;
}

const GELDIGE_FIXTURE = [
  '---',
  'name: ontwerp-overnemen',
  // GEWIJZIGD (english-conversion-rulebook/AC-16): English fixture description.
  'description: Translate a design reference (HTML, URL, image or nothing) into theme tokens and a mapping.',
  '---',
  '',
  '# Ontwerp overnemen',
].join('\n');

describe('ontwerp-overnemen/AC-1: frontmatter en lengte van de skill', () => {
  // GEWIJZIGD (english-conversion-rulebook/AC-16): the AC id joins the name; the check reads "image" now.
  test('ontwerp-overnemen/AC-1 english-conversion-rulebook/AC-16: de skill bestaat en voldoet aan de controlefunctie', () => {
    expect(existsSync(SKILL)).toBe(true);
    expect(skillMeldingen(skill)).toStrictEqual([]);
  });

  test('ontwerp-overnemen/AC-1: de controlefunctie aanvaardt een geldige fixture', () => {
    expect(skillMeldingen(GELDIGE_FIXTURE)).toStrictEqual([]);
  });

  test('ontwerp-overnemen/AC-1: een fixture zonder name faalt', () => {
    const zonderName = GELDIGE_FIXTURE.replace('name: ontwerp-overnemen\n', '');
    expect(skillMeldingen(zonderName)).toContain('name is niet ontwerp-overnemen');
  });

  test('ontwerp-overnemen/AC-1: een fixture met 201 regels faalt, met 200 niet', () => {
    const aanvulling = (aantal: number) => Array.from({ length: aantal }, (_, i) => `regel ${String(i)}`);
    const basis = GELDIGE_FIXTURE.split('\n');
    const twee = [...basis, ...aanvulling(200 - basis.length)].join('\n');
    const tweeEen = [...basis, ...aanvulling(201 - basis.length)].join('\n');

    expect(regels(twee)).toBe(200);
    expect(skillMeldingen(twee)).toStrictEqual([]);
    expect(regels(tweeEen)).toBe(201);
    expect(skillMeldingen(tweeEen)).toContain('meer dan 200 regels');
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-16): "image" replaces "afbeelding" in the samples.
  test('ontwerp-overnemen/AC-1 english-conversion-rulebook/AC-16: een te korte description of een zonder image faalt', () => {
    const kort = GELDIGE_FIXTURE.replace(/^description: .*$/m, 'description: HTML, URL, image');
    const zonderImage = GELDIGE_FIXTURE.replace('image', 'picture');

    expect(skillMeldingen(kort)).toContain('description korter dan 40 tekens');
    expect(skillMeldingen(zonderImage)).toContain('description noemt image niet');
  });
});

describe('ontwerp-overnemen/AC-5: mappingsjabloon en paden', () => {
  test('ontwerp-overnemen/AC-5: het sjabloon heeft de zes koppen in volgorde', () => {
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
  test('ontwerp-overnemen/AC-5: elk pad in backticks in de skill bestaat', () => {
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
