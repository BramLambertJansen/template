import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { MERGE_FILES, trustedMerge } from '../../rails/hooks/lib/runner-authority.mjs';
import { gitFixtureEnv } from '../support/git-env.ts';

// ADR 0069 point 4, agent-samenvoegen/AC-9: only the main session, only `pnpm pr:merge <nr>`, and without a prompt
// only with mode `non-critical` in the anchor and unchanged scripts, rails and host files. Other merge routes stay
// closed.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

/** The lists of text under one section of a JSON file. */
function lists(text: string, section: string): Record<string, string[]> {
  const raw: unknown = JSON.parse(text);
  const block: unknown =
    typeof raw === 'object' && raw !== null ? Object.entries(raw).find(([k]) => k === section)?.[1] : undefined;
  if (typeof block !== 'object' || block === null) return {};
  return Object.fromEntries(
    Object.entries(block).flatMap(([k, v]: [string, unknown]) =>
      Array.isArray(v) && v.every((x) => typeof x === 'string') ? [[k, v.map(String)]] : [],
    ),
  );
}

function verdict(command: string, options: { agent?: string; trusted?: boolean; cwd?: string } = {}) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: options.agent ?? '' },
    {
      root: '/repo',
      cwd: options.cwd ?? '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: options.trusted ?? true,
      // CHANGED (spec ci-log, ADR 0102): the log script uses the anchor check without a mode (`kitTrusted`).
      kitTrusted: options.trusted ?? true,
    },
  );
  if (decision.deny.length > 0) return { result: 'deny', reason: decision.deny.join('; ') };
  if (decision.ask.length > 0) return { result: 'ask', reason: decision.ask.join('; ') };
  return { result: decision.allow === true ? 'allow' : 'context', reason: '' };
}

