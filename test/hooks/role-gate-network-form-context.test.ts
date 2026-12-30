import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { fresh } from '../rails/path-table-kit.ts';
import { GIT_ENV } from '../support/git-env.ts';

// Spec cloud-netwerkvorm/AC-7: `roleGateContext` reads `sandbox.excludedCommands` from the trusted base, like
// `gates.json`. Chosen field name in the ctx: `networkForms: string[]` (the patterns, e.g. `git push origin HEAD`,
// `git commit *`); `decide` reads it from `ctx.networkForms` (role-gate-network-form.test.ts). A test sets the anchor like
// app-path-table-anchor.test.ts: `vi.stubEnv('RAILS_ANCHOR', <sha>)` on a real temporary repo; outside a hook there is no
// anchor.
const SETTINGS = '.claude/settings.json';
const GATES_TEXT = `${JSON.stringify(fresh())}\n`;
const LIST = ['pnpm pr:merge *', 'git commit *', 'git push origin HEAD', 'gh api *'];
const dirs: string[] = [];

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
}

/** A repo with one commit holding these files (branch feat/x); returns the directory and the SHA of that commit. */
function repoWith(files: Record<string, string>): { dir: string; sha: string } {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'netwerkvorm-context-')));
  dirs.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  write(dir, files);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'anchor');
  git(dir, 'switch', '-q', '-c', 'feat/x');
  return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
}

const settings = (sandbox?: unknown): string => `${JSON.stringify(sandbox === undefined ? {} : { sandbox })}\n`;

/** The ctx list; `unknown` because the field only enters the context with the build (the type does not know it yet). */
function networkForms(dir: string): unknown {
  const ctx: object = roleGateContext(dir, dir);
  return Object.entries(ctx).find(([name]) => name === 'networkForms')?.[1];
}

beforeEach(() => {
  // Outside a hook there is no anchor; a test that wants one sets it itself.
  Reflect.deleteProperty(process.env, 'RAILS_ANCHOR');
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('cloud-netwerkvorm/AC-7 roleGateContext reads sandbox.excludedCommands from the trusted base', () => {
  test('cloud-netwerkvorm/AC-7 in a hook (anchor): the list from the settings file in the anchor', () => {
    const { dir, sha } = repoWith({
      '.claude/gates.json': GATES_TEXT,
      [SETTINGS]: settings({ excludedCommands: LIST, filesystem: { denyRead: ['~/.ssh'] } }),
    });
    vi.stubEnv('RAILS_ANCHOR', sha);

    expect(networkForms(dir)).toStrictEqual(LIST);
  });

  test('cloud-netwerkvorm/AC-7 in a hook the anchor wins over a changed worktree', () => {
    const { dir, sha } = repoWith({
      '.claude/gates.json': GATES_TEXT,
      [SETTINGS]: settings({ excludedCommands: LIST }),
    });
    write(dir, { [SETTINGS]: settings({ excludedCommands: ['curl *'] }) });
    vi.stubEnv('RAILS_ANCHOR', sha);

    expect(networkForms(dir)).toStrictEqual(LIST);
  });

  // cloud-netwerkvorm OV-8 (R-TEST-02): was "gooit roleGateContext"; a missing settings file in the anchor now gives
  // an empty list.
  test('cloud-netwerkvorm/AC-7 in a hook without .claude/settings.json in the anchor roleGateContext gives an empty list, without an error', () => {
    const { dir, sha } = repoWith({ '.claude/gates.json': GATES_TEXT, 'README.md': 'x\n' });
    // The worktree does have one, but the hook reads only the anchor: that has none, so empty.
    write(dir, { [SETTINGS]: settings({ excludedCommands: LIST }) });
    vi.stubEnv('RAILS_ANCHOR', sha);

    expect(networkForms(dir)).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-7 in a hook with a settings file that is not valid JSON roleGateContext throws', () => {
    const { dir, sha } = repoWith({ '.claude/gates.json': GATES_TEXT, [SETTINGS]: '{ this is not json\n' });
    vi.stubEnv('RAILS_ANCHOR', sha);

    expect(() => roleGateContext(dir, dir)).toThrow(SyntaxError);
  });

  test('cloud-netwerkvorm/AC-7 a valid settings file without excludedCommands gives an empty list, without an error', () => {
    const withoutSandbox = repoWith({ '.claude/gates.json': GATES_TEXT, [SETTINGS]: settings() });
    vi.stubEnv('RAILS_ANCHOR', withoutSandbox.sha);
    expect(networkForms(withoutSandbox.dir)).toStrictEqual([]);

    const withoutList = repoWith({
      '.claude/gates.json': GATES_TEXT,
      [SETTINGS]: settings({ filesystem: { denyRead: ['~/.ssh'] } }),
    });
    vi.stubEnv('RAILS_ANCHOR', withoutList.sha);
    expect(networkForms(withoutList.dir)).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-7 outside a hook without remote and base: fallback to the worktree', () => {
    const { dir } = repoWith({ '.claude/gates.json': GATES_TEXT, README: 'x\n' });
    write(dir, { [SETTINGS]: settings({ excludedCommands: LIST }) });

    expect(networkForms(dir)).toStrictEqual(LIST);
  });
});

// Spec rolhek-leerpunten/AC-6: `ctx.localNetworkForms` comes from `CLAUDE_PROJECT_DIR` (the project directory of the
// session), apart from the anchor and the worktree; on a network-form refusal `decide` names the missing patterns of
// the group hit.
const LOCAL = '.claude/settings.local.json';
const ANCHOR_LIST = ['git commit *', 'git push origin HEAD'];
const TEXT6 = 'sandbox.excludedCommands of your local .claude/settings.json and settings.local.json lacks:';
const TAIL6 = 'so this form runs in the sandbox too; the owner updates the main checkout to main';
const REFERENCE6 = '(docs/ENVIRONMENT.md, "Limits of the sandbox") (spec rolhek-leerpunten/AC-6)';
const appendix6 = (patterns: string): string => `; ${TEXT6} ${patterns}, ${TAIL6} ${REFERENCE6}`;
const COMMIT_COMMAND = "printf 'x' > msg.txt && git commit -F msg.txt";

/** A separate project directory (not the repo) with settings.json and optionally settings.local.json. */
function projectWith(files: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'netwerkvorm-project-')));
  dirs.push(dir);
  write(dir, files);
  return dir;
}

