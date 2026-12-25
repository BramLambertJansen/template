import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { answerCheck, signalsSection } from '../../rails/hooks/lib/signal-answers.mjs';
import { briefGate, briefItems } from '../../scripts/kit/brief-gate.mjs';
import { declaresGrowth } from '../../scripts/kit/budget.mjs';
import { declaredDrops } from '../../scripts/kit/floor-gate.mjs';
import { leesLeerpuntSectie } from '../../scripts/kit/leerpunt.mjs';
import { trialsLine } from '../../scripts/kit/own-skills.mjs';
import { routeLine } from '../../scripts/kit/route.mjs';
import { expectAbsent } from '../support/absence';

// Spec pr-text (docs/template/specs/pr-text.md): the real template, filled in, through the real parsers.
const TEMPLATE = '.github/pull_request_template.md';
const HEADINGS = [
  '## In plain words',
  '## What and why',
  '## Tested',
  '## Spec',
  '## Behaviour',
  '## Evidence',
  '## Signals',
  '## Major checklist',
  '## Lesson',
  '## Retro',
  '## Checklist',
];
const DELIVERY = '.claude/skills/deliver/pull-request.md';
/** The two bullets of spec pr-text for step 4 of the delivery instruction, as the spec gives them. */
const BULLETS = `
   - \`## Tested\`, one to three sentences, names the main thing not checked and every circumvention, dropped protection and changed
     existing test. Up to here: under about 250 words, a plan card not counted.
   - Anything the PR template or a skill does not place higher goes in the fold, before its closing \`</details>\`: also the preflight output, the
     key-figures table, the retro and the two items below.
`;
const IN_ORDER = [
  'Protection:',
  '## In plain words',
  'Route: <',
  '## Tested',
  '</details>',
  '"let op"',
  '## Kleine bevindingen',
];
const SUMMARY = '<summary>Proof and process</summary>';
const FOLD = ['<details>', SUMMARY, '</details>'];

const CRITERION = 'one criterion — `test/a.test.ts`';
const TEST_FILE = "import { test } from 'vitest';\ntest('one criterion', () => {});\n";
const SPEC = 'docs/template/specs/pr-text.md';
const BRIEF = ['Goal: a goal.', 'Done when:', `- ${CRITERION}`, 'Out of scope: nothing.'];
const DROP = 'Floor-drop: secrets test/a.test.ts -- a reason';
const TRIALS = 'Trials: tdd 1: all passed';
const ANSWER = 'guard files touched: Circumvention: none';
const LESSONS = ['- #12: step Check; evidence test/a.test.ts', '- #34: step Type; evidence test/b.test-d.ts'];
const ISSUES = [{ nummer: 12 }, { nummer: 34 }];
const PACKAGE = [
  '## Signals',
  '',
  '- guard files touched: 1',
  '- new dependencies: 1',
  '- refused then retried: 2',
  '',
].join('\n');

const template = (): string => readFileSync(TEMPLATE, 'utf8');
const flat = (text: string): string => text.split(/\s+/).join(' ').trim();
const count = (text: string, part: string): number => text.split(part).length - 1;
const commentsOf = (text: string): string[] => (text.match(/<!--[\s\S]*?-->/g) ?? []).map(flat);

/** The index of the heading line that ends the section of `heading`, or the number of lines. */
function sectionEnd(lines: readonly string[], heading: string): number {
  const start = lines.indexOf(heading);
  expect(start, `the template has ${heading}`).toBeGreaterThan(-1);
  const next = lines.findIndex((line, at) => at > start && line.startsWith('## '));
  return next === -1 ? lines.length : next;
}

/** The lines of one section of the template, without its heading. */
function section(heading: string): string {
  const lines = template().split('\n');
  const end = sectionEnd(lines, heading);
  return lines.slice(lines.indexOf(heading) + 1, end).join('\n');
}

/** `body` with `added` at the end of the section of `heading`. */
function under(body: string, heading: string, added: readonly string[]): string {
  const lines = body.split('\n');
  lines.splice(sectionEnd(lines, heading), 0, ...added, '');
  return lines.join('\n');
}

/** `body` without the sections after `heading`, so that `</details>` follows it. */
function endingAfter(body: string, heading: string): string {
  const lines = body.split('\n');
  return [...lines.slice(0, sectionEnd(lines, heading)), '</details>', ''].join('\n');
}

