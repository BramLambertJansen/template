import { describe, expect, test } from 'vitest';
import { expandAliases } from './workflow-text.ts';

// Spec workflow-shared-steps: expandAliases writes out the aliases of a workflow and refuses every form it does not know.
const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const HEAD = ['jobs:', '  a:', '    steps:'];

const STEP = ['      - id: store', '        with:', '          path: p'];
const STEP_ANCHORED = ['      - &store', '        id: store', '        with:', '          path: p'];
const SCRIPT = ['          echo one', '          if true; then', '            echo two', '          fi'];
const NEXT = ['      - run: echo after'];

const EXPANSIONS = [
  {
    form: 'a step anchored with - &name and used with - *name, twice',
    input: [...HEAD, ...STEP_ANCHORED, ...NEXT, '  b:', '    steps:', '      - *store', '      - *store', ...NEXT],
    expected: [...HEAD, ...STEP, ...NEXT, '  b:', '    steps:', ...STEP, ...STEP, ...NEXT],
  },
  {
    form: 'a script anchored and used under run: below another key',
    input: [...HEAD, '      - if: a', '        run: &x |', ...SCRIPT, ...NEXT, '      - if: b', '        run: *x'],
    expected: [
      ...HEAD,
      '      - if: a',
      '        run: |',
      ...SCRIPT,
      ...NEXT,
      '      - if: b',
      '        run: |',
      ...SCRIPT,
    ],
  },
  {
    form: 'a script anchored and used as - run:',
    input: [...HEAD, '      - run: &x |', ...SCRIPT, ...NEXT, '      - run: *x', ...NEXT],
    expected: [...HEAD, '      - run: |', ...SCRIPT, ...NEXT, '      - run: |', ...SCRIPT, ...NEXT],
  },
  {
    form: 'a script anchored as - run: and used as run: under if:',
    input: [
      ...HEAD,
      '      - run: &x |',
      ...SCRIPT,
      '      - if: b',
      '        run: *x',
      '        env:',
      '          A: b',
    ],
    expected: [
      ...HEAD,
      '      - run: |',
      ...SCRIPT,
      '      - if: b',
      '        run: |',
      ...SCRIPT,
      '        env:',
      '          A: b',
    ],
  },
  {
    form: 'comments of an anchored step are not repeated',
    input: [
      ...HEAD,
      '      # why',
      '      - &store',
      '        id: store',
      '      # about the next',
      ...NEXT,
      '      - *store',
    ],
    expected: [...HEAD, '      # why', '      - id: store', '      # about the next', ...NEXT, '      - id: store'],
  },
];

const UNTOUCHED = [
  'on:',
  '  schedule:',
  "    - cron: '0 3 * * *'",
  '# a comment with &x, *x and <<: *x',
  'jobs:',
  '  a:',
  "    if: github.event_name == 'push' && github.ref == 'refs/heads/main'",
  '    runs-on: ubuntu # &x *x <<',
  '    steps:',
  '      - run: ls *x',
  '      - name: Tom &x and *x',
  '        run: |',
  '          echo a && echo b &',
  '          ls *x',
  '          echo &x',
  '          cat <<EOF',
  '          <<: *x',
  '          EOF',
];

describe('workflow-shared-steps/AC-3: expandAliases writes the aliases out', () => {
  test.each(EXPANSIONS)('workflow-shared-steps/AC-3 $form', ({ input, expected }) => {
    expect(expandAliases(lines(...input))).toBe(lines(...expected));
  });

  test('workflow-shared-steps/AC-3 a text without anchors comes back unchanged', () => {
    expect(expandAliases(lines(...UNTOUCHED))).toBe(lines(...UNTOUCHED));
  });
});

/** The message of the error that expandAliases throws on these lines. */
function refusal(input: readonly string[]): string {
  try {
    expandAliases(lines(...input));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'expandAliases did not throw';
}

/** "line 7" or ":7"; a bare number could be anything. */
const onLine = (line: number): RegExp => new RegExp(String.raw`(?:\bline |:)${String(line)}\b`, 'i');

// Line numbers count from 1; HEAD is lines 1 to 3.
const NAMED = [
  {
    why: 'a script alias of a step anchor',
    input: [...HEAD, '      - &shared-step', '        id: s', '      - run: *shared-step'],
    line: 6,
  },
  {
    why: 'a step alias of a script anchor',
    input: [...HEAD, '      - run: &shared-step |', '          echo one', '      - *shared-step'],
    line: 6,
  },
  {
    why: 'an alias whose anchor stands below it',
    input: [...HEAD, '      - *shared-step', '      - &shared-step', '        id: s'],
    line: 4,
  },
  {
    why: 'a name defined twice',
    input: [...HEAD, '      - &shared-step', '        id: s', '      - &shared-step', '        id: t'],
    line: 6,
  },
  {
    why: 'a step alias in another column than its anchor',
    input: [...HEAD, '      - &shared-step', '        id: s', '        - *shared-step'],
    line: 6,
  },
  {
    why: 'a script alias in another column than its anchor',
    input: [
      ...HEAD,
      '      - run: &shared-step |',
      '          echo one',
      '      - if: a',
      '          run: *shared-step',
    ],
    line: 7,
  },
  {
    why: 'a - run: script alias in another column than its anchor',
    input: [
      ...HEAD,
      '      - if: a',
      '        run: &shared-step |',
      '          echo one',
      '        - run: *shared-step',
    ],
    line: 7,
  },
];

describe('workflow-shared-steps/AC-4: expandAliases refuses a wrong alias or name', () => {
  test.each(NAMED)('workflow-shared-steps/AC-4 $why: names it and its line', ({ input, line }) => {
    const message = refusal(input);

    expect(message).toContain('shared-step');
    expect(message).toMatch(onLine(line));
  });
});

const ANCHOR = [...HEAD, '      - &x', '        id: s'];

const FORMS = [
  { form: '- &x uses: a/b@v1', input: [...HEAD, '      - &x uses: a/b@v1'], line: 4 },
  { form: 'name: &x value', input: [...HEAD, '      - name: &x value'], line: 4 },
  { form: 'run: &x >', input: [...HEAD, '      - run: &x >', '          echo one'], line: 4 },
  { form: 'with: *x', input: [...ANCHOR, '      - uses: a/b@v1', '        with: *x'], line: 7 },
  { form: '[*x]', input: [...ANCHOR, '      - needs: [*x]'], line: 6 },
  { form: '{ a: *x }', input: [...ANCHOR, '      - env: { a: *x }'], line: 6 },
  { form: '"with": *x', input: [...ANCHOR, '      - uses: a/b@v1', '        "with": *x'], line: 7 },
  { form: "'<<': { a: b }", input: [...ANCHOR, '      - name: n', "        '<<': { a: b }"], line: 7 },
  { form: '<<: { a: b }', input: [...ANCHOR, '      - name: n', '        <<: { a: b }'], line: 7 },
  { form: '<<: *x', input: [...ANCHOR, '      - name: n', '        <<: *x'], line: 7 },
  {
    form: 'an anchor inside an anchored step',
    input: [...HEAD, '      - &x', '        id: s', '        run: &y |', '          echo one'],
    line: 6,
  },
];

describe('workflow-shared-steps/AC-5: expandAliases refuses the other usual forms', () => {
  test.each(FORMS)('workflow-shared-steps/AC-5 $form: names the line', ({ input, line }) => {
    expect(refusal(input)).toMatch(onLine(line));
  });
});
