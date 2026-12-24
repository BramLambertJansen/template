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

// Headings that stay Dutch (D14), as level-2 headings. Each is written once, so the language check counts it once.
const SETUP = '## Opzetten';
const FALLBACK = '## Terugval';
const SANDBOX_BOUNDARY = '## Grens van de sandbox';
const CLOUD_ROUTE = '## Cloud: commit, push, PR en bewijs';
const PROBLEMS = '## Problemen';
const DUTCH_H2 = [SETUP, FALLBACK, SANDBOX_BOUNDARY, CLOUD_ROUTE, PROBLEMS];

/** The complete ordered heading list of the translated file. */
const EXPECTED_HEADINGS = [
  '# Setting up the environment (cloud sessions)',
  SETUP,
  // CHANGED (external-plugins, docs/template/specs/external-plugins.md, R-TEST-02): the page lists the plugins from others.
  '## Plugins from others',
  '## What the script does',
  FALLBACK,
  '## What else the environment needs',
  '## Minimum Claude Code version',
  '## Check first in a session',
  '## Daily work inside the Claude Code sandbox',
  SANDBOX_BOUNDARY,
  '## Branch name',
  CLOUD_ROUTE,
  PROBLEMS,
  // CHANGED (cloud-toolchain-zelfherstel/AC-14, R-TEST-02): the hook has a new line, so the page explains it.
  '### `! git history incomplete` at the start of a cloud session',
  '### `✗ toolchain missing` in the cloud',
];

/** Script messages and refusal quotes that stay byte-equal (D13). Code spans keep their backticks. */
const QUOTES = [
  '`✗ scripts/cloud-setup.sh not found under <map>`',
  '`⚠ safeguards inactive in this session:`',
  '`✗ toolchain missing`',
  '`! mise install incomplete`',
  '`✓ <tool> <versie> via fallback`',
  '`✗ tools from mise.toml are missing, also after the fallback`',
  '`✗ fetching mise from github.com failed`',
  '`✗ pnpm install failed (exit <n>): probably no network`',
  '`✗ pnpm install failed (exit <n>): see the pnpm error above`',
  '`✗ pnpm install stopped by <SIGNAAL>`',
  '`✗ node on PATH is <versie>, expected <pin>`',
  '`✓ toolchain repaired in <s> s: …`',
  '`! toolchain-herstel not started (ADR 0045)`',
  '`✗ toolchain-herstel failed: …`',
  'no valid anchor',
  'the anchor is behind origin/main',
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

  // The red case uses a made-up heading in place of the Dutch base heading, so the sample adds no Dutch unit to test/docs
  // (D19); the Dutch base itself is red on the heading list because it holds none of the English headings.
  test(`${ID}: the heading assertion rejects a heading that is not on the list`, () => {
    const sample = [
      '# Environment',
      '',
      SETUP,
      'text',
      '```bash',
      '# comment in a fence is no heading',
      '```',
      '## Unknown section',
      FALLBACK,
    ].join('\n');
    const headings = headingsOf(sample);
    expect(headings).toEqual(['# Environment', SETUP, '## Unknown section', FALLBACK]);
    const problems = headingProblems(headings, EXPECTED_HEADINGS);
    expect(problems).toContain('unexpected heading: ## Unknown section');
    expect(problems).toContain('missing heading: ## What the script does');
  });

  test(`${ID}: the quote assertion rejects a translated message`, () => {
    const toolchainMessage = QUOTES.slice(2, 3);
    expect(toolchainMessage).toHaveLength(1);
    expect(missingQuotes('`✗ toolchain ontbreekt`', toolchainMessage)).toEqual(toolchainMessage);
  });
});
