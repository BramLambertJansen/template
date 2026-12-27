// The option tables of the sources and filters of `xargs` (spec starter-guard-commands, part B, AC-27): per program one
// command for each option that the table names, and commands with an option that it does not name.

const source = (head: string, tail: string, options: readonly string[]) =>
  options.map((option) => `${head} ${option}${tail} | xargs cat`);
const filter = (program: string, forms: readonly string[]) =>
  forms.map((form) => `git ls-files | ${`${program} ${form}`.trimEnd()} | xargs cat`);

const LS_FILES = ['-z', '-c', '--cached', '-m', '--modified', '--exclude-standard', '--full-name', '-zcm', '-- src'];
const UNTRACKED = ['-o --exclude-standard', '--others --exclude-standard', '--exclude-standard -zo'];
const DIFF = ['-z', '--cached', '--staged', '--diff-filter=AM', '--diff-filter AM', '-- src'];
const GIT_GREP = ['-i', '-w', '-v', '-n', '-E', '-F', '-P', '-z', '-iwn', '-e bar', '-ebar', '-e -x'];
const GREP = [
  ...['-i', '-R', '-w', '-x', '-v', '-n', '-H', '-h', '-s', '-E', '-F', '-P', '-Z', '--null', '-ilnw'],
  ...['-e bar', '-ebar', '-e -x', "--include='*.ts'", "--include '*.ts'", '--exclude=*.md', "--exclude '*.md'"],
  ...['--exclude-dir=dist', '--exclude-dir dist'],
];
const RG = [
  ...['-i', '-S', '-s', '-w', '-x', '-v', '-n', '-F', '-P', '-0', '--null', '--hidden', '-iSw', '-e bar', '-ebar'],
  ...["-g '*.ts'", "-g'*.ts'", '--glob=*.ts', "--glob '*.ts'", "-g '!x'", '-tts', '-t ts', '--type=ts', '--type ts'],
  ...['-Tts', '-T ts', '--type-not=ts', '--type-not ts'],
];
const LS = ['-1', '-a', '-A', '-d', '-t', '-r', '-S', '-1atrS', '--'];
const FIND = [
  ...["-name '*.ts'", "-iname '*.TS'", "-path '*/x/*'", "-ipath '*/X/*'", '-type f', '-maxdepth 2', '-mindepth 1'],
  ...['-not -empty', '! -empty', '-name a -o -name b', '-type f -a -empty', '-name dist -prune -o -print'],
  ...['-newer a.ts', '-mtime -1', '-mmin +5', '-size -5k', '-empty', "'(' -empty ')'", String.raw`\( -empty \)`],
];

/** Every option that a table names, so these pass. */
export const NAMED: readonly string[] = [
  ...source('git ls-files', '', [...LS_FILES, ...UNTRACKED]),
  ...source('git diff --name-only', '', DIFF),
  ...source('git grep -l', ' foo', GIT_GREP),
  'git grep --files-with-matches foo | xargs cat',
  'rg --files-with-matches foo src | xargs cat',
  ...source('grep -rl', ' foo src', GREP),
  ...source('rg -l', ' foo src', RG),
  ...source('ls', ' src', LS),
  ...source('find src', '', FIND),
  'find src -print0 | xargs -0 cat',
  'git ls-files 2>/dev/null | grep foo 2>/dev/null | xargs cat',
  ...['grep', 'rg'].flatMap((program) =>
    filter(program, [
      ...['x', '-v x', '-i x', '-w x', '-x x', '-E x', '-F x', '-P x', '-viw x'],
      ...['-e a', '-e a -e b', '-ea', '-ve a', '-e -x', '-- x'],
    ]),
  ),
  ...filter('head', ['', '-5', '-n 5', '-n5']),
  ...filter('tail', ['', '-5', '-n 5', '-n5', '-n +2', '-n+2']),
];

/** An option that a table does not name, alone and in a bundle where the program has bundles. */
export const UNNAMED: readonly string[] = [
  ...source('git ls-files', '', ['-t', '-zt', '--stage', '-s', '-zs', '-o', '--others', '-zo']),
  ...source('git diff --name-only', '', ['-p', '-R', '--stat', '-zp']),
  ...source('git grep -l', ' foo', ['-c', '-o', '--count', '--column']),
  'git grep -lc foo | xargs cat',
  'git grep -lo foo | xargs cat',
  ...source('grep -rl', ' foo src', ['-o', '-c', '-L', '-f x', '--label=x', '--count']),
  'grep -rlo foo src | xargs cat',
  'grep -rlc foo src | xargs cat',
  ...source('rg -l', ' foo src', ['-o', '-L', '-u', '-r x', '--replace x', '--json']),
  'rg -lo foo src | xargs cat',
  'rg -lu foo src | xargs cat',
  ...source('ls', ' src', ['-l', '-R', '-m', '--color', '-al', '-1R']),
  ...source('find src', '', ['-ls', "-printf '%p'", "-regex '.*'", '-perm 644', '-user a']),
  'echo -E a | xargs cat',
  'echo -ne a | xargs cat',
  ...filter('grep', ['-n x', '-vn x', '-o x', '-c x', '-z x', '-h x', '-f x', '--color x', '-vo x']),
  ...filter('rg', ['-n x', '-vn x', '-o x', '-S x', '-s x', '-vS x', '-g x y', '--hidden x']),
  ...filter('head', ['-c 5', '-q', '-v', '-qn 5', '--lines=5']),
  ...filter('tail', ['-f', '-c5', '-z', '-fn 5', '--follow']),
];
