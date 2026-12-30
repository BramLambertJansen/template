import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ruleIdsOf } from '../../rails/hooks/lib/refusal-rules.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { launchedCommands } from '../../rails/hooks/lib/shell.mjs';

// Spec guard-package-launchers: further forms of the reader and of what the role gate does with a start. Every command
// here is data for `decide` or the reader; nothing is executed.

const FILES: Readonly<Record<string, string>> = { 'lefthook.yml': 'x', 'src/x.py': '' };

const env = {
  root: '/repo',
  cwd: '/repo',
  branch: 'feat/x',
  config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: (rel: string) => rel === 'src',
  files: (rel: string) => Object.keys(FILES).filter((file) => rel === '' || file.startsWith(`${rel}/`)),
  netwerkvormen: [],
  mergeTrusted: true,
  kitTrusted: true,
};

const ROLES = ['', 'developer', 'tester'] as const;

function judge(command: string, role = '', cwd = env.cwd) {
  const payload = { tool_name: 'Bash', tool_input: { command }, ...(role === '' ? {} : { agent_type: role }) };
  const found = decide(payload, { ...env, cwd });
  const verdict = found.deny.length > 0 ? 'deny' : found.ask.length > 0 ? 'ask' : 'allow';
  return { verdict, ids: [...new Set(ruleIdsOf(found))].sort() };
}

const PUSH = 'git push origin main';

/** The roles for which the command is not refused with this id. */
const passing = (command: string, id: string) =>
  ROLES.filter((role) => {
    const { verdict, ids } = judge(command, role);
    return verdict !== 'deny' || !ids.includes(id);
  });

describe('guard-package-launchers: a form of a launcher or an option hides nothing', () => {
  test.each([
    `npx pnpm@9 exec ${PUSH}`,
    `npx -y pnpm@latest exec ${PUSH}`,
    `pnpm dlx npm@10 exec ${PUSH}`,
    `/usr/bin/pnpm exec ${PUSH}`,
    `npx --yes false ${PUSH}`,
    `npx --yes true ${PUSH}`,
    `pnpm -s true exec ${PUSH}`,
    `mise exec -E -- ${PUSH}`,
  ])('guard-package-launchers: %s is refused as the bare command', (command) => {
    expect(passing(command, 'git-command')).toStrictEqual([]);
  });

  test.each(['pnpm --dir= exec tee lefthook.yml', 'pnpm -C "" exec tee lefthook.yml'])(
    'guard-package-launchers: an empty directory counts as none: %s',
    (command) => {
      expect(ROLES.map((role) => judge(command, role))).toStrictEqual(
        ROLES.map((role) => judge('tee lefthook.yml', role)),
      );
    },
  );

  test.each([
    'find . -name -exec -exec npx git status \\;',
    'find . -name -exec -print -exec npx git status \\;',
    'find . -name x -exec npx git status \\;',
    'xargs -I% pnpm exec % x',
    'xargs pnpm exec $X',
    'find . -exec pnpm exec {} \\;',
  ])('guard-package-launchers/AC-8: main session: %s is refused with indirect-command', (command) => {
    expect(judge(command).ids).toContain('indirect-command');
  });
});

describe('guard-package-launchers: a start is judged as the command itself', () => {
  // 31 times pnpm and the push: the push is the 32nd start, the last one that is judged.
  test('guard-package-launchers/AC-9: a forbidden command as the 32nd start is refused', () => {
    expect(judge(`${'pnpm exec '.repeat(32)}${PUSH}`)).toStrictEqual({ verdict: 'deny', ids: ['git-command'] });
  });

  const bare = 'python3 x.py ../lefthook.yml';

  test('guard-package-launchers/AC-5: a path of a start counts from the directory of its launcher', () => {
    expect(judge(bare, 'developer', '/repo/src').verdict).toBe('deny');
    expect(ROLES.map((role) => judge(`pnpm -C src exec ${bare}`, role))).toStrictEqual(
      ROLES.map((role) => judge(bare, role, '/repo/src')),
    );
  });

  test('guard-package-launchers: gh issue behind a launcher counts as gh issue', () => {
    const command = 'gh issue delete 5';
    expect(ROLES.map((role) => judge(command, role).verdict)).toStrictEqual(['ask', 'deny', 'deny']);
    expect(ROLES.map((role) => judge(`pnpm exec ${command}`, role).verdict)).toStrictEqual(['ask', 'deny', 'deny']);
    for (const role of ['developer', 'tester']) expect(judge(`pnpm exec ${command}`, role).ids).toContain('gh-issue');
  });

  // The patterns of a start are those of its own words: a quoted brace stays text, an unquoted glob stays a glob.
  test('guard-package-launchers: a quoted brace behind a launcher does not count', () => {
    expect(judge("pnpm exec echo '{a,b}'")).toStrictEqual({ verdict: 'allow', ids: [] });
  });

  test('guard-package-launchers: a glob as command word behind a launcher is refused', () => {
    expect(passing('pnpm exec gi[t] status', 'hidden-command')).toStrictEqual([]);
  });
});

/** A start as `[words, chdir]`; the words of the line are given split. */
const starts = (words: readonly string[]) =>
  launchedCommands(words).map(({ words: tail, chdir }) => [tail.join(' '), chdir]);

describe('guard-package-launchers/AC-3: further forms of the reader', () => {
  test.each([
    {
      line: 'npx pnpm@9 exec b',
      gives: [
        ['pnpm@9 exec b', null],
        ['b', null],
      ],
    },
    {
      line: 'pnpm dlx npm@10 exec b',
      gives: [
        ['npm@10 exec b', null],
        ['b', null],
      ],
    },
    { line: 'npx @scope/x b', gives: [['@scope/x b', null]] },
    { line: 'pnpm --dir= exec b', gives: [['b', null]] },
    { line: 'pnpm -C=d exec b', gives: [['b', 'd']] },
    { line: 'pnpm -C {a,b} exec c', gives: [['c', null]] },
    { line: 'pnpm run $X', gives: [] },
    { line: 'pnpm exec $X a', gives: [['$X a', null]] },
    {
      line: 'npx --yes false b',
      gives: [
        ['false b', null],
        ['b', null],
      ],
    },
    {
      line: 'pnpm -s true exec b',
      gives: [
        ['true exec b', null],
        ['b', null],
      ],
    },
    { line: 'npx --yes=false b', gives: [['b', null]] },
    { line: 'coproc { if a', gives: [['{ if a', null]] },
  ])('guard-package-launchers/AC-3: $line', ({ line, gives }) => {
    expect(starts(line.split(' '))).toStrictEqual(gives);
  });

  test('guard-package-launchers/AC-3: an empty word as directory counts as none', () => {
    expect(starts(['pnpm', '-C', '', 'exec', 'b'])).toStrictEqual([['b', null]]);
  });
});
