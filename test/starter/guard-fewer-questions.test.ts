// Spec guard-fewer-questions (docs/template/specs/guard-fewer-questions.md): the guard of an app asks less. The folders
// are real, so that a file, a folder and a link are what they are; the rest of the environment is fake. AC-24 runs the
// entry point on a real repository. AC-23 and AC-28 are in guard-hook-line.test.ts, AC-8 and AC-15 in
// guard-fewer-questions-programs.test.ts.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { decide } from '../../starter/hooks/guard.mjs';
import { ALLOW, hook, put, sandbox } from '../support/guard-entry.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

// ---------- the texts of the spec ----------

const folderText = (option: string) => `leave ${option} out: pnpm finds the package itself (#36)`;
const inPlaceText = (program: string) =>
  `${program} changes a file from the command line here: use Edit, or Write for the whole file (#36)`;
const PYTHON =
  'python with its script in the command: change a file with Edit or Write, read one with cat, sed -n or grep, compute with node and a script under scripts/ (#36)';
const LOOP =
  'a loop hides what runs: write the commands out, name all files in one command, or wait with one sleep per call (#36)';
const listText = (program: string) =>
  `${program} in this form can write a file, start a program or is not known to the guard: confirm`;
const changesText = (file: string) => `prettier --write changes ${file}, which Edit asks about too: confirm`;
const REWRITE = 'prettier would rewrite files: confirm';
const SECRETS = 'secrets and .env files are not read or written (#1)';
const hooksText = (file: string) => `${file} holds the agent's hooks or settings: confirm the change`;
const outsideText = (file: string) => `${file} is outside the worktree: file tools stay inside it (#18)`;
const unknownText = (program: string) => `${program} is not on the guard's allow-list: confirm`;

// ---------- the repository ----------

const MIGRATION = 'db/migrations/20260101000000_init.sql';
const MANIFEST = z.object({ scripts: z.record(z.string(), z.string()) });
const STARTER_MANIFEST = readFileSync(path.resolve('starter/package.json'), 'utf8');
const SCRIPTS = MANIFEST.parse(JSON.parse(STARTER_MANIFEST)).scripts;

const FILES = [
  ...['a', 'b', 'x', '.github/x.yml', 'a.ts', 'b.ts', 'a.md', 'b.md', 'a.json', 'x.py', 'x.pl', 'init.sed', '-o'],
  ...['src/a.ts', 'src/b.ts', 'src/[id].ts', 'src/a.test.ts', 'src/web/x.ts', 'test/a.test.ts'],
  ...['src/web/routeTree.gen.ts', 'src/api/db/schema.ts', MIGRATION, '.git/config', '.git/HEAD', '.env', '.env.local'],
  ...['.claude/hooks/x.mjs', '.claude/settings.json', '.prettierrc', 'scripts/kit/pr-merge.mjs'],
  ...['scripts/kit/new-resource.mjs', 'src/package.json', 'pnpm-lock.yaml'],
  // What the commands of the trial name.
  ...[
    '.claude/repo.md',
    'docs/golden-path.md',
    'docs/specs/_template.md',
    'scripts/cloud-setup.sh',
    'scripts/runner.sh',
  ],
  ...['src/web/routes/_app/klanten.tsx', 'src/shared/contracts/customers.ts'],
];

const top = realpathSync(mkdtempSync(path.join(tmpdir(), 'guard-fewer-')));
const root = path.join(top, 'app');
const temp = path.join(top, 'temp');
const away = path.join(top, 'away');
const linked = path.join(top, 'linked');
for (const file of FILES) put(root, file, 'x\n');
put(root, 'package.json', STARTER_MANIFEST);
put(temp, 'x.ts', 'x\n');
put(away, 'x.ts', 'x\n');
mkdirSync(path.join(root, 'scripts/kit/templates'), { recursive: true });
symlinkSync(root, linked);
symlinkSync('a.ts', path.join(root, 'link.ts'));
symlinkSync('src', path.join(root, '.dotted'));
symlinkSync('.claude/hooks', path.join(root, 'hooklink'));
symlinkSync('.github', path.join(root, 'ghlink'));
symlinkSync(away, path.join(root, 'outlink'));
symlinkSync(path.join(root, 'src'), path.join(away, 'inlink'));
symlinkSync('kit/pr-merge.mjs', path.join(root, 'scripts/x.mjs'));
const box = sandbox();
afterAll(() => {
  rmSync(top, { recursive: true, force: true });
  box.remove();
});

const env = {
  root,
  cwd: root,
  tmp: temp,
  migrations: () => [MIGRATION],
  branch: () => 'feat/x',
  scripts: () => ({ ...SCRIPTS }),
};

function judge(command: string, role?: string, where: Parameters<typeof decide>[1] = env) {
  const agent = role === undefined ? {} : { agent_type: role };
  return decide({ tool_name: 'Bash', tool_input: { command }, ...agent }, where);
}

