// Part test for docs/ENVIRONMENT.md (spec english-conversion-docs, deel V, AC-23, D13, D14, D15, D16).
//
// The file is translated to English, with these exceptions that stay as they are:
//   - the headings that tests or code read by name stay Dutch (D14),
//   - the quoted script messages stay byte-equal (D13).
// The helpers are pure functions over a string so a Dutch sample can be fed to the same assertion logic.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DOC = path.join(ROOT, 'docs/ENVIRONMENT.md');
const VERBATIM = path.join(
  ROOT,
  'test/scripts/fixtures/english-conversion/rulebook/verbatim/docs__ENVIRONMENT.md.json',
);

const ID = 'english-conversion-docs/AC-23';

/** Headings that stay Dutch (D14), as level-2 headings. */
const DUTCH_H2 = [
  '## Opzetten',
  '## Terugval',
  '## Grens van de sandbox',
  '## Cloud: commit, push, PR en bewijs',
  '## Problemen',
];

/** The complete ordered heading list of the translated file. */
const EXPECTED_HEADINGS = [
  '# Setting up the environment (cloud sessions)',
  '## Opzetten',
  '## What the script does',
  '## Terugval',
  '## What else the environment needs',
  '## Minimum Claude Code version',
  '## Check first in a session',
  '## Daily work inside the Claude Code sandbox',
  '## Grens van de sandbox',
  '## Branch name',
  '## Cloud: commit, push, PR en bewijs',
  '## Problemen',
  '### `✗ toolchain ontbreekt` in the cloud',
];

/** Script messages and refusal quotes that stay byte-equal (D13). Code spans keep their backticks. */
const QUOTES = [
  '`✗ scripts/cloud-setup.sh niet gevonden onder <map>`',
  '`⚠ bewaking niet actief in deze sessie:`',
  '`✗ toolchain ontbreekt`',
  '`! mise install onvolledig`',
  '`✓ <tool> <versie> via terugval`',
  '`✗ tools uit mise.toml ontbreken, ook na de terugval`',
  '`✗ mise ophalen van github.com mislukt`',
  '`✗ pnpm install mislukt (exit <n>): waarschijnlijk geen netwerk`',
  '`✗ pnpm install mislukt (exit <n>): zie de pnpm-fout hierboven`',
  '`✗ pnpm install gestopt door <SIGNAAL>`',
  '`✗ node op PATH is <versie>, verwacht <pin>`',
  '`✓ toolchain hersteld in <s> s: …`',
  '`! toolchain-herstel niet gestart (ADR 0045)`',
  '`✗ toolchain-herstel faalde: …`',
  'geen geldig anker',
  'het anker loopt achter op origin/main',
];

/** The heading lines of a Markdown text (lines starting with `#`), outside fenced blocks, in order. */
function headingsOf(text: string): string[] {
  const found: string[] = [];
  let fence: string | null = null;
  for (const line of text.split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line);
    if (marker) {
      const mark = (marker[1] ?? '').charAt(0);
      if (fence === null) fence = mark;
      else if (fence === mark) fence = null;
      continue;
    }
    if (fence === null && line.startsWith('#')) found.push(line.trimEnd());
  }
  return found;
}

/** The problems of a heading list against the expected ordered list; empty when equal. */
function headingProblems(actual: readonly string[], expected: readonly string[]): string[] {
  if (actual.length === expected.length && actual.every((line, index) => line === expected[index])) return [];
  const problems: string[] = [];
  for (const line of actual) if (!expected.includes(line)) problems.push(`unexpected heading: ${line}`);
  for (const line of expected) if (!actual.includes(line)) problems.push(`missing heading: ${line}`);
  if (problems.length === 0) problems.push('headings are in the wrong order');
  return problems;
}

/** The expected quotes a text does not contain, byte-exact. */
const missingQuotes = (text: string, quotes: readonly string[]): string[] =>
  quotes.filter((quote) => !text.includes(quote));

const read = (): string => readFileSync(DOC, 'utf8');

describe('docs/ENVIRONMENT.md in English', () => {
  test(`${ID}: the headings kept Dutch by D14 exist as level-2 headings`, () => {
    const headings = headingsOf(read());
    for (const heading of DUTCH_H2) {
      expect(headings, `missing ${heading}`).toContain(heading);
    }
  });

  test(`${ID}: the ordered heading list equals the expected list`, () => {
    expect(headingProblems(headingsOf(read()), EXPECTED_HEADINGS)).toEqual([]);
  });

  test(`${ID}: the quoted script messages and refusal quotes stay byte-equal`, () => {
    expect(missingQuotes(read(), QUOTES)).toEqual([]);
  });

  test(`${ID}: the verbatim file of docs/ENVIRONMENT.md exists`, () => {
    expect(existsSync(VERBATIM), `missing ${path.relative(ROOT, VERBATIM)}`).toBe(true);
  });

  test(`${ID}: the heading assertion rejects a Dutch sample`, () => {
    const dutch = [
      '# Omgeving opzetten (cloudsessies)',
      '',
      '## Opzetten',
      'tekst',
      '```bash',
      '# comment in a fence is no heading',
      '```',
      '## Wat het script doet',
      '## Terugval',
    ].join('\n');
    const headings = headingsOf(dutch);
    expect(headings).toEqual(['# Omgeving opzetten (cloudsessies)', '## Opzetten', '## Wat het script doet', '## Terugval']);
    const problems = headingProblems(headings, EXPECTED_HEADINGS);
    expect(problems).toContain('unexpected heading: ## Wat het script doet');
    expect(problems).toContain('missing heading: ## What the script does');
  });
});