/** `localNetworkForms` from the ctx; `unknown` because the type only knows the field after the build. */
function local(dir: string): unknown {
  const ctx: object = roleGateContext(dir, dir);
  return Object.entries(ctx).find(([name]) => name === 'localNetworkForms')?.[1];
}

const gatesConfig = loadConfig(GATES_TEXT);

/** `decide` for the main session with the anchor and (optionally) the local list; the ctx is wider than `Ctx`. */
function decideMainSession(command: string, localList?: readonly string[]) {
  const ctx = {
    root: '/repo',
    cwd: '/repo',
    config: gatesConfig,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    mergeTrusted: true,
    kitTrusted: true,
    networkForms: [...ANCHOR_LIST],
    ...(localList === undefined ? {} : { localNetworkForms: [...localList] }),
  };
  const decision = decide({ tool_name: 'Bash', tool_input: { command } }, ctx);
  return { deny: decision.deny.join('\n') };
}

describe('rolhek-leerpunten/AC-6 roleGateContext reads the local list from CLAUDE_PROJECT_DIR', () => {
  beforeEach(() => {
    Reflect.deleteProperty(process.env, 'CLAUDE_PROJECT_DIR');
  });

  test('rolhek-leerpunten/AC-6 without CLAUDE_PROJECT_DIR (or empty) localNetworkForms is undefined', () => {
    const { dir } = repoWith({ '.claude/gates.json': GATES_TEXT, [SETTINGS]: settings({ excludedCommands: LIST }) });
    expect(local(dir)).toBeUndefined();
    vi.stubEnv('CLAUDE_PROJECT_DIR', '');
    expect(local(dir)).toBeUndefined();
  });

  test('rolhek-leerpunten/AC-6 with CLAUDE_PROJECT_DIR: the union of settings.json and settings.local.json, without duplicates', () => {
    const { dir } = repoWith({
      '.claude/gates.json': GATES_TEXT,
      [SETTINGS]: settings({ excludedCommands: ['curl *'] }),
    });
    const projectDir = projectWith({
      [SETTINGS]: settings({ excludedCommands: ['git commit *', 'git push origin HEAD'] }),
      [LOCAL]: settings({ excludedCommands: ['git push origin HEAD', 'gh api *'] }),
    });
    vi.stubEnv('CLAUDE_PROJECT_DIR', projectDir);

    const list = local(dir);
    expect(Array.isArray(list)).toBe(true);
    expect(list).toHaveLength(3);
    expect(list).toEqual(expect.arrayContaining(['gh api *', 'git commit *', 'git push origin HEAD']));
  });

  test('rolhek-leerpunten/AC-6 a missing settings.local.json or invalid JSON adds nothing and does not throw', () => {
    const { dir } = repoWith({ '.claude/gates.json': GATES_TEXT, [SETTINGS]: settings({ excludedCommands: LIST }) });
    vi.stubEnv('CLAUDE_PROJECT_DIR', projectWith({ [SETTINGS]: settings({ excludedCommands: ['git commit *'] }) }));
    expect(local(dir)).toStrictEqual(['git commit *']);

    vi.stubEnv(
      'CLAUDE_PROJECT_DIR',
      projectWith({ [SETTINGS]: settings({ excludedCommands: ['git commit *'] }), [LOCAL]: '{ this is not json\n' }),
    );
    expect(local(dir)).toStrictEqual(['git commit *']);

    vi.stubEnv('CLAUDE_PROJECT_DIR', projectWith({ [SETTINGS]: '{ broken\n', [LOCAL]: '[[' }));
    expect(local(dir)).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-6 the local list is separate from the anchor and the worktree', () => {
    const { dir, sha } = repoWith({
      '.claude/gates.json': GATES_TEXT,
      [SETTINGS]: settings({ excludedCommands: LIST }),
    });
    vi.stubEnv('RAILS_ANCHOR', sha);
    vi.stubEnv('CLAUDE_PROJECT_DIR', projectWith({ [SETTINGS]: settings({ excludedCommands: ['local only *'] }) }));

    expect(local(dir)).toStrictEqual(['local only *']);
    expect(networkForms(dir)).toStrictEqual(LIST);
  });
});

