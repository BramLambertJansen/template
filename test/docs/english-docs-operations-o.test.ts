// Deel O of the English conversion (spec english-conversion-docs, AC-16): docs/operations/agent-doorloop.md, recepten.md
// and review-checklists.md. Structure assertions only (D15): headings, task cells, code spans, key words; never a whole
// English sentence. The Dutch strings (the base headings, task cells and command lists) live in the fixture
// test/scripts/fixtures/english-conversion/docs/deel-o/fixture.json, generated once from the base b5cfa15, so this file
// adds no Dutch text unit. Each changed assertion is also run on a stand-in for the Dutch base and must fail there.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { cellen, kaartRijen, receptRijen } from '../../scripts/kit/recepten.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const VERBATIM = path.join(FIXTURES, 'rulebook/verbatim');
const DOORLOOP = 'docs/operations/agent-doorloop.md';
const RECEPTEN = 'docs/operations/recepten.md';
const CHECKLISTS = 'docs/operations/review-checklists.md';
// CHANGED (plan §9 candidate 14, piece 2): three pages split off agent-doorloop.md keep the check their text had there.
const SPLIT_OFF = ['docs/operations/measurements.md', 'docs/operations/gate-limits.md', 'docs/operations/maintaining-skills.md'];
const SOURCES = [DOORLOOP, ...SPLIT_OFF, RECEPTEN, CHECKLISTS];

interface Unit {
  kind: string;
  text: string;
  line: number;
}
interface BaseRow {
  task: string;
  local: string[];
  cloud: string[];
}
interface Fixture {
  recipes: { header: string; rows: BaseRow[] };
  review: { title: string; headings: string[] };
  doorloop: { title: string; keptHeadings: string[]; baseCloudParagraph: string };
  dutchSentence: string;
}
interface Row {
  taak: string;
  lokaal: string;
  cloud: string;
}
interface KaartRij extends Row {
  regel: number;
}
const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const cardRows = unsafeCast<(text: string) => Row[]>(receptRijen, 'JS module without types');
const rawRows = unsafeCast<(text: string) => KaartRij[]>(kaartRijen, 'JS module without types');
const cellsOf = unsafeCast<(line: string) => string[]>(cellen, 'JS module without types');

const read = (file: string): string => readFileSync(file, 'utf8');
const source = (file: string): string => read(path.join(ROOT, file));
const FIXTURE = unsafeCast<Fixture>(
  JSON.parse(read(path.join(FIXTURES, 'docs/deel-o/fixture.json'))),
  'deel-o fixture is a JSON object of this shape',
);
const verbatimName = (file: string): string => `${file.replaceAll('/', '__')}.json`;
const lines = (text: string): string[] => text.split('\n');

function listed(verbatimText: string): string[] {
  const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(verbatimText), 'verbatim file is a JSON object');
  expect(Array.isArray(parsed.units), 'a verbatim file holds { "units": string[] }').toBe(true);
  return unsafeCast<string[]>(parsed.units, 'checked above');
}

/** The reasons a source is red against its verbatim file; empty when it is green. */
function problems(file: string, text: string, allowed: readonly string[]): string[] {
  const dutchUnits = units(file, text).filter((unit) => dutch(unit.text, keywordsOf(ROOT)));
  const texts = new Set(dutchUnits.map((unit) => unit.text));
  return [
    ...dutchUnits
      .filter((unit) => !allowed.includes(unit.text))
      .map((unit) => `${file}:${String(unit.line)}: Dutch unit not listed in the verbatim file`),
    ...allowed.filter((text) => !texts.has(text)).map((text) => `${file}: listed unit not held: ${text}`),
  ];
}