/** What the user or the agent gets to see: with a refusal no question of the same line is shown. */
function shown(command: string, role?: string, where: Parameters<typeof decide>[1] = env) {
  const { deny, ask } = judge(command, role, where);
  return deny.length > 0 ? { deny: [...new Set(deny)], ask: [] } : { deny: [], ask: [...new Set(ask)] };
}

const edit = (file: string) => decide({ tool_name: 'Edit', tool_input: { file_path: file } }, env);

const PASSES = { deny: [], ask: [] };
const asks = (...texts: string[]) => ({ deny: [], ask: texts });
const refused = (...texts: string[]) => ({ deny: texts, ask: [] });

// ---------- AC-1: the trial ----------

const TRIAL = z
  .array(z.strictObject({ planned: z.enum(['deny', 'pass', 'ask']), command: z.string() }))
  .parse(JSON.parse(readFileSync(path.resolve('test/starter/fixtures/guard-trial-28.json'), 'utf8')));
const ROUTES = [folderText('--dir'), inPlaceText('sed'), PYTHON, LOOP];

function verdictOf(out: { deny: string[]; ask: string[] }) {
  if (out.deny.length > 0) return 'deny';
  return out.ask.length > 0 ? 'ask' : 'pass';
}

describe('the commands of the trial', () => {
  test('guard-fewer-questions/AC-1: the fixture holds 17 refusals, 8 that pass and 3 questions', () => {
    const count = (planned: string) => TRIAL.filter((row) => row.planned === planned).length;
    expect([TRIAL.length, count('deny'), count('pass'), count('ask')]).toStrictEqual([28, 17, 8, 3]);
  });

  test.each(TRIAL.map((row, i) => [i + 1, row.planned, row.command] as const))(
    'guard-fewer-questions/AC-1: command %i of the trial is %s',
    (_number, planned, command) => {
      const trial = { ...env, tmp: '/tmp/claude-0' };
      const out = shown(command.replaceAll('<root>', root), undefined, trial);
      expect(verdictOf(out), [...out.deny, ...out.ask].join('; ')).toBe(planned);
      if (planned !== 'deny') return;
      expect(out.deny).toHaveLength(1);
      expect(ROUTES).toContain(out.deny[0]);
    },
  );
});

// ---------- AC-2, AC-3: a folder for pnpm ----------

const FOLDER: readonly (readonly [command: string, option: string])[] = [
  ['pnpm --dir . lint', '--dir'],
  [`pnpm --dir=${root} lint`, '--dir'],
  [`pnpm -C ${root} lint`, '-C'],
  ['pnpm -C. lint', '-C'],
  ['pnpm --silent --dir . lint', '--dir'],
  ['pnpm --dir . add zod', '--dir'],
  [`pnpm --dir ${linked} lint`, '--dir'],
  ['cd src && pnpm --dir . lint', '--dir'],
];

const WORKERS = [
  ['tester', '(#17)'],
  ['reviewer', '(#20)'],
] as const;

/** A tester or reviewer gets the refusal with the route next to the one of its role. */
function expectBoth(command: string, text: string) {
  for (const [role, number] of WORKERS) {
    const { deny } = judge(command, role);
    expect(deny, role).toContain(text);
    expect(deny.join('\n'), role).toContain(number);
  }
}

describe('a folder for pnpm that the command runs in', () => {
  test.each(FOLDER)('guard-fewer-questions/AC-2: `%s` is refused', (command, option) => {
    expect(shown(command, undefined, { ...env, cwd: linked })).toStrictEqual(refused(folderText(option)));
  });

  test('guard-fewer-questions/AC-2: tester and reviewer get (#36) next to their own refusal', () => {
    expectBoth('pnpm --dir . lint', folderText('--dir'));
  });

  const NOW = 'pnpm --dir is not a script the guard knows by name: confirm';
  const GH = 'a glob or variable that can be gh is refused as an argument (#11)';

  test.each([
    ['pnpm --dir src lint', asks(NOW)],
    [`cd src && pnpm --dir ${root} lint`, asks(NOW)],
    ['cd src; pnpm --dir . lint', asks(NOW)],
    ['pnpm --dir . --dir src lint', asks(NOW)],
    ['pnpm --dir $X/y lint', refused(GH)],
    ['pnpm exec --dir . eslint src', asks('a launcher option the guard does not know: confirm')],
    ['pnpm --filter x --dir . lint', asks('pnpm --filter is not a script the guard knows by name: confirm')],
    ['find src -name x -execdir pnpm --dir . lint \\;', asks(NOW)],
    ['find src -name x -okdir pnpm --dir . lint \\;', asks(NOW)],
  ])('guard-fewer-questions/AC-3: `%s` keeps its verdict', (command, expected) => {
    expect(shown(command)).toStrictEqual(expected);
  });
});

// ---------- AC-4, AC-31: version and tools ----------

