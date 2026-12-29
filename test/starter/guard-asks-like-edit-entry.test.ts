// Spec guard-asks-like-edit (docs/template/specs/guard-asks-like-edit.md), AC-16 to AC-18: the entry point of the guard
// on a real repository, and the list of tracked files behind a pattern of git. The other criteria are in
// guard-asks-like-edit.test.ts.
import { afterAll, describe, expect, test, vi } from 'vitest';

import { decide } from '../../starter/hooks/guard.mjs';
import { ALLOW, hook, put, sandbox } from '../support/guard-entry.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const editText = (file: string) => `this changes ${file}, which Edit asks about too: confirm`;
const npxText = (name: string) => `npx can fetch ${name} as a package: confirm`;
const findText = (program: string) =>
  `${program} under find -execdir or -okdir writes in the folder of each file: confirm`;
const RESET = 'git restore on the whole tree discards every local change: confirm';

const TRACKED = {
  'package.json': '{}\n',
  'pnpm-lock.yaml': 'x\n',
  'src/package.json': '{}\n',
  'src/a.ts': 'x\n',
  'src/web/routeTree.gen.ts': 'x\n',
  'test/a.test.ts': 'x\n',
  '.github/x.yml': 'x\n',
  'docs/a.md': 'x\n',
  'logs/a.log': 'x\n',
};
const WITH_BRACKETS = { ...TRACKED, 'src/[id]/package.json': '{}\n' };
// Names that only the list of tracked files can give: no pattern below matches a name in the root.
const WITH_NESTED = { ...TRACKED, 'web/Package.JSON': '{}\n', 'web/sub/pnpm-lock.yaml': 'x\n' };

const box = sandbox();
afterAll(() => {
  box.remove();
});

const run = (command: string) => hook(box.repository(TRACKED), command);
const asked = (reason: string) => ({ verdict: 'ask', reason });
const denied = (reason: string) => ({ verdict: 'deny', reason: `guard: ${reason}\n` });
const bashOf = (command: string) => ({ tool_name: 'Bash', tool_input: { command } });
const asks = (...texts: string[]) => ({ deny: [], ask: texts });

/** A fake environment on a real folder, without a list of tracked files. */
function fakeEnv() {
  const root = box.folder();
  put(root, 'package.json', '{}\n');
  return { root, cwd: root, tmp: '/nonexistent-tmp', migrations: () => [], branch: () => 'feat/x' };
}

describe('the three questions through the entry point', () => {
  test.each([
    ['echo x > package.json', editText('package.json')],
    ['npx cat a', npxText('cat')],
    ['find src test -execdir touch y \\;', findText('touch')],
  ])('guard-asks-like-edit/AC-16: `%s` is a question, each text once', async (command, text) => {
    expect(await run(command)).toStrictEqual(asked(text));
  });

  test('guard-asks-like-edit/AC-16: `npx git push origin main` is refused', async () => {
    const bare = await run('git push origin main');
    expect(bare.verdict).toBe('deny');
    expect(await run('npx git push origin main')).toStrictEqual(bare);
  });
});

describe('a pattern that git expands', () => {
  test.each([
    ["git restore '*.json'", 'package.json'],
    ["git restore '[p]ackage.json'", 'package.json'],
    ["git checkout -- 'P*.JSON'", 'package.json'],
    ["git restore 'src/*.json'", 'src/package.json'],
    ["git restore 'src*json'", 'src/package.json'],
    ["cd src && git restore '*.json'", 'src/package.json'],
    ["git checkout main -- '*.yml'", '.github/x.yml'],
  ])('guard-asks-like-edit/AC-17: `%s` asks with %s', async (command, file) => {
    expect(await run(command)).toStrictEqual(asked(editText(file)));
  });

  test.each([
    ["git restore 'web/*.json'", 'web/Package.JSON'],
    ["git restore 'web*yaml'", 'web/sub/pnpm-lock.yaml'],
  ])('guard-asks-like-edit/AC-17: `%s` asks with the tracked %s', async (command, file) => {
    expect(await hook(box.repository(WITH_NESTED), command)).toStrictEqual(asked(editText(file)));
  });

  // In a repository of its own: `src/[id]` sorts before `src/package.json` and would change the first match above.
  test('guard-asks-like-edit/AC-17: a path with brackets, typed out, asks and names that file', async () => {
    const repository = box.repository(WITH_BRACKETS);
    expect(await hook(repository, "git restore 'src/[id]/package.json'")).toStrictEqual(
      asked(editText('src/[id]/package.json')),
    );
  });

  test('guard-asks-like-edit/AC-17: when `git ls-files` fails, the names in the root still count', async () => {
    const repository = box.repository(TRACKED);
    put(repository, '.git/index', 'not an index\n');
    expect(await hook(repository, "git restore '*.json'")).toStrictEqual(asked(editText('package.json')));
  });

  test.each(["git restore '*.json'", "git restore 'package\\.json'"])(
    'guard-asks-like-edit/AC-17: `%s` asks without a list of tracked files',
    (command) => {
      expect(decide(bashOf(command), fakeEnv())).toStrictEqual(asks(editText('package.json')));
    },
  );

  /** The environment with a list of tracked files that counts how often it is read. */
  function counted() {
    const askedFiles = vi.fn(() => ['src/package.json']);
    return { askedFiles, counting: { ...fakeEnv(), askedFiles } };
  }

  test.each(["git restore 'src/*.json' 'src*json'", "git restore 'src/*.json' && git rm 'src*json'"])(
    'guard-asks-like-edit/AC-17: `%s` reads the tracked files once',
    (command) => {
      const { askedFiles, counting } = counted();
      const { deny, ask } = decide(bashOf(command), counting);
      expect(deny).toStrictEqual([]);
      expect([...new Set(ask)]).toStrictEqual([editText('src/package.json')]);
      expect(askedFiles).toHaveBeenCalledTimes(1);
    },
  );

  test('guard-asks-like-edit/AC-17: `git restore package.json` asks without reading the tracked files', () => {
    const { askedFiles, counting } = counted();
    expect(decide(bashOf('git restore package.json'), counting)).toStrictEqual(asks(editText('package.json')));
    expect(askedFiles).not.toHaveBeenCalled();
  });

  test.each([
    "git restore '*.md'",
    "git restore 'docs/*.json'",
    "git checkout -- 'docs/*'",
    "git rm 'logs/*.log'",
    "git add '*.json'",
  ])('guard-asks-like-edit/AC-18: `%s` passes', async (command) => {
    expect(await run(command)).toStrictEqual(ALLOW);
  });

  test.each([
    [
      "git restore 'src/*.ts'",
      denied('src/*.ts can match src/web/routeTree.gen.ts, which is protected (#5, #15, #16)'),
    ],
    ['git restore src', denied('src/web/routeTree.gen.ts is generated: run the script that makes it (#15)')],
    [
      "git restore ':(glob)**/package.json'",
      denied('git restore with pathspec magic (:...) or --pathspec-from-file hides the paths (#12)'),
    ],
    ['git restore .', asked(RESET)],
  ])('guard-asks-like-edit/AC-18: `%s` keeps its verdict', async (command, expected) => {
    expect(await run(command)).toStrictEqual(expected);
  });
});
