import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// ADR 0045 point 23: check-docs fails when a path in `worktreeIgnore` (.claude/gates.json) is tracked or does not fall
// under `.claude/`. Assumption: the violation has a key with "worktreeIgnore" and a message with the path.
const GATES = ['docs/framework.md', 'scripts/**', 'test/**', '.claude/**'];
const OWNERS = '/docs/framework.md @e\n/scripts/ @e\n/test/ @e\n/.claude/ @e\n';
const SETTINGS = JSON.stringify({
  permissions: { ask: ['Edit(docs/framework.md)', 'Edit(scripts/**)', 'Edit(.claude/**)'] },
});

const ROOTS: string[] = [];

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

function repo(worktreeIgnore: unknown, tracked: string[] = []): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-werkmapnegeer-'));
  ROOTS.push(root);
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': OWNERS,
    '.claude/settings.json': SETTINGS,
    '.claude/gates.json': JSON.stringify({
      jsonGates: {},
      gates: GATES,
      testPaths: ['test/**'],
      writeAccess: { reviewer: [], developer: ['**'] },
      worktreeIgnore,
    }),
  };
  for (const file of tracked) files[file] = 'x\n';
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function found(worktreeIgnore: unknown, tracked: string[] = []) {
  return (await docsViolations(repo(worktreeIgnore, tracked))).filter((violation) =>
    violation.key.includes('worktreeIgnore'),
  );
}

test('worktreeIgnore: valid list under .claude/, nothing tracked: no violation', async () => {
  expect(await found(['.claude/launch.json', '.claude/routines/'])).toStrictEqual([]);
});

test('worktreeIgnore: a tracked file under an ignored path fails, with the path in the message', async () => {
  const violations = await found(['.claude/launch.json'], ['.claude/launch.json']);

  expect(violations.length).toBeGreaterThan(0);
  expect(violations.every((violation) => violation.message.includes('.claude/launch.json'))).toBe(true);
});

test('worktreeIgnore: a tracked file under an ignored directory fails', async () => {
  const violations = await found(['.claude/routines/'], ['.claude/routines/dagelijks.md']);

  expect(violations.length).toBeGreaterThan(0);
});

test.each(['src/', 'scripts/x.mjs', '.mcp.json', 'docs/', '../outside', '.claudeX/y', '.claude'])(
  'worktreeIgnore: path %s does not fall under .claude/ and fails',
  async (path) => {
    const violations = await found([path]);

    expect(violations.length).toBeGreaterThan(0);
    expect(violations.some((violation) => violation.message.includes(path))).toBe(true);
  },
);

test('worktreeIgnore: a path with ../ that escapes through .claude/ fails', async () => {
  expect((await found(['.claude/../src/'])).length).toBeGreaterThan(0);
});

test.each([['broken'], [[1]], [{ a: 1 }]])('worktreeIgnore: invalid form %j fails', async (value) => {
  expect((await found(value)).length).toBeGreaterThan(0);
});