/** The real template, filled in; `spec` is what stands under Spec. First proves that it holds the fold. */
function filled(spec: readonly string[] = BRIEF): string {
  let body = template();
  expect(body.split('\n'), 'the template holds the fold').toStrictEqual(expect.arrayContaining(FOLD));
  body = body.replace('Route: <lite|full|ultra>: <reason>', 'Route: full: a reason');
  body = under(body, '## What and why', ['Factory-growth: a reason']);
  body = under(body, '## Spec', spec);
  body = under(body, '## Evidence', [DROP, TRIALS]);
  body = under(body, '## Signals', [ANSWER]);
  return under(body, '## Lesson', LESSONS);
}

const crlf = (): string => filled().replaceAll('\n', '\r\n');
/** The last heading of `body` and its last line that is not empty. */
function tail(body: string): (string | undefined)[] {
  const lines = body.trimEnd().split('\n');
  return [lines.findLast((line) => line.startsWith('## ')), lines.at(-1)];
}
const gate = (body: string): ReturnType<typeof briefGate> =>
  briefGate({ body, read: (file) => (file === 'test/a.test.ts' ? TEST_FILE : null) });

/** What `signalsSection` gives answers the one label of `ANSWER` and no other. */
function expectAnswerRead(body: string): void {
  const answering = signalsSection(body) ?? '';
  expect(answering).toContain(ANSWER);
  expect(answerCheck(PACKAGE, answering)).toStrictEqual({
    nonZero: ['guard files touched', 'new dependencies', 'refused then retried'],
    unanswered: ['new dependencies', 'refused then retried'],
    circumventions: [],
  });
}

describe('pr-text: the template', () => {
  test('pr-text/AC-1: the level-2 headings are exactly these, in order', () => {
    expect(
      template()
        .split('\n')
        .filter((line) => line.startsWith('## ')),
    ).toStrictEqual(HEADINGS);
  });

  test('pr-text/AC-2: one fold, from between Tested and Spec to the last line', () => {
    const text = template();
    const lines = text.split('\n');
    const open = lines.indexOf('<details>');

    expect([count(text, '<details>'), count(text, '</details>')]).toStrictEqual([1, 1]);
    expect(open).toBeGreaterThan(lines.indexOf('## Tested'));
    expect(lines.slice(open, open + 4)).toStrictEqual(['<details>', SUMMARY, '', '## Spec']);
    expect(text.trimEnd().split('\n').slice(-2)).toStrictEqual(['', '</details>']);
  });

  test('pr-text/AC-3: the comments give the guideline and what Tested holds; Tested is otherwise empty', () => {
    const plain = commentsOf(section('## In plain words'));
    const tested = section('## Tested');

    expect(plain).toContainEqual(expect.stringMatching(/under about 250 words[\s\S]*how the PR came about/));
    expect(commentsOf(tested).join(' ')).toContain('nobody has checked yet');
    expect(commentsOf(tested).join(' ')).toContain('every circumvention, dropped protection and changed existing test');
    expect(commentsOf(tested).join(' ')).toContain('Evidence');
    expect(count(flat(template()), '250 words')).toBe(1);
    const visible = tested.split('-->').flatMap((part) => (part.split('<!--')[0] ?? '').split('\n'));
    expect(visible.filter((line) => line !== '')).toStrictEqual(['<details>', SUMMARY]);
  });
});

