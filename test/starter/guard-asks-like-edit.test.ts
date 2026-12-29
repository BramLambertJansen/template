// Spec guard-asks-like-edit (docs/template/specs/guard-asks-like-edit.md): the guard of an app asks where Edit asks,
// before a launcher that can fetch a package, and before `find` writes in the folder of each file. The folders are real,
// so that a file, a folder and a link are what they are; the rest of the environment is fake. AC-16 to AC-18 are in
// guard-asks-like-edit-entry.test.ts.
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { decide } from '../../starter/hooks/guard.mjs';
import { put } from '../support/guard-entry.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

// ---------- the texts of the spec, and the ones of today ----------

const editText = (file: string) => `this changes ${file}, which Edit asks about too: confirm`;
const npxText = (name: string, launcher = 'npx') => `${launcher} can fetch ${name} as a package: confirm`;
const miseText = (tool: string) => `mise exec can install ${tool} first: confirm`;
const findText = (program: string) =>
  `${program} under find -execdir or -okdir writes in the folder of each file: confirm`;

const hooksText = (file: string) => `${file} holds the agent's hooks or settings: confirm the change`;
const unknownText = (program: string) => `${program} is not on the guard's allow-list: confirm`;
const scriptText = (command: string) => `${command} is not a script the guard knows by name: confirm`;
const changesText = (file: string) => `prettier --write changes ${file}, which Edit asks about too: confirm`;
const GH = 'a glob or variable that can be gh is refused as an argument (#11)';
const NOT_LITERAL = 'unparsable command, refused: command word is not literal (#12)';
const TOOL_NAME = 'a tool name of `mise exec` has $, a glob or a brace: write it literally (#12)';

// ---------- the repository ----------

const MIGRATION = 'db/migrations/20260101000000_init.sql';
const FILES = [
  ...['a', 'b', 'x', 'a.ts', 'a.json', 'package.json', 'pnpm-lock.yaml', 'src/a.ts', 'src/b', 'src/package.json'],
  ...['.github/x.yml', '.claude/hooks/x.mjs', '.claude/settings.json', '.git/config', MIGRATION],
  ...['logs/x.log', 'test/a.test.ts', 'scripts/kit/new-resource.mjs'],
];

const top = realpathSync(mkdtempSync(path.join(tmpdir(), 'guard-like-edit-')));
const root = path.join(top, 'app');
const temp = path.join(top, 'temp');
for (const file of FILES) put(root, file, 'x\n');
put(temp, 'x', 'x\n');
symlinkSync('.github', path.join(root, 'ghlink'));
symlinkSync('package.json', path.join(root, 'pkglink'));
afterAll(() => {
  rmSync(top, { recursive: true, force: true });
});

const env = {
  root,
  cwd: root,
  tmp: temp,
  migrations: () => [MIGRATION],
  branch: () => 'feat/x',
  scripts: () => ({ lint: 'eslint .' }),
};

function judge(command: string, role?: string) {
  const agent = role === undefined ? {} : { agent_type: role };
  return decide({ tool_name: 'Bash', tool_input: { command }, ...agent }, env);
}

/** What gets seen: with a refusal no question of the same line is shown. Each text once, in a fixed order. */
function shown(command: string, role?: string) {
  const { deny, ask } = judge(command, role);
  return deny.length > 0 ? { deny: [...new Set(deny)].sort(), ask: [] } : { deny: [], ask: [...new Set(ask)].sort() };
}

const PASSES = { deny: [], ask: [] };
const asks = (...texts: string[]) => ({ deny: [], ask: [...texts].sort() });
const refused = (...texts: string[]) => ({ deny: [...texts].sort(), ask: [] });

// ---------- AC-1 to AC-6: files that Edit asks about ----------

