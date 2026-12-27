// Spec starter-guard-commands, part B: what `xargs` gets (numbers 1 and 18). The environment is fake: the rules read
// the text of the command only.
import { describe, expect, test } from 'vitest';

import { decide } from '../../starter/hooks/guard.mjs';
import { NAMED, UNNAMED } from '../support/guard-xargs-options.ts';

const env = { root: '/repo', cwd: '/repo', tmp: '/tmp/t', migrations: () => [], branch: () => 'feat/x' };
const judge = (command: string) => decide({ tool_name: 'Bash', tool_input: { command } }, env);

const TEXT =
  'xargs gets names or values that the command line does not show: name the files in the command itself, or take them from git ls-files, git diff --name-only, grep -l, rg -l or find (#1, #18)';
const ALLOWED = { deny: [], ask: [] };

const THE_SOURCE = [
  'cat list.txt | xargs cat',
  'cat list.txt | xargs grep foo',
  'cat list.txt | xargs wc -l',
  'cat list.txt | xargs eslint',
  'cat list.txt | xargs node scripts/x.mjs',
  'cat list.txt | xargs env cat',
  'cat list.txt | xargs echo',
  'git log --format=%s | xargs cat',
  'git log --name-only | xargs cat',
  'git show HEAD:list.txt | xargs cat',
  'git ls-tree -r --name-only HEAD | xargs cat',
  'git diff | xargs cat',
  "git ls-files --format='%(path)x' | xargs cat",
  'git ls-files -s | xargs cat',
  'git ls-files -o | xargs cat',
  'git grep foo | xargs cat',
  'git -c core.quotePath=off ls-files | xargs cat',
  'grep foo src/a.ts | xargs cat',
  'grep -rL foo src | xargs cat',
  'grep -rl foo src --label=x | xargs cat',
  'grep -rl "$X" src | xargs cat',
  'rg foo | xargs cat',
  'rg -L foo | xargs cat',
  'rg -l foo -r x | xargs cat',
  'ls -la src | xargs cat',
  'ls -R src | xargs cat',
  'ls $X | xargs cat',
  String.raw`find . -name '*.ts' -printf '%f\n' | xargs cat`,
  String.raw`find . -name '*.ts' -exec basename {} \; | xargs cat`,
  "find . -name '*.ts' -ls | xargs cat",
  'find src -name *.ts | xargs cat',
  'timeout 5 git ls-files | xargs cat',
  'pnpm exec git ls-files | xargs cat',
  'A=1 git ls-files | xargs cat',
];

const LITERAL_NAMES = [
  'echo -n a.txt | xargs cat',
  String.raw`echo -e 'a\x2etxt' | xargs cat`,
  String.raw`echo 'a\b' | xargs cat`,
  `echo "a'b" | xargs cat`,
  'echo $X | xargs cat',
  'echo src/*.ts | xargs cat',
  'echo | xargs cat',
  String.raw`printf '%s\n' a.txt | xargs cat`,
  'git ls-files | xargs echo | xargs cat',
];

const BETWEEN = [
  'echo a.txt | tr a b | xargs cat',
  'git ls-files | cat | xargs cat',
  'git ls-files | sort | xargs cat',
  'git ls-files | uniq | xargs cat',
  'git ls-files | sed s/a/b/ | xargs cat',
  'git ls-files | cut -c2- | xargs cat',
  "git ls-files | awk '{print $1}' | xargs cat",
  'git ls-files | grep -o x | xargs cat',
  'git ls-files | grep --only-matching x | xargs cat',
  'git ls-files | grep x list.txt | xargs cat',
  'git ls-files | grep "$X" | xargs cat',
  'git ls-files | grep *.ts | xargs cat',
  'git ls-files | rg -r y x | xargs cat',
  'git ls-files | rg --replace y x | xargs cat',
  'git ls-files | head -c 5 | xargs cat',
  'git ls-files | head -n 5 list.txt | xargs cat',
  'cat list.txt | xargs grep -l foo | xargs cat',
  'git ls-files | xargs cat | xargs cat',
  'git ls-files | xargs | xargs cat',
];

const HOW_IT_ARRIVES = [
  'xargs cat',
  'xargs -n 1 cat',
  'git status && xargs cat',
  'xargs cat < list.txt',
  'xargs cat <<< a.txt',
  'xargs cat <<EOF\na.txt\nEOF',
  'xargs -a list.txt cat',
  'git ls-files | xargs -a list.txt cat',
  'git ls-files | xargs -alist.txt cat',
  'git ls-files | xargs --arg-file=list.txt cat',
  'git ls-files | xargs cat < list.txt',
  'git ls-files | xargs cat <&3',
  'git ls-files < list.txt | xargs cat',
  'git ls-files | grep x < list.txt | xargs cat',
  'git ls-files 2>&1 | xargs cat',
  'git ls-files |& xargs cat',
  '(git ls-files) | xargs cat',
  'git ls-files | (xargs cat)',
  '(git ls-files | xargs cat)',
  'cat list.txt | timeout 5 xargs cat',
  'git ls-files | pnpm exec xargs cat',
  'pnpm exec xargs cat',
  'mise exec node@22 -- xargs cat',
  'exec < list.txt; xargs cat',
  'exec 3< list.txt && git ls-files | xargs cat',
];

