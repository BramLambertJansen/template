import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ruleIdsOf } from '../../rails/hooks/lib/refusal-rules.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// Spec guard-package-launchers: every start is judged over all its words, so the role gate bounds how many it judges.
// Every command here is data for `decide`; nothing is executed.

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
  return { deny: found.deny.length, ids: [...ruleIdsOf(found)] };
};

const judged = (launchers: number) => judge(`${'pnpm exec '.repeat(launchers)}git status`);

describe('guard-package-launchers: the number of launched commands is bounded', () => {
  test('guard-package-launchers/AC-9: 32 launched commands are all judged', () => {
    expect(judged(32)).toStrictEqual({ deny: 0, ids: [] });
  });

  // 2,000 launchers also have to be answered within the time of one test.
  test.each([33, 2000])('guard-package-launchers/AC-9: %i launched commands are refused', (launchers) => {
    expect(judged(launchers)).toStrictEqual({ deny: 1, ids: ['hidden-command'] });
  });

  // Within the time of one test: the commands of find are not read once again for every `-exec` in them.
  test.each(['', ' \\;'])('guard-package-launchers: 2000 times -exec with a launcher%s is answered in time', (end) => {
    // `--x` is outside the table, so the reader goes on from there to the end of the words it got.
    const command = `find src ${'-exec pnpm --x a '.repeat(2000)}${end}`;
    expect(judge(command)).toStrictEqual({ deny: 0, ids: [] });
  });

  test('guard-package-launchers: every -exec of find still has its command word checked', () => {
    expect(judge('find src -exec ls -exec git status \\;').ids).toStrictEqual(['indirect-command']);
    expect(judge('find src -exec ls \\; -exec npx git status \\;').ids).toStrictEqual(['indirect-command']);
    expect(judge('find src -exec ls {} + -exec npx git status {} +').ids).toStrictEqual(['indirect-command']);
  });
});
