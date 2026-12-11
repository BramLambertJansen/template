import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { rolhekContext } from '../../rails/hooks/lib/rolhek-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { nieuw } from '../rails/padtabel-kit';

// Spec cloud-netwerkvorm/AC-7: `rolhekContext` reads `sandbox.excludedCommands` from the trusted base, like
// `gates.json`. Chosen field name in the ctx: `netwerkvormen: string[]` (the patterns, e.g. `git push origin HEAD`,
// `git commit *`); `decide` reads it from `ctx.netwerkvormen` (rolhek-netwerkvorm.test.ts). A test sets the anchor like
// app-padtabel-anker.test.ts: `vi.stubEnv('RAILS_ANKER', <sha>)` on a real temporary repo; outside a hook there is no
// anchor.
const SETTINGS = '.claude/settings.json';
const GATES_TEKST = `${JSON.stringify(nieuw())}\n`;
const LIJST = ['pnpm pr:merge *', 'git commit *', 'git push origin HEAD', 'gh api *'];
const dirs: string[] = [];

const GIT_ENV = {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write(dir: string, files: Record<string, string>) {
  for (const [rel, inhoud] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), inhoud);
  }
}

/** A repo with one commit holding these files (branch feat/x); returns the directory and the SHA of that commit. */
function repoMet(files: Record<string, string>): { dir: string; sha: string } {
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
function netwerkvormen(dir: string): unknown {
  const ctx: object = rolhekContext(dir, dir);
  return Object.entries(ctx).find(([naam]) => naam === 'netwerkvormen')?.[1];
}

beforeEach(() => {
  // Outside a hook there is no anchor; a test that wants one sets it itself.
  Reflect.deleteProperty(process.env, 'RAILS_ANKER');
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('cloud-netwerkvorm/AC-7 rolhekContext reads sandbox.excludedCommands from the trusted base', () => {
  test('cloud-netwerkvorm/AC-7 in a hook (anchor): the list from the settings file in the anchor', () => {
    const { dir, sha } = repoMet({
      '.claude/gates.json': GATES_TEKST,
      [SETTINGS]: settings({ excludedCommands: LIJST, filesystem: { denyRead: ['~/.ssh'] } }),
    });
    vi.stubEnv('RAILS_ANKER', sha);

    expect(netwerkvormen(dir)).toStrictEqual(LIJST);
  });

  test('cloud-netwerkvorm/AC-7 in a hook the anchor wins over a changed worktree', () => {
    const { dir, sha } = repoMet({
      '.claude/gates.json': GATES_TEKST,
      [SETTINGS]: settings({ excludedCommands: LIJST }),
    });
    write(dir, { [SETTINGS]: settings({ excludedCommands: ['curl *'] }) });
    vi.stubEnv('RAILS_ANKER', sha);

    expect(netwerkvormen(dir)).toStrictEqual(LIJST);
  });

  // cloud-netwerkvorm OV-8 (R-TEST-02): was "gooit rolhekContext"; a missing settings file in the anchor now gives
  // an empty list.
  test('cloud-netwerkvorm/AC-7 in a hook without .claude/settings.json in the anchor rolhekContext gives an empty list, without an error', () => {
    const { dir, sha } = repoMet({ '.claude/gates.json': GATES_TEKST, 'README.md': 'x\n' });
    // The worktree does have one, but the hook reads only the anchor: that has none, so empty.
    write(dir, { [SETTINGS]: settings({ excludedCommands: LIJST }) });
    vi.stubEnv('RAILS_ANKER', sha);

    expect(netwerkvormen(dir)).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-7 in a hook with a settings file that is not valid JSON rolhekContext throws', () => {
    const { dir, sha } = repoMet({ '.claude/gates.json': GATES_TEKST, [SETTINGS]: '{ this is not json\n' });
    vi.stubEnv('RAILS_ANKER', sha);

    expect(() => rolhekContext(dir, dir)).toThrow(SyntaxError);
  });

  test('cloud-netwerkvorm/AC-7 a valid settings file without excludedCommands gives an empty list, without an error', () => {
    const zonderSandbox = repoMet({ '.claude/gates.json': GATES_TEKST, [SETTINGS]: settings() });
    vi.stubEnv('RAILS_ANKER', zonderSandbox.sha);
    expect(netwerkvormen(zonderSandbox.dir)).toStrictEqual([]);

    const zonderLijst = repoMet({
      '.claude/gates.json': GATES_TEKST,
      [SETTINGS]: settings({ filesystem: { denyRead: ['~/.ssh'] } }),
    });
    vi.stubEnv('RAILS_ANKER', zonderLijst.sha);
    expect(netwerkvormen(zonderLijst.dir)).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-7 outside a hook without remote and base: fallback to the worktree', () => {
    const { dir } = repoMet({ '.claude/gates.json': GATES_TEKST, README: 'x\n' });
    write(dir, { [SETTINGS]: settings({ excludedCommands: LIJST }) });

    expect(netwerkvormen(dir)).toStrictEqual(LIJST);
  });
});

// Spec rolhek-leerpunten/AC-6: `ctx.lokaleNetwerkvormen` comes from `CLAUDE_PROJECT_DIR` (the project directory of the
// session), apart from the anchor and the worktree; on a network-form refusal `decide` names the missing patterns of
// the group hit.
const LOKAAL = '.claude/settings.local.json';
const ANKER_LIJST = ['git commit *', 'git push origin HEAD'];
const TEKST6 = 'sandbox.excludedCommands of your local .claude/settings.json and settings.local.json lacks:';
const STAART6 = 'so this form runs in the sandbox too; the owner updates the main checkout to main';
const VERWIJZING6 = '(docs/ENVIRONMENT.md, "Grens van de sandbox") (spec rolhek-leerpunten/AC-6)';
const aanhangsel6 = (patronen: string): string => `; ${TEKST6} ${patronen}, ${STAART6} ${VERWIJZING6}`;
const COMMIT_COMMANDO = "printf 'x' > msg.txt && git commit -F msg.txt";

/** A separate project directory (not the repo) with settings.json and optionally settings.local.json. */
function projectMet(files: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'netwerkvorm-project-')));
  dirs.push(dir);
  write(dir, files);
  return dir;
}

