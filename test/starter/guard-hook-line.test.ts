// Spec starter-guard-commands, part A: one line, one comparison (number 35). The environment is fake; the folder is real,
// so that a folder, a file and a link are what they are. Nothing differs in it, unless a case says so. AC-38 runs the entry
// point on a real repository.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';

import { decide } from '../../starter/hooks/guard.mjs';
import { APP, askText, lineText } from '../support/guard-app.ts';
import { ALLOW, hook, sandbox } from '../support/guard-entry.ts';
import {
  AFTER,
  ALLOWED,
  FREE,
  IN_PLACE,
  NAMED_VARIABLE,
  NOT_AFTER,
  NOT_ON_THE_LIST,
  REFUSED,
} from '../support/guard-line-rows.ts';

const ON_LIST = ['eslint.config.js', 'lefthook.yml', 'mise.toml', 'package.json', 'scripts/kit/commit-msg.mjs'];
const OTHER = ['src/a.ts', 'src/b.ts', 'a', 'a.ts', 'm', 'p', 'x', 'x.tar', 'test/a.test.ts', '.pr-text/m'];

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'guard-line-')));
for (const file of [...ON_LIST, ...OTHER]) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), '{}\n');
}
mkdirSync(path.join(root, 'node_modules/.bin'), { recursive: true });
symlinkSync(path.join(root, 'scripts/kit'), path.join(root, 'link'));
symlinkSync('lefthook-local.yml', path.join(root, 'gone'));
symlinkSync('src/a.ts', path.join(root, '.prettierrc'));
symlinkSync('a.ts', path.join(root, 'src/l'));
/** A folder with a file of the list below `src`. */
const deep = realpathSync(mkdtempSync(path.join(tmpdir(), 'guard-line-deep-')));
mkdirSync(path.join(deep, 'src'));
writeFileSync(path.join(deep, 'src/eslint.config.js'), '{}\n');
const box = sandbox();
vi.setConfig({ testTimeout: 60_000 });
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(deep, { recursive: true, force: true });
  box.remove();
});

const base = { root, cwd: root, tmp: '/nonexistent-line-tmp', migrations: () => [], branch: () => 'feat/x' };
const withDiffers = (names: string[]) => ({
  ...base,
  hooks: () => ({ root, files: () => [...ON_LIST], differs: () => [...names] }),
});
const same = withDiffers([]);

function judge(command: string, env: Parameters<typeof decide>[1], role?: string) {
  const agent = role === undefined ? {} : { agent_type: role };
  return decide({ tool_name: 'Bash', tool_input: { command }, ...agent }, env);
}

const NOTHING = { deny: [], ask: [] };

describe('a commit or push behind a command that is not on the free list', () => {
  test.each(REFUSED)('starter-guard-commands/AC-21: a $sub is refused in `$command`', ({ sub, command, role }) => {
    expect(judge(command, same, role).deny).toContain(lineText(sub));
  });

  const below = {
    ...base,
    root: deep,
    cwd: deep,
    hooks: () => ({ root: deep, files: () => [...ON_LIST, 'src/eslint.config.js'], differs: () => [] }),
  };

  // `src` also holds a generated file, which number 15 guards on its own; only the line text tells the two apart.
  const ABOVE = ['rm -rf src && git commit -m x', 'touch src && git commit -m x'];

  test.each(ABOVE)('starter-guard-commands/AC-21: `%s` is refused above a file of the list that exists', (command) => {
    expect(judge(command, below).deny).toContain(lineText('commit'));
  });

  test.each(ABOVE)('starter-guard-commands/AC-21: `%s` gets no line text without that file', (command) => {
    expect(judge(command, same).deny).not.toContain(lineText('commit'));
  });
});

describe('one line when nothing differs', () => {
  test.each(ALLOWED)('starter-guard-commands/AC-22: `%s` passes', (command) => {
    expect(judge(command, same)).toStrictEqual(NOTHING);
  });

  test('starter-guard-commands/AC-22: the name of a variable asks, as before', () => {
    expect(judge(NAMED_VARIABLE, same)).toStrictEqual({
      deny: [],
      ask: ["setting MSG is not on the guard's list: confirm"],
    });
  });

  test('starter-guard-commands/AC-22: control, the same environment with a changed lefthook.yml asks', () => {
    const differs = withDiffers(['lefthook.yml']);
    expect(judge('git status && git commit -m x', differs).ask).toContain(askText('commit', 'lefthook.yml'));
  });
});

