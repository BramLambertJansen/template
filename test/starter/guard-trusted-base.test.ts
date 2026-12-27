// Spec starter-guard-commands, the trusted base (number 6): no fetch, pull or push writes main or origin/main. The
// environment is fake: the rule reads the text of the command only.
import { describe, expect, test } from 'vitest';

import { decide } from '../../starter/hooks/guard.mjs';

const env = { root: '/repo', cwd: '/repo', tmp: '/tmp/t', migrations: () => [], branch: () => 'feat/x' };
const judge = (command: string) => decide({ tool_name: 'Bash', tool_input: { command } }, env);
const text = (sub: string) => `git ${sub} into main or origin/main moves the trusted base (#6)`;

const REFUSED: readonly (readonly [sub: string, command: string])[] = [
  ['fetch', "git fetch origin 'refs/heads/*:refs/heads/*'"],
  ['fetch', "git fetch origin 'refs/heads/m*:refs/heads/m*'"],
  ['fetch', "git fetch origin 'refs/pull/*/head:refs/remotes/origin/*'"],
  ['fetch', "git fetch up '+refs/heads/*:refs/remotes/origin/*'"],
  ['pull', "git pull origin 'refs/heads/*:refs/heads/*'"],
  ['fetch', 'git fetch origin x:heads/main'],
  ['fetch', 'git fetch origin +x:remotes/origin/main'],
  ['fetch', 'git fetch --refmap=x:refs/remotes/origin/main origin x'],
  ['fetch', "git fetch --refm '+refs/heads/*:refs/remotes/origin/*' up x"],
  ['fetch', 'git fetch --stdin origin'],
  ['push', 'git push . x:refs/remotes/origin/main'],
  ['push', 'git push . x:origin/main'],
  ['fetch', 'git fetch origin x:refs/remotes/origin/HEAD'],
  ['push', 'git push . HEAD:refs/remotes/origin/HEAD'],
  ['push', 'git push . x:origin'],
  ['fetch', 'git fetch origin x:refs/remotes/origin/Main'],
  ['pull', 'git pull --ref=x:refs/remotes/origin/main origin x'],
  ['fetch', "git fetch -o origin up '+refs/heads/*:refs/remotes/origin/*'"],
];

const ALLOWED = [
  "git fetch origin 'refs/heads/*:refs/remotes/origin/*'",
  "git fetch origin '+refs/heads/*:refs/remotes/origin/*'",
  "git fetch up '+refs/heads/*:refs/remotes/up/*'",
  "git fetch origin 'refs/heads/feat/*:refs/heads/feat/*'",
  'git fetch origin main',
  'git fetch origin feat/x:feat/x',
  'git fetch --prune origin',
  "git fetch --depth=1 origin '+refs/heads/*:refs/remotes/origin/*'",
  "git fetch --unshallow origin '+refs/heads/*:refs/remotes/origin/*'",
  'git push origin HEAD:feat/x',
  'git fetch origin',
  'git push origin HEAD',
  'git push -u origin feat/x',
  'git push -o ci.skip origin feat/x',
];

// Every spelling that git completes to main or origin/main; a push into main has number 7.
const OF_MAIN = ['main', 'heads/main', 'refs/heads/main'];
// refs/remotes/origin/HEAD points to origin/main; the case of a name does not count.
const OF_ORIGIN_MAIN = [
  ...['origin/main', 'remotes/origin/main', 'refs/remotes/origin/main', 'Origin/Main'],
  ...['origin', 'origin/HEAD', 'remotes/origin', 'remotes/origin/HEAD'],
  ...['refs/remotes/origin', 'refs/remotes/origin/HEAD'],
];
const SPELLED: readonly (readonly [sub: string, command: string])[] = [
  ...['fetch', 'pull'].flatMap((sub) =>
    [...OF_MAIN, ...OF_ORIGIN_MAIN].flatMap((name) =>
      ['', '+'].map((force) => [sub, `git ${sub} origin ${force}x:${name}`] as const),
    ),
  ),
  ...OF_ORIGIN_MAIN.flatMap((name) => ['', '+'].map((force) => ['push', `git push . ${force}x:${name}`] as const)),
];

describe('the destination of a refspec', () => {
  test.each(REFUSED)('starter-guard-commands/AC-41: a %s is refused in `%s`', (sub, command) => {
    expect(judge(command).deny).toContain(text(sub));
  });

  test.each(ALLOWED)('starter-guard-commands/AC-41: `%s` passes', (command) => {
    expect(judge(command)).toStrictEqual({ deny: [], ask: [] });
  });

  // A forced push has a refusal of its own too; this one stands beside it.
  test.each(SPELLED)('starter-guard-commands/AC-41: a %s is refused in every spelling: `%s`', (sub, command) => {
    expect(judge(command).deny).toContain(text(sub));
  });
});

// The table on options of `git`: a long option by every start of its name, a key that starts a program and a backslash.
const M = 'db/migrations/0001_init.sql';
const OPTIONS: readonly (readonly [verdict: 'deny' | 'ask', number: string, command: string])[] = [
  ['deny', '(#12)', "git ls-remote --u='sh x.sh' ."],
  ['deny', '(#12)', "git push --e='sh x.sh' . HEAD:refs/heads/y"],
  ['deny', '(#7)', 'git push --m origin'],
  ['deny', '(#16)', String.raw`git rm 'db/migrations/0001\_init.sql'`],
  ['ask', '(#4)', "git -c trailer.x.command='sh x.sh' commit --trailer x=1 -m m"],
];

describe('the options of git', () => {
  test.each(OPTIONS)('starter-guard-commands/AC-47: %s %s for `%s`', (verdict, number, command) => {
    const out = decide({ tool_name: 'Bash', tool_input: { command } }, { ...env, migrations: () => [M] });
    expect(out[verdict].join('\n')).toContain(number);
    if (verdict === 'ask') expect(out.deny).toStrictEqual([]);
  });
});
