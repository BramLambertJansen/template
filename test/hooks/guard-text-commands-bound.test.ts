import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ruleIdsOf } from '../../rails/hooks/lib/refusal-rules.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// Spec guard-text-commands/AC-9: every text is judged on its own, so the role gate bounds how many it judges. Every
// command here is data for `decide`; nothing is executed.

const env = {
  root: '/repo',
  cwd: '/repo',
  branch: 'feat/x',
  config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
  read: () => null,
  committed: () => false,
  isDir: () => false,
  files: () => [],
  netwerkvormen: [],
  mergeTrusted: true,
  kitTrusted: true,
};

const judge = (command: string) => {
  const found = decide({ tool_name: 'Bash', tool_input: { command } }, env);
  return { deny: found.deny.length, ids: [...new Set(ruleIdsOf(found))] };
};

const PUSH = 'git push origin main';

/** `count` different texts next to each other; the last one is `last`. */
const nextTo = (count: number, last = 'ls last'): string =>
  [...Array.from({ length: count - 1 }, (_, index) => `eval 'ls d${String(index)}'`), `eval '${last}'`].join('; ');

/** `count` texts in each other, each one word longer than the one in it. */
const within = (count: number, deepest = 'git status'): string => `${'eval '.repeat(count)}${deepest}`;

describe('guard-text-commands/AC-9: the number of texts is bounded', () => {
  test('guard-text-commands/AC-9: 32 texts next to each other are allowed', () => {
    expect(judge(nextTo(32))).toStrictEqual({ deny: 0, ids: [] });
  });

  test('guard-text-commands/AC-9: 32 texts in each other are allowed', () => {
    expect(judge(within(32))).toStrictEqual({ deny: 0, ids: [] });
  });

  test('guard-text-commands/AC-9: the last of 32 texts next to each other is judged', () => {
    expect(judge(nextTo(32, PUSH)).ids).toStrictEqual(['git-command']);
  });

  test('guard-text-commands/AC-9: the deepest of 32 texts in each other is judged', () => {
    expect(judge(within(32, PUSH)).ids).toStrictEqual(['git-command']);
  });

  // 2,000 texts also have to be answered within the time of one test.
  test.each([33, 2000])('guard-text-commands/AC-9: %i texts next to each other are refused', (count) => {
    expect(judge(nextTo(count))).toStrictEqual({ deny: 1, ids: ['hidden-command'] });
  });

  test.each([33, 2000])('guard-text-commands/AC-9: %i texts in each other are refused', (count) => {
    expect(judge(within(count))).toStrictEqual({ deny: 1, ids: ['hidden-command'] });
  });

  test('guard-text-commands/AC-9: 20 texts that hold a text each, next to each other, are 40 and refused', () => {
    const command = Array.from({ length: 20 }, (_, index) => `eval "eval 'ls ${String(index)}'"`).join('; ');
    expect(judge(command)).toStrictEqual({ deny: 1, ids: ['hidden-command'] });
  });

  // The hook has 10 seconds; reading stops at the text that is one too many.
  test.each([
    { name: '300 times pnpm -c exec', command: `${'pnpm -c exec '.repeat(300)}ls` },
    {
      name: '450 shells in groups with here-strings',
      command: Array.from({ length: 450 }, (_, index) => `{ bash; } <<<'ls ${String(index)}'`).join('; '),
    },
  ])('guard-text-commands/AC-9: $name is answered within 5 seconds', ({ command }) => {
    const start = performance.now();
    judge(command);
    expect(performance.now() - start).toBeLessThan(5000);
  });

  test('guard-text-commands/AC-9: the same text a hundred times is one text', () => {
    expect(judge("eval 'ls'; ".repeat(100))).toStrictEqual({ deny: 0, ids: [] });
  });

  test('guard-text-commands/AC-9: the same text in 33 directories is 33 texts', () => {
    const command = Array.from({ length: 33 }, (_, index) => `env -C d${String(index)} bash -c ls`).join('; ');
    expect(judge(command)).toStrictEqual({ deny: 1, ids: ['hidden-command'] });
  });

  test('guard-text-commands/AC-9: the same text with 33 different inputs is 33 texts', () => {
    const command = Array.from({ length: 33 }, (_, index) => `bash -c 'cat' <<<i${String(index)}`).join('; ');
    expect(judge(command)).toStrictEqual({ deny: 1, ids: ['hidden-command'] });
  });
});