/** `lokaleNetwerkvormen` from the ctx; `unknown` because the type only knows the field after the build. */
function lokaal(dir: string): unknown {
  const ctx: object = rolhekContext(dir, dir);
  return Object.entries(ctx).find(([naam]) => naam === 'lokaleNetwerkvormen')?.[1];
}

const gatesConfig = loadConfig(GATES_TEKST);

/** `decide` for the main session with the anchor and (optionally) the local list; the ctx is wider than `Ctx`. */
function beslisHoofdsessie(command: string, lokaleLijst?: readonly string[]) {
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
    netwerkvormen: [...ANKER_LIJST],
    ...(lokaleLijst === undefined ? {} : { lokaleNetwerkvormen: [...lokaleLijst] }),
  };
  const besluit = decide({ tool_name: 'Bash', tool_input: { command } }, ctx);
  return { deny: besluit.deny.join('\n') };
}

describe('rolhek-leerpunten/AC-6 rolhekContext reads the local list from CLAUDE_PROJECT_DIR', () => {
  beforeEach(() => {
    Reflect.deleteProperty(process.env, 'CLAUDE_PROJECT_DIR');
  });

  test('rolhek-leerpunten/AC-6 without CLAUDE_PROJECT_DIR (or empty) lokaleNetwerkvormen is undefined', () => {
    const { dir } = repoMet({ '.claude/gates.json': GATES_TEKST, [SETTINGS]: settings({ excludedCommands: LIJST }) });
    expect(lokaal(dir)).toBeUndefined();
    vi.stubEnv('CLAUDE_PROJECT_DIR', '');
    expect(lokaal(dir)).toBeUndefined();
  });

  test('rolhek-leerpunten/AC-6 with CLAUDE_PROJECT_DIR: the union of settings.json and settings.local.json, without duplicates', () => {
    const { dir } = repoMet({
      '.claude/gates.json': GATES_TEKST,
      [SETTINGS]: settings({ excludedCommands: ['curl *'] }),
    });
    const projectDir = projectMet({
      [SETTINGS]: settings({ excludedCommands: ['git commit *', 'git push origin HEAD'] }),
      [LOKAAL]: settings({ excludedCommands: ['git push origin HEAD', 'gh api *'] }),
    });
    vi.stubEnv('CLAUDE_PROJECT_DIR', projectDir);

    const lijst = lokaal(dir);
    expect(Array.isArray(lijst)).toBe(true);
    expect(lijst).toHaveLength(3);
    expect(lijst).toEqual(expect.arrayContaining(['gh api *', 'git commit *', 'git push origin HEAD']));
  });

  test('rolhek-leerpunten/AC-6 a missing settings.local.json or invalid JSON adds nothing and does not throw', () => {
    const { dir } = repoMet({ '.claude/gates.json': GATES_TEKST, [SETTINGS]: settings({ excludedCommands: LIJST }) });
    vi.stubEnv('CLAUDE_PROJECT_DIR', projectMet({ [SETTINGS]: settings({ excludedCommands: ['git commit *'] }) }));
    expect(lokaal(dir)).toStrictEqual(['git commit *']);

    vi.stubEnv(
      'CLAUDE_PROJECT_DIR',
      projectMet({ [SETTINGS]: settings({ excludedCommands: ['git commit *'] }), [LOKAAL]: '{ this is not json\n' }),
    );
    expect(lokaal(dir)).toStrictEqual(['git commit *']);

    vi.stubEnv('CLAUDE_PROJECT_DIR', projectMet({ [SETTINGS]: '{ broken\n', [LOKAAL]: '[[' }));
    expect(lokaal(dir)).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-6 the local list is separate from the anchor and the worktree', () => {
    const { dir, sha } = repoMet({
      '.claude/gates.json': GATES_TEKST,
      [SETTINGS]: settings({ excludedCommands: LIJST }),
    });
    vi.stubEnv('RAILS_ANKER', sha);
    vi.stubEnv('CLAUDE_PROJECT_DIR', projectMet({ [SETTINGS]: settings({ excludedCommands: ['local only *'] }) }));

    expect(lokaal(dir)).toStrictEqual(['local only *']);
    expect(netwerkvormen(dir)).toStrictEqual(LIJST);
  });
});

