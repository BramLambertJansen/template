import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Ticket 79: the structure of the shared skill `debug` and what the repo files say for it. Its form as a shared skill is
// in shared-skills.test.ts; whether the text works shows in the trial tasks (plugins/evals/debug/tasks.md).
const ROOT = path.join(import.meta.dirname, '../..');

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

const SKILL = read('.claude/skills/debug/SKILL.md');

/** The text under each `## ` heading, by heading. */
function sections(text: string): Map<string, string> {
  const parts = text.split(/^## /m).slice(1);
  return new Map(parts.map((part) => [part.split('\n')[0] ?? '', part.split('\n').slice(1).join('\n')]));
}

const section = (text: string, heading: string) => sections(text).get(heading) ?? '';

/** The bullet of step 1 that starts with this bold name; '' when it is absent. */
const reproduce = (name: string) =>
  section(SKILL, '1. Reproduce')
    .split('\n')
    .find((line) => line.startsWith(`- **${name}.**`)) ?? '';

describe('debug skill', () => {
  test('debug has the steps reproduce, narrow down, name the cause, test then fix, in that order', () => {
    const steps = [...sections(SKILL).keys()].filter((heading) => /^\d\. /.test(heading));

    expect(steps).toStrictEqual(['1. Reproduce', '2. Narrow down', '3. Name the cause', '4. Test, then fix']);
  });

  test('debug asks for fault, cause and evidence in one block before the fix', () => {
    const cause = section(SKILL, '3. Name the cause');
    expect(cause).toContain('You have all three before you edit');
    const block = /^```text\n([\s\S]*?)^```$/m.exec(cause)?.[1] ?? '';
    const labels = block.split('\n').flatMap((line) => /^(\w+): </.exec(line)?.[1] ?? []);

    expect(labels).toStrictEqual(['Fault', 'Cause', 'Evidence']);
  });

  test('debug says no fix before the cause is proven', () => {
    expect(SKILL).toContain('No fix before the cause is proven:');
  });

  test('debug asks for a test that fails on the old code before the fix', () => {
    const first = section(SKILL, '4. Test, then fix').trim().split('\n')[0];

    expect(first).toMatch(/^- First a test that fails on the old code\b/);
  });

  test('debug sends a red CI job to the cause in the log', () => {
    expect(reproduce('Red CI job')).toContain('"Red CI" in the repo file');
  });

  test('debug has a wavering test repeated and counted', () => {
    expect(reproduce('Wavering test')).toMatch(/Repeat it until it fails and write down how often/);
  });

  test('debug asks what should have come out when a result is wrong', () => {
    expect(reproduce('Wrong result')).toMatch(/what should have come out and where that is laid down/);
  });

  test('debug stops after two failed fixes, with the exceptions of the stop rules', () => {
    const failed = section(SKILL, 'When a fix fails').replace(/\s+/g, ' ');

    expect(failed).toContain(
      'After two failed fixes stop, as "Stop rules" in the repo file says, with the exceptions there.',
    );
    expect(section(read('.claude/repo.md'), 'Stop rules')).toMatch(/"Stop and ask" in `CLAUDE\.md`.*CI loop/);
  });

  test('the template reads a red CI job with pnpm pr:log', () => {
    expect(section(read('.claude/repo.md'), 'Red CI')).toContain('`pnpm pr:log <nr>`');
  });

  test('the starter reads only the lines around the error of a red CI job', () => {
    const starter = section(read('starter/.claude/repo.md'), 'Red CI');

    expect(starter).toContain('read only the lines around `##[error]`');
    expect(starter).not.toContain('pr:log');
  });
});