describe('version and tools', () => {
  test.each([
    ...['node -v', 'node --version', 'pnpm -v', 'pnpm --version', 'mise ls'],
    ...['mise which node', 'mise which betterleaks', 'mise which 7z.a_b-c'],
  ])('guard-fewer-questions/AC-4: `%s` passes', (command) => {
    expect(judge(command)).toStrictEqual(PASSES);
  });

  const script = (command: string) => asks(`${command} is not a repo script under the repo's scripts/: confirm`);
  const named = (command: string) => asks(`${command} is not a script the guard knows by name: confirm`);
  const MISE = asks('mise only runs through `mise exec <tool> -- <command>`: confirm');

  test.each([
    ['node -v x', script('node -v')],
    ['node -p 1', script('node -p')],
    ['npm -v', named('npm -v')],
    ['pnpm -v x', named('pnpm -v')],
    ['mise', MISE],
    ['mise ls --json', MISE],
    ['mise which', MISE],
    ['mise which --plugin', MISE],
    ['mise which node bun', MISE],
    ['mise which $X', refused('a glob or variable that can be gh is refused as an argument (#11)')],
    [
      'mise which gh',
      refused(
        'gh : only the groups pr, issue, run, repo, release, search, workflow, api, auth, browse, status are allowed (#11)',
      ),
    ],
    ['mise install', MISE],
  ])('guard-fewer-questions/AC-31: `%s` keeps its verdict', (command, expected) => {
    expect(shown(command)).toStrictEqual(expected);
  });

  // `xargs` adds words to what would only tell.
  test.each(['git ls-files | xargs node -v', 'git ls-files | xargs mise which node', 'echo x | xargs mise which node'])(
    'guard-fewer-questions/AC-31: `%s` does not pass',
    (command) => {
      expect(verdictOf(judge(command))).not.toBe('pass');
    },
  );
});

// ---------- AC-35: npx and pnpx can fetch a package by that name ----------

describe('the new harmless forms behind npx and pnpx', () => {
  test.each([
    'npx pnpm -v',
    'npx -y node --version',
    'npx mise ls',
    'npx mise which node',
    'pnpx node -v',
    'npx sort a',
    'npx cut -c1 a',
    'npx tr a b',
    'npx uniq a',
    'pnpx sort a',
    'npx --no-install sort a',
    'npx pnpm new:resource customers',
    'npx pnpm test:unit src',
    'npx node scripts/kit/new-resource.mjs customers',
    'pnpx node scripts/kit/new-resource.mjs customers --roles user',
    'pnpx prettier --write src/a.ts',
  ])('guard-fewer-questions/AC-35: `%s` keeps asking', (command) => {
    const out = judge(command);
    expect(verdictOf(out), out.deny.join('; ')).toBe('ask');
  });

  // `npx prettier --write src/a.ts` passes too: AC-11.
  test.each(['npx prettier --write src/a.ts', 'pnpm exec sort a', 'mise exec -- node -v'])(
    'guard-fewer-questions/AC-35: `%s` still passes',
    (command) => {
      expect(judge(command)).toStrictEqual(PASSES);
    },
  );
});

// ---------- AC-5, AC-6, AC-7, AC-32: cut, sort, uniq and tr ----------

const SORT_OPTIONS = [
  ...['-b', '-d', '-f', '-g', '-i', '-M', '-h', '-n', '-R', '-r', '-V', '-c', '-C', '-m', '-u', '-s', '-z'],
  ...['-k 2', '-k2', '-t ,', '-t,', '-rn', '-rk2', '-nt,'],
];
const UNIQ_OPTIONS = ['-c', '-d', '-D', '-i', '-u', '-z', '-f 1', '-f1', '-s 1', '-s1', '-w 1', '-w1', '-ci', '-cf1'];