describe('rolhek-leerpunten/AC-6 decide names the missing patterns of the group hit', () => {
  beforeEach(() => {
    Reflect.deleteProperty(process.env, 'CLAUDE_PROJECT_DIR');
  });

  test('rolhek-leerpunten/AC-6 ticket row: local lacks git commit *, then the text with git commit * follows the refusal', () => {
    const uitslag = beslisHoofdsessie(COMMIT_COMMANDO, ['git push origin HEAD']);
    expect(uitslag.deny).toContain('Network form:');
    expect(uitslag.deny).toContain(aanhangsel6('git commit *'));
  });

  test('rolhek-leerpunten/AC-6 an empty local list names only the patterns of the group hit (git commit *)', () => {
    const uitslag = beslisHoofdsessie(COMMIT_COMMANDO, []);
    expect(uitslag.deny).toContain(aanhangsel6('git commit *'));
  });

  test('rolhek-leerpunten/AC-6 end-to-end: ctx from rolhekContext with a project directory without git commit *', () => {
    const { dir } = repoMet({
      '.claude/gates.json': GATES_TEKST,
      [SETTINGS]: settings({ excludedCommands: ANKER_LIJST }),
    });
    vi.stubEnv(
      'CLAUDE_PROJECT_DIR',
      projectMet({ [SETTINGS]: settings({ excludedCommands: ['git push origin HEAD'] }) }),
    );

    const ctx = { ...rolhekContext(dir, dir), mergeTrusted: true, kitTrusted: true };
    const besluit = decide({ tool_name: 'Bash', tool_input: { command: COMMIT_COMMANDO } }, ctx);
    expect(besluit.deny.join('\n')).toContain(aanhangsel6('git commit *'));
  });

  test('rolhek-leerpunten/AC-6 regression: if the group is in the local list, then no text and still a refusal', () => {
    const uitslag = beslisHoofdsessie(COMMIT_COMMANDO, ['git commit *', 'git push origin HEAD']);
    expect(uitslag.deny).toContain('Network form:');
    expect(uitslag.deny).not.toContain(TEKST6);
  });

  test('rolhek-leerpunten/AC-6 regression: without lokaleNetwerkvormen no text and still a refusal', () => {
    const uitslag = beslisHoofdsessie(COMMIT_COMMANDO);
    expect(uitslag.deny).toContain('Network form:');
    expect(uitslag.deny).not.toContain(TEKST6);
  });

  test('rolhek-leerpunten/AC-6 regression: settings.json has the pattern and settings.local.json is missing, then no text', () => {
    const { dir } = repoMet({
      '.claude/gates.json': GATES_TEKST,
      [SETTINGS]: settings({ excludedCommands: ANKER_LIJST }),
    });
    vi.stubEnv('CLAUDE_PROJECT_DIR', projectMet({ [SETTINGS]: settings({ excludedCommands: ANKER_LIJST }) }));

    const ctx = { ...rolhekContext(dir, dir), mergeTrusted: true, kitTrusted: true };
    const besluit = decide({ tool_name: 'Bash', tool_input: { command: COMMIT_COMMANDO } }, ctx);
    expect(besluit.deny.join('\n')).toContain('Network form:');
    expect(besluit.deny.join('\n')).not.toContain(TEKST6);
  });
});
