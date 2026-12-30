import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

// Brief of ticket 82: the shared skill `council` and the offer of it in `intake`. The title of a test is its
// "Done when" line.
const ROOT = path.join(import.meta.dirname, '../..');
const SKILL = '.claude/skills/council/SKILL.md';
const INTAKE = '.claude/skills/intake/SKILL.md';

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

/** The first `text` block: what goes out literally, to the user or to a member. */
const textBlock = (text: string) => /^```text\n([\s\S]*?)^```$/m.exec(text)?.[1] ?? '';

/** The description in the frontmatter, the only part that is read without loading the skill. */
const description = (file: string) => /^---\n(?:.*\n)*?description: (.*)\n/.exec(read(file))?.[1] ?? '';

test('council-skill: intake offers the council in one line with its price, before its questions, and never on an unattended run', () => {
  const facts = section(INTAKE, '## Facts and questions');
  const [offer = ''] = linesWith(facts, /\boffer\b/i, /`council`/);
  const [questions = ''] = linesWith(facts, /\bask only\b/i, /\bdecisions\b/i);

  // The first trial put advice and question topics next to the offer.
  expect(offer).toMatch(/\boffer only\b/i);
  expect(offer).toMatch(/\bone line\b/i);
  expect(offer).toMatch(/\bprice\b/i);
  // Without the wait the questions of the council would come after those of intake.
  expect(offer).toMatch(/\bfirst\b/i);
  expect(offer).toMatch(/\bwait\b/i);
  expect(offer).toMatch(/\bnever unattended\b|\bnever\b.*\bunattended run\b/i);
  expect(questions).not.toBe('');
  expect(facts.indexOf(offer)).toBeLessThan(facts.indexOf(questions));
});

test('council-skill: the council starts only when the user asks or says yes, and its description names a price in dollars', () => {
  const when = section(SKILL, '## When');
  const described = description(SKILL);

  expect(linesWith(when, /\basks\b/i, /\bsays yes\b/i, /never starts by itself/i)).not.toHaveLength(0);
  expect(described).toMatch(/\bonly when\b.*\basks\b.*\bsays yes\b/i);
  expect(described).toMatch(/\$\s?\d/);
});

test('council-skill: the note says that all members are the same model, that agreement proves nothing and that it is no review', () => {
  // The line inside the block of the note: the same words elsewhere in the skill do not reach the user.
  const [head = ''] = linesWith(textBlock(section(SKILL, '## The note')), /^Council:/);

  expect(head).toMatch(/\bsame model\b/i);
  expect(head).toMatch(/\bagreement proves nothing\b/i);
  expect(head).toMatch(/\b(not a|no) review\b/i);
});

test('council-skill: the role risk holds edge cases, failure and abuse, and devil is always a member', () => {
  const members = section(SKILL, '## The members');
  const [risk = ''] = linesWith(members, /^\| `risk` \|/);

  expect(risk).toMatch(/\bedge cases\b/i);
  expect(risk).toMatch(/\bfailure\b/i);
  expect(risk).toMatch(/\babuse\b/i);
  expect(linesWith(members, /`devil`[^.]*\balways\b/i)).not.toHaveLength(0);
});

test('council-skill: the members start in one message as a type of subagent without edit tools, and their text forbids changing and publishing', () => {
  const ask = section(SKILL, '## Ask them');
  const given = textBlock(ask);

  // `Plan` is the built-in type without edit tools; another type needs a new look at this criterion.
  expect(linesWith(ask, /\ball members\b/i, /\bone message\b/i, /type `Plan`/, /no tools to edit/i)).not.toHaveLength(
    0,
  );
  expect(given).toMatch(/\bchange nothing\b/i);
  expect(given).toMatch(/\bpublish nothing\b/i);
});

test('council-skill: without subagents, or with fewer than three answers, it says that there was no council, and never plays the members itself', () => {
  const without = linesWith(section(SKILL, '## When'), /cannot start subagents/i, /\bsay so\b/i, /\bstop\b/i);
  const own = linesWith(section(SKILL, '## When'), /never play the members yourself/i);
  const few = linesWith(section(SKILL, '## Ask them'), /fewer than three answers/i, /\bsay\b/i, /\bno council\b/i);

  expect(without).not.toHaveLength(0);
  expect(own).not.toHaveLength(0);
  expect(few).not.toHaveLength(0);
});

test('council-skill: a view without a wish to build ends with the note and its questions, without a card', () => {
  const questions = section(SKILL, '## The questions');

  expect(
    linesWith(questions, /without wanting to build/i, /\bnote\b/i, /\bquestions\b/i, /\bstop\b/i, /\bno card\b/i),
  ).not.toHaveLength(0);
});

/** Whether a line holds every condition, proven: the sample of all parts does, one part less does not. */
function proven(conditions: RegExp[], parts: string[]) {
  const meets = (line: string) => conditions.every((condition) => condition.test(line));
  expect(meets(parts.join('; '))).toBe(true);
  for (const part of parts) expect(meets(parts.filter((p) => p !== part).join('; ')), part).toBe(false);
  return meets;
}

// CHANGED (brief intake-rounds): intake asks in rounds, so the questions go into the first of them instead of the only one.
test('council-skill: the questions of the council go into the first round, and more rounds may follow before the card', () => {
  const questions = section(SKILL, '## The questions').split('\n');
  const joins = proven(
    [
      /\bfirst round of `intake`/i,
      /\bsame message as the note\b/i,
      /\bmerged with your own\b/i,
      /\bdoubles out\b/i,
      /\beach with a recommendation\b/i,
      /\bno round of the council itself\b/i,
    ],
    [
      'the first round of `intake`',
      'in the same message as the note',
      'merged with your own',
      'doubles out',
      'each with a recommendation',
      'There is no round of the council itself',
    ],
  );
  const wait = proven(
    [
      /\bafter the answers\b/i,
      /\bmore rounds while a decision is open\b/i,
      /\bthen the plan card\b/i,
      /\bor the skill `plan`/i,
      /\buntil then write no\b[^.]*\bbrief\b/i,
      /\buntil then write no\b[^.]*\bspec\b/i,
      /\buntil then write no\b[^.]*\bbranch\b/i,
      /\buntil then write no\b[^.]*\bcode\b/i,
    ],
    [
      'After the answers',
      'more rounds while a decision is open',
      'then the plan card',
      'or the skill `plan`. Until then write no',
      'brief',
      'spec',
      'branch',
      'or code',
    ],
  );
  // The offer in intake names the same round.
  const offer = linesWith(
    section(INTAKE, '## Facts and questions'),
    /`council`/,
    /\bquestions join the first round\b/i,
  );

  expect(questions.filter(joins)).not.toHaveLength(0);
  expect(questions.filter(wait)).not.toHaveLength(0);
  expect(offer).not.toHaveLength(0);
});
