// The page with the agent workflow follows the steps of a route; measuring, limits and upkeep have pages of their own. Not
// their wording: the links of the table, the place of each section and the places that cite a section by name.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { headingAnchors } from '../../scripts/kit/doc-refs.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FOLDER = 'docs/operations';
const WORKFLOW = 'agent-walkthrough.md';
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const page = (name: string): string => read(`${FOLDER}/${name}`);
const headings = (name: string): string[] =>
  [...page(name).matchAll(/^#{2,3} (.+)$/gm)].map((match) => match[1] ?? '');

const PLACES: Record<string, readonly string[]> = {
  'measurements.md': ['Local load', 'SessionStart context', 'What the numbers mean'],
  'gate-limits.md': [
    'What the role gate refuses and lets through',
    'Known limitations',
    'Rollout and runtime',
    'Gate PR in the transition',
  ],
  'maintaining-skills.md': [
    'Adding a shared skill',
    'Changing a shared agent',
    'When a source skill changes',
    'Correcting an accepted ADR',
  ],
};

test('every step in the table of routes links to a heading of the page, in the order of the page', () => {
  const rows = page(WORKFLOW)
    .split('\n')
    .filter((line) => /^\| \d+\. /.test(line));
  expect(rows.map((row) => Number(/\d+/.exec(row)?.[0]))).toEqual(rows.map((_, index) => index + 1));
  expect(rows.length).toBeGreaterThanOrEqual(5);
  const anchors = headingAnchors(page(WORKFLOW));
  const places = rows.map((row) => {
    const anchor = /\]\(#([^)]+)\) \|$/.exec(row)?.[1] ?? '';
    expect(anchors, row).toContain(anchor);
    return anchors.indexOf(anchor);
  });
  expect(places).toEqual(places.toSorted((a, b) => a - b));
});

test('the table says for lite, full and ultra who reads the plan, who builds, who reviews and who lands', () => {
  const cells = (anchor: string): string[][] =>
    page(WORKFLOW)
      .split('\n')
      .filter((line) => /^\| \d+\. /.test(line) && line.includes(`](#${anchor})`))
      .map((line) => line.split(' | ').slice(1, 4));
  const PLAN = [/^No document/, /brief.*`reviewer`.*before the build/, /spec by the `architect`.*`reviewer`.*before the build/];
  const BUILD = [/main session.*failing test/, /`developer`, failing tests first/, /`tester`.*then the `developer`/];
  const REVIEW = [/fresh `reviewer`/, /fresh `reviewer`.*brief/, /extra readers.*`security-review`.*fresh `reviewer`/];
  const LAND = [/main session, or the owner/, /owner when behavior/, /^Always the owner/];
  const expected: [string, RegExp[]][] = [
    ['routes-and-mini-spec-adr-0046', PLAN],
    ['targeted-feedback-the-full-gate-in-pre-push-and-ci', BUILD],
    ['review', REVIEW],
    ['finishing-the-pr-and-statuses', LAND],
  ];
  for (const [anchor, patterns] of expected) {
    const row = cells(anchor).at(-1) ?? [];
    expect(row, anchor).toHaveLength(3);
    patterns.forEach((pattern, route) => { expect(row[route], anchor).toMatch(pattern); });
  }
});

test('the headings on measuring, the role gate and upkeep stand on exactly one page, not on the workflow page', () => {
  const pages = readdirSync(path.join(ROOT, FOLDER)).filter((name) => name.endsWith('.md'));
  for (const [home, names] of Object.entries(PLACES)) {
    for (const name of names) {
      expect(
        pages.filter((file) => headings(file).includes(name)),
        name,
      ).toEqual([home]);
    }
  }
});

/** Every `docs/operations/<page>.md`, "<section>" in the text, a line break or a bracket between them allowed. */
const citations = (text: string): [page: string, section: string][] =>
  [...text.matchAll(/docs\/operations\/([\w-]+\.md)`?,?\s+\(?["']([^"'\n]+)["']/g)].map((match) => [
    match[1] ?? '',
    match[2] ?? '',
  ]);

test('every section that a script, hook, skill, agent file, spec or the rulebook cites on a page of docs/operations stands on that page', () => {
  const files = execFileSync('git', ['ls-files', 'scripts', 'rails', '.claude', 'CLAUDE.md', 'AGENTS.md', 'docs/framework.md', 'docs/template/specs'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => /\.(?:mjs|ts|sh|md)$/.test(file));
  const found = files.flatMap((file) => citations(read(file)).map(([name, section]) => ({ file, name, section })));
  expect(found.length).toBeGreaterThan(5);
  const missing = found.filter(({ name, section }) => !cited(name, section));
  expect(missing).toEqual([]);
});

/** A finished spec quotes a sentence that the page no longer holds: no section. */
const OLD_QUOTE = 'had een lagere trede volstaan?';

/** A heading, or the start of a paragraph or list item (a bold label too); a citation may stop halfway. */
function cited(name: string, section: string): boolean {
  if (section === OLD_QUOTE) return true;
  const starts = page(name)
    .split('\n')
    .map((line) => line.replace(/^(?:#{2,3} |[-*] |\d+\. )?(?:\*\*)?/, ''));
  return starts.some((line) => line.startsWith(section));
}