const WRITES: readonly (readonly [command: string, ...files: string[]])[] = [
  ['echo x > package.json', 'package.json'],
  ['cp a.ts src/package.json', 'src/package.json'],
  ['cp package.json src/', 'src/package.json'],
  ['cp a.ts .github/', '.github/a.ts'],
  ['mv package.json x', 'package.json'],
  ['rm -rf .github', '.github'],
  ['echo x | tee -a pnpm-lock.yaml', 'pnpm-lock.yaml'],
  ['touch PACKAGE.JSON', 'PACKAGE.JSON'],
  ['ln -s package.json y', 'package.json'],
  ['cd src && echo x > ../package.json', 'package.json'],
  ['mise exec node@22 -- cp a.ts package.json', 'package.json'],
  ['echo x > .GITHUB/x.yml', '.GITHUB/x.yml'],
  ["find .github -name '*.yml' -exec sed -n 1,20p {} \\;", '.github'],
  ['touch package.json pnpm-lock.yaml', 'package.json', 'pnpm-lock.yaml'],
];

const GIT_WRITES: readonly (readonly [command: string, file: string])[] = [
  ['git checkout -- package.json', 'package.json'],
  ['git checkout main -- src/package.json', 'src/package.json'],
  ['git restore package.json', 'package.json'],
  ['git restore --staged package.json', 'package.json'],
  ['git rm --cached package.json', 'package.json'],
  ['git mv package.json x', 'package.json'],
  ['git rm -r .github', '.github'],
];

describe('a shell write to a file that Edit asks about', () => {
  test.each(WRITES)('guard-asks-like-edit/AC-1: `%s` asks', (command, ...files) => {
    expect(shown(command)).toStrictEqual(asks(...files.map(editText)));
  });

  test.each(GIT_WRITES)('guard-asks-like-edit/AC-2: `%s` asks', (command, file) => {
    expect(shown(command)).toStrictEqual(asks(editText(file)));
  });

  test.each([
    ['cp a.ts ghlink/x.yml', '.github/x.yml'],
    ['echo x > pkglink', 'package.json'],
  ])('guard-asks-like-edit/AC-3: `%s` asks with the real path', (command, file) => {
    expect(shown(command)).toStrictEqual(asks(editText(file)));
  });
});

const SETTINGS = z
  .object({ permissions: z.object({ ask: z.array(z.string()) }) })
  .parse(JSON.parse(readFileSync(path.resolve('starter/.claude/settings.json'), 'utf8')));
const ASK_RULES = SETTINGS.permissions.ask.flatMap((rule) => {
  const pattern = /^Edit\((.*)\)$/.exec(rule)?.[1];
  return pattern === undefined ? [] : [pattern];
});

/** A file that each `Edit` pattern under `ask` covers, and the question for it. A new pattern gets one here. */
const COVERED: Readonly<Record<string, readonly [file: string, text: (file: string) => string]>> = {
  '.github/**': ['.github/workflows/ci.yml', editText],
  '.claude/hooks/**': ['.claude/hooks/x.mjs', hooksText],
  '.claude/settings.json': ['.claude/settings.json', hooksText],
  'package.json': ['package.json', editText],
  'pnpm-lock.yaml': ['pnpm-lock.yaml', editText],
};

/** The file in the root and, for a pattern without a `/`, one in a subfolder and one in other capitals. */
function coveredBy(pattern: string) {
  const covered = COVERED[pattern];
  if (covered === undefined) return [];
  const [file, text] = covered;
  const files = pattern.includes('/') ? [file] : [file, `deeper/${file}`, file.toUpperCase()];
  return files.map((name) => [name, text(name)] as const);
}

describe('the Edit rules of the settings', () => {
  test('guard-asks-like-edit/AC-4: the settings have rules under ask for Edit', () => {
    expect(ASK_RULES.length).toBeGreaterThanOrEqual(5);
  });

  test.each(ASK_RULES)('guard-asks-like-edit/AC-4: a shell write to what Edit(%s) covers asks once', (pattern) => {
    const files = coveredBy(pattern);
    expect(files, `no file for ${pattern}`).not.toStrictEqual([]);
    for (const [file, text] of files) {
      expect.soft(shown(`echo x > ${file}`), `echo x > ${file}`).toStrictEqual(asks(text));
      expect.soft(shown(`rm ${file}`), `rm ${file}`).toStrictEqual(asks(text));
    }
  });
});

