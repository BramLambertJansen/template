import { describe, expect, test } from 'vitest';
import {
  flat,
  oldNameHits,
  read,
  scanInput,
  scanOldNames,
  sharedFacts,
  sharedSkillProblems,
  taskFileProblems,
  type SharedFacts,
} from '../support/build-skill-checks';

// Spec build-skills, PR 3: `new-integration` is one shared skill, under its English name.
const SELF = 'test/rails/build-integration-skill.test.ts';
const SKILL = '.claude/skills/new-integration/SKILL.md';
const SHAPE_TEST = 'test/rails/integration-form.test.ts';
const OLD_NAMES = { words: ['nieuwe-koppeling'], asSkill: [] };

/** "New text" of PR 3, literal; line breaks are free. */
const SENT_TWICE =
  '**Sent twice.** The client repeats a call by itself only for `GET`, `HEAD` or with `idempotencyKey`. Give that key ' +
  'only when the partner documents that it reads the `Idempotency-Key` header; otherwise "Retryable" in the spec is no. ' +
  'The server makes the key, a new one per call, never from input: all users share the account of the app at the partner. ' +
  'The client repeats a failed `GET` or `HEAD` without asking: when a repeat costs money or quota, set `maxAttempts: 1` on the client.';

/** The step numbered `n`, up to the next step or `## ` heading; '' when there is none. */
function numberedStep(text: string, n: number): string {
  const start = new RegExp(`^(?:#{2,3} )?${String(n)}\\. `, 'm').exec(text)?.index;
  if (start === undefined) return '';
  const rest = text.slice(start);
  const end = rest.search(/\n(?:(?:#{2,3} )?\d+\. |## )/);
  return end === -1 ? rest : rest.slice(0, end);
}

/** AC-12: what is wrong with "Sent twice.", which stands under the spec step: step 5 of "Where every rule goes". */
function sentTwiceProblems(text: string): string[] {
  const count = text.split('**Sent twice.**').length - 1;
  const step = flat(numberedStep(text, 5));
  return [
    ...(count === 1 ? [] : [`"Sent twice." stands ${String(count)} times`]),
    ...(/error code/i.test(step) ? [] : ['step 5 is not the spec step']),
    ...(step.includes(SENT_TWICE) ? [] : ['step 5 lacks the new text "Sent twice."']),
  ];
}

/** The parts of an integration, read from the list that the test of the fixed shape uses. */
function partsOf(source: string): string[] {
  const list = /^const PARTS = \[([^\]]*)\]/m.exec(source)?.[1] ?? '';
  return [...list.matchAll(/'([^']+)'/g)].map((match) => match[1] ?? '');
}

/**
 * AC-12: the parts missing from the list in the building step (step 6): the sentence that names the most of them, so a
 * part that only comes back in a later sentence counts as missing. A span may carry a path before the part, and a folder
 * may end in `/`.
 */
function unnamedParts(text: string, parts: readonly string[]): string[] {
  const missing = numberedStep(text, 6)
    .split(/\.\s/)
    .map((sentence) => {
      const spans = [...sentence.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '');
      const names = spans.map((span) => span.replace(/\/$/, '').split('/').at(-1) ?? '');
      return parts.filter((part) => !names.includes(part));
    });
  return missing.reduce((best, next) => (next.length < best.length ? next : best), [...parts]);
}

describe('build-skills', () => {
  test('build-skills/AC-11: no tracked file outside history holds the old name nieuwe-koppeling', () => {
    const hit = (line: string) => oldNameHits(line, OLD_NAMES);
    expect(hit('Load `nieuwe-koppeling`.')).toStrictEqual(['1: nieuwe-koppeling']);
    expect(hit('a\n.claude/skills/nieuwe-koppeling/SKILL.md')).toStrictEqual(['2: nieuwe-koppeling']);
    expect(hit('new-integration, een nieuwe koppeling, nieuwe-koppelingen, oud-nieuwe-koppeling')).toStrictEqual([]);

    const files = scanInput(SELF);

    expect(files).toContain('.claude/agents/developer.md');
    expect(scanOldNames(files, OLD_NAMES)).toStrictEqual([]);
  });

  test('build-skills/AC-11: new-integration is a shared skill that starter and developers list', () => {
    const half: SharedFacts = {
      trees: [],
      starterFolder: () => true,
      starterClaude: '## Skills (`.claude/skills/`)\n\n`other`',
      developers: { a: '4. Load the skill for the step: `other`.' },
    };
    expect(sharedSkillProblems(['new-integration'], half)).toStrictEqual([
      'new-integration: no trees entry',
      'new-integration: a folder under starter/.claude/skills/',
      'new-integration: not under "Skills" in starter/CLAUDE.kit.md',
      'new-integration: not in the skill list of a',
    ]);

    const facts = sharedFacts();

    expect(facts.trees).toContain('.claude/skills/intake');
    expect(sharedSkillProblems(['new-integration'], facts)).toStrictEqual([]);
  });

  test('build-skills/AC-11: new-integration has trial tasks in the form of the recipe', () => {
    const task = (n: number, loads: string) =>
      `## ${String(n)}. t\n- Prompt: \`p\`\n- Start state: template\n- Criterion: passed if x\n- Loads: ${loads}\n- Source: invented\n`;
    expect(taskFileProblems(`# T\n\n${task(1, 'yes')}\n${task(2, 'no')}`)).toStrictEqual([]);
    expect(taskFileProblems(`# T\n\n${task(1, 'yes')}`)).toStrictEqual(['1 tasks', 'no task with "Loads: no"']);

    expect(taskFileProblems(read('plugins/evals/new-integration/tasks.md'))).toStrictEqual([]);
  });

  test('build-skills/AC-12: new-integration holds "Sent twice." with idempotencyKey under the spec step', () => {
    const spec = '5. Per call the error code.';
    const wrapped = SENT_TWICE.replaceAll('. ', '.\n');
    expect(sentTwiceProblems(`## Spec\n\n${spec}\n\n${wrapped}\n\n6. Build.`)).toStrictEqual([]);
    expect(sentTwiceProblems(`${spec}\n\n6. Build.\n\n${SENT_TWICE}`)).toStrictEqual([
      'step 5 lacks the new text "Sent twice."',
    ]);
    expect(sentTwiceProblems(`${spec}\n\n**Sent twice.** Use \`idempotencyKey\`.`)).toStrictEqual([
      'step 5 lacks the new text "Sent twice."',
    ]);

    expect(sentTwiceProblems(read(SKILL))).toStrictEqual([]);
  });

  test('build-skills/AC-12: new-integration names the five parts of an integration in the building step', () => {
    const made = "const PARTS = ['a.ts', 'dir'] as const;";
    expect(partsOf(made)).toStrictEqual(['a.ts', 'dir']);
    expect(unnamedParts('6. Write `a.ts` and `x/<name>/dir/`.', partsOf(made))).toStrictEqual([]);
    expect(unnamedParts('5. `a.ts` `dir`\n\n6. A dir with `b-a.ts`.', partsOf(made))).toStrictEqual(['a.ts', 'dir']);

    expect(unnamedParts('6. Write `a.ts`. Only `dir` holds samples.', partsOf(made))).toStrictEqual(['dir']);

    const parts = partsOf(read(SHAPE_TEST));

    expect(parts).toHaveLength(5);
    expect(unnamedParts(read(SKILL), parts)).toStrictEqual([]);
  });
});