const IN_PLACE_TEXT = 'sed changes a file from the command line here: use Edit, or Write for the whole file (#36)';

describe('sed in place on one line with a commit', () => {
  test.each(IN_PLACE)('starter-guard-commands/AC-22: `%s` is refused since guard-fewer-questions (#36)', (command) => {
    expect(judge(command, same).deny).toStrictEqual([IN_PLACE_TEXT]);
  });
});

// Spec guard-fewer-questions: what newly passes is on no free list. One command of each kind that passes by itself.
const NEWLY_PASSING = [
  'node -v',
  'pnpm -v',
  'mise ls',
  'mise which node',
  'cut -c1 src/a.ts',
  'sort src/a.ts',
  'uniq src/a.ts',
  'tr a b < src/a.ts',
  'pnpm new:resource customers --roles user',
  'pnpm test:unit test/a.test.ts',
  'pnpm exec prettier --write src/a.ts',
];
const BEFORE = [
  ['commit', 'git commit -m x'],
  ['push', 'git push origin HEAD'],
] as const;

describe('a command that newly passes, in front of a commit or push', () => {
  test.each(BEFORE.flatMap(([sub, git]) => NEWLY_PASSING.map((command) => [command, git, sub] as const)))(
    'guard-fewer-questions/AC-23: `%s && %s` is refused (#35)',
    (command, git, sub) => {
      expect(judge(`${command} && ${git}`, same).deny).toContain(lineText(sub));
    },
  );

  test.each([
    'pnpm test:unit && git commit -m x',
    'pnpm exec vitest run a && git commit -m x',
    'prettier --check a && git commit -m x',
  ])('guard-fewer-questions/AC-28: `%s` passes', (command) => {
    expect(judge(command, same)).toStrictEqual(NOTHING);
  });
});

describe('an environment without hooks', () => {
  const COMMANDS: readonly { command: string; role?: string }[] = [
    ...REFUSED,
    ...[...ALLOWED, NAMED_VARIABLE, 'rm -rf src && git commit -m x'].map((command) => ({ command })),
  ];

  test.each(COMMANDS)('starter-guard-commands/AC-23: `$command` gets no text for one line', ({ command, role }) => {
    const out = judge(command, base, role);
    expect(out.deny).not.toContain(lineText('commit'));
    expect(out.deny).not.toContain(lineText('push'));
  });
});

describe('the free list in front of a commit', () => {
  test.each(FREE)('starter-guard-commands/AC-39: `%s` is free and keeps its own verdict', (command) => {
    const out = judge(`${command} && git commit -m x`, same);
    expect(out.deny).not.toContain(lineText('commit'));
    expect(out).toStrictEqual(judge(command, same));
  });

  test.each(NOT_ON_THE_LIST)('starter-guard-commands/AC-39: `%s` is refused in front of a commit', (command) => {
    expect(judge(`${command} && git commit -m x`, same).deny).toContain(lineText('commit'));
  });
});

describe('what stands behind a commit', () => {
  test.each(NOT_AFTER)('starter-guard-commands/AC-40: `%s` is refused', (command) => {
    expect(judge(command, same).deny).toContain(lineText('commit'));
  });

  test.each(AFTER)('starter-guard-commands/AC-40: `%s` passes', (command) => {
    expect(judge(command, same)).toStrictEqual(NOTHING);
  });
});

describe('one line through the entry point, when nothing differs', () => {
  test.concurrent.each([
    'rm -rf src && git commit -m x',
    'gh pr checkout 12 && git commit -m x',
    'git commit -m x | cp x lefthook.yml',
    // The folder of the commit is not there yet: the folder above it decides which worktree it is.
    'mkdir -p newsub/a && cp x lefthook.yml && git -C newsub commit -m x',
  ])('starter-guard-commands/AC-38: `%s` is refused', async (command) => {
    const answer = await hook(box.repository(APP), command);
    expect(answer.verdict, answer.reason).toBe('deny');
    expect(answer.reason).toContain(lineText('commit'));
  });

  test('starter-guard-commands/AC-38: `git add src/a.ts && git commit -m x` passes', async () => {
    expect(await hook(box.repository(APP), 'git add src/a.ts && git commit -m x')).toStrictEqual(ALLOW);
  });
});