describe('what reads, or writes elsewhere', () => {
  test.each([
    'cat package.json',
    'cp package.json x.json',
    'cp .github/x.yml x',
    'cat package.json > "$TMPDIR/package.json"',
    'git add package.json .github',
    'git diff package.json',
    'echo x > my-package.json',
    'echo x > package.json.bak',
    'echo x > .githubx',
    'echo x > src/.github/x',
  ])('guard-asks-like-edit/AC-5: `%s` passes', (command) => {
    expect(shown(command)).toStrictEqual(PASSES);
  });

  test.each(['package.json', '.github/x.yml'])(
    'guard-asks-like-edit/AC-6: the guard has no question for Edit on %s',
    (file) => {
      expect(decide({ tool_name: 'Edit', tool_input: { file_path: file } }, env)).toStrictEqual(PASSES);
    },
  );

  test('guard-asks-like-edit/AC-6: `pnpm exec prettier --write package.json` keeps its one question', () => {
    const { deny, ask } = judge('pnpm exec prettier --write package.json');
    expect(deny).toStrictEqual([]);
    expect(ask).toStrictEqual([changesText('package.json')]);
  });
});

// ---------- AC-7 to AC-11: launchers that can fetch a package ----------

const FETCHES: readonly (readonly [command: string, name: string])[] = [
  ['npx cat a', 'cat'],
  ['npx -y ls', 'ls'],
  ['npx -- cat a', 'cat'],
  ['npx --no-install cat a', 'cat'],
  ['npx pnpm lint', 'pnpm'],
  ['npx git status', 'git'],
  ['pnpx cat a', 'cat'],
  ['pnpx eslint src', 'eslint'],
  ['npx user/eslint .', 'user/eslint'],
  ['npx ./eslint src', './eslint'],
  ['npx ESLINT src', 'ESLINT'],
  ['npx timeout 5 eslint src', 'timeout'],
  ['pnpm exec npx cat a', 'cat'],
  ['timeout 5 npx cat a', 'cat'],
  ['git ls-files | xargs npx cat', 'cat'],
];

describe('npx and pnpx', () => {
  test.each(FETCHES)('guard-asks-like-edit/AC-7: `%s` asks', (command, name) => {
    const launcher = command.startsWith('pnpx ') ? 'pnpx' : 'npx';
    expect(shown(command)).toStrictEqual(asks(npxText(name, launcher)));
  });

  test.each([
    ['npx tsx a.ts', 'tsx'],
    ['npx eslint@8 src', 'eslint@8'],
  ])('guard-asks-like-edit/AC-7: `%s` has it next to its question of now', (command, name) => {
    expect(shown(command)).toStrictEqual(asks(npxText(name), unknownText(name)));
  });

  test.each([
    'npx eslint src',
    'npx --yes tsc --noEmit',
    'npx vitest run',
    'npx playwright test',
    'npx prettier --check a.ts',
    'npx vite build',
    'git ls-files | xargs npx prettier --check',
  ])('guard-asks-like-edit/AC-8: `%s` passes', (command) => {
    expect(shown(command)).toStrictEqual(PASSES);
  });
});

const MANIFEST = z.object({
  dependencies: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});
const INSTALLED = z.object({
  name: z.string(),
  bin: z.union([z.string(), z.record(z.string(), z.string())]).optional(),
});

/** The commands of the installed packages that `starter/package.json` names. */
function binsOfStarter(): string[] {
  const manifest = MANIFEST.parse(JSON.parse(readFileSync(path.resolve('starter/package.json'), 'utf8')));
  const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
  return names.flatMap((name) => {
    const file = path.resolve('node_modules', name, 'package.json');
    if (!existsSync(file)) return [];
    const { bin } = INSTALLED.parse(JSON.parse(readFileSync(file, 'utf8')));
    if (bin === undefined) return [];
    return typeof bin === 'string' ? [path.basename(name)] : Object.keys(bin);
  });
}

describe('the names behind npx that pass', () => {
  test.each(['eslint', 'tsc', 'vitest', 'playwright', 'prettier', 'vite'])(
    'guard-asks-like-edit/AC-8: %s is a command of a package of the app',
    (name) => {
      expect(binsOfStarter()).toContain(name);
    },
  );
});

const PREFIXES = ['npx', 'npx -y', 'pnpx', 'mise exec ripgrep --', 'mise x node ripgrep@14 --'];
const REFUSED = [
  'git push origin main',
  'git commit --no-verify -m x',
  'gh pr merge 1',
  'rm -rf ..',
  `rm ${MIGRATION}`,
  'cat .env',
  'cp a.ts .git/config',
  'sed -i s/a/b/ a.ts',
  'python3 -c x',
  "bash -c 'ls'",
];
const BEHIND = PREFIXES.flatMap((prefix) => REFUSED.map((command) => [prefix, command] as const));

