import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// The setup script of the starter, run with stubs on PATH: `mise` logs its arguments, `claude` answers `--version`.
// The starter and rails/ exist only in the template.
const REPO = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];
const TOO_OLD = (version: string) =>
  `✗ Claude Code ${version} is too old: the minimum is 2.1.314 → update Claude Code\n`;
const UNREADABLE = '✗ Claude Code version unreadable: the minimum is 2.1.314 → run claude --version to see why\n';
/** What the script itself needs: a folder of the system on PATH could hold a real `claude`. */
const TOOLS = ['bash', 'dirname', 'sed', 'sort', 'head'];

function stub(root: string, name: string, body: string) {
  const file = path.join(root, 'bin', name);
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
}

/** Runs the script in a fresh clone; `claude` is the body of its stub, without one there is no `claude` on the path. */
function run(claude?: string) {
  const root = mkdtempSync(path.join(tmpdir(), 'starter-bootstrap-'));
  dirs.push(root);
  for (const folder of ['bin', 'scripts']) mkdirSync(path.join(root, folder));
  cpSync(path.join(REPO, 'starter/scripts/bootstrap.sh'), path.join(root, 'scripts/bootstrap.sh'));
  writeFileSync(path.join(root, 'log'), '');
  for (const tool of TOOLS) symlinkSync(path.join('/usr/bin', tool), path.join(root, 'bin', tool));
  stub(root, 'mise', `printf '%s\\n' "$*" >> "$STUB_LOG"`);
  stub(root, 'bwrap', 'true');
  if (claude !== undefined) stub(root, 'claude', claude);
  const result = spawnSync('bash', [path.join(root, 'scripts/bootstrap.sh')], {
    cwd: root,
    encoding: 'utf8',
    env: { HOME: root, PATH: `${root}/bin`, STUB_LOG: path.join(root, 'log') },
  });
  return { ...result, mise: readFileSync(path.join(root, 'log'), 'utf8') };
}

const answers = (line: string): string => `[[ "\${1:-}" == --version ]] && printf '%s\\n' '${line}'`;

function expectStop(result: ReturnType<typeof run>, message: string) {
  expect(result.stderr).toBe(message);
  expect(result.status).toBe(1);
  expect(result.mise).toBe('');
}

function expectGoesOn(result: ReturnType<typeof run>) {
  expect(result.stderr).toBe('');
  expect(result.stdout).toBe('✓ ready: start the app with pnpm dev\n');
  expect(result.status).toBe(0);
  expect(result.mise).toContain('trust\ninstall\n');
}

afterEach(() => {
  for (const root of dirs.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('the setup script of the starter checks the Claude Code version', () => {
  test('the starter bootstrap stops on Claude Code 2.1.313 with exit 1 and the minimum in its message, before it trusts, installs or changes anything', () => {
    if (!inTemplate(REPO)) return;
    expectStop(run(answers('2.1.313 (Claude Code)')), TOO_OLD('2.1.313'));
  });

  test('the starter bootstrap stops with exit 1 and the minimum in its message on an unreadable version', () => {
    if (!inTemplate(REPO)) return;
    expectStop(run(answers('banana')), UNREADABLE);
    expectStop(run(answers('banana 2.1.400')), UNREADABLE);
  });

  test('the starter bootstrap stops with exit 1 and the minimum in its message when claude --version fails without output', () => {
    if (!inTemplate(REPO)) return;
    expectStop(run('exit 1'), UNREADABLE);
    expectStop(run(`printf 'boom\\n' >&2; exit 1`), UNREADABLE);
  });

  test('the starter bootstrap goes on from Claude Code 2.1.314, and compares by number: 2.1.1000 passes and 2.1.99 does not', () => {
    if (!inTemplate(REPO)) return;
    expectGoesOn(run(answers('2.1.314 (Claude Code)')));
    expectGoesOn(run(answers('2.1.1000 (Claude Code)')));
    expectStop(run(answers('2.1.99 (Claude Code)')), TOO_OLD('2.1.99'));
  });

  test('the starter bootstrap goes on without a message about Claude Code when claude is not on the path', () => {
    if (!inTemplate(REPO)) return;
    expectGoesOn(run());
  });

  // Loaded dynamically: an app has no rails/ folder.
  test('the minimum in the starter bootstrap equals MIN_CLAUDE_VERSION', async () => {
    if (!inTemplate(REPO)) return;
    const { MIN_CLAUDE_VERSION } = await import('../../rails/hooks/lib/claude-version.mjs');
    const script = readFileSync(path.join(REPO, 'starter/scripts/bootstrap.sh'), 'utf8');
    // A whole line: a mention in a comment or a message is not the limit the script compares with.
    expect(script.split('\n')).toContain(`min_claude=${MIN_CLAUDE_VERSION}`);
  });
});
