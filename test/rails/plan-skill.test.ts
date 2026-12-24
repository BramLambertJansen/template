import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { decide } from '../../starter/hooks/guard.mjs';
import { expectAbsent } from '../support/absence';

// Brief of ticket 81: the shared skill `plan`, the pointer to it in `intake`, and what each repo file says under
// "Issues". The title of a test is its "Done when" line.
const ROOT = path.join(import.meta.dirname, '../..');
const SKILL = '.claude/skills/plan/SKILL.md';
const INTAKE = '.claude/skills/intake/SKILL.md';
const TEMPLATE_REPO_FILE = '.claude/repo.md';
const STARTER_REPO_FILE = 'starter/.claude/repo.md';

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** The text under the `## ` heading up to the next one; '' when the heading is absent. */
function section(file: string, heading: string): string {
  const [, rest = ''] = `\n${read(file)}`.split(`\n${heading}\n`);
  return rest.split('\n## ')[0] ?? '';
}

/** The lines of a section that match every pattern. */
const linesWith = (text: string, ...patterns: RegExp[]) =>
  text.split('\n').filter((line) => patterns.every((pattern) => pattern.test(line)));

/** Of each `text` block the non-empty lines. */
const textBlocks = (text: string) =>
  [...text.matchAll(/^```text\n([\s\S]*?)^```$/gm)].map((match) =>
    (match[1] ?? '').split('\n').filter((line) => line.trim() !== ''),
  );

/** The label of a `<label>: <hint>` line; a line of another shape stays whole, so that it shows in the diff. */
const label = (line: string) => /^([A-Z][A-Za-z ]*): \S/.exec(line)?.[1] ?? line;

/** What the starter guard says to a command, with a made-up environment. */
function guarded(command: string) {
  return decide(
    { tool_name: 'Bash', tool_input: { command } },
    { root: '/repo', cwd: '/repo', tmp: '/tmp/t', migrations: () => [], branch: () => 'feat/x' },
  );
}

test('plan-skill: intake sends work of more than one PR to plan', () => {
  const pointer = linesWith(section(INTAKE, '## Plan card'), /`plan`/, /\bPRs?\b/);

  expect(pointer).not.toHaveLength(0);
  expect(read(SKILL)).toMatch(/^---\nname: plan\n/);
});

test('plan-skill: plan sends work of one PR back to the plan card of intake', () => {
  const back = linesWith(section(SKILL, '## When'), /\bone PR\b/i, /plan card/i, /`intake`/);

  expect(back).not.toHaveLength(0);
});

test('plan-skill: the list opens with Goal, Open decisions, Not known yet, Left out and Assumptions, before the pieces', () => {
  const [opening = [], pieces = []] = textBlocks(section(SKILL, '## The list'));

  expect(opening.map(label)).toStrictEqual(['Goal', 'Open decisions', 'Not known yet', 'Left out', 'Assumptions']);
  expect(pieces[0]).toMatch(/^<number>\. /);
});

test('plan-skill: a piece has the lines Gives, Blocked by, Done when, Route and Lands', () => {
  const [, piece = []] = textBlocks(section(SKILL, '## The list'));

  // The first line is the number and title of the piece.
  expect(piece.slice(1).map(label)).toStrictEqual(['Gives', 'Blocked by', 'Done when', 'Route', 'Lands']);
});

test('plan-skill: nothing is filed before the yes, except on an unattended run, and each piece keeps its own card and yes', () => {
  const asked = linesWith(section(SKILL, '## The list'), /\byes\b/i, /\bwait\b/i);
  const after = section(SKILL, '## After the yes');
  const notBefore = linesWith(after, /\bnothing\b/i, /\bbefore the yes\b/i);
  const ownCard = linesWith(after, /\bpiece\b/i, /`intake`/, /\bown card\b/i, /\bown yes\b/i);
  const unattended = linesWith(section(SKILL, '## Unattended run'), /`intake`/, /\bfile\b/i, /without asking/i);

  expect(asked).not.toHaveLength(0);
  expect(notBefore).not.toHaveLength(0);
  expect(unattended).not.toHaveLength(0);
  expect(ownCard).not.toHaveLength(0);
});

test('plan-skill: the filing command of the starter passes its guard, reads title and body from files and sets no label, and the skill keeps secrets and personal data out', () => {
  const command = /`(gh [^`]+)`/.exec(section(STARTER_REPO_FILE, '## Issues'))?.[1] ?? '';
  const issues = section(STARTER_REPO_FILE, '## Issues');
  const [search = ''] = [...issues.matchAll(/`(gh [^`]+)`/g)].slice(1).map((match) => match[1] ?? '');
  const fill = (text: string) => text.replace(/<[^<>]+>/g, 'issue.md');
  // Unquoted `[]` is a glob to the guard: this shows that the verdict below is not empty for every `gh api` write.
  const madeUp = 'gh api -X POST "repos/{owner}/{repo}/issues" -F title=@issue.md -f labels[]=x';
  // `--input` counts too: the JSON it reads can carry labels, and the guard lets it through on a new issue.
  const labelField = /(^|\s)(--label|--input|-l)\b|\blabels?(\[\])?=/i;

  // Only `-F` and `--field` read `@<file>`; `-f` would send the text `@…` itself.
  expect(command).toMatch(/ (-F|--field) title=@<[^<>]+>/);
  expect(command).toMatch(/ (-F|--field) body=@<[^<>]+>/);
  expect(guarded(fill(command))).toStrictEqual({ deny: [], ask: [] });
  expect(search).toContain('search/issues');
  expect(guarded(fill(search))).toStrictEqual({ deny: [], ask: [] });
  expect(guarded(madeUp).deny).not.toHaveLength(0);
  expect(madeUp).toMatch(labelField);
  expectAbsent(command, labelField, {
    recognizes: ['-f labels[]=x', '-F labels=x', '--label bug', '-l bug', '--input issue.json'],
  });
  expect(
    linesWith(section(SKILL, '## After the yes'), /\bno\b|\bnever\b/i, /secrets/i, /personal data/i),
  ).not.toHaveLength(0);
});

test('plan-skill: the repo file of the template gives no GitHub command and names a file', () => {
  const text = section(TEMPLATE_REPO_FILE, '## Issues');

  expect(text).toMatch(/`docs\/[^`\s]+\.md`/);
  expectAbsent(text, /\bgh (api|issue)\b|\bcurl\b|api\.github\.com/i, {
    recognizes: ['gh api -X POST', 'gh issue create', 'curl https://api.github.com'],
  });
});
