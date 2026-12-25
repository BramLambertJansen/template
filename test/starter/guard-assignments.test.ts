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

// AC-26: a word that bash expands can hold the command of `mise` and `find`, or a secret file.
describe('gate-launchers/AC-26 a word that is not literal hides no command and no secret', () => {
  test.each([
    'mise exec node@22 {--,git,push,origin,main} -- ls',
    'mise exec {node,--,rm,-rf,../x} -- ls',
    'mise x a b c $X -- ls',
    'find . {-exec,rm,-rf,/,+}',
    'find . -name a {x,-delete}',
    'find . -{delete,x}',
    'find . -delet?',
    'find . -exec{,dir} ls {} +',
    'cat {a,.env}',
    'grep -n x {a,.env}',
    'cat a{,/.env}',
    'cat {a,{b,.env.local}}',
    'head -n 1 {a,config/.env}',
    'export {LEFTHOOK=0,A=1}',
    'declare -x {A=1,LEFTHOOK=0}',
    'rg {--pre,sh} x',
    'rg {{},--pre,sh} x',
    'rg ""{},--pre,sh} x',
    'rg {x},--pre,sh} x',
    'rg {{x},{a,--pre},sh} x',
    `rg {a,"}",--pre,sh} x`,
    'rg {a,\\,,--pre,sh} x',
    'rg {x{--pre,sh} --pre sh x',
    'sort {-o,.git/config} x',
    'rg --pr{e..e} sh x',
    'rg {--pr{e..e},x} sh x',
    'rg --pr{{a,e}..e} sh x',
    'rg --pr{e..e..1} sh x',
    'rg "$"{--pre,sh} --pre sh x',
    'export LEFTHOO{K..K}=0 && git commit -m x',
    'printf -{v..v} PATH /x',
  ])('gate-launchers/AC-26 %s is refused', (command) => {
    expect(ROLES.filter((role) => verdict(command, role) !== 'deny')).toStrictEqual([]);
  });

  test('gate-launchers/AC-26 a word with many braces is refused at once', () => {
    const start = performance.now();
    expect(verdict(`cat ${'{}'.repeat(5000)}${','.repeat(5000)}`, undefined)).toBe('deny');
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('gate-launchers/AC-26 find with a variable asks', () => {
    expect(verdict('find . $X', undefined)).toBe('ask');
    expect(verdict('find "$DIR" -name a', undefined)).toBe('ask');
  });

  test.each([
    'npx vitest {--config,/tmp/x}',
    'npx eslint {--fix,x}',
    'export $X',
    'export "$X"',
    'export {$X,A=1}',
    'export A{1..1}=x',
  ])('gate-launchers/AC-26 %s asks', (command) => {
    expect(verdict(command, undefined)).toBe('ask');
  });

  test('gate-launchers/AC-26 ordinary words keep their verdict', () => {
    const allowed = [
      'mise exec node@22 -- vitest run',
      'find src/{a,b} -name x',
      'find . -name *.ts',
      "find . -name '*.{ts,tsx}'",
      'cat src/{a,b}.ts',
      "grep -E '{a,b}' x",
      'cat ${DIR}/{a,b}.ts',
      'ls ${TMPDIR}/{a,b}',
      'echo ${A},${B}',
      'cat a{1..3}',
      'find $TMPDIR/x -name a',
    ];
    expect(allowed.map((command) => [command, verdict(command, undefined)])).toStrictEqual(
      allowed.map((command) => [command, 'allow']),
    );
  });
});

// AC-27: what bash puts in place of a variable is read or refused, also for a program that only reads.
describe('gate-launchers/AC-27 a variable hides no file and no option from the rules for readers', () => {
  test.each([
    'cat ${X:-.env}',
    'cat "${X:-.env}"',
    'cat ${X-.env}',
    'cat ${X:=notes.txt}',
    'cat ${X:+.env}',
    'cat ${!X}',
    'cat ${X/a/b}',
    'cat ${X:0:4}',
    'cat < ${X:-.env}',
    'rg ${X:---pre} sh x',
    'timeout 5 cat ${X:-.env}',
    'find . -name x -exec cat ${X:-.env} {} +',
    'echo ${X:-.env} | xargs cat',
    'echo ${X:-config/.env.local}',
    'echo ${X:=notes.txt}; cat $X',
    'cat .env$X',
    'cat .e${X}nv',
    `cat .e$X"nv"`,
    `cat ".e$X"nv`,
    'cat {.e$X"nv",a}',
    'cat .e$1nv',
    'rg --p${X}re sh x',
    'rg $X--pre sh x',
    'cat $".env"',
    'cat .e$""nv',
    'rg $"--pre" sh x',
    'echo ${X[0]:=.en}; cat ${X}v',
    'echo ${!X:=.en}',
    'cat .env$X{a,b}',
    'rg --pre$X{1..1} sh x',
    'rg {--pre$X,a}{1..1} sh x',
    'printf -v$X{1..1} PATH /x',
    'echo ${X[Y[0]]:=.en}; cat ${X}v',
    'echo ${X[Y=1]}',
    'echo ${X:Y=1}',
    'cd . <<EOF\n${X:=.en}\nEOF\ncat ${X}v',
    'echo <<EOF\n$[X=25519]\nEOF\ncat id_ed$X',
    'echo "$\\\n(git push origin main)"',
    'cat <<EOF\n$\\\n(git push origin main)\nEOF',
    "cat <<EOF\nfoo\\\nEOF\necho '\nEOF\ngit push origin main\necho '",
    'cat <<E\\\nOF\n$(git push origin main)\nEOF',
    'cat <<\\\nEOF\n$(git push origin main)\nEOF',
    "cat <\\\n<EOF\necho '\nEOF\ngit push origin main\necho '",
    'cat <<"\\E"\nE\necho \'\n\\E\ngit push origin main\necho \'',
    'cat <\\\n(git push origin main)',
    '(\\\n(1<<2))\ngit push origin main\n2',
    '((1<<2))\ngit push origin main\n2',
    'echo $[X=25519]; cat id_ed$X',
    'echo "$[X=25519]"; cat id_ed$X',
    'echo ${X:-${Y:=.en}}; cat ${Y}v',
    `cat .e$${'X'.repeat(300)}"nv"`,
    'cat .e$X\\\nY"nv"',
    'cat .e{$X,a}nv',
    'cat .env{$,a}X',
    `cat .e\${${'X'.repeat(300)}}nv`,
    'cat .e${X\\\n}nv',
    'cat .e$\\\nX"nv"',
    'echo ${X:-a .env} | xargs cat',
  ])('gate-launchers/AC-27 %s is refused', (command) => {
    expect(ROLES.filter((role) => verdict(command, role) !== 'deny')).toStrictEqual([]);
  });

  test.each([
    'TZ=.env; cat $TZ',
    'TZ=.env && cat "${TZ}"',
    'TZ=--pre; rg $TZ sh x',
    'export TZ=x; cat $TZ',
    'cat $TZ/x; TZ=y',
    'echo a; cat $_',
    'find $TMPDIR/* -delete',
  ])('gate-launchers/AC-27 %s asks', (command) => {
    expect(verdict(command, undefined)).toBe('ask');
  });

  test('gate-launchers/AC-27 an ordinary variable keeps its verdict', () => {
    const allowed = [
      'cat $X',
      'cat a |\\\n  head -3 \\\n  -q',
      'cat <<\\EOF\n$(x)\nEOF',
      'cat <<EOF\n$X ${X} ${X:-a}\nEOF',
      "cat <<'EOF'\n${X:=a} \\\n$[1]\nEOF",
      'cat "${X}/a.txt"',
      'echo "$X" ${#X} $? $1',
      'echo "${X:-none}"',
      '[ -n "${X:-}" ]',
      'test -z "${X-}"',
      'TZ=UTC pnpm test',
      "rg '${X:-a}' src",
      'rg \\$X src',
      'cat $TMPDIR/x',
      'grep "x$" a',
      'grep x$ a',
      'echo "${A[@]}" "${#A[@]}" "${X%.ts}" "${X##*/}"',
      'cat "${A[0]}"',
      'cat $X-{a,b}',
      'cat $X\\\n',
      'cat $X/{a,b} ${X}{a,b} "$X"{a,b}',
      'echo "${X:-${Y:-none}}"',
      'echo "a $X \\\n b"',
    ];
    expect(allowed.map((command) => [command, verdict(command, undefined)])).toStrictEqual(
      allowed.map((command) => [command, 'allow']),
    );
  });
});