describe('mise exec', () => {
  test.each([
    ['mise exec ripgrep -- ls', 'ripgrep'],
    ['mise x npm:x@1 -- cat a', 'npm:x@1'],
    ['mise exec node python -- ls', 'python'],
    ['mise exec core:node -- ls', 'core:node'],
    ['mise exec Node -- ls', 'Node'],
    ['mise exec nodejs -- ls', 'nodejs'],
    ['mise exec node@npm:x -- ls', 'node@npm:x'],
    ['mise exec pnpm@a/b -- ls', 'pnpm@a/b'],
  ])('guard-asks-like-edit/AC-9: `%s` asks', (command, tool) => {
    expect(shown(command)).toStrictEqual(asks(miseText(tool)));
  });

  test.each(['mise exec -- pnpm lint', 'mise x node -- ls', 'mise exec node@22 pnpm@12.1.0 -- vitest run'])(
    'guard-asks-like-edit/AC-9: `%s` passes',
    (command) => {
      expect(shown(command)).toStrictEqual(PASSES);
    },
  );
});

describe('the command behind a launcher', () => {
  test.each(BEHIND)('guard-asks-like-edit/AC-10: `%s %s` keeps every refusal', (prefix, command) => {
    const bare = judge(command).deny;
    expect(bare).not.toStrictEqual([]);
    expect(judge(`${prefix} ${command}`).deny).toEqual(expect.arrayContaining(bare));
  });

  test('guard-asks-like-edit/AC-11: `mise x a b c $X -- ls` stays refused', () => {
    expect(shown('mise x a b c $X -- ls')).toStrictEqual(refused(TOOL_NAME));
  });

  test('guard-asks-like-edit/AC-11: `mise exec {}` under xargs stays refused', () => {
    expect(judge('echo a | xargs -I{} mise exec {} -- cat x').deny.join('\n')).toContain('xargs');
  });

  test('guard-asks-like-edit/AC-11: `npx $X` keeps its texts', () => {
    expect(shown('npx $X')).toStrictEqual(refused(GH, NOT_LITERAL));
  });

  test.each([
    ['mise exec ripgrep -- pnpm add zod', [miseText('ripgrep'), scriptText('pnpm add')]],
    ['npx rm package.json', [npxText('rm'), editText('package.json')]],
  ])('guard-asks-like-edit/AC-11: `%s` asks with both questions', (command, texts) => {
    expect(shown(command)).toStrictEqual(asks(...texts));
  });
});

// ---------- AC-12 to AC-14: find -execdir and -okdir ----------

const UNDER: readonly (readonly [command: string, program: string])[] = [
  ['find src -name x -execdir cp y z \\;', 'cp'],
  ['find src -name x -okdir cp y z \\;', 'cp'],
  ['find logs -name x.log -execdir rm {} +', 'rm'],
  ['find src -execdir touch y \\;', 'touch'],
  ['find src -execdir nice touch y \\;', 'touch'],
  ['find src -execdir pnpm exec cp a b \\;', 'cp'],
  ['find src -execdir mise exec node@22 -- touch y \\;', 'touch'],
  ['find src -execdir find . -exec cp a b \\; \\;', 'cp'],
  ['find src -execdir cat {} \\; -exec cp a b \\;', 'cp'],
];

describe('a write under find -execdir or -okdir', () => {
  test.each(UNDER)('guard-asks-like-edit/AC-12: `%s` asks', (command, program) => {
    expect(shown(command)).toStrictEqual(asks(findText(program)));
  });

  test.each([
    'find src -execdir cat {} \\;',
    'find src -execdir ls \\; > a',
    'find src -execdir npx eslint a.ts \\;',
    'find src -exec cp {} "$TMPDIR/" \\;',
    'find logs -name x.log -exec rm {} \\;',
    'cd src; pnpm exec touch y',
  ])('guard-asks-like-edit/AC-13: `%s` passes', (command) => {
    expect(shown(command)).toStrictEqual(PASSES);
  });

  test.each([
    ['cp a /etc/x', ['/etc/x is outside the worktree: destructive writes stay inside it (#18)']],
    ['touch .env', ['secrets and .env files are not read or written (#1)']],
    ['git rm x', ['git and gh under find -exec work on paths and arguments the guard cannot see (#12, #18)']],
    ["sh -c 'cp a b'", ['unparsable command, refused: sh -c runs a text as a command (#12)']],
  ])('guard-asks-like-edit/AC-14: `%s` behind find -execdir stays refused', (body, texts) => {
    expect(shown(`find src -execdir ${body} \\;`)).toStrictEqual(refused(...texts));
  });
});