describe('rolhek-leerpunten/AC-6 decide names the missing patterns of the group hit', () => {
  beforeEach(() => {
    Reflect.deleteProperty(process.env, 'CLAUDE_PROJECT_DIR');
  });

  test('rolhek-leerpunten/AC-6 ticket row: local lacks git commit *, then the text with git commit * follows the refusal', () => {
    const result = decideMainSession(COMMIT_COMMAND, ['git push origin HEAD']);
    expect(result.deny).toContain('Network form:');
    expect(result.deny).toContain(appendix6('git commit *'));
  });

  test('rolhek-leerpunten/AC-6 an empty local list names only the patterns of the group hit (git commit *)', () => {
    const result = decideMainSession(COMMIT_COMMAND, []);
    expect(result.deny).toContain(appendix6('git commit *'));
  });

  test('rolhek-leerpunten/AC-6 end-to-end: ctx from roleGateContext with a project directory without git commit *', () => {
    const { dir } = repoWith({
      '.claude/gates.json': GATES_TEXT,
      [SETTINGS]: settings({ excludedCommands: ANCHOR_LIST }),
    });
    vi.stubEnv(
      'CLAUDE_PROJECT_DIR',
      projectWith({ [SETTINGS]: settings({ excludedCommands: ['git push origin HEAD'] }) }),
    );

    const ctx = { ...roleGateContext(dir, dir), mergeTrusted: true, kitTrusted: true };
    const decision = decide({ tool_name: 'Bash', tool_input: { command: COMMIT_COMMAND } }, ctx);
    expect(decision.deny.join('\n')).toContain(appendix6('git commit *'));
  });

  test('rolhek-leerpunten/AC-6 regression: if the group is in the local list, then no text and still a refusal', () => {
    const result = decideMainSession(COMMIT_COMMAND, ['git commit *', 'git push origin HEAD']);
    expect(result.deny).toContain('Network form:');
    expect(result.deny).not.toContain(TEXT6);
  });

  test('rolhek-leerpunten/AC-6 regression: without localNetworkForms no text and still a refusal', () => {
    const result = decideMainSession(COMMIT_COMMAND);
    expect(result.deny).toContain('Network form:');
    expect(result.deny).not.toContain(TEXT6);
  });

  test('rolhek-leerpunten/AC-6 regression: settings.json has the pattern and settings.local.json is missing, then no text', () => {
    const { dir } = repoWith({
      '.claude/gates.json': GATES_TEXT,
      [SETTINGS]: settings({ excludedCommands: ANCHOR_LIST }),
    });
    vi.stubEnv('CLAUDE_PROJECT_DIR', projectWith({ [SETTINGS]: settings({ excludedCommands: ANCHOR_LIST }) }));

    const ctx = { ...roleGateContext(dir, dir), mergeTrusted: true, kitTrusted: true };
    const decision = decide({ tool_name: 'Bash', tool_input: { command: COMMIT_COMMAND } }, ctx);
    expect(decision.deny.join('\n')).toContain('Network form:');
    expect(decision.deny.join('\n')).not.toContain(TEXT6);
  });
});