// a. review-checklists.md
const CHECKLIST_TITLE = '# Review checklists per risk class';
const CHECKLIST_HEADINGS = [
  'Way of working',
  'Role gate and hooks',
  'Tests',
  'Text checks',
  'Scale and scripts',
  'API and data',
  'App logic',
  'Docs and instructions',
].map((name) => `## ${name}`);
const CHECKLIST_CAP = 4600;
// CHANGED (reviewer-signals/AC-5): #410 lived only in the Tests bullet with the manual evasion list, which goes now
// that the review package has signals (D29); the rail testChangeRisk keeps its own tests.
const LESSONS = ['#395', '#396', '#399', '#401', '#402', '#409', '#411', '#412'];

function checklistProblems(text: string): string[] {
  const found: string[] = [];
  if (lines(text)[0] !== CHECKLIST_TITLE) found.push('title line');
  const headings = lines(text).filter((line) => line.startsWith('## '));
  if (headings.join('\n') !== CHECKLIST_HEADINGS.join('\n')) found.push('headings');
  if (Buffer.byteLength(text) > CHECKLIST_CAP) found.push('size');
  for (const lesson of LESSONS) if (!text.includes(lesson)) found.push(`lesson ${lesson}`);
  return found;
}

/** The Dutch base head of the file: title and headings from the fixture, one lesson line, no English words. */
const dutchChecklist = (): string =>
  [FIXTURE.review.title, '', ...FIXTURE.review.headings.flatMap((heading) => [heading, `- ${LESSONS.join(' ')}`])].join('\n');

describe('english-conversion-docs/AC-16: review-checklists.md', () => {
  test('english-conversion-docs/AC-16: the title line is English', () => {
    expect(lines(source(CHECKLISTS))[0]).toBe(CHECKLIST_TITLE);
  });

  test('english-conversion-docs/AC-16: the eight ## headings are the English ones, in order', () => {
    expect(lines(source(CHECKLISTS)).filter((line) => line.startsWith('## '))).toEqual(CHECKLIST_HEADINGS);
  });

  test('english-conversion-docs/AC-16: the file stays within 4600 bytes and keeps lessons #395 to #412', () => {
    const text = source(CHECKLISTS);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(CHECKLIST_CAP);
    for (const lesson of LESSONS) expect(text, lesson).toContain(lesson);
  });

  test('english-conversion-docs/AC-16: the head passes every checklist assertion', () => {
    expect(checklistProblems(source(CHECKLISTS))).toEqual([]);
  });

  test('english-conversion-docs/AC-16: the Dutch base fails the title and heading assertions', () => {
    expect(checklistProblems(dutchChecklist())).toEqual(['title line', 'headings']);
    expect(FIXTURE.review.headings).toHaveLength(CHECKLIST_HEADINGS.length);
    expect(FIXTURE.review.headings).not.toEqual(CHECKLIST_HEADINGS);
    expect(FIXTURE.review.headings).not.toContain(CHECKLIST_HEADINGS[0]);
  });

  test('english-conversion-docs/AC-16: a file over 4600 bytes is red', () => {
    expect(checklistProblems(`${source(CHECKLISTS)}\n${'x'.repeat(CHECKLIST_CAP)}`)).toEqual(['size']);
  });

  test('english-conversion-docs/AC-16: a file that drops a lesson number is red', () => {
    expect(checklistProblems(source(CHECKLISTS).replaceAll('#412', '#000'))).toEqual(['lesson #412']);
  });
});