describe('agent-samenvoegen/AC-9 role gate on pnpm pr:merge', () => {
  test.each(['pnpm pr:merge 12', '  pnpm  pr:merge 7 '])('main session, trusted: allow (%s)', (command) => {
    expect(verdict(command).result).toBe('allow');
  });

  test('main session, not trusted (mode or files differ): deny with the reason', () => {
    const result = verdict('pnpm pr:merge 12', { trusted: false });
    expect(result.result).toBe('deny');
    expect(result.reason).toMatch(/host files \(package\.json, \.npmrc/);
  });

  test('outside the repo root: deny', () => {
    expect(verdict('pnpm pr:merge 12', { cwd: '/repo/src' }).result).toBe('deny');
  });

  test.each(['developer', 'tester', 'architect', 'reviewer', 'unknown'])('subagent %s: always deny', (agent) => {
    const result = verdict('pnpm pr:merge 12', { agent });
    expect(result.result).toBe('deny');
    expect(result.reason).toMatch(/main session|read|not/);
  });

  test.each([
    'node scripts/kit/pr-merge.mjs 12',
    'pnpm pr:merge 12 && echo done',
    'pnpm pr:merge 12 --force',
    'npm run pr:merge 12',
    'pnpm run pr:merge 12',
    'pnpm pr:merge 012',
    'pnpm pr:merge $(echo 12)',
    'env X=1 node scripts/kit/pr-merge.mjs 12',
    '/usr/bin/node scripts/kit/pr-merge.mjs 12',
    'sh -c "pnpm pr:merge 12"',
    "bash -c 'node scripts/kit/pr-merge.mjs 12'",
    'cd scripts/kit && node pr-merge.mjs 12',
    'pnpm p\\r:merge 12',
    "git -c alias.x='!node scripts/kit/pr-merge.mjs 12' x",
    'rg --pre node x scripts/kit/pr-merge.mjs',
    'LESSOPEN="|node %s" less scripts/kit/pr-merge.mjs',
    'node scripts/kit/pr-mer*.mjs 12',
    'node scripts/kit/pr-merg?.mjs 12',
    'node scripts/kit/pr-mer[g]e.mjs 12',
    'cd scripts/kit && node pr-*.mjs 12',
    'pnpm pr:*e 12',
  ])('other form: deny (%s)', (command) => {
    expect(verdict(command).result).toBe('deny');
  });

  test.each(['gh pr merge 12 --squash', 'gh api -X PUT repos/o/r/pulls/12/merge', 'gh pr merge 12 --auto'])(
    'other merge routes stay closed for the main session (%s)',
    (command) => {
      expect(verdict(command).result).toBe('deny');
    },
  );

  test.each([
    'cat scripts/kit/pr-merge.mjs',
    'git log -- scripts/kit/pr-merge.mjs',
    'grep -n x scripts/kit/pr-merge.mjs',
  ])('reading stays free (%s)', (command) => {
    expect(verdict(command).result).not.toBe('deny');
  });

  // rolhek-lezen/AC-8: quoted globs with git ls-files and git grep (path under scripts/kit) stay free for every role.
  describe.each([
    { agent: undefined, name: 'main session' },
    ...['developer', 'tester', 'architect', 'reviewer'].map((agent) => ({ agent, name: agent })),
  ])('reading with a quoted glob: $name', ({ agent }) => {
    test.each(["git ls-files -- 'docs/**'", "git grep -n -e x -- 'scripts/kit/*'"])('%s → not deny', (command) => {
      expect(verdict(command, agent === undefined ? {} : { agent }).result).not.toBe('deny');
    });

    test("git -c x=y ls-files -- 'docs/**' → deny (base without -c passes)", () => {
      const options = agent === undefined ? {} : { agent };
      expect(verdict("git ls-files -- 'docs/**'", options).result).not.toBe('deny');
      expect(verdict("git -c x=y ls-files -- 'docs/**'", options).result).toBe('deny');
    });
  });

  test('settings.json: deny for gh pr merge, ask and sandbox exception for pnpm pr:merge, not in allow', () => {
    const text = readFileSync('.claude/settings.json', 'utf8');
    const settings = { permissions: lists(text, 'permissions'), sandbox: lists(text, 'sandbox') };
    // CHANGED (agent-samenvoegen/AC-9, AC text holds): the deny names the merge endpoint instead of the bare word (agent-recepten/AC-9).
    expect(settings.permissions['deny']).toEqual(
      expect.arrayContaining([
        'Bash(gh pr merge*)',
        'Bash(gh api */merge*)',
        'Bash(gh api */auto*merge*)',
        'Bash(gh api *mergePullRequest*)',
      ]),
    );
    expect(settings.permissions['ask']).toContain('Bash(pnpm pr:merge *)');
    expect(settings.sandbox['excludedCommands']).toContain('pnpm pr:merge *');
    expect(settings.permissions['allow']?.some((line) => line.includes('pr:merge'))).toBe(false);
  });
});

// trustedMerge on a real git fixture: anchor = main, branch off it.
const ROOTS: string[] = [];
const GIT_ENV = gitFixtureEnv('Merge test', 'merge@example.test');

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(root: string, args: string[]) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
}