const MORE_ON_ARRIVAL = [
  'git ls-files | xargs cat <<< a.txt',
  'git ls-files | xargs cat <<EOF\na.txt\nEOF',
  'git ls-files | xargs cat <<-EOF\n\ta.txt\n\tEOF',
  'git ls-files | xargs cat <> list.txt',
  'git ls-files | xargs rg foo | xargs cat',
  'git ls-files | xargs ls -la | xargs cat',
];

const OPTIONS_OF_XARGS = [
  'echo v | xargs -I{} cat .en{}',
  'echo a | xargs -I X cat src/X.ts',
  'echo a | xargs -I{} cat {}/b',
  'echo a | xargs -I{} {} x',
  'git ls-files | xargs --replace cat {}',
  'git ls-files | xargs --replace=X cat X',
  'echo aXb | xargs -d X cat',
  'echo aXb | xargs -dX cat',
  String.raw`git ls-files | xargs --delimiter='\n' cat`,
];

/** "Refused: behind a launcher": the command and its direct form, without the launcher. */
const BEHIND_A_LAUNCHER: readonly (readonly [launched: string, direct: string, program: string])[] = [
  ['git ls-files | xargs pnpm exec rm -rf', 'git ls-files | xargs rm -rf', 'rm'],
  ['git ls-files | xargs npx rm', 'git ls-files | xargs rm', 'rm'],
  ['git ls-files | xargs mise exec node@22 -- git push origin', 'git ls-files | xargs git push origin', 'git'],
  ['git ls-files | xargs pnpm exec gh pr view', 'git ls-files | xargs gh pr view', 'gh'],
  ['git ls-files | xargs pnpm exec sh x', 'git ls-files | xargs sh x', 'sh'],
  ['git ls-files | xargs pnpm exec sed -n 1p', 'git ls-files | xargs sed -n 1p', 'sed'],
  ['git ls-files | xargs pnpm exec timeout 5 rm', 'git ls-files | xargs timeout 5 rm', 'rm'],
  ['git ls-files | xargs pnpm exec npx rm', 'git ls-files | xargs rm', 'rm'],
  ['git ls-files | xargs timeout 5 pnpm exec rm', 'git ls-files | xargs timeout 5 rm', 'rm'],
];

/** The word of `-I` stands in the words of the launcher: the text of B. */
const PLACEHOLDER_IN_A_LAUNCHER = ['echo a | xargs -I{} pnpm exec {} x', 'echo a | xargs -I{} mise exec {} -- cat x'];

/** "Stays refused, with its own text". */
const fed = (program: string) => `${program} fed by xargs works on paths and arguments the guard cannot see (#18)`;
const SECRETS = 'secrets and .env files are not read or written (#1)';
const OWN_TEXT: readonly (readonly [command: string, text: string])[] = [
  ['echo / | xargs rm -rf', fed('rm')],
  ['echo a | xargs git status', fed('git')],
  ['echo a | xargs sh x', fed('sh')],
  ['git ls-files | xargs sed -n 1p', fed('sed')],
  ['echo .env | xargs cat', SECRETS],
  ['ls .env | xargs cat', SECRETS],
  [
    'git ls-files src/*.ts | xargs cat',
    'git: "src/*.ts" has $, a glob, a brace or a line continuation: write the literal path (#12)',
  ],
];

