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

/** The bullet of step 1 that starts with this bold name, with the lines that belong to it; '' when it is absent. */
const reproduce = (name: string) =>
  section(SKILL, '1. Reproduce')
    .split(/^(?=- )/m)
    .find((bullet) => bullet.startsWith(`- **${name}.**`))
    ?.trimEnd() ?? '';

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

/** The `text` blocks of `### 2. \`debug\`` in the spec skill-additions, without their last line break. */
const binding = () =>
  [
    ...(read('docs/template/specs/skill-additions.md')
      .split(/^### /m)
      .find((part) => part.startsWith('2. `debug`'))
      ?.matchAll(/^```text\n([\s\S]*?)\n```$/gm) ?? []),
  ].map((match) => match[1] ?? '');

/** The binding block of the spec that starts with `start`; '' when it is absent. */
const bound = (start: string) => binding().find((block) => block.startsWith(start)) ?? '';

const paragraphs = () => SKILL.split(/\n{2,}/).map((part) => part.trim());

// Held here as well as in the spec: a change of the spec alone, or of both, cannot widen the exception unseen.
const NO_FIX =
  'No fix before the cause is proven: first the output that proves it, then the first edit of the fix. Every changed line follows from that cause.';
const EXCEPTION =
  'One exception to that order: users of a running app are hurt by it now. Then first limit the harm and save the log of the host before it is gone, as `docs/operations/incidents.md` says. Propose both in a message before you look for the cause, and change no code for it; the person who operates the app does them and keeps that log, so no personal data comes into this session or the PR. Limiting the harm is no fix: the steps below follow after it, and your closing report says whether both were done, or that you do not know.';

describe('debug skill: incident, slowness and credit', () => {
  test('skill-additions/AC-1: debug has the paragraph on users who are hurt now, literally, directly after the one that starts with "No fix before the cause is proven" and before step 1', () => {
    const all = paragraphs();
    const rule = all.findIndex((part) => part.startsWith('No fix before the cause is proven'));

    expect(bound('One exception')).toBe(EXCEPTION);
    expect(all[rule]).toBe(NO_FIX);
    expect(all.slice(rule + 1, rule + 3)).toStrictEqual([EXCEPTION, '## 1. Reproduce']);
  });

  test('skill-additions/AC-2: step 1 of debug has the bullet "Slow.", literally', () => {
    const bullet = reproduce('Slow');
    const names = section(SKILL, '1. Reproduce')
      .split('\n')
      .flatMap((line) => /^- \*\*([^*]+)\.\*\*/.exec(line)?.[1] ?? []);

    expect(bullet).toBe(bound('- **Slow.**'));
    expect(bullet).toContain('Measure before you change anything');
    expect(bullet).toContain('several times, and write the numbers down');
    expect(bullet).toContain('After the fix, measure the same way; no clear gain means that the fix failed');
    expect(bullet).toContain('counts something fixed, such as the number of queries, not seconds');
    expect(names[names.indexOf('Wrong result') + 1]).toBe('Slow');
  });

  test('skill-additions/AC-3: the description of debug names "something slow" and still names a red CI job, a failing or wavering test, an error and a wrong result', () => {
    const description = /^description: (.*)$/m.exec(SKILL)?.[1] ?? '';
    const sentence =
      'Use for a red CI job, a failing or wavering test, an error, a wrong result or something slow, also when the fix looks obvious.';

    for (const trigger of ['red CI job', 'failing or wavering test', 'an error', 'wrong result', 'something slow']) {
      expect(description).toContain(trigger);
    }
    expect(description).toContain(sentence);
    expect(bound('Use for')).toBe(sentence);
    expect(description).toContain('Not for something that works as meant and has to change.');
  });

  test('skill-additions/AC-4: "Sources" of debug names backend-design, and plugins/sources.json gives debug the use pattern and exactly the path skills/debugging-discipline', () => {
    const sources = section(SKILL, 'Sources');
    const manifest: unknown = JSON.parse(read('plugins/sources.json'));
    const debug: unknown = { use: 'pattern', paths: ['skills/debugging-discipline'] };
    const skills: unknown = expect.objectContaining({ debug });
    const entry: unknown = expect.objectContaining({ id: 'backend-design', skills });
    const sourceList: unknown = expect.arrayContaining([entry]);

    expect(sources).toContain('`supermatt`, `mattpocock-skills`, `backend-design`.');
    expect(manifest).toMatchObject({ sources: sourceList });
  });
});