// b. recepten.md
const RECIPE_HEADER = '| Task | Local | Cloud |';
type Expected = readonly [kind: 'exact' | 'prefix', text: string];
const TASKS: readonly Expected[] = [
  ['exact', 'Facts about the repo'],
  ['exact', 'New branch'],
  ['exact', 'Commit'],
  ['exact', 'Push'],
  ['exact', 'Open a PR'],
  // CHANGED (github-route/AC-15, R-TEST-02): the card gains the row for a refused `pr:create`; the fixture row follows it.
  ['prefix', 'Open a PR when the branch changes'],
  // CHANGED (github-route/AC-16 and AC-21, R-TEST-02): the card replaces the porcelain forms. Task cells that now say
  // who may run them and what they print are matched by prefix; "Is the PR merged" became "Events of a PR"; three rows
  // are new (diff, checks of a commit, repository facts). The fixture rows follow.
  ['prefix', 'Wait for CI'],
  ['exact', 'Runs of a commit'],
  ['exact', 'Red jobs of a run'],
  ['exact', 'Summary of the red jobs (main session only)'],
  // CHANGED (github-route/AC-25, R-TEST-02): the row no longer saves the log under `$TMPDIR`; the fixture row follows.
  ['exact', 'Log of a job'],
  ['prefix', 'Generated schema files after a migration'],
  ['prefix', 'State and head of a PR'],
  ['prefix', 'Events of a PR'],
  ['prefix', 'The diff of the branch'],
  ['prefix', 'Checks of a commit'],
  ['prefix', 'Facts of the repository'],
  ['exact', 'Review comments'],
  ['prefix', 'PR comments'],
  // CHANGED (github-route/AC-15, ADR 0120, R-TEST-02; AC-tekst klopt): one row answers a bot thread, one reads the root
  // ids, and three name the step when a script is refused; the fixture rows follow them. CHANGED (github-route/AC-23,
  // AC-24): the commands of `Open a PR` and `Answer a bot thread` in the fixture gain `--draft` and `.pr-text/`.
  // CHANGED (github-route/AC-15, R-TEST-02): the cloud cell of the fallback row gains the second form and
  // `-F draft=true`; the `cloud` list of that row in the fixture follows.
  ['prefix', 'Answer a bot thread'],
  ['prefix', 'Root ids of the review threads'],
  ['prefix', 'Merge (no owner path, no status line of a spec'],
  ['prefix', '`pr:reply` or `pr:merge` is refused'],
  ['prefix', '`pr:snapshot` is refused'],
  ['prefix', '`pr:log` is refused'],
  // CHANGED (starter-release/AC-27, R-TEST-02): the card gains a row per form of `pnpm starter:release` and one for its
  // refusal; the fixture rows follow.
  ['prefix', 'Release a tagged kit version'],
  ['prefix', 'Compare a kit commit with the starter'],
  ['prefix', '`starter:release` is refused'],
  ['prefix', 'Open PRs'],
  ['exact', 'Search issues'],
  // CHANGED (issue-leerpunt/AC-9, R-TEST-02): the lesson forms run through `pnpm issue:leerpunt` and two `gh api` reads;
  // eight rows replace the three `gh issue` rows. The fixture rows follow.
  ['prefix', 'Create a lesson'],
  ['prefix', 'Comment on a lesson'],
  ['prefix', 'Update the title and body of a lesson'],
  ['prefix', 'Close a lesson as a duplicate'],
  ['prefix', 'Close a lesson as resolved'],
  ['prefix', 'Search lessons'],
  ['prefix', 'View a lesson'],
  // CHANGED (spec retro, AC-16, R-TEST-02): the card gains the row for the signal search; the fixture row follows it, and
  // the row that creates a lesson names the form.
  ['prefix', 'Search a signal name'],
  ['prefix', 'File a lesson when `issue:leerpunt` is refused'],
  ['exact', 'Does the remote branch still exist'],
  ['exact', 'Delete the remote branch'],
  ['exact', 'Bring `main` into the PR branch'],
  ['prefix', 'Bring in `main` when `main` changes a path the sandbox cannot write'],
  ['exact', 'Move the branch forward when the step changes such a sandbox path'],
  ['exact', 'Abort a brought-in merge'],
  ['exact', 'New work after a merge on the same branch'],
  ['exact', 'CI evidence when the worktree cannot move to the PR head'],
];
const PLACEHOLDERS = ['<nr>', '<run-id>', '<job-id>', '<volledige-sha>', '<zoekwoord>'];

const spansOf = (cell: string): string[] => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');