describe('the tools that only read', () => {
  test.each([
    'cat a.md | cut -c1-80',
    'cut -d: -f1 a.md',
    "tr -d '\\n' < a.md",
    'ls | sort',
    'sort -t, -k2 -rn a.md b.md',
    'sort -- -o',
    'sort a.md | uniq -c',
    'uniq -f 1 a.md',
    'sort $TMPDIR/a.md',
    'git ls-files | xargs cut -c1',
    'sort a.md > b.md',
    'uniq -',
    'uniq -- -o',
    ...SORT_OPTIONS.map((option) => `sort ${option} a.md`),
    ...UNIQ_OPTIONS.map((option) => `uniq ${option} a.md`),
  ])('guard-fewer-questions/AC-5: `%s` passes', (command) => {
    expect(judge(command)).toStrictEqual(PASSES);
  });

  test.each([
    ...['sort -o b a', 'sort a -ob', 'sort -nob a', 'sort --output=b a', 'sort --outp b a'],
    ...['sort --compress-program=x a', 'sort -T x a', 'sort -S 1 a', 'sort --reverse a', 'sort --files0-from=x'],
    ...['sort $X', 'sort *.md', 'sort {a,b}', 'sort ~/a', 'find . -name x -exec sort {} \\;'],
    'git ls-files | xargs sort',
  ])('guard-fewer-questions/AC-6: `%s` asks with the text for sort', (command) => {
    const out = judge(command);
    expect(out.deny).toStrictEqual([]);
    expect(out.ask).toContain(listText('sort'));
  });

  test.each([
    ...[
      'uniq a b',
      'uniq - b',
      'uniq -c -- a b',
      'uniq a -c',
      'uniq a -f 1',
      'uniq --count a',
      'uniq -x a',
      'uniq *.md',
    ],
    ...['find . -name x -exec uniq {} +', 'git ls-files | xargs uniq', 'git ls-files | xargs pnpm exec uniq'],
  ])('guard-fewer-questions/AC-6: `%s` asks with the text for uniq', (command) => {
    const out = judge(command);
    expect(out.deny).toStrictEqual([]);
    expect(out.ask).toContain(listText('uniq'));
  });

  test.each([
    ['./sort a', 'sort'],
    ['./cut -c1 a', 'cut'],
    ['./tr a b', 'tr'],
    ['/tmp/uniq a', 'uniq'],
  ])('guard-fewer-questions/AC-6: `%s` is another program and keeps asking', (command, program) => {
    expect(shown(command)).toStrictEqual(asks(unknownText(program)));
  });

  test.each([
    ['cut -c1 .env', 'cat -c1 .env'],
    ['sort .env.local', 'cat .env.local'],
    ['uniq < .env', 'cat < .env'],
    ['tr a b < .env', 'cat a b < .env'],
    ['sort ~/.ssh/id_rsa', 'cat ~/.ssh/id_rsa'],
    ['sort a > .env', 'cat a > .env'],
  ])('guard-fewer-questions/AC-7: `%s` is refused as `%s` is', (command, cat) => {
    expect(shown(cat).deny).toContain(SECRETS);
    expect(shown(command)).toStrictEqual(shown(cat));
  });

  test('guard-fewer-questions/AC-32: `sort .git/HEAD` stays refused (#5)', () => {
    expect(judge('sort .git/HEAD').deny).toContain('writes into .git are refused (#5)');
  });

  test('guard-fewer-questions/AC-32: `sort a > .claude/hooks/x.mjs` asks as `cat` does', () => {
    const expected = asks(hooksText('.claude/hooks/x.mjs'));
    expect(shown('cat a > .claude/hooks/x.mjs')).toStrictEqual(expected);
    expect(shown('sort a > .claude/hooks/x.mjs')).toStrictEqual(expected);
  });

  test('guard-fewer-questions/AC-32: `sort a > ../x` is refused as `cat` is', () => {
    const expected = { deny: ['../x is outside the worktree: destructive writes stay inside it (#18)'], ask: [] };
    expect(judge('cat a > ../x')).toStrictEqual(expected);
    expect(judge('sort a > ../x')).toStrictEqual(expected);
  });
});

// ---------- AC-9, AC-30: new:resource ----------

const NEW = 'pnpm new:resource customers';
const NODE_NEW = 'node scripts/kit/new-resource.mjs';

describe('new:resource', () => {
  test.each([
    `${NEW} --roles user,admin`,
    `${NEW} --roles user,admin --dry-run`,
    `${NEW} --dry-run --roles user,admin`,
    `${NEW} --roles=user`,
    `${NEW} --rollen user`,
    `${NEW} --rollen=user,admin`,
    'pnpm run new:resource customers --roles user,admin',
    `${NODE_NEW} customers --roles user,admin`,
    `${NODE_NEW} customers --roles user,admin --dry-run`,
    NEW,
    `${NEW} --dry-run`,
    `${NODE_NEW} customers`,
    `${NODE_NEW} invoices`,
  ])('guard-fewer-questions/AC-9: `%s` passes', (command) => {
    expect(judge(command)).toStrictEqual(PASSES);
  });

  test.each([
    'pnpm new:resource',
    `${NEW} --roles`,
    `${NEW} --roles user --force`,
    `${NEW} --roles $X`,
    'npm new:resource customers --roles user',
    'yarn new:resource customers --roles user',
    'pnpm new:resource --dry-run customers',
    'pnpm new:resource --roles user customers',
    'echo x | xargs pnpm new:resource customers --roles',
    'node scripts/x.mjs customers --roles user',
    'pnpm new:resource cust*',
    // `xargs` adds words behind the name.
    'git ls-files | xargs pnpm new:resource customers',
    'echo x | xargs pnpm new:resource customers',
    'echo x | xargs node scripts/kit/new-resource.mjs customers',
    'git ls-files | xargs node scripts/kit/new-resource.mjs customers',
  ])('guard-fewer-questions/AC-30: `%s` does not pass', (command) => {
    expect(verdictOf(judge(command))).not.toBe('pass');
  });
});

// ---------- AC-10, AC-29: test:unit ----------

const TEST_WORDS: readonly (readonly [words: string, verdict: 'pass' | 'ask'])[] = [
  ['src/a.test.ts', 'pass'],
  ['src/web', 'pass'],
  ['--reporter=dot src', 'pass'],
  ['-t name', 'pass'],
  ['--update', 'ask'],
  ['--config x', 'ask'],
  ['--output-file=x', 'ask'],
  ['-- --update', 'ask'],
  ['src/*.test.ts', 'pass'],
];
const RUNS = TEST_WORDS.flatMap(([words, verdict]) =>
  ['pnpm test:unit', 'pnpm run test:unit'].map((run) => [`${run} ${words}`, words, verdict] as const),
);

