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

describe('debug skill', () => {
  test('debug has the steps reproduce, narrow down, name the cause, test then fix, in that order', () => {
    const steps = [...sections(SKILL).keys()].filter((heading) => /^\d\. /.test(heading));

    expect(steps).toStrictEqual(['1. Reproduce', '2. Narrow down', '3. Name the cause', '4. Test, then fix']);
  });

  test('debug asks for fault, cause and evidence in one block before the fix', () => {
    const cause = section(SKILL, '3. Name the cause');
    const block = /^```text\n([\s\S]*?)^```$/m.exec(cause)?.[1] ?? '';
    const labels = block.split('\n').flatMap((line) => /^(\w+): </.exec(line)?.[1] ?? []);

    expect(labels).toStrictEqual(['Fault', 'Cause', 'Evidence']);
  });

  test('debug covers a red CI job, a wavering test and a wrong result', () => {
    const cases = [...section(SKILL, '1. Reproduce').matchAll(/^- \*\*([^*]+)\.\*\*/gm)].map((match) => match[1]);

    expect(cases).toStrictEqual(['Red CI job', 'Wavering test', 'Wrong result', 'It does not show']);
    expect(section(SKILL, '1. Reproduce')).toContain('"Red CI" in the repo file');
  });

  test('debug stops after two failed fixes and points to the stop rules', () => {
    const failed = section(SKILL, 'When a fix fails').replace(/\s+/g, ' ');

    expect(failed).toMatch(/After two failed fixes:? stop/);
    expect(failed).toContain('"Stop rules" in the repo file');
  });

  test('the repo file of the template names pnpm pr:log for a red CI job and that of the starter does not', () => {
    const template = section(read('.claude/repo.md'), 'Red CI');
    const starter = section(read('starter/.claude/repo.md'), 'Red CI');

    expect(template).toContain('`pnpm pr:log <nr>`');
    expect(starter).not.toBe('');
    expect(starter).not.toContain('pr:log');
  });
});