function taskProblems(text: string): string[] {
  const found: string[] = [];
  if (!lines(text).includes(RECIPE_HEADER)) found.push('header');
  const tasks = cardRows(text).map((row) => row.taak);
  if (tasks.length !== TASKS.length) found.push(`row count ${String(tasks.length)}`);
  TASKS.forEach(([kind, expected], index) => {
    const cell = tasks[index] ?? '';
    const same = kind === 'exact' ? cell === expected : cell.startsWith(expected);
    if (!same) found.push(`task ${String(index + 1)}: ${expected}`);
  });
  return found;
}

/** The code spans of the Local and Cloud cells per row, taken from the raw cells (a `same` cell has none). */
function commandProblems(text: string): string[] {
  const textLines = lines(text);
  const rows = rawRows(text);
  const found: string[] = [];
  if (rows.length !== FIXTURE.recipes.rows.length) found.push(`row count ${String(rows.length)}`);
  FIXTURE.recipes.rows.forEach((base, index) => {
    const raw = cellsOf(textLines[(rows[index]?.regel ?? 1) - 1] ?? '');
    if (JSON.stringify(spansOf(raw[1] ?? '')) !== JSON.stringify(base.local)) found.push(`row ${String(index + 1)} local commands`);
    if (JSON.stringify(spansOf(raw[2] ?? '')) !== JSON.stringify(base.cloud)) found.push(`row ${String(index + 1)} cloud commands`);
  });
  return found;
}

/** A card table made of the Dutch base: base header, base task cells and the base commands as code spans. */
function dutchCard(): string {
  const body = FIXTURE.recipes.rows.map((row) => {
    const cell = (spans: string[]): string => (spans.length === 0 ? 'idem' : spans.map((span) => `\`${span.replaceAll('|', '\\|')}\``).join(' '));
    return `| ${row.task} | ${cell(row.local)} | ${cell(row.cloud)} |`;
  });
  return [FIXTURE.recipes.header, '|---|---|---|', ...body].join('\n');
}

describe('english-conversion-docs/AC-16: recepten.md', () => {
  test('english-conversion-docs/AC-16: the header line is | Task | Local | Cloud | and receptRijen reads the card', () => {
    expect(lines(source(RECEPTEN))).toContain(RECIPE_HEADER);
    expect(cardRows(source(RECEPTEN))).toHaveLength(TASKS.length);
  });

  test('english-conversion-docs/AC-16: the task cells are the English list, in order', () => {
    expect(taskProblems(source(RECEPTEN))).toEqual([]);
  });

  test('english-conversion-docs/AC-16: the commands of each row equal the code spans of the Dutch base', () => {
    expect(FIXTURE.recipes.rows).toHaveLength(TASKS.length);
    expect(commandProblems(source(RECEPTEN))).toEqual([]);
  });

  test('english-conversion-docs/AC-16: the placeholders still occur in the card', () => {
    const text = source(RECEPTEN);
    for (const placeholder of PLACEHOLDERS) expect(text, placeholder).toContain(placeholder);
  });

  test('english-conversion-docs/AC-16: the Dutch base fails the header and task assertions but not the command ones', () => {
    const found = taskProblems(dutchCard());
    expect(found).toContain('header');
    expect(found).toContain('task 1: Facts about the repo');
    expect(found.length).toBeGreaterThan(TASKS.length - 5);
    expect(commandProblems(dutchCard())).toEqual([]);
  });

  test('english-conversion-docs/AC-16: a changed command in a row is red', () => {
    const changed = source(RECEPTEN).replace('`git push origin HEAD`', '`git push origin HEAD --force`');
    expect(commandProblems(changed)).toEqual(['row 4 local commands']);
  });

  test('english-conversion-docs/AC-16: a card without a placeholder is red', () => {
    const without = source(RECEPTEN).replaceAll('<job-id>', '<id>');
    expect(without).not.toContain('<job-id>');
    expect(commandProblems(without)).not.toEqual([]);
  });
});

