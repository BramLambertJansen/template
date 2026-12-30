import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

// Spec simple-code: R-CODE-14 "no needless code", in the rulebook, the agent files and the reviewers.
const ROOT = path.join(import.meta.dirname, '../..');

const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

/** The lines from the first one that starts with `heading` to the next line that starts with `next`. */
function section(file: string, heading: string, next: string): string[] {
  const [, ...rest] = `\n${read(file)}`.split(`\n${heading}`);
  return (rest[0] ?? '').split(`\n${next}`)[0]?.split('\n') ?? [];
}

/** The patterns that `text` does not match, as text, so that a failure names them. */
const unmatched = (text: string, patterns: RegExp[]) => patterns.filter((p) => !p.test(text)).map(String);

/** Each pattern of a safety statement takes the statement and refuses it turned around. */
function expectTurnedRed(samples: [RegExp, string, string][]): void {
  for (const [pattern, stated, turned] of samples) {
    expect(unmatched(stated, [pattern]), stated).toStrictEqual([]);
    expect(unmatched(turned, [pattern]), turned).toStrictEqual([String(pattern)]);
  }
}

const RULE_CHECKS_STAY =
  /\. Checks for security, rights and money always stay, also when they look double \(R-PRIN-09\), and\b/;
const STARTER_CHECKS_STAY = /\. Checks for security, rights, money and missing input stay, also when they look double;/;
const AGENTS_CHECKS_STAY = /(?:^|\. )Checks for security, rights, money and missing input stay;/;
const NEVER_HIDDEN = /; (?:an error that can happen is never hidden|never hide an error that can happen)\./;
const FAILS_CLOSED =
  /, and so do the branches for missing input of a check that fails closed \(`docs\/dod\.md`\) and an `assert\(\)` on an invariant\b/;
const RULE_OWN_FILES =
  /, remove the temporary files and scripts that you surely made yourself and that no later step or session needs \(a handover, a PR body and a review package stay\), nothing else;/;
const RULE_UNSURE_FILES =
  /; an uncommitted file whose maker is not sure follows the skill `deliver`: name it and ask\./;
const AGENTS_OWN_FILES = /; remove only unneeded temporary files you surely made\./;
const STARTER_OWN_FILES = /\. Before handing over, remove only temporary files you surely made and nobody needs\.$/;
const RULE_VALIDATE = /; validate where data comes in from a user, an external service, the environment or a file\b/;
const STARTER_VALIDATE = /\(validate user input, outside services, environment and files\)/;

describe('simple-code: the safety checks see a statement turned around', () => {
  test('simple-code/AC-1 to AC-3: each safety pattern is red on the reversed sample', () => {
    expectTurnedRed([
      [
        STARTER_CHECKS_STAY,
        '. Checks for security, rights, money and missing input stay, also when they look double;',
        '. Checks for security, rights, money and missing input stay, also when they look double, except in a handler;',
      ],
      [
        RULE_CHECKS_STAY,
        '. Checks for security, rights and money always stay, also when they look double (R-PRIN-09), and',
        '. No checks for security, rights and money always stay, also when they look double (R-PRIN-09), and',
      ],
      [
        AGENTS_CHECKS_STAY,
        '. Checks for security, rights, money and missing input stay;',
        '. Checks for security, rights, money and missing input go;',
      ],
      [NEVER_HIDDEN, '; an error that can happen is never hidden.', '; an error that can happen may be hidden.'],
      [NEVER_HIDDEN, '; never hide an error that can happen.', '; hide an error that can happen.'],
      [
        FAILS_CLOSED,
        ', and so do the branches for missing input of a check that fails closed (`docs/dod.md`) and an `assert()` on an invariant',
        ', and so do the branches go, for missing input of a check that fails closed (`docs/dod.md`) and an `assert()` on an invariant',
      ],
      [
        RULE_OWN_FILES,
        ', remove the temporary files and scripts that you surely made yourself and that no later step or session needs (a handover, a PR body and a review package stay), nothing else;',
        ', remove the temporary files and scripts that you surely made yourself or found and that no later step or session needs (a handover, a PR body and a review package stay), nothing else;',
      ],
      [
        RULE_OWN_FILES,
        ', remove the temporary files and scripts that you surely made yourself and that no later step or session needs (a handover, a PR body and a review package stay), nothing else;',
        ', remove the temporary files and scripts that you surely made yourself and that no later step or session needs (a handover, a PR body and a review package do not stay), nothing else;',
      ],
      [
        RULE_UNSURE_FILES,
        '; an uncommitted file whose maker is not sure follows the skill `deliver`: name it and ask.',
        '; an uncommitted file whose maker is not sure follows the skill `deliver`: delete it.',
      ],
      [
        AGENTS_OWN_FILES,
        '; remove only unneeded temporary files you surely made.',
        '; remove only unneeded temporary files you surely made or found.',
      ],
      [
        STARTER_OWN_FILES,
        '. Before handing over, remove only temporary files you surely made and nobody needs.',
        '. Before handing over, remove only temporary files you surely made or found and nobody needs.',
      ],
      [
        RULE_VALIDATE,
        '; validate where data comes in from a user, an external service, the environment or a file',
        '; do not validate where data comes in from a user, an external service, the environment or a file',
      ],
      [
        STARTER_VALIDATE,
        '(validate user input, outside services, environment and files)',
        '(do not validate user input, outside services, environment and files)',
      ],
    ]);
  });
});