const SOURCES = [
  'git ls-files | xargs wc -l',
  'git ls-files -z src | xargs -0 cat',
  "git ls-files 'src/*.ts' | xargs cat",
  'git ls-files -m | xargs cat',
  'git ls-files -o --exclude-standard | xargs wc -l',
  'git -C src ls-files | xargs cat',
  'git --no-pager ls-files | xargs cat',
  'git ls-files 2>/dev/null | xargs wc -l',
  'git diff --name-only origin/main...HEAD | xargs wc -l',
  'git diff --name-only --diff-filter=AM --cached -- src | xargs cat',
  'git diff --name-only | xargs prettier --check',
  'git diff --name-only | xargs eslint',
  "git grep -lE 'a|b' -- src | xargs grep -n c",
  'grep -rl foo src | xargs cat',
  String.raw`grep -rl '\.ts$' src | xargs cat`,
  String.raw`grep -rl "\.ts$" src | xargs cat`,
  'grep -r --files-with-matches foo src | xargs cat',
  "grep -rl --include='*.ts' foo src | xargs wc -l",
  'grep -rl --include=*.ts foo src | xargs wc -l',
  'rg -l foo src | xargs cat',
  "rg --files -g '*.ts' | xargs wc -l",
  'rg --files -g *.ts | xargs wc -l',
  'rg -l0 foo | xargs -0 cat',
  'ls src/*.ts | xargs wc -l',
  'ls src/{a,b}.ts | xargs wc -l',
  'ls src | xargs -I{} cat src/{}',
  "find src -name '*.ts' -print0 | xargs -0 grep -n foo",
  "find src -type f -size -5k -not -path '*/x/*' | xargs cat",
  String.raw`find src \( -name '*.ts' -o -name '*.tsx' \) | xargs wc -l`,
  "find src ! -name '*.ts' | xargs cat",
  'git ls-files | xargs node scripts/x.mjs',
  'cd src && git ls-files | xargs cat',
  'git status && git ls-files | xargs wc -l',
];

const BEHIND_LAUNCHERS_AND_MORE = [
  'git ls-files | xargs pnpm exec eslint',
  'git ls-files | xargs pnpm exec wc -l',
  'git ls-files | xargs npx prettier --check',
  'git ls-files | xargs rg -l foo | xargs cat',
  'git ls-files | xargs ls | xargs cat',
];

const LITERALS = [
  'echo a | xargs cat',
  'echo a | xargs -n 1 cat',
  'echo src/a.ts src/b.ts | xargs wc -l',
  'echo a@b,c:d+e | xargs cat',
];

const FILTERS = [
  'git ls-files | grep foo | xargs cat',
  String.raw`git ls-files | grep '\.ts$' | xargs cat`,
  String.raw`git ls-files | grep "\.ts$" | xargs cat`,
  "git ls-files | grep -vE 'a|b' | xargs cat",
  'git ls-files | grep -e a -e b | xargs cat',
  'git ls-files | rg -v foo | xargs cat',
  'git ls-files | head | xargs cat',
  'git ls-files | head -5 | xargs cat',
  'git ls-files | head -n5 | xargs cat',
  'git ls-files | tail -n +2 | xargs cat',
  'git ls-files | grep foo | head -3 | xargs wc -l',
  'git ls-files | xargs grep -l foo | xargs wc -l',
];

const XARGS_ITSELF = [
  'wc -l a.ts | xargs',
  'cat list.txt | xargs',
  'xargs',
  'git ls-files | xargs echo',
  'git ls-files | timeout 5 xargs cat',
  'git ls-files | xargs -P 4 -n 10 wc -l',
  'git ls-files | xargs -I{} cat {}',
  'git ls-files | xargs -I % cat ./%',
  'git ls-files | xargs cat 2>/dev/null | head -5',
];

describe('xargs without a known list in front of it', () => {
  const REFUSED = [...THE_SOURCE, ...LITERAL_NAMES, ...BETWEEN, ...HOW_IT_ARRIVES, ...OPTIONS_OF_XARGS];

  test.each([...REFUSED, ...MORE_ON_ARRIVAL])('starter-guard-commands/AC-24: `%s` is refused', (command) => {
    expect(judge(command).deny).toContain(TEXT);
  });

  test.each(BEHIND_A_LAUNCHER)(
    'starter-guard-commands/AC-43: `%s` is refused with the text of `%s`',
    (launched, direct, program) => {
      expect(judge(direct).deny).toContain(fed(program));
      expect(judge(launched).deny).toStrictEqual(judge(direct).deny);
    },
  );

  test.each(PLACEHOLDER_IN_A_LAUNCHER)('starter-guard-commands/AC-43: `%s` is refused', (command) => {
    expect(judge(command).deny).toContain(TEXT);
  });

  test.each(OWN_TEXT)('starter-guard-commands/AC-26: `%s` stays refused with its own text', (command, text) => {
    expect(judge(command).deny).toContain(text);
  });
});

describe('xargs behind a known list', () => {
  test.each([...SOURCES, ...LITERALS, ...FILTERS, ...XARGS_ITSELF, ...BEHIND_LAUNCHERS_AND_MORE])(
    'starter-guard-commands/AC-25: `%s` passes',
    (command) => {
      expect(judge(command)).toStrictEqual(ALLOWED);
    },
  );
});

describe('the option tables of the sources and filters', () => {
  test.each(UNNAMED)('starter-guard-commands/AC-27: `%s` is refused', (command) => {
    expect(judge(command).deny).toContain(TEXT);
  });

  test.each(NAMED)('starter-guard-commands/AC-27: `%s` passes', (command) => {
    expect(judge(command)).toStrictEqual(ALLOWED);
  });
});