// ---------- AC-15: the roles ----------

const NOT_FOR_TESTER = [
  'echo x > package.json',
  'npx cat a',
  'mise exec ripgrep -- ls',
  'find test -execdir cp a b \\;',
];

describe('the roles', () => {
  test('guard-asks-like-edit/AC-15: tester: `cat a.ts > test/package.json` asks', () => {
    expect(shown('cat a.ts > test/package.json', 'tester')).toStrictEqual(asks(editText('test/package.json')));
  });

  test.each(NOT_FOR_TESTER)('guard-asks-like-edit/AC-15: tester: `%s` stays refused', (command) => {
    expect(judge(command, 'tester').deny.join('\n')).toContain('(#17)');
  });

  test.each(['cat a.ts > test/package.json', ...NOT_FOR_TESTER])(
    'guard-asks-like-edit/AC-15: reviewer: `%s` stays refused',
    (command) => {
      expect(judge(command, 'reviewer').deny.join('\n')).toContain('(#20)');
    },
  );
});

// ---------- AC-7: the question of the command behind the launcher stays ----------

const STARTER = z
  .object({ scripts: z.record(z.string(), z.string()) })
  .parse(JSON.parse(readFileSync(path.resolve('starter/package.json'), 'utf8')));
const MISE_FORM = 'mise only runs through `mise exec <tool> -- <command>`: confirm';
const noScript = (command: string) => `${command} is not a repo script under the repo's scripts/: confirm`;
const newResource = (command: string) =>
  `node scripts/kit/new-resource.mjs is what pnpm ${command} starts, and that is not a script the guard knows by name: confirm`;

/** The sixteen commands of guard-fewer-questions/AC-35: [command, what `npx` fetches, the question of now]. */
const OWN: readonly (readonly [command: string, name: string, own: string])[] = [
  ['npx pnpm -v', 'pnpm', scriptText('pnpm -v')],
  ['npx -y node --version', 'node', noScript('node --version')],
  ['npx mise ls', 'mise', MISE_FORM],
  ['npx mise which node', 'mise', MISE_FORM],
  ['pnpx node -v', 'node', noScript('node -v')],
  ['npx sort a', 'sort', unknownText('sort')],
  ['npx cut -c1 a', 'cut', unknownText('cut')],
  ['npx tr a b', 'tr', unknownText('tr')],
  ['npx uniq a', 'uniq', unknownText('uniq')],
  ['pnpx sort a', 'sort', unknownText('sort')],
  ['npx --no-install sort a', 'sort', unknownText('sort')],
  ['npx pnpm new:resource customers', 'pnpm', scriptText('pnpm new:resource')],
  ['npx pnpm test:unit src', 'pnpm', 'pnpm test:unit with extra arguments (src): confirm'],
  ['npx node scripts/kit/new-resource.mjs customers', 'node', newResource('new:resource')],
  ['pnpx node scripts/kit/new-resource.mjs customers --roles user', 'node', newResource('new:resource')],
  ['pnpx prettier --write src/a.ts', 'prettier', 'prettier would rewrite files: confirm'],
];

describe('the question of the command behind npx and pnpx', () => {
  test.each(OWN)('guard-asks-like-edit/AC-7: `%s` asks both', (command, name, own) => {
    const launcher = command.startsWith('pnpx ') ? 'pnpx' : 'npx';
    const where = { ...env, scripts: () => STARTER.scripts };
    const { deny, ask } = decide({ tool_name: 'Bash', tool_input: { command } }, where);
    expect(deny).toStrictEqual([]);
    expect([...new Set(ask)].sort()).toStrictEqual([npxText(name, launcher), own].sort());
  });
});
