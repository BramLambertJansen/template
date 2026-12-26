import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Ticket 79: the structure of the shared skill `merge-conflicts` and what the repo files say for it. Its form as a shared
// skill is in shared-skills.test.ts; whether the text works shows in plugins/evals/merge-conflicts/tasks.md.
const ROOT = path.join(import.meta.dirname, '../..');

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

const SKILL = read('.claude/skills/merge-conflicts/SKILL.md');
const RECIPES = read('docs/operations/recepten.md');
const GOLDEN_PATH = read('starter/docs/gouden-pad.md');

/** The text under each `## ` heading, by heading. */
function sections(text: string): Map<string, string> {
  const parts = text.split(/^## /m).slice(1);
  return new Map(parts.map((part) => [part.split('\n')[0] ?? '', part.split('\n').slice(1).join('\n')]));
}

const section = (text: string, heading: string) => sections(text).get(heading) ?? '';

/** The line of `heading` that starts with `- **<name>.**`; '' when it is absent. */
const bullet = (heading: string, name: string) =>
  section(SKILL, heading)
    .split('\n')
    .find((line) => line.startsWith(`- **${name}.**`)) ?? '';

describe('merge-conflicts skill', () => {
  test('merge-conflicts finds out why before it solves, and checks before it commits', () => {
    const steps = [...sections(SKILL).keys()].filter((heading) => /^\d\. /.test(heading));

    expect(steps).toStrictEqual([
      '1. See the whole',
      '2. Know why, per conflict',
      '3. Solve',
      '4. Files with a rule of their own',
      '5. Look where git saw nothing',
      '6. Check, then commit',
    ]);
  });

  test('merge-conflicts names per conflict why each side changed', () => {
    const block = /^```text\n([\s\S]*?)^```$/m.exec(section(SKILL, '2. Know why, per conflict'))?.[1] ?? '';

    expect(block).toMatch(/this branch <what and why>; the other side <what and why>; keep </);
    expect(section(SKILL, '2. Know why, per conflict')).toContain(
      'before you solve it; the lines go in the commit message',
    );
  });

  test('merge-conflicts keeps both sides where it can', () => {
    expect(section(SKILL, '3. Solve')).toMatch(/^- Keep both where you can\./m);
  });

  test('merge-conflicts asks when a rule, behaviour, right or test would disappear', () => {
    expect(section(SKILL, '3. Solve')).toMatch(/a rule, behaviour, right or test would disappear, ask/);
  });

  test('merge-conflicts makes a generated file again instead of solving it by hand', () => {
    expect(bullet('4. Files with a rule of their own', 'Generated file or lockfile')).toMatch(
      /Never by hand: .*run the command that makes it/,
    );
  });

  test('merge-conflicts never changes a migration that is on the main branch', () => {
    expect(bullet('4. Files with a rule of their own', 'Migration')).toMatch(/on the main branch never changes/);
  });

  test('merge-conflicts sends a protected file to the repo file, and stops when it cannot be written', () => {
    expect(bullet('4. Files with a rule of their own', 'Protected file')).toMatch(/not possible, then stop/);
    expect(bullet('4. Files with a rule of their own', 'Protected file')).toContain('"Conflicts" in the repo file');
  });

  test('merge-conflicts never rebases, force-pushes or resets', () => {
    expect(section(SKILL, '1. See the whole')).toMatch(/Never rebase, force-push or `reset --hard`/);
  });

  test('merge-conflicts looks for what git did not see before it commits', () => {
    expect(section(SKILL, '5. Look where git saw nothing')).toMatch(/renamed, removed, numbered or made stricter/);
  });

  test('deliver sends a conflict to merge-conflicts', () => {
    expect(read('.claude/skills/deliver/SKILL.md')).toContain('skill `merge-conflicts`');
  });

  test('taking whole files is only for a branch with Invariance trailers', () => {
    expect(section(SKILL, '3. Solve')).toMatch(
      /Never take a whole file from one side to be done.*Only a branch for which "Conflicts"/,
    );
    expect(section(RECIPES, 'Conflicts with `main`')).toContain('`Invariance:` trailer');
    expect(RECIPES).toMatch(/Only on a branch whose commits\s+carry an `Invariance:` trailer/);
  });

  test('both repositories give the merge and commit forms, and their repo file points there', () => {
    expect(section(read('.claude/repo.md'), 'Conflicts')).toContain('"Conflicts with `main`" on');
    expect(section(read('starter/.claude/repo.md'), 'Conflicts')).toContain('"Merge conflicts" in');

    for (const text of [section(RECIPES, 'Conflicts with `main`'), section(GOLDEN_PATH, 'Merge conflicts')]) {
      expect(text).toContain('`git merge --no-commit origin/main`');
      expect(text).toContain('`git commit -F <file>`');
    }
  });
});

// Spec kit-schema-from-ci, "Also affects": the schema files in an app without docker.
test('kit-schema-from-ci/AC-39: the golden path of the starter says what to do with schema files without docker', () => {
  const text = section(GOLDEN_PATH, 'Merge conflicts').replace(/\s+/g, ' ');

  expect(text).toContain(
    'Schema files: `pnpm db:generate`. Without docker: none of them in conflict, then `pnpm schema:from-ci` after the push and a red `check:snapshot`; one in conflict, then stop and report it.',
  );
});
