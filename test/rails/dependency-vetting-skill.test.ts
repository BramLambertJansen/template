import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

// Brief of ticket 83: the shared skill `dependency-vetting` and what points to it. The title of a test is its "Done when"
// line. Whether the text works shows in the trial tasks (plugins/evals/dependency-vetting/tasks.md).
const ROOT = path.join(import.meta.dirname, '../..');

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

const SKILL = read('.claude/skills/dependency-vetting/SKILL.md');

/** The text under the `## ` heading up to the next one; '' when the heading is absent. */
const section = (heading: string) => (SKILL.split(`\n## ${heading}\n`)[1] ?? '').split('\n## ')[0] ?? '';

/** The text before the first `## ` heading. */
const opening = SKILL.split('\n## ')[0] ?? '';

test('dependency-vetting: the starter gets the skill dependency-vetting unchanged', () => {
  expect(SKILL).toMatch(/^---\nname: dependency-vetting\n/);
  expect(read('.kit/starter.json')).toMatch(
    /\{\s*"path": "\.claude\/skills\/dependency-vetting",\s*"exclude": \[\]\s*\}/,
  );
  expect(existsSync(path.join(ROOT, 'starter/.claude/skills/dependency-vetting'))).toBe(false);
});

test('dependency-vetting: the CLAUDE.kit.md of the starter lists dependency-vetting', () => {
  expect(read('starter/CLAUDE.kit.md')).toMatch(/^Load the skill before the step:.*`dependency-vetting`/m);
});

test('dependency-vetting: trust starts at the page of the project and ends at the exact install command, never the other way round', () => {
  const steps = section('2. Is it the real one')
    .split('\n')
    .filter((line) => /^\d\. /.test(line));

  expect(steps).toHaveLength(3);
  expect(steps[0]).toMatch(/by what the user needs.*own site or repository.*registry page.*proves nothing/);
  expect(steps[0]).toMatch(/links of the package are the only trail.*not proven/);
  expect(steps[1]).toMatch(/from that page the install command/);
  expect(steps[2]).toMatch(/compare publisher, repository/);
});

test('dependency-vetting: a mismatch stops the vetting and the right package is not put in its place silently', () => {
  const stop = section('2. Is it the real one')
    .split('\n')
    .find((line) => line.startsWith('**Stop on a mismatch:**'));

  expect(stop).toMatch(/Never put the right one in its place silently/);
  expect(section('2. Is it the real one')).toMatch(/^Page or registry out of reach: `Real: not proven`/m);
});

test('dependency-vetting: the advice has the lines Advice, Need, Without it, Real, Licence, Age, Upkeep, Comes along and Not checked', () => {
  const block = /^```text\n([\s\S]*?)^```$/m.exec(section('4. Advice'))?.[1] ?? '';

  expect(
    block
      .trim()
      .split('\n')
      .map((line) => line.split(': <')[0]),
  ).toStrictEqual(['Advice', 'Need', 'Without it', 'Real', 'Licence', 'Age', 'Upkeep', 'Comes along', 'Not checked']);
});

test('dependency-vetting: nothing is installed or run before the yes of the owner', () => {
  expect(opening).toMatch(/Until the owner's yes.*Install, download or run nothing/);
  expect(section('4. Advice')).toMatch(/ask one yes.*and wait/);
  expect(section('When')).toMatch(/Also for one run/);
  expect(section('After the yes')).toMatch(/holds for this name and version/);
});

test('intake/AC-14: one line of "4. Advice" shows the whole advice with the question, and asks no separate question', () => {
  const TEXT =
    'Then ask one yes and wait. The whole advice and the question stand together, inside the question prompt or, without one or when it does not fit there, in your last message: text before a tool call reaches the user only as a summary.';
  const advice = section('4. Advice');
  const line = advice.split('\n').find((candidate) => candidate.includes(TEXT)) ?? '';

  expect(line).toContain(TEXT);
  expect(line).toContain('a yes on the card alone is no yes on the package');
  expect(line).toContain('Without the owner there is no yes');
  expectAbsent(advice, /separate question/i, { recognizes: ['a separate question'] });
});

test('dependency-vetting: a request that names the package is not that yes', () => {
  expect(opening).toMatch(/A request that names the package is not that yes/);
});

test('dependency-vetting: what pnpm does not guard gets every check of the admission check: publisher, licence, pin, auto-update, context cost, hooks, telemetry, read-only and overlap', () => {
  const fit = section('3. Is it fit');
  const [, outside = ''] = fit.split('pnpm guards no plugin, outside skill, MCP server or separate tool.');

  expect(fit).toMatch(/^- \*\*Licence:\*\*/m);
  for (const check of [
    /a publisher you can name/,
    /pinned/,
    /auto-update off/,
    /adds to every session/,
    /overlaps a skill/,
    /no hooks, no text put in at the start of a session/,
    /no telemetry/,
    /MCP server only reads/,
    /Not pinned.*or an MCP server that can write: advise not to add it/,
  ])
    expect(outside).toMatch(check);
});

test('dependency-vetting: the pnpm setting the skill leans on for the age exists in pnpm-workspace.yaml', () => {
  const setting = /older than `(\w+)` in `pnpm-workspace\.yaml`/.exec(section('3. Is it fit'))?.[1];

  expect(setting).toBe('minimumReleaseAge');
  expect(section('3. Is it fit')).toMatch(/Never propose an exception/);
  expect(read('pnpm-workspace.yaml')).toMatch(/^minimumReleaseAge: \d+$/m);
});

test('dependency-vetting: the integration skill, shared by template and starter, lets a builder stop and report a new dependency, and the main session vets it', () => {
  expect(read('.claude/skills/new-integration/SKILL.md')).toMatch(
    /dependency without approval.*stops and reports it, the main session vets it first \(skill `dependency-vetting`\)/,
  );
});