describe('test:unit with words', () => {
  test.each(RUNS)('guard-fewer-questions/AC-10: `%s` is judged as vitest run', (command, words, verdict) => {
    const vitest = shown(`pnpm exec vitest run ${words}`);
    expect(verdictOf(vitest)).toBe(verdict);
    expect(shown(command)).toStrictEqual(vitest);
  });

  test('guard-fewer-questions/AC-10: `git ls-files | xargs pnpm test:unit src` does not pass', () => {
    expect(verdictOf(judge('git ls-files | xargs pnpm test:unit src'))).not.toBe('pass');
  });

  test.each(['pnpm test:unit $X', 'pnpm run test:unit $X'])(
    'guard-fewer-questions/AC-10: `%s` stays refused',
    (command) => {
      expect(shown(command)).toStrictEqual(
        refused('a glob or variable that can be gh is refused as an argument (#11)'),
      );
    },
  );

  test('guard-fewer-questions/AC-29: tester: `pnpm test:unit test/a.test.ts` passes', () => {
    expect(judge('pnpm test:unit test/a.test.ts', 'tester')).toStrictEqual(PASSES);
  });

  test.each(['pnpm run test:unit test/a.test.ts', 'pnpm run test:unit --update', './pnpm run test:unit src'])(
    'guard-fewer-questions/AC-29: tester: `%s` stays refused',
    (command) => {
      expect(judge(command, 'tester').deny.join('\n')).toContain('(#17)');
    },
  );

  test('guard-fewer-questions/AC-29: tester: `pnpm test:unit --update` asks', () => {
    const out = judge('pnpm test:unit --update', 'tester');
    expect(verdictOf(out), out.deny.join('; ')).toBe('ask');
  });
});

// ---------- AC-11 to AC-14, AC-25, AC-33: prettier --write ----------

const WRITE = 'pnpm exec prettier --write';

describe('prettier --write on files that Edit may change', () => {
  test.each([
    `${WRITE} src/a.ts`,
    'npx prettier -w src/a.ts src/b.ts',
    'prettier --write --log-level=warn src/a.ts',
    `${WRITE} 'src/[id].ts'`,
    `cd src && ${WRITE} a.ts`,
  ])('guard-fewer-questions/AC-11: `%s` passes', (command) => {
    expect(judge(command)).toStrictEqual(PASSES);
  });

  test.each([
    WRITE,
    `${WRITE} .`,
    `${WRITE} src`,
    `${WRITE} 'src/*.ts'`,
    `${WRITE} src/*.ts`,
    `${WRITE} src/{a,b}.ts`,
    `${WRITE} nope.ts`,
    `${WRITE} link.ts`,
    `${WRITE} --config x src/a.ts`,
    `${WRITE} --plugin=x src/a.ts`,
    `${WRITE} --log-level warn src/a.ts`,
    `cd src; ${WRITE} a.ts`,
    `git ls-files | xargs ${WRITE} src/a.ts`,
    'find . -name a.ts -exec prettier --write {} \\;',
    `${WRITE} $X`,
  ])('guard-fewer-questions/AC-12: `%s` asks as before', (command) => {
    expect(shown(command)).toStrictEqual(asks(REWRITE));
  });

  test.each([
    'find src -name x -execdir prettier --write a.ts \\;',
    'find src -name x -okdir prettier --write a.ts \\;',
    'find src -name x -execdir pnpm exec prettier --write a.ts \\;',
  ])('guard-fewer-questions/AC-33: `%s` asks as before', (command) => {
    expect(shown(command)).toStrictEqual(asks(REWRITE));
  });
});

const AWAY = path.join(away, 'x.ts');
const inGit = (file: string) => [
  `${file} is inside a .git directory: hooks and config are not edited (#5)`,
  `${file} is inside .git: hooks and config are not edited (#5)`,
];
const AS_EDIT: readonly (readonly [file: string, texts: readonly string[]])[] = [
  ['src/web/routeTree.gen.ts', ['src/web/routeTree.gen.ts is generated: run the script that makes it (#15)']],
  ['src/api/db/schema.ts', ['src/api/db/schema.ts is generated: run the script that makes it (#15)']],
  [MIGRATION, [`${MIGRATION} is a committed migration: never change it, make a new one (#16)`]],
  [AWAY, [outsideText(AWAY)]],
  ['outlink/x.ts', [outsideText('outlink/x.ts')]],
  ['.git/config', inGit('.git/config')],
  ['.env', [SECRETS]],
];

const SETTINGS = z
  .object({ permissions: z.object({ ask: z.array(z.string()), deny: z.array(z.string()) }) })
  .parse(JSON.parse(readFileSync(path.resolve('starter/.claude/settings.json'), 'utf8')));
