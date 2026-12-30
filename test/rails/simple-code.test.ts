import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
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

const CHECKS_STAY = /\bsecurity, rights and money (?:always )?stay\b/i;
const NEVER_HIDDEN = /an error that can happen is never hidden|never hide an error that can happen/i;
const FAILS_CLOSED = /\bso do the branches\b[^.;]*\bfails closed\b/i;
const RULE_OWN_FILES = /\bremove the temporary files\b[^.;]*\byou surely made yourself\b[^.;]*, nothing else\b/i;
const AGENTS_OWN_FILES = /\bremove only your own\b[^.;]*\btemporary files\b/i;
const STARTER_OWN_FILES = /\bremove only temporary files you surely made\b/i;

describe('simple-code: the safety checks see a statement turned around', () => {
  test('simple-code/AC-1 to AC-3: each safety pattern is red on the reversed sample', () => {
    expectTurnedRed([
      [CHECKS_STAY, 'for security, rights and money always stay', 'for security, rights and money never stay'],
      [CHECKS_STAY, 'Checks for security, rights and money stay.', 'Checks for security, rights and money may go.'],
      [NEVER_HIDDEN, 'an error that can happen is never hidden', 'an error that can happen may be hidden'],
      [NEVER_HIDDEN, 'never hide an error that can happen', 'always hide an error that can happen'],
      [FAILS_CLOSED, 'and so do the branches of a check that fails closed', 'but not the branches that fails closed'],
      [
        RULE_OWN_FILES,
        'remove the temporary files that you surely made yourself, nothing else',
        'remove the temporary files that you did not make yourself, and all else',
      ],
      [AGENTS_OWN_FILES, 'remove only your own temporary files', 'remove also temporary files of others'],
      [
        STARTER_OWN_FILES,
        'Remove only temporary files you surely made',
        'Remove also temporary files you did not make',
      ],
    ]);
  });
});

describe('simple-code: the rulebook and the agent files', () => {
  test('simple-code/AC-1: the rulebook defines R-CODE-14 once, in §4, with every statement', () => {
    if (!inTemplate(ROOT)) return;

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
        /\btemporary files\b/i,
        /\bunless\b[^.;]*\breadable\b/i,
        /\bwithin R-CODE-02\b/,
        /\breuse is planned\b/i,
        CHECKS_STAY,
        FAILS_CLOSED,
        NEVER_HIDDEN,
        RULE_OWN_FILES,
        /\bno reason to clean up existing code\b/i,
        /behaviou?r nobody asked for is a spec deviation/i,
      ]),
    ).toStrictEqual([]);
  });

  test('simple-code/AC-2: one line under "Types and code" of AGENTS.md cites R-CODE-14', () => {
    if (!inTemplate(ROOT)) return;

    const lines = section('AGENTS.md', '**Types and code**', '**').filter((line) => line.includes('R-CODE-14'));

    expect(lines).toHaveLength(1);
    expect(
      unmatched(lines[0] ?? '', [
        /\bonly what the task asks or needs\b/i,
        /\bno fallback for what cannot happen\b/i,
        /\bno obvious comment\b/i,
        /\bno helper for one use\b/i,
        AGENTS_OWN_FILES,
        CHECKS_STAY,
      ]),
    ).toStrictEqual([]);
  });

  test('simple-code/AC-3: one line of starter/AGENTS.md holds the rule, without an R-id', () => {
    if (!inTemplate(ROOT)) return;

    const lines = section('starter/AGENTS.md', '## Working agreements', '## ').filter((line) =>
      line.startsWith('- No needless code'),
    );
    const [line = ''] = lines;

    expect(lines).toHaveLength(1);
    expect(
      unmatched(line, [
        /\bonly what the task or spec asks or needs\b/i,
        /\bno fallback or error handling for what cannot happen\b/i,
        /\bno obvious comment\b/i,
        /\bno helper or abstraction for one use\b/i,
        /\bunless\b[^.;]*\breadable\b/i,
        /\breuse is planned\b/i,
        CHECKS_STAY,
        /\balso when they look double\b/i,
        NEVER_HIDDEN,
        STARTER_OWN_FILES,
      ]),
    ).toStrictEqual([]);
    expectAbsent(line, /\bR-[A-Z]+-\d+/, { recognizes: ['(R-CODE-14)'] });
  });

  test('simple-code/AC-3: starter/AGENTS.md no longer says "build nothing the task"', () => {
    if (!inTemplate(ROOT)) return;

    expectAbsent(read('starter/AGENTS.md'), /build nothing the task/i, {
      recognizes: ['and build nothing the task or spec does not ask for'],
    });
  });

  test.each([
    { file: '.claude/agents/reviewer.md', step: '3. ', also: [/\bspec deviation\b/i] },
    {
      file: 'starter/.claude/agents/reviewer.md',
      step: '2. ',
      also: [/\bdeviation from the brief or spec\b/i, /behaviou?r nobody asked for is a deviation/i],
    },
  ])('simple-code/AC-4: the review step of $file names needless code as minor', ({ file, step, also }) => {
    if (!inTemplate(ROOT)) return;

    const line = read(file)
      .split('\n')
      .find((text) => text.startsWith(step) && /\bcorrectness\b/i.test(text));

    expect(unmatched(line ?? '', [/\bneedless code \(minor[;)]/i, ...also])).toStrictEqual([]);
  });
});

describe('simple-code: what lint holds', () => {
  test.each(['src/api/server.ts', 'src/web/main.tsx'])(
    'simple-code/AC-5: the three lint rules of R-CODE-14 are errors for %s',
    async (file) => {
      const config: unknown = await new ESLint({ cwd: ROOT }).calculateConfigForFile(file);

      for (const name of ['@typescript-eslint/no-unnecessary-condition', 'no-useless-catch', 'no-empty']) {
        expect(config, name).toHaveProperty(['rules', name, 0], 2);
      }
    },
  );
});
