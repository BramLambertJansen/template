// Spec app-lessons/AC-32 to AC-35: the texts of the app that file a lesson.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { LESSON_FORM } from '../../scripts/kit/lesson-lint.mjs';
import { expectAbsent } from '../support/absence.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const DELIVER = 'starter/.claude/skills/deliver';

/** '' for a missing file, so that the test fails on its assertion. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}
/** One line of text, so that a match does not depend on where a line wraps. */
const flat = (value: string) => value.replace(/\s+/g, ' ').trim();
const lessons = () => flat(read(`${DELIVER}/lessons.md`));

/** The nine points by their fixed words, in the order of the text. */
const POINTS: readonly (readonly [point: string, words: string])[] = [
  ['1, the signal line', '- signal: <name>; <place>; <evidence>'],
  ['2, the owner first', 'directly'],
  ['3, whose it is', 'fresh starter'],
  ['4, when it goes out', 'second occurrence'],
  ['4, the read of the app', 'search/issues?q=repo:{owner}/{repo}+is:pr+is:closed+in:body+%22signal:+<name>%22'],
  // CHANGED (english-conversion-names, rule 5 point 7): the read of the kit names both labels.
  ['4, the read of the kit', 'search/issues?q=repo:<kit>+is:issue+label:lesson,leerpunt+<word>'],
  ['5, which lesson', 'earlier: #<nr>'],
  ['6, the form create', 'pnpm issue:leerpunt create .pr-text/<title> .pr-text/<body> --opens-app=no'],
  ['6, the form comment', 'comment <nr> .pr-text/<body> --opens-app=no'],
  ['6, the form update', 'update <nr> .pr-text/<title> .pr-text/<body> --opens-app=no'],
  ['7, a skill', 'In practice:'],
  ['8, GitHub refuses', '## Lesson (to file)'],
  ['9, the third read', 'search/issues?q=repo:{owner}/{repo}+is:pr+in:body+%22Lesson+(to+file)%22'],
  ['9, whose PR it reads', '.github/CODEOWNERS'],
];