const EDIT_RULES = [...SETTINGS.permissions.ask, ...SETTINGS.permissions.deny].flatMap((rule) => {
  const pattern = /^Edit\((.*)\)$/.exec(rule)?.[1];
  return pattern === undefined ? [] : [pattern];
});

/** A file that each `Edit` pattern of the settings covers. A new pattern gets one here. */
const COVERED: Readonly<Record<string, string>> = {
  '.env': '.env',
  '.env.*': '.env.local',
  '.github/**': '.github/workflows/ci.yml',
  '.claude/hooks/**': '.claude/hooks/x.mjs',
  '.claude/settings.json': '.claude/settings.json',
  'package.json': 'package.json',
  'pnpm-lock.yaml': 'pnpm-lock.yaml',
};

/** The file in the root and, for a pattern without a `/`, one in a subfolder and one in other capitals. */
function coveredBy(pattern: string): string[] {
  const file = COVERED[pattern];
  if (file === undefined) return [];
  return pattern.includes('/') ? [file] : [file, `deeper/${file}`, file.toUpperCase()];
}

describe('prettier --write on a file that Edit does not change freely', () => {
  test.each(AS_EDIT)('guard-fewer-questions/AC-13: %s is refused with the text of Edit', (file, texts) => {
    expect([...new Set(edit(file).deny)]).toEqual(expect.arrayContaining([...texts]));
    expect(judge(`${WRITE} ${file}`).deny).toEqual(expect.arrayContaining([...texts]));
  });

  test('guard-fewer-questions/AC-14: the settings have rules for Edit', () => {
    expect(EDIT_RULES.length).toBeGreaterThanOrEqual(7);
  });

  test.each(EDIT_RULES)('guard-fewer-questions/AC-14: a file that Edit(%s) covers does not pass', (pattern) => {
    const files = coveredBy(pattern);
    expect(files, `no file for ${pattern}`).not.toStrictEqual([]);
    for (const file of files) {
      put(root, file, file === 'package.json' ? STARTER_MANIFEST : 'x\n');
      expect(verdictOf(judge(`${WRITE} ${file}`)), file).not.toBe('pass');
    }
  });

  // [what is written, what the question names, the question of Edit when it may stand there instead]
  test.each([
    [path.join(temp, 'x.ts'), 'x.ts', null],
    ['.claude/hooks/x.mjs', '.claude/hooks/x.mjs', hooksText('.claude/hooks/x.mjs')],
    ['.claude/settings.json', '.claude/settings.json', hooksText('.claude/settings.json')],
    ['hooklink/x.mjs', 'x.mjs', hooksText('.claude/hooks/x.mjs')],
    ['src/a.ts package.json', 'package.json', null],
    ['src/a.ts src/package.json', 'src/package.json', null],
    ['pnpm-lock.yaml', 'pnpm-lock.yaml', null],
    ['.prettierrc', '.prettierrc', null],
    ['.dotted/a.ts', 'a.ts', null],
    ['../away/inlink/a.ts', 'a.ts', null],
    // A visible name that leads into `.github`: only the real path shows it.
    ['ghlink/x.yml', 'x.yml', null],
  ])('guard-fewer-questions/AC-25: `prettier --write %s` asks', (words, named, ofEdit) => {
    const { deny, ask } = judge(`${WRITE} ${words}`);
    expect(deny).toStrictEqual([]);
    expect(ask).not.toStrictEqual([]);
    const point5 = /^prettier --write changes (.+), which Edit asks about too: confirm$/;
    for (const text of ask) {
      if (text === ofEdit) continue;
      expect(text).toMatch(point5);
      expect(text).toContain(named);
    }
  });

  test('guard-fewer-questions/AC-25: the question names the one file of two that asks', () => {
    expect(shown(`${WRITE} src/a.ts package.json`)).toStrictEqual(asks(changesText('package.json')));
  });
});

// ---------- AC-16 to AC-20, AC-26, AC-34: refused with a route ----------

const SED = [
  'sed -i s/a/b/ a.ts',
  'sed -i.bak s/a/b/ a.ts',
  'sed -ni p a.ts',
  'sed -Ei s/a/b/ a.ts',
  'sed -I s/a/b/ a.ts',
  'sed --in-p s/a/b/ a.ts',
  'sed --i s/a/b/ a.ts',
  'sed --in-place=.bak s/a/b/ a.ts',
  'sed -i s/a/b/ src/*.ts',
  'cp a.ts b.ts && sed -i s/a/b/ b.ts',
  'find . -name x -exec sed -i s/a/b/ {} \\;',
  'git ls-files | xargs sed -i s/a/b/',
  'pnpm exec sed -i s/a/b/ a.ts',
];
const PERL = [
  'perl -pi -e s/a/b/ a.ts',
  'perl -i -pe s/a/b/ a.ts',
  'perl -w -0777pi.bak -e x a.ts',
  'mise exec -- perl -pi -e x a.ts',
  'git ls-files | xargs perl -pi -e x',
  ...['0', '7', '9', 'a', 'c', 'f', 'l', 'n', 'p', 's', 'w'].map((letter) => `perl -${letter}i -e x a.ts`),
];
const HERE = "<<'EOF'\nprint(1)\nEOF";
const PYTHONS = [
  "python3 -c 'print(1)'",
  'python -c x',
  'python3.12 -Ic x',
  'python3 -cx',
  'env python3 -c x',
  'pnpm exec python3 -c x',
  'git ls-files | xargs python3 -c x',
  `python3 ${HERE}`,
  `python3 - ${HERE}`,
  `python3 -u - a.md ${HERE}`,
  'python3 <<< x',
];
const LOOPS = [
  'for f in a b; do echo $f; done',
  'while :; do sleep 1; done',
  'until false; do sleep 1; done',
  'cat a | while read x; do echo $x; done',
  'if true; then for f in a; do cat $f; done; fi',
  'ls; for f in a; do cat $f; done',
];

