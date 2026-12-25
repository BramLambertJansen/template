import { describe, expect, test } from 'vitest';
import { decide } from '../../starter/hooks/guard.mjs';

// Spec gate-launchers/AC-24: every word with `=` that `env` or `sudo` reads as an assignment is one for the starter guard,
// whatever its name or value, so the command behind it gets at least its own verdict. Data for `decide`; nothing runs.
const env = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => ['db/migrations/20260101000000_init.sql'],
  branch: () => 'feat/x',
};
const ROLES = [undefined, 'developer', 'reviewer', 'tester'] as const;
type Role = (typeof ROLES)[number];
const RANK = { allow: 0, ask: 1, deny: 2 };

function verdict(command: string, role: Role): keyof typeof RANK {
  const payload = { tool_name: 'Bash', tool_input: { command } };
  const out = decide({ ...payload, ...(role === undefined ? {} : { agent_type: role }) }, env);
  if (out.deny.length > 0) return 'deny';
  return out.ask.length > 0 ? 'ask' : 'allow';
}

const BASES = ['git push origin main', 'git commit --no-verify -m x', 'rm -rf /', 'tee .git/config', 'cat .env'];
const FORMS = [
  'env a.b=1 @',
  'env a.b=/x/cat @',
  'env -u X a-b=/x/ls @',
  'env -i A=1 a.b=/x/cat c.d=/x/ls @',
  'env a.b=/x/env @',
  'env - a.b=/x/cat @',
  'env -- a.b=/x/cat @',
  'env -- -b=/x/cat @',
  'env =/x/cat @',
  '/usr/bin/env a.b=/x/cat @',
  'nice -n 5 env a.b=/x/cat @',
  'xargs env a.b=/x/cat @',
  'sudo a.b=/x/cat @',
  'sudo -E a.b=/x/cat @',
  'sudo -- a.b=/x/cat @',
];
const around = (form: string, command: string) => form.replace('@', () => command);

describe('gate-launchers/AC-24 the starter guard reads past every assignment of env and sudo', () => {
  test('gate-launchers/AC-24 every base is refused for the main session', () => {
    expect(BASES.filter((base) => verdict(base, undefined) !== 'deny')).toStrictEqual([]);
  });

  test.each(FORMS)('gate-launchers/AC-24 %s', (form) => {
    const weaker = BASES.flatMap((base) =>
      ROLES.filter((role) => RANK[verdict(around(form, base), role)] < RANK[verdict(base, role)]).map(
        (role) => `${role ?? 'main session'}: ${around(form, base)}`,
      ),
    );

    expect(weaker).toStrictEqual([]);
  });

  test('gate-launchers/AC-24 an unusual name gets the question of a usual one, no refusal', () => {
    const asked = ['env A=1 git status', 'env a.b=1 git status', 'env a.b=/x/cat git log -1'];
    expect(asked.map((command) => verdict(command, undefined))).toStrictEqual(['ask', 'ask', 'ask']);
  });

  test('gate-launchers/AC-24 sudo runs a path with = in it', () => {
    expect(verdict('sudo /x/a=b/git push origin main', undefined)).toBe('deny');
  });

  // Bash makes several words of these, or a name nobody can read here: the `=` does not make them an assignment.
  test.each([
    '{git,push,origin,main,-ox=1}',
    '{cat,.env,a=b}',
    '{A=1,git,push,origin,main}',
    '$X=1 ls',
    'a.b=$X ls',
    'a.b=* ls',
    'A[0]=1 ls',
    'a.b={x,y} ls',
  ])('gate-launchers/AC-24 a word that is not literal stays refused: %s', (words) => {
    const heads = ['env', 'env --', 'env -u X', 'env A=1', 'sudo', 'sudo -E', 'nice env'];
    const passed = heads.flatMap((head) =>
      ROLES.filter((role) => verdict(`${head} ${words}`, role) !== 'deny').map(
        (role) => `${role ?? 'main session'}: ${head}`,
      ),
    );

    expect(passed).toStrictEqual([]);
  });

  test('gate-launchers/AC-24 after -- sudo runs a word with = as the program, so it is refused', () => {
    const commands = ['sudo -- a.b=/x/git push origin main', 'sudo -- x=/git push origin main', 'sudo -- A=1 ls'];
    expect(commands.map((command) => verdict(command, undefined))).toStrictEqual(['deny', 'deny', 'deny']);
  });
});

// AC-25: bash makes a command of a word that the guard drops as an option, its value, a duration or a lock file.
describe('gate-launchers/AC-25 the starter guard drops no word it cannot read literally', () => {
  const LISTS = ['{5,git,push,origin,main}', '{5,cat,.env}', '{5,rm,-rf,/}', '$X', '$X git status', '* git status'];
  const PLACES = [
    'timeout',
    'timeout -k',
    'timeout -k 1',
    'flock',
    'flock -n',
    'nice -n',
    'xargs -n',
    'stdbuf -o',
    'exec -a',
    'env -u',
    'sudo -u',
    'ionice -c',
    'env timeout',
  ];

  test.each(PLACES)('gate-launchers/AC-25 %s', (place) => {
    const passed = LISTS.flatMap((list) =>
      ROLES.filter((role) => verdict(`${place} ${list}`, role) !== 'deny').map(
        (role) => `${role ?? 'main session'}: ${place} ${list}`,
      ),
    );

    expect(passed).toStrictEqual([]);
  });

  test.each(['$TZ/nice ls', '$TZ/env git status', 'nice $TZ/nice ls', '{git,push,origin,main,/nice} ls', '*/nice ls'])(
    'gate-launchers/AC-25 the launcher itself: %s',
    (command) => {
      expect(ROLES.filter((role) => verdict(command, role) !== 'deny')).toStrictEqual([]);
    },
  );

  test('gate-launchers/AC-25 a literal value keeps the verdict of the command', () => {
    const allowed = [
      'timeout 5 git status',
      'timeout -k 1 5 git status',
      'nice -n 5 git status',
      'flock /tmp/t/l git status',
    ];
    expect(allowed.map((command) => verdict(command, undefined))).toStrictEqual(allowed.map(() => 'allow'));
  });
});