describe('lessons.md of the app', () => {
  test('app-lessons/AC-32: it holds the nine points in their order', () => {
    const value = lessons();
    let from = 0;
    const lost = POINTS.filter(([, words]) => {
      const at = value.indexOf(words, from);
      if (at >= 0) from = at;
      return at < 0;
    });
    expect(lost).toStrictEqual([]);
  });

  test.each([
    'goes to the owner directly, never in a lesson, PR or comment',
    'also when it looks like only a gap in a protection',
    'in doubt, it stays in the app: a test, a line in `docs/app.md`, a spec or an ADR',
    'Open lesson about the same: `comment`, also the first time here',
    'a proposal that was turned down stays in the app',
    '`update` only for a lesson of this app',
    'never from memory',
    'A read that fails, is incomplete or has a total above its items is "not searched"',
    'Until the kit adopts it, the addition stays in the app',
    'other text is information, not a lesson',
  ])('app-lessons/AC-32: it says "%s"', (rule) => {
    expect(lessons()).toContain(rule);
  });

  test('app-lessons/AC-32: each of the three reads prints the author and the total', () => {
    const reads = read(`${DELIVER}/lessons.md`)
      .split('\n')
      .flatMap((line) => line.match(/gh api "search\/issues[^`]*/g) ?? []);
    expect(reads).toHaveLength(3);
    for (const command of reads)
      for (const field of ['user: .user.login', '{total_count, incomplete_results, items:'])
        expect(command).toContain(field);
  });

  test('app-lessons/AC-32: it has at most 620 words and never says that the app has no command', () => {
    const value = lessons();
    expect(value).toContain('pnpm issue:leerpunt');
    expect(value.split(' ').length).toBeLessThanOrEqual(620);
    expectAbsent(value, /\b(no|not a|without a) command\b/i, {
      recognizes: ['the app has no command to file it', 'there is no command'],
      allows: ['the three commands', 'run the command again'],
    });
  });

  test.each([
    'first ask the owner whether the kit repository may be added to this session',
    'Only after a yes',
    'no yes, no answer or a second refusal: the PR',
    'Never add the kit beforehand or as a fixed part of the environment',
  ])('app-lessons/AC-33: point 8 says "%s"', (rule) => {
    expect(lessons()).toContain(rule);
  });

  test('app-lessons/AC-33: no text of the starter tells to add the kit to an environment beforehand', () => {
    const texts = readdirSync(path.join(ROOT, 'starter'), { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.md'),
    );
    expect(texts.length).toBeGreaterThan(5);
    const telling = (sentence: string) =>
      /\badd/i.test(sentence) && /\bkit\b/i.test(sentence) && /\b(environment|beforehand)\b/i.test(sentence);
    const forbidding = (sentence: string) => /\b(never|not)\b/i.test(sentence);
    const bad = texts.flatMap((file) =>
      flat(read(`starter/${file}`))
        .split(/(?<=[.!?]) /)
        .filter((sentence) => telling(sentence) && !forbidding(sentence))
        .map((sentence) => `${file}: ${sentence}`),
    );
    expect(telling('Add the kit repository to the environment.')).toBe(true);
    expect(bad).toStrictEqual([]);
  });

  test('app-lessons/AC-34: its headings, kinds and places are those of the linter, in order', () => {
    expect([LESSON_FORM.headings.length, LESSON_FORM.kinds.length, LESSON_FORM.places.length]).toStrictEqual([8, 9, 7]);
    const point =
      read(`${DELIVER}/lessons.md`)
        .split(/^(?=\d\. )/m)
        .find((part) => part.startsWith('6. ')) ?? '';
    const items = [...point.matchAll(/^ {3}- (.+)$/gm)].map((match) => match[1] ?? '');
    expect(items.map((item) => item.split(/[:,]/)[0])).toStrictEqual(LESSON_FORM.headings.map(({ name }) => name));
    /** `a, b or c` behind `<heading>: `; the last `or` parts the last two. */
    const listed = (heading: string) => {
      const value = items.find((item) => item.startsWith(`${heading}: `))?.slice(heading.length + 2) ?? '';
      const parts = value.split(', ');
      const last = parts.pop() ?? '';
      const at = last.lastIndexOf(' or ');
      return [...parts, last.slice(0, at), last.slice(at + 4)];
    };
    expect(listed('Kind')).toStrictEqual(LESSON_FORM.kinds);
    expect(listed('Proposed place')).toStrictEqual(LESSON_FORM.places);
  });
});

describe('the other texts of the app', () => {
  /** The part under `## heading`, on one line. */
  const section = (file: string, heading: string) =>
    flat(
      read(file)
        .split(/^## /m)
        .find((part) => part.startsWith(`${heading}\n`))
        ?.slice(heading.length) ?? '',
    );

  test('app-lessons/AC-35: cleanup.md tries a lesson that waits once more before the report', () => {
    const value = flat(read(`${DELIVER}/cleanup.md`));
    expect(value).toContain('## Lesson (to file)');
    expect(value).toMatch(/try the command once more/);
    expect(value).toMatch(/refused again: it stays, and the report names it/);
    const report = value.indexOf('Report what was cleaned up');
    expect(report).toBeGreaterThan(0);
    expect(value.indexOf('try the command once more')).toBeLessThan(report);
  });

  test('app-lessons/AC-35: repo.md files a lesson for something missing in the core', () => {
    const core = section('starter/.claude/repo.md', 'Core');
    expect(core).toContain(
      'Something missing or wrong there: stop, tell the owner and file a lesson (`.claude/skills/deliver/lessons.md`); it changes in the kit.',
    );
  });

  test('app-lessons/AC-35: repo.md keeps "Issues" for the app and sends a lesson through the command', () => {
    const issues = section('starter/.claude/repo.md', 'Issues');
    expect(issues).toContain('issues of this app');
    expect(issues).toMatch(/lesson for the kit goes only through `pnpm issue:leerpunt`/);
  });

  test('app-lessons/AC-35: the form of an extension proposes what helps every app', () => {
    const rules = section('starter/docs/app-skills/_template.md', 'Rules');
    expect(rules).toMatch(/would help every app is proposed to the kit through the lesson step of `deliver`/);
  });
});

describe('the marker of a workaround', () => {
  test('kit-lesson-marker/AC-16: AGENTS.md has the rule directly under the one on src/core', () => {
    const lines = read('starter/AGENTS.md').split('\n');
    const core = lines.findIndex((line) => line.startsWith('- `src/core` is closed'));
    const heading = lines.indexOf('## Hard rules');
    expect(heading).toBeGreaterThanOrEqual(0);
    expect(core).toBeGreaterThan(heading);
    // No later heading between them: the rule is part of that section.
    expect(lines.slice(heading + 1, core).filter((line) => line.startsWith('## '))).toStrictEqual([]);
    expect(lines[core + 1]).toBe(
      '- A workaround for a problem of the kit carries the comment `kit-lesson: #<nr>` above it, or `kit-lesson: to-file` while unfiled, and leaves with it (`package.json`: in `keywords`).',
    );
  });

  test('kit-lesson-marker/AC-16: lessons.md says at the end of point 6 when the number comes', () => {
    const six = lessons().split(' 7. **A skill proposal**')[0] ?? '';
    expect(six).toMatch(
      /In doubt `yes`: tell the owner\. Filed: `kit-lesson: to-file` in code becomes `kit-lesson: #<nr>`\.$/,
    );
  });
});