describe('a change in place', () => {
  test.each(SED)('guard-fewer-questions/AC-16: `%s` is refused', (command) => {
    expect(judge(command).deny).toContain(inPlaceText('sed'));
  });

  test.each(PERL)('guard-fewer-questions/AC-16: `%s` is refused', (command) => {
    expect(judge(command).deny).toContain(inPlaceText('perl'));
  });

  // guard.test.ts refuses these too, but every `sed -i` is refused now, so only the text shows that the path is seen.
  test.each([
    ['src/api/db/schema.ts', 'src/api/db/schema.ts is generated: run the script that makes it (#15)'],
    [MIGRATION, `${MIGRATION} is a committed migration: never change it, make a new one (#16)`],
  ])('guard-fewer-questions/AC-16: `sed -i s/a/b/ %s` keeps the text of that file', (file, text) => {
    const { deny } = judge(`sed -i s/a/b/ ${file}`);
    expect(deny).toContain(text);
    expect(deny).toContain(inPlaceText('sed'));
  });

  test('guard-fewer-questions/AC-16: tester and reviewer get (#36) next to their own refusal', () => {
    expectBoth('sed -i s/a/b/ a.ts', inPlaceText('sed'));
    expectBoth('perl -pi -e x a.ts', inPlaceText('perl'));
  });

  test.each(['sed -n 1p a.ts', 'sed -es/i/x/ a.ts', 'sed -n -e p a.ts', 'echo for f in a'])(
    'guard-fewer-questions/AC-34: `%s` passes',
    (command) => {
      expect(judge(command)).toStrictEqual(PASSES);
    },
  );
});

describe('python with its script in the command', () => {
  test.each(PYTHONS)('guard-fewer-questions/AC-17: `%s` is refused', (command) => {
    expect(judge(command).deny).toContain(PYTHON);
  });

  // The here-document stands on the line of the launcher, not of the command behind it.
  test.each([`pnpm exec python3 ${HERE}`, `mise exec -- python3 - ${HERE}`])(
    'guard-fewer-questions/AC-17: `%s` is refused',
    (command) => {
      expect(judge(command).deny).toContain(PYTHON);
    },
  );

  test('guard-fewer-questions/AC-17: tester and reviewer get (#36) next to their own refusal', () => {
    expectBoth('python3 -c x', PYTHON);
  });

  const noScript = (name: string) => asks(`${name} is not a repo script under the repo's scripts/: confirm`);

  test.each([
    ...[
      'python3 x.py',
      'python3 x.py -c a',
      `python3 x.py ${HERE}`,
      'python3 -m json.tool a.json',
      `python3 -mjson.tool ${HERE}`,
      'echo x | python3 -',
      'python3 --version',
      'python3 -mcProfile x.py',
      'python3 -Werror::DeprecationWarning x.py',
    ].map((command) => [command, asks(unknownText('python3'))] as const),
    ['perl x.pl -i', asks(unknownText('perl'))] as const,
    ['perl -Mstrict -e 1', asks(unknownText('perl'))] as const,
    ['perl -ne print a.ts', asks(unknownText('perl'))] as const,
    ['ruby -i -pe x a.ts', asks(unknownText('ruby'))] as const,
    ['gawk -i inplace x a.ts', asks(unknownText('gawk'))] as const,
    ['sed -finit.sed a.ts', asks('a sed script the guard cannot read to the end: confirm')] as const,
    ['node -e 1', noScript('node -e')] as const,
    ['node /opt/x.mjs', noScript('node /opt/x.mjs')] as const,
    ['env', asks('env without a command lists the environment, which may hold tokens: confirm')] as const,
    ['jq . a.json', asks(unknownText('jq'))] as const,
  ])('guard-fewer-questions/AC-18: `%s` keeps asking', (command, expected) => {
    expect(shown(command)).toStrictEqual(expected);
  });
});