describe('simple-code: the rulebook and the agent files', () => {
  test('simple-code/AC-1: the rulebook defines R-CODE-14 once, in §4, with every statement', () => {
    const defines = (line: string) => line.startsWith('- **R-CODE-14**');
    const inChapter = section('docs/framework.md', '## 4. ', '## ').filter(defines);
    const [rule = ''] = inChapter;

    expect(read('docs/framework.md').split('\n').filter(defines)).toHaveLength(1);
    expect(inChapter).toHaveLength(1);
    expect(
      unmatched(rule, [
        /\bonly what the task asks or clearly needs\b/i,
        /\bno fallback\b[^.;]*\bwhat cannot happen\b/i,
        /\bno helper or abstraction for one use\b/i,
        /\bcomment only where\b[^.;]*\bnot obvious\b/i,
        /\bunless\b[^.;]*\breadable\b/i,
        /\bwithin R-CODE-02\b/,
        /\breuse is planned\b/i,
        RULE_CHECKS_STAY,
        FAILS_CLOSED,
        NEVER_HIDDEN,
        RULE_OWN_FILES,
        RULE_UNSURE_FILES,
        RULE_VALIDATE,
        /\bno reason to clean up existing code\b/i,
        /: needless code is minor, behavior nobody asked for is a spec deviation, a hidden error is a defect\b/,
      ]),
    ).toStrictEqual([]);
  });

  test('simple-code/AC-2: one line under "Types and code" of AGENTS.md cites R-CODE-14', () => {
    const lines = section('AGENTS.md', '**Types and code**', '**').filter((line) => line.includes('R-CODE-14'));

    expect(lines).toHaveLength(1);
    expect(
      unmatched(lines[0] ?? '', [
        /\bonly what the task asks or needs\b/i,
        /\bno fallback for what cannot happen\b/i,
        /\bno obvious comment\b/i,
        /\bno helper for one use\b/i,
        /\(except readability, planned reuse\)/i,
        AGENTS_OWN_FILES,
        AGENTS_CHECKS_STAY,
        NEVER_HIDDEN,
      ]),
    ).toStrictEqual([]);
  });

  test('simple-code/AC-3: one line of starter/AGENTS.md holds the rule, without an R-id', () => {
    const lines = section('starter/AGENTS.md', '## Working agreements', '## ').filter((line) =>
      line.startsWith('- No needless code'),
    );
    const [line = ''] = lines;

    expect(lines).toHaveLength(1);
    expect(
      unmatched(line, [
        /\bonly what the task or spec asks or needs\b/i,
        /\bno fallback for what cannot happen\b/i,
        /\bno obvious comment\b/i,
        /\bno helper for one use\b/i,
        /\bexcept for readability or planned reuse\b/i,
        STARTER_VALIDATE,
        STARTER_CHECKS_STAY,
        NEVER_HIDDEN,
        STARTER_OWN_FILES,
      ]),
    ).toStrictEqual([]);
    expectAbsent(line, /\bR-[A-Z]+-\d+/, { recognizes: ['(R-CODE-14)'] });
  });

  test('simple-code/AC-3: starter/AGENTS.md no longer says "build nothing the task"', () => {
    expectAbsent(read('starter/AGENTS.md'), /build nothing the task/i, {
      recognizes: ['and build nothing the task or spec does not ask for'],
    });
  });

  test.each([
    { file: '.claude/agents/reviewer.md', step: '3. ', also: [/\bspec deviation\b/i] },
    {
      file: 'starter/.claude/agents/reviewer.md',
      step: '2. ',
      also: [
        /\bdeviation from the brief or spec\b/i,
        /behaviour nobody asked for is a deviation, a hidden error a defect\)/,
      ],
    },
  ])('simple-code/AC-4: the review step of $file names needless code as minor', ({ file, step, also }) => {
    const line = read(file)
      .split('\n')
      .find((text) => text.startsWith(step) && /\bcorrectness\b/i.test(text));

    expect(unmatched(line ?? '', [/\bneedless code \(minor[;)]/i, ...also])).toStrictEqual([]);
  });
});

const LINT_SAMPLE = `export function sample(text: string): string {
  try {
    return text ?? 'none';
  } catch (error) {
    throw error;
  }
}
try {
  sample('x');
} catch {}
`;

describe('simple-code: what lint holds', () => {
  test.each(['src/api/server.ts', 'src/web/main.tsx'])(
    'simple-code/AC-5: lint reports a sample of the three rules of R-CODE-14 in %s',
    async (filePath) => {
      const [result] = await new ESLint({ cwd: ROOT }).lintText(LINT_SAMPLE, { filePath: path.join(ROOT, filePath) });
      const errors = result?.messages.filter((message) => message.severity === 2).map((message) => message.ruleId);

      expect(errors).toEqual(
        expect.arrayContaining(['@typescript-eslint/no-unnecessary-condition', 'no-useless-catch', 'no-empty']),
      );
    },
    30_000,
  );
});