describe('pr-text: the readers on a filled body', () => {
  test('pr-text/AC-4: routeLine reads the Route line', () => {
    expect(routeLine(filled())).toStrictEqual({ route: 'full', reason: 'a reason' });
  });

  test('pr-text/AC-4: declaresGrowth reads the Factory-growth line', () => {
    expect(declaresGrowth(filled())).toBe(true);
  });

  test('pr-text/AC-5: briefItems gives exactly the criterion', () => {
    expect(briefItems(filled())).toStrictEqual([CRITERION]);
  });

  test('pr-text/AC-5: briefGate accepts the criterion with its test', () => {
    expect(gate(filled())).toStrictEqual({ errors: [], criteria: 1 });
  });

  test('pr-text/AC-6: briefGate accepts a spec path instead of the brief', () => {
    const body = filled([`\`${SPEC}\``]);
    const read = (file: string): string | null => (file === SPEC ? readFileSync(file, 'utf8') : null);

    expect(briefGate({ body, read })).toStrictEqual({ errors: [], criteria: null, spec: SPEC });
  });

  test('pr-text/AC-7: signalsSection holds the answer and nothing of the fold or the next section', () => {
    const answers = signalsSection(filled()) ?? '';

    expect(answers).toContain(ANSWER);
    expectAbsent(answers, /<\/details>|## Major checklist|Changelog read/, {
      recognizes: ['</details>', '## Major checklist', '1. Changelog read; per breaking change'],
      allows: [ANSWER],
    });
  });

  test('pr-text/AC-8: leesLeerpuntSectie gives exactly the two issue numbers', () => {
    expect(leesLeerpuntSectie(filled())).toStrictEqual(ISSUES);
  });

  test('pr-text/AC-9: declaredDrops gives exactly the drop', () => {
    expect(declaredDrops(filled())).toStrictEqual([{ outcome: 'secrets', file: 'test/a.test.ts' }]);
  });

  test('pr-text/AC-9: trialsLine gives the line', () => {
    expect(trialsLine(filled(), ['tdd'])).toBe(TRIALS);
  });

  test('pr-text/AC-10: with Signals as the last section the answer is read and no other label counts', () => {
    const body = endingAfter(filled(), '## Signals');

    expect(tail(body)).toStrictEqual(['## Signals', '</details>']);
    expectAnswerRead(body);
  });

  test('pr-text/AC-11: with Lesson as the last section leesLeerpuntSectie gives the same', () => {
    const body = endingAfter(filled(), '## Lesson');

    expect(tail(body)).toStrictEqual(['## Lesson', '</details>']);
    expect(leesLeerpuntSectie(body)).toStrictEqual(ISSUES);
  });

  test('pr-text/AC-13: a brief cut off right before </details> is refused by briefGate', () => {
    const body = endingAfter(filled(BRIEF.slice(0, 3)), '## Spec');

    expect(tail(body)).toStrictEqual(['## Spec', '</details>']);
    expect(gate(body).errors).toStrictEqual(['"</details>": write it as - <criterion> — <test file in backticks>']);
  });
});

describe('pr-text: the readers on a filled body with CRLF line ends', () => {
  test('pr-text/AC-12: routeLine reads the Route line', () => {
    expect(routeLine(crlf())).toStrictEqual({ route: 'full', reason: 'a reason' });
  });

  test('pr-text/AC-12: declaresGrowth reads the Factory-growth line', () => {
    expect(declaresGrowth(crlf())).toBe(true);
  });

  test('pr-text/AC-12: briefItems gives exactly the criterion', () => {
    expect(briefItems(crlf())).toStrictEqual([CRITERION]);
  });

  test('pr-text/AC-12: briefGate accepts the criterion with its test', () => {
    expect(gate(crlf())).toStrictEqual({ errors: [], criteria: 1 });
  });

  test('pr-text/AC-12: leesLeerpuntSectie gives exactly the two issue numbers', () => {
    expect(leesLeerpuntSectie(crlf())).toStrictEqual(ISSUES);
  });

  test('pr-text/AC-12: declaredDrops gives exactly the drop', () => {
    expect(declaredDrops(crlf())).toStrictEqual([{ outcome: 'secrets', file: 'test/a.test.ts' }]);
  });

  test('pr-text/AC-12: trialsLine gives the line', () => {
    expect(trialsLine(crlf(), ['tdd'])).toBe(TRIALS);
  });

  test('pr-text/AC-12: signalsSection still gives the answer', () => {
    expectAnswerRead(crlf());
  });
});

/** Step 4 of the delivery instruction, up to step 5, whitespace collapsed. */
function descriptionStep(): string {
  const text = flat(readFileSync(DELIVERY, 'utf8'));
  const start = text.indexOf('4. **The description.**');
  const end = text.indexOf('5. **Open it.**');
  expect(start, `${DELIVERY} has step 4`).toBeGreaterThan(-1);
  expect(end, `${DELIVERY} has step 5 after step 4`).toBeGreaterThan(start);
  return text.slice(start, end);
}

describe('pr-text: the delivery instruction', () => {
  test('pr-text/AC-14: step 4 holds the two bullets on Tested and the fold', () => {
    expect(descriptionStep()).toContain(flat(BULLETS));
  });

  test('pr-text/AC-15: step 4 names the parts of the PR text once each, in the order of the layout', () => {
    const step = descriptionStep();

    expect(IN_ORDER.map((part) => [part, count(step, part)])).toStrictEqual(IN_ORDER.map((part) => [part, 1]));
    expect(IN_ORDER.toSorted((a, b) => step.indexOf(a) - step.indexOf(b))).toStrictEqual(IN_ORDER);
  });
});