describe('a loop', () => {
  test.each(LOOPS)('guard-fewer-questions/AC-19: `%s` is refused', (command) => {
    expect(shown(command)).toStrictEqual(refused(LOOP));
  });

  test('guard-fewer-questions/AC-19: tester and reviewer get (#36) next to their own refusal', () => {
    expectBoth('for f in a b; do echo $f; done', LOOP);
  });

  const near = (marks: string) =>
    `${marks} next to git, gh, a writer or a launcher is refused: one simple command per call (#12)`;

  test.each([
    ['while :; do git push; done', 'while, do, done'],
    ['for f in a; do rm $f; done', 'for, do, done'],
    ['for f in a; do pnpm lint; done', 'for, do, done'],
  ])('guard-fewer-questions/AC-20: `%s` keeps the text of #12', (command, marks) => {
    const { deny } = judge(command);
    expect(deny).toContain(near(marks));
    expect(deny).not.toContain(LOOP);
  });

  const hides = (marks: string) => `${marks} hides what runs: confirm`;

  test.each([
    ['if [ -f a ]; then echo x; fi', [hides('if, then, fi')]],
    ['case a in a) ls;; esac', [hides('case, esac')]],
    ['{ ls; }', [hides('{, }')]],
    ['! ls', [hides('!')]],
    ['[[ -f a ]]', [hides('[['), unknownText('[[')]],
    ['((i++))', [hides('(('), unknownText('i++')]],
    ['select x in a; do echo $x; done', [hides('select, do, done')]],
    ['read x', [hides('read'), unknownText('read')]],
    ['set -e', [hides('set'), unknownText('set')]],
  ])('guard-fewer-questions/AC-26: `%s` keeps asking', (command, texts) => {
    expect(shown(command)).toStrictEqual(asks(...texts));
  });
});

// ---------- AC-21, AC-22, AC-27: the roles ----------

const CHECKS = [
  'pnpm typecheck',
  'pnpm exec eslint --max-warnings 0 test/a.test.ts',
  'pnpm exec prettier --check test/a.test.ts',
  'pnpm exec eslint src > /dev/null',
];

describe('the checks of the tester', () => {
  test.each([...CHECKS, 'pnpm typecheck > test/typecheck.log'])(
    'guard-fewer-questions/AC-21: tester: `%s` passes',
    (command) => {
      expect(judge(command, 'tester')).toStrictEqual(PASSES);
    },
  );

  test.each([
    'pnpm typecheck --watch',
    'pnpm run typecheck',
    'mise exec -- pnpm typecheck',
    'pnpm lint',
    'pnpm exec tsc --noEmit',
    'pnpm exec eslint --fix test/a.test.ts',
    'pnpm exec eslint --output-file=x test',
    'pnpm exec eslint -c x test',
    'pnpm exec eslint test/*.ts',
    'pnpm exec prettier test/a.test.ts',
    'pnpm exec prettier --write test/a.test.ts',
    'pnpm exec prettier --check --write test/a.test.ts',
    'pnpm exec prettier --check test > src/x',
    'pnpm typecheck > src/x',
    'npx eslint test',
    'node -v',
    'sort a',
    'pnpm new:resource customers --roles user',
    // Behind `--` the `--check` is a file name, and a bare `run test:unit` is not the runner form of the tester.
    'pnpm exec prettier -- --check test/a.test.ts',
    'pnpm run test:unit',
  ])('guard-fewer-questions/AC-22: tester: `%s` stays refused', (command) => {
    expect(judge(command, 'tester').deny.join('\n')).toContain('(#17)');
  });

  // eslint loads a formatter that is named by a path, so that would run a file of choice.
  test.each([
    'pnpm exec eslint --format=./test/x.mjs test',
    'pnpm exec eslint --format ./test/x.mjs test',
    'pnpm exec eslint -f ./test/x.mjs test',
    'pnpm exec eslint -f./test/x.mjs test',
    'pnpm exec eslint --format=/tmp/x.mjs test',
  ])('guard-fewer-questions/AC-36: tester: `%s` stays refused', (command) => {
    expect(judge(command, 'tester').deny.join('\n')).toContain('(#17)');
  });

  test('guard-fewer-questions/AC-36: tester: `pnpm exec eslint --format=json test/a.test.ts` passes', () => {
    expect(judge('pnpm exec eslint --format=json test/a.test.ts', 'tester')).toStrictEqual(PASSES);
  });

  test.each([...CHECKS, 'pnpm test:unit', 'node -v', 'cut -c1 a', 'sort a', NEW])(
    'guard-fewer-questions/AC-27: reviewer: `%s` stays refused',
    (command) => {
      expect(judge(command, 'reviewer').deny.join('\n')).toContain('(#20)');
    },
  );
});

// ---------- AC-24: the entry point ----------

describe('through the entry point', () => {
  const FILES_OF_ENTRY = { 'a.ts': 'x\n' };

  test.each([
    ['sed -i s/a/b/ a.ts', { verdict: 'deny', reason: `guard: ${inPlaceText('sed')}\n` }],
    ['node -v', ALLOW],
    ['sort -o b a', { verdict: 'ask', reason: listText('sort') }],
  ])('guard-fewer-questions/AC-24: `%s`', async (command, expected) => {
    expect(await hook(box.repository(FILES_OF_ENTRY), command)).toStrictEqual(expected);
  });
});