// c. agent-doorloop.md
const DOORLOOP_TITLE = '# Agent workflow with evidence';
const CLOUD_START = '**In a cloud session**';
const CREATE_PR = '`mcp__github__create_pull_request`';

/** The paragraph that starts with the marker, up to the next blank line; null when there is none. */
function paragraphAt(text: string, start: string): string | null {
  const all = lines(text);
  const first = all.findIndex((line) => line.startsWith(start));
  if (first === -1) return null;
  const rest = all.slice(first);
  const end = rest.findIndex((line) => line.trim() === '');
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

function doorloopProblems(text: string): string[] {
  const found: string[] = [];
  if (lines(text)[0] !== DOORLOOP_TITLE) found.push('title line');
  if (!(paragraphAt(text, CLOUD_START) ?? '').includes(CREATE_PR)) found.push('cloud paragraph');
  for (const heading of FIXTURE.doorloop.keptHeadings) if (!lines(text).includes(heading)) found.push(`kept heading ${heading}`);
  return found;
}

/** The Dutch base head: Dutch title and cloud paragraph, and the two headings that stay Dutch. */
const dutchDoorloop = (): string =>
  [FIXTURE.doorloop.title, '', ...FIXTURE.doorloop.keptHeadings, '', `${FIXTURE.doorloop.baseCloudParagraph} ${CREATE_PR}`].join('\n');

describe('english-conversion-docs/AC-16: agent-doorloop.md', () => {
  test('english-conversion-docs/AC-16: the title line is English', () => {
    expect(lines(source(DOORLOOP))[0]).toBe(DOORLOOP_TITLE);
  });

  test('english-conversion-docs/AC-16: the cloud paragraph still names mcp__github__create_pull_request', () => {
    expect(paragraphAt(source(DOORLOOP), CLOUD_START) ?? '').toContain(CREATE_PR);
  });

  test('english-conversion-docs/AC-16: the two cited headings stay Dutch (D14)', () => {
    expect(FIXTURE.doorloop.keptHeadings).toHaveLength(2);
    for (const heading of FIXTURE.doorloop.keptHeadings) expect(lines(source(DOORLOOP)), heading).toContain(heading);
  });

  test('english-conversion-docs/AC-16: the head passes every assertion', () => {
    expect(doorloopProblems(source(DOORLOOP))).toEqual([]);
  });

  test('english-conversion-docs/AC-16: the Dutch base fails the title and cloud paragraph assertions', () => {
    expect(doorloopProblems(dutchDoorloop())).toEqual(['title line', 'cloud paragraph']);
  });

  test('english-conversion-docs/AC-16: a cloud paragraph without the tool name is red', () => {
    expect(doorloopProblems(source(DOORLOOP).replace(CREATE_PR, '`create_pr`'))).toEqual(['cloud paragraph']);
  });

  test('english-conversion-docs/AC-16: a translated cited heading is red', () => {
    const translated = source(DOORLOOP).replace(FIXTURE.doorloop.keptHeadings[0] ?? '', '## Reading measurements');
    expect(doorloopProblems(translated)).toEqual([`kept heading ${FIXTURE.doorloop.keptHeadings[0] ?? ''}`]);
  });
});

// d. verbatim files
describe('english-conversion-docs/AC-16: the verbatim files', () => {
  test.each(SOURCES)('english-conversion-docs/AC-16: %s has its verbatim file and holds only the Dutch units it lists', (file) => {
    const verbatim = path.join(VERBATIM, verbatimName(file));
    expect(existsSync(verbatim), `${verbatimName(file)} exists`).toBe(true);
    expect(problems(file, source(file), listed(read(verbatim)))).toEqual([]);
  });

  test.each(SOURCES)('english-conversion-docs/AC-16: one Dutch sentence appended to %s is red against its verbatim list', (file) => {
    const allowed = listed(read(path.join(VERBATIM, verbatimName(file))));
    const found = problems(file, `${source(file)}\n${FIXTURE.dutchSentence}\n`, allowed);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('Dutch unit not listed');
  });
});