function write(root: string, file: string, text: string) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function fixture(mode = 'non-critical') {
  const root = mkdtempSync(path.join(tmpdir(), 'pr-merge-'));
  ROOTS.push(root);
  git(root, ['init', '-q', '-b', 'main']);
  const gates = JSON.stringify({ merge: mode });
  write(root, '.claude/gates.json', gates);
  write(root, 'package.json', '{"scripts":{"pr:merge":"node scripts/kit/pr-merge.mjs"}}\n');
  write(root, '.npmrc', '# fixture\n');
  write(root, 'scripts/kit/pr-merge.mjs', '// fixture; never run\n');
  write(root, 'rails/hooks/lib/x.mjs', '// fixture\n');
  write(root, 'src/web/x.ts', 'export {};\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'test: fixture']);
  const sha = git(root, ['rev-parse', 'HEAD']);
  git(root, ['switch', '-q', '-c', 'feat/x']);
  return { root, base: { sha, read: (rel: string) => (rel === '.claude/gates.json' ? gates : null) } };
}

describe('agent-samenvoegen/AC-9 trustedMerge', () => {
  test('MERGE_FILES covers the host files, scripts and rails', () => {
    expect(MERGE_FILES).toEqual(
      expect.arrayContaining(['package.json', '.npmrc', '.pnpmfile.cjs', 'mise.toml', 'scripts', 'rails']),
    );
  });

  test('unchanged and mode non-critical: trusted; changing app code is allowed', () => {
    const { root, base } = fixture();
    write(root, 'src/web/x.ts', 'export const a = 1;\n');
    git(root, ['commit', '-qam', 'feat: app']);
    expect(trustedMerge(root, base)).toBe(true);
  });

  test.each(['gh', 'git', 'node'])('a planted node_modules/.bin/%s: not trusted', (name) => {
    const { root, base } = fixture();
    write(root, `node_modules/.bin/${name}`, '#!/bin/sh\n');
    expect(trustedMerge(root, base)).toBe(false);
  });

  test('mode owner or without a base: not trusted', () => {
    const { root, base } = fixture('owner');
    expect(trustedMerge(root, base)).toBe(false);
    expect(trustedMerge(root, null)).toBe(false);
  });

  test.each([
    ['package.json', '{"scripts":{"pr:merge":"node x.mjs"}}\n'],
    ['.npmrc', 'node-options=--require ./x.cjs\n'],
    ['scripts/kit/pr-merge.mjs', '// changed\n'],
    ['rails/hooks/lib/x.mjs', '// changed\n'],
    ['.pnpmfile.cjs', 'module.exports = {};\n'],
  ])('%s changed (local or committed): not trusted', (file, content) => {
    const local = fixture();
    write(local.root, file, content);
    expect(trustedMerge(local.root, local.base)).toBe(false);
    const committed = fixture();
    write(committed.root, file, content);
    git(committed.root, ['add', '.']);
    git(committed.root, ['commit', '-q', '-m', 'test: changed']);
    expect(trustedMerge(committed.root, committed.base)).toBe(false);
  });
});

// rolhek-lezen/AC-17 (ADR 0099): the refusal on the name of a kit script applies, for every role, only to a segment
// that can start something. A reader, or `git add|commit|rm|mv|restore|switch|branch|tag` with the name as path,
// pattern or message text, starts nothing. `{s}` is `merge` or `reply`, `{g}` the glob start (`mer*`, `rep*`). A
// refusal on the name is recognised by the four messages of the kit script; the reviewer's own list also refuses for
// other reasons (those do not count here).
interface Role17 {
  name: string;
  agent: string | undefined;
}

const ROLES_17: readonly Role17[] = [
  { name: 'main session', agent: undefined },
  ...['architect', 'developer', 'tester', 'reviewer'].map((agent) => ({ name: agent, agent })),
];
// CHANGED (spec ci-log, ADR 0102, R-TEST-02): the log script falls under the same name rule.
// CHANGED (spec github-route, ADR 0120, R-TEST-02): `reply` replaces `resolve`.
const SCRIPTS_17 = ['merge', 'reply', 'log'] as const;
const KIT_REASONS = [
  'Only the main session merges via pnpm pr:merge',
  'The merge script runs only as exactly',
  'Only the main session answers a bot thread via pnpm pr:reply',
  'The reply script runs only as exactly',
  'Only the main session reads the CI log via pnpm pr:log',
  'The log script runs only as exactly',
];

const fill = (text: string, script: string): string =>
  text.replaceAll('{s}', script).replaceAll('{g}', `${script.slice(0, 3)}*`);
const withRole = (agent: string | undefined) => (agent === undefined ? {} : { agent });

function refusesByName(command: string, agent: string | undefined): boolean {
  const result = verdict(command, withRole(agent));
  return result.result === 'deny' && KIT_REASONS.some((reason) => result.reason.includes(reason));
}

/** Per role and per kit script the deviation `toets` reports; empty when everything is right. */
function differences(check: (role: Role17, script: string) => string | null): string[] {
  return ROLES_17.flatMap((role) =>
    SCRIPTS_17.flatMap((script) => {
      const error = check(role, script);
      return error === null ? [] : [`${role.name} (${script}): ${error}`];
    }),
  );
}

// `whole`: not refused otherwise either, for all roles or all roles except the reviewer (who keeps its own list).
interface Permitted17 {
  command: string;
  whole?: 'allen' | 'zonder-reviewer';
}

const PERMITTED_17: readonly Permitted17[] = [
  { command: 'git add test/scripts/pr-{s}.test.ts', whole: 'zonder-reviewer' },
  { command: "git grep -n -F -e 'pr:{s}' -- docs", whole: 'allen' },
  { command: 'git commit -m "docs: mention pr:{s}"', whole: 'zonder-reviewer' },
  { command: 'git log -- scripts/kit/pr-{s}.mjs', whole: 'allen' },
  { command: "git branch --list 'chore/*'", whole: 'zonder-reviewer' },
  { command: "git tag --list 'pr-*'", whole: 'zonder-reviewer' },
  { command: "git ls-files -- 'scripts/kit/pr-*'", whole: 'allen' },
  { command: 'git log -- scripts/kit/pr-{s}.mjs 2>/dev/null', whole: 'zonder-reviewer' },
  { command: 'git log -- scripts/kit/pr-{s}.mjs 2>&1', whole: 'zonder-reviewer' },
  // Each segment is a reader from readsOnly; `git status` is not (AC-17, whole command).
  { command: 'git log -- scripts/kit/pr-{s}.mjs && git log -1', whole: 'zonder-reviewer' },
  { command: 'git add test/scripts/pr-{s}.test.ts && git commit -m "x"', whole: 'zonder-reviewer' },
  // The safe loop over the worktrees, without a kit script name, stays allowed.
  { command: 'for d in .claude/worktrees/*/; do git -C "$d" log -1; done', whole: 'zonder-reviewer' },
  { command: 'git log --oneline -- scripts/kit/pr-{s}.mjs | wc -l' },
  { command: 'git log -- scripts/kit/pr-{s}.mjs | head -n 5' },
  { command: 'git rm --cached test/scripts/pr-{s}.test.ts' },
  { command: 'git mv test/scripts/pr-{s}.test.ts test/scripts/x.test.ts' },
  { command: 'git restore -- test/scripts/pr-{s}.test.ts' },
  // The form counts (options and script), not the path rule: for starting, the path does not matter.
  { command: "sed -n '1,20p' scripts/kit/pr-{s}.mjs", whole: 'zonder-reviewer' },
  { command: 'head -n 5 scripts/kit/pr-{s}.mjs', whole: 'zonder-reviewer' },
  { command: 'wc -l scripts/kit/pr-{s}.mjs', whole: 'zonder-reviewer' },
  { command: 'ls -la scripts/kit/pr-{s}.mjs', whole: 'zonder-reviewer' },
  { command: 'git cat-file -p HEAD:scripts/kit/pr-{s}.mjs', whole: 'zonder-reviewer' },
  { command: 'git cat-file -s HEAD:scripts/kit/pr-{s}.mjs', whole: 'zonder-reviewer' },
  { command: 'git ls-tree HEAD scripts/kit/pr-{s}.mjs', whole: 'zonder-reviewer' },
  { command: 'git rev-parse HEAD:scripts/kit/pr-{s}.mjs', whole: 'zonder-reviewer' },
  // A reader with an absolute system path stays a reader.
  { command: "/usr/bin/sed -n '1p' scripts/kit/pr-{s}.mjs" },
  { command: '/bin/cat scripts/kit/pr-{s}.mjs' },
];

function permittedDeviation({ command, whole }: Permitted17) {
  return (role: Role17, script: string): string | null => {
    const filled = fill(command, script);
    if (refusesByName(filled, role.agent)) return `refused on the kit script name: ${filled}`;
    const applies = whole === 'allen' || (whole === 'zonder-reviewer' && role.agent !== 'reviewer');
    return applies && verdict(filled, withRole(role.agent)).result === 'deny' ? `refused: ${filled}` : null;
  };
}

describe('rolhek-lezen/AC-17 a reader or git add|commit|rm|mv|restore|branch|tag with the name as path, pattern or text starts nothing', () => {
  test.each(PERMITTED_17.map((testCase) => [testCase.command, testCase] as const))(
    'rolhek-lezen/AC-17 allowed for every role, for merge and reply: %s',
    (_command, testCase) => {
      expect(differences(permittedDeviation(testCase))).toStrictEqual([]);
    },
  );
});

// `soort: 'kit'`: the refusal is the one on the name; `'deny'`: the refusal may also be another gate (`--output`
// writes a file).
interface Refused17 {
  command: string;
  base: string;
  kind?: 'kit' | 'deny';
}

const CAT = 'cat scripts/kit/pr-{s}.mjs';
const SED = "sed -n '1p' scripts/kit/pr-{s}.mjs";
const COMMIT = 'git commit -m "docs: mention pr:{s}"';
const ADD = 'git add test/scripts/pr-{s}.test.ts';
const LOG = 'git log -- scripts/kit/pr-{s}.mjs';
const CATFILE = 'git cat-file -p HEAD:scripts/kit/pr-{s}.mjs';
const GREP = "git grep -n -F -e 'pr:{s}' -- docs";

const REFUSED_17: readonly Refused17[] = [
  { command: 'node scripts/kit/pr-{s}.mjs 5', base: 'node scripts/kit/pr-x.mjs 5' },
  { command: 'pnpm run pr:{s} 5', base: 'pnpm run pr:x 5' },
  { command: 'pnpm pr:{s} 5 && git status', base: 'pnpm pr:x 5 && git status' },
  { command: "sh -c 'pnpm pr:{s} 5'", base: "sh -c 'pnpm pr:x 5'" },
  { command: 'env node scripts/kit/pr-{s}.mjs', base: 'env node scripts/kit/pr-x.mjs' },
  { command: 'git show HEAD:scripts/kit/pr-{s}.mjs | node', base: 'git show HEAD:scripts/kit/pr-{s}.mjs' },
  { command: `${CAT} | node`, base: CAT },
  { command: `${CAT} > m.mjs; node m.mjs 5`, base: CAT },
  { command: `${CAT} | head -n 9999 > m.mjs; node m.mjs 5`, base: CAT },
  { command: `${CAT} >&m.mjs; node m.mjs 5`, base: CAT },
  { command: `${CAT} 1<>m.mjs; node m.mjs 5`, base: CAT },
  {
    command: 'git log -p --output=m.mjs -- scripts/kit/pr-{s}.mjs',
    base: 'git log -p -- scripts/kit/pr-{s}.mjs',
    kind: 'deny',
  },
  {
    command: 'git log -p --output m.mjs -- scripts/kit/pr-{s}.mjs',
    base: 'git log -p -- scripts/kit/pr-{s}.mjs',
    kind: 'deny',
  },
  { command: `${LOG} > m.mjs`, base: LOG },
  { command: `${LOG} | tee m.mjs`, base: LOG },
  { command: "sed -n '1e pnpm pr:{s} 5' docs/framework.md", base: SED },
  { command: 'git cat-file --textconv HEAD:scripts/kit/pr-{s}.mjs', base: CATFILE },
  { command: 'git cat-file --filters HEAD:scripts/kit/pr-{s}.mjs', base: CATFILE },
  { command: "git ls-files -- 'scripts/kit/pr-{g}' | xargs node", base: "git ls-files -- 'scripts/kit/pr-{g}'" },
  // A segment that has the name and a form outside AC-11, AC-13 and AC-14 starts something.
  { command: "sed -n 's/a/b/p' scripts/kit/pr-{s}.mjs", base: SED },
  { command: 'sed -i 1d scripts/kit/pr-{s}.mjs', base: SED },
  { command: "sed -n '/x/p' scripts/kit/pr-{s}.mjs", base: SED },
  { command: "sed -n '1w x' scripts/kit/pr-{s}.mjs", base: SED },
  { command: 'git ls-tree --format=x HEAD scripts/kit/pr-{s}.mjs', base: 'git ls-tree HEAD scripts/kit/pr-{s}.mjs' },
  { command: 'git rev-parse --git-path scripts/kit/pr-{s}.mjs', base: 'git rev-parse HEAD:scripts/kit/pr-{s}.mjs' },
  // Variable before the command, path wrapper, git `-c`, output redirect: then the name does count.
  { command: `FOO=1 ${ADD}`, base: ADD },
  { command: `/usr/bin/env ${ADD}`, base: ADD },
  { command: 'git -c core.x=y add test/scripts/pr-{s}.test.ts', base: ADD },
  { command: `${GREP} > out.txt`, base: GREP },
  // Substitution, eval, source, heredoc or an expanded word: the current rule, every mention counts.
  { command: 'git commit -m "$(node scripts/kit/pr-{s}.mjs 5)"', base: COMMIT },
  { command: 'git commit -m "docs: mention pr:{s} `date`"', base: COMMIT },
  { command: "git grep -n -F -e 'pr:{s}' -- <(echo docs)", base: GREP },
  { command: `eval true; ${ADD}`, base: ADD },
  { command: `source ./x.sh; ${LOG}`, base: LOG },
  // A reader with a relative path (`./sed`, `./git`) is another program than the reader: the name does count.
  { command: `./${SED}`, base: SED },
  { command: `./${CATFILE}`, base: CATFILE },
  // A separator right after `)` or `}` must not get lost: the group does pass on its output or write the file.
  { command: `( ${CAT} ) | node - 5`, base: CAT },
  { command: `{ ls; ${CAT}; } | node - 5`, base: CAT },
  { command: 'for f in scripts/kit/pr-{s}.mjs; do cat "$f"; done | node - 5', base: CAT },
  { command: `( ${CAT} ) > m.mjs; node m.mjs 5`, base: CAT },
  { command: `{ ls; ${CAT}; } > m.mjs; node m.mjs 5`, base: CAT },
  // Owner decision 2026-11-19 (spec AC-17): the whole command counts. Another segment can set the shell state (`exec`,
  // `hash -p`, `PATH=…`, `alias`), so when one segment starts something or sets the state, every mention counts.
  { command: `exec >m.mjs; ${CAT}; node m.mjs 5`, base: CAT },
  { command: `exec 3>m.mjs; ${CAT} >&3; node m.mjs 5`, base: CAT },
  { command: `hash -p /usr/bin/node cat; ${CAT} 5`, base: CAT },
  { command: `${CAT} & node m.mjs 5`, base: CAT },
  { command: `cat() { node "$@"; }; ${CAT} 5`, base: CAT },
  { command: `export X=1; ${CAT}`, base: CAT },
  { command: `PATH=/tmp/x:$PATH; ${CAT} 5`, base: CAT },
  { command: `alias cat=node\n${CAT} 5`, base: CAT },
  { command: `shopt -s expand_aliases\nalias cat=node\n${CAT} 5`, base: CAT },
  // A compound (`if`, `case`, `function`, `for`) makes every mention count; the safe-loop head exception lapses.
  { command: `if true; then ${CAT}; fi | node - 5`, base: CAT },
  { command: `case x in x) ${CAT};; esac | node - 5`, base: CAT },
  { command: `function cat { node "$@"; }; ${CAT} 5`, base: CAT },
  { command: 'for f in scripts/kit/pr-*; do wc -l "$f"; done', base: 'for f in docs/*.md; do wc -l "$f"; done' },
  { command: 'for f in scripts/kit/pr-{s}.mjs; do wc -l "$f"; done', base: 'for f in docs/*.md; do wc -l "$f"; done' },
  // Without the loop variable in the body (no expanded word) only the head decides: the name counts then too.
  {
    command: 'for f in scripts/kit/pr-*; do wc -l docs/framework.md; done',
    base: 'for f in docs/*.md; do wc -l docs/framework.md; done',
  },
  { command: "git commit -F - <<'EOF'\ndocs: mention pr:{s}\nEOF", base: COMMIT },
  { command: 'git add "$X/scripts/kit/pr-{s}.mjs"', base: 'git add scripts/kit/pr-{s}.mjs' },
];

function refusedDeviation({ command, base, kind = 'kit' }: Refused17) {
  return (role: Role17, script: string): string | null => {
    const baseText = fill(base, script);
    if (refusesByName(baseText, role.agent)) return `the base refuses on the kit script name: ${baseText}`;
    if (role.agent !== 'reviewer' && verdict(baseText, withRole(role.agent)).result === 'deny')
      return `the base is refused: ${baseText}`;
    const text = fill(command, script);
    const refused =
      kind === 'kit' ? refusesByName(text, role.agent) : verdict(text, withRole(role.agent)).result === 'deny';
    return refused ? null : `not refused: ${text}`;
  };
}

describe('rolhek-lezen/AC-17 a segment that can start something with the name of a kit script stays refused, for every role', () => {
  test.each(REFUSED_17.map((testCase) => [testCase.command, testCase] as const))(
    'rolhek-lezen/AC-17 refused against a base that passes, for merge and reply: %s',
    (_command, testCase) => {
      expect(differences(refusedDeviation(testCase))).toStrictEqual([]);
    },
  );

  // CHANGED (spec github-route, R-TEST-02): the exact form of `pr:reply` has three arguments.
  test('rolhek-lezen/AC-17 the exact form pnpm pr:<script> <nr> stays allowed only for the main session', () => {
    expect(
      differences((role, script) => {
        const args = script === 'reply' ? '12 34 body.txt' : '12';
        const result = verdict(`pnpm pr:${script} ${args}`, withRole(role.agent)).result;
        return result === (role.agent === undefined ? 'allow' : 'deny') ? null : `verdict ${result}`;
      }),
    ).toStrictEqual([]);
  });

  test.each(SCRIPTS_17)(
    'rolhek-lezen/AC-17 the reviewer keeps its own list: a redirect stays refused (%s)',
    (script) => {
      const base = fill(LOG, script);
      expect(verdict(base, { agent: 'reviewer' }).result).not.toBe('deny');
      expect(verdict(`${base} 2>/dev/null`, { agent: 'reviewer' }).result).toBe('deny');
    },
  );

  // AC-18 in the AC-17 list of the Test plan: a gh path as `-C` or `--work-tree` stays refused for every subagent role.
  test.each(['git -C /home/x/.config/gh diff config.yml hosts.yml', 'git --work-tree=/home/x/.config/gh diff a b'])(
    'rolhek-lezen/AC-17 and rolhek-lezen/AC-18 a subagent does not read outside the repo (base git diff a b): %s',
    (command) => {
      const subagents = ROLES_17.filter((role) => role.agent !== undefined);
      expect(subagents.filter((role) => verdict('git diff a b', withRole(role.agent)).result === 'deny')).toStrictEqual(
        [],
      );
      expect(subagents.filter((role) => verdict(command, withRole(role.agent)).result !== 'deny')).toStrictEqual([]);
    },
  );
});
