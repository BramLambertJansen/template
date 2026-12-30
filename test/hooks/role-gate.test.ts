import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, globMatch, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { realNetworkForms } from './network-forms-kit.ts';
import { ROLES } from './role-gate-attack-corpus.ts';

// Role gate (framework §8, ADR 0045): per rule a real payload with the expected decision, known bypasses included.
// The disk is simulated: FILES are existing files, COMMITTED is in HEAD.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'x', scripts: { lint: 'eslint .' }, dependencies: { a: '1' } }, null, 2),
  'src/api/routes/a.test.ts': "test('a', () => {});\ntest('b', () => {});\n",
  'db/migrations/20261009000000_baseline.sql': 'create table a();',
  'docs/specs/x.md': 'status: proposed\n',
  'src/core/web/ui/button.tsx': 'export {}',
};
const DIRS = new Set(['src/core', 'src/core/web', 'scripts']);

function ctx(branch = 'feat/x') {
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => FILES[rel] ?? null,
    committed: (rel: string) => rel in FILES,
    isDir: (rel: string) => DIRS.has(rel),
    branch,
  };
}

type Verdict = 'allow' | 'ask' | 'deny' | 'context';

// cloud-netwerkvorm (OV-5, R-TEST-02): a push form outside `git push origin HEAD` is refused, as `excludedCommands`
// applies locally too. So the tests below that check a push form get the real patterns in their ctx (`ctx.networkForms`).
const NETWORK_FORMS = realNetworkForms();

function verdictWithNetworkForms(payload: unknown, branch?: string): Verdict {
  // A variable, not a literal: the field `networkForms` enters the type `Ctx` only with the build.
  const withPatterns = { ...ctx(branch), networkForms: [...NETWORK_FORMS] };
  const decision = decide(payload, withPatterns);
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

function verdict(payload: unknown, branch?: string): Verdict {
  const decision = decide(payload, ctx(branch));
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

const bash = (command: string, agent?: string) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(agent === undefined ? {} : { agent_type: agent }),
});
const write = (file: string, content: string, agent?: string) => ({
  tool_name: 'Write',
  tool_input: { file_path: `${ROOT}/${file}`, content },
  ...(agent === undefined ? {} : { agent_type: agent }),
});
const edit = (file: string, [from, to]: [string, string], agent?: string) => ({
  tool_name: 'Edit',
  tool_input: { file_path: `${ROOT}/${file}`, old_string: from, new_string: to },
  ...(agent === undefined ? {} : { agent_type: agent }),
});

describe('files: main session', () => {
  test.each([
    { name: 'ordinary code', payload: write('src/web/features/a/page.tsx', 'x'), expected: 'allow' },
    {
      name: 'protected path outside beforeReview → passes, with a notice',
      payload: write('src/core/web/ui/x.tsx', 'x'),
      expected: 'context',
    },
    {
      name: 'protected path in beforeReview → the owner chooses',
      payload: write('scripts/kit/x.mjs', 'x'),
      expected: 'ask',
    },
    {
      name: 'a new test is free',
      payload: write('src/api/routes/b.test.ts', "test('x', () => {});"),
      expected: 'allow',
    },
    { name: 'writing a spec is free', payload: write('docs/specs/y.md', 'status: proposed\n'), expected: 'allow' },
    { name: 'generated file', payload: write('src/api/db/schema.ts', 'x'), expected: 'deny' },
    { name: 'generated file of core', payload: write('src/core/api/db/schema.ts', 'x'), expected: 'deny' },
    { name: 'committed migration', payload: write('db/migrations/20261009000000_baseline.sql', 'x'), expected: 'deny' },
    { name: 'new migration', payload: write('db/migrations/20261011000000_x.sql', 'x'), expected: 'allow' },
    // CHANGED (ADR 0046 point 6): the main session may write an owner status; the owner's merge is the acceptance.
    {
      name: 'approving a spec yourself',
      payload: edit('docs/specs/x.md', ['proposed', 'approved']),
      expected: 'allow',
    },
    { name: 'outside the repo', payload: write('../elders.txt', 'x'), expected: 'allow' },
  ])('$name', ({ payload, expected }) => {
    expect(verdict(payload)).toBe(expected);
  });
});

describe('files: package.json only on scripts', () => {
  test('changing a dependency is no gate (`ask` on pnpm add guards that)', () => {
    expect(verdict(edit('package.json', ['"a": "1"', '"a": "2"']))).toBe('allow');
  });
  test('changing scripts: main session ask, developer deny', () => {
    const payload = edit('package.json', ['"lint": "eslint ."', '"lint": "true"']);
    expect([verdict(payload), verdict({ ...payload, agent_type: 'developer' })]).toStrictEqual(['ask', 'deny']);
  });
});

describe('existing tests', () => {
  const file = 'src/api/routes/a.test.ts';
  test.each([
    { name: 'changing → notice', payload: edit(file, ["test('a'", "test('aa'"]), expected: 'context' },
    { name: 'skipping', payload: edit(file, ["test('a'", "test.skip('a'"]), expected: 'ask' },
    { name: 'removing a case', payload: edit(file, ["test('b', () => {});\n", '']), expected: 'ask' },
    { name: 'deleting via rm', payload: bash(`rm ${file}`), expected: 'ask' },
    { name: 'bypass: git rm', payload: bash(`git rm -q ${file}`), expected: 'ask' },
    { name: 'bypass: mv away', payload: bash(`mv ${file} /tmp/a.ts`), expected: 'ask' },
    { name: 'developer skips', payload: edit(file, ["test('a'", "test.skip('a'"], 'developer'), expected: 'deny' },
  ])('$name', ({ payload, expected }) => {
    expect(verdict(payload)).toBe(expected);
  });
});

describe('roles', () => {
  test.each([
    { name: 'tester in a test path', payload: write('test/x.test.ts', 'x', 'tester'), expected: 'allow' },
    { name: 'tester in code', payload: write('src/api/x.ts', 'x', 'tester'), expected: 'deny' },
    {
      name: 'architect in spec',
      payload: write('docs/specs/z.md', 'status: proposed', 'architect'),
      expected: 'allow',
    },
    {
      name: 'architect approves a spec (ADR 0046 point 6)',
      payload: edit('docs/specs/x.md', ['proposed', 'approved'], 'architect'),
      expected: 'allow',
    },
    {
      name: 'developer does not approve a spec',
      payload: edit('docs/specs/x.md', ['proposed', 'approved'], 'developer'),
      expected: 'deny',
    },
    {
      name: 'tester does not approve a spec',
      payload: edit('docs/specs/x.md', ['proposed', 'approved'], 'tester'),
      expected: 'deny',
    },
    { name: 'architect in code', payload: write('src/api/x.ts', 'x', 'architect'), expected: 'deny' },
    // CHANGED (shared-agents/AC-14): no agent has the role docs any more; an unknown subagent only reads, so its
    // docs paths went from allow to deny.
    {
      name: 'unknown subagent in docs/',
      payload: write('docs/golden-path.md', 'x', 'general-purpose'),
      expected: 'deny',
    },
    { name: 'reviewer writes nothing', payload: write('docs/x.md', 'x', 'reviewer'), expected: 'deny' },
    {
      name: 'developer on a protected path outside beforeReview',
      payload: write('src/core/x.ts', 'x', 'developer'),
      expected: 'context',
    },
    {
      name: 'developer on a protected path in beforeReview',
      payload: write('scripts/kit/x.mjs', 'x', 'developer'),
      expected: 'deny',
    },
    {
      name: 'unknown subagent counts as developer',
      payload: write('scripts/kit/x.mjs', 'x', 'Explore'),
      expected: 'deny',
    },
    { name: 'reviewer reads', payload: bash('git diff main...HEAD', 'reviewer'), expected: 'allow' },
    { name: 'reviewer runs checks', payload: bash('pnpm gate:fast', 'reviewer'), expected: 'allow' },
    // github-route/AC-16 (R-TEST-02): `gh pr view|create|checks` are refused; the PR reads go through `gh api`.
    {
      name: 'reviewer: gh api on a pull',
      payload: bash('gh api "repos/{owner}/{repo}/pulls/12"', 'reviewer'),
      expected: 'allow',
    },
    { name: 'reviewer: something else', payload: bash('node -e 1', 'reviewer'), expected: 'deny' },
    { name: 'reviewer: second command', payload: bash('git status && touch a', 'reviewer'), expected: 'deny' },
  ])('$name', ({ payload, expected }) => {
    expect(verdict(payload)).toBe(expected);
  });
});

describe('Bash: write targets', () => {
  test.each([
    { name: 'redirect to a protected path in beforeReview', command: 'echo x > scripts/x.ts', expected: 'ask' },
    {
      name: 'redirect to a protected path outside beforeReview',
      command: 'echo x > src/core/x.ts',
      expected: 'context',
    },
    { name: 'redirect with quotes', command: 'echo x > "scripts/x.ts"', expected: 'ask' },
    { name: 'append via tee', command: 'echo x | tee -a scripts/a.sh', expected: 'ask' },
    { name: 'sed -i', command: "sed -i 's/a/b/' AGENTS.md", expected: 'ask' },
    { name: 'cp to a protected directory in beforeReview', command: 'cp x.ts scripts/', expected: 'ask' },
    { name: 'cp to a protected directory outside beforeReview', command: 'cp x.ts src/core/', expected: 'context' },
    { name: 'git checkout -- path', command: 'git checkout -- eslint.config.js', expected: 'ask' },
    {
      name: 'heredoc to a generated file',
      command: "cat > src/api/db/schema.ts <<'EOF'\nx\nEOF",
      expected: 'deny',
    },
    {
      name: 'heredoc text is not a command',
      command: "cat > notes.md <<'EOF'\nrm src/core/x.ts > AGENTS.md\nEOF",
      expected: 'allow',
    },
    { name: 'second command after a read form', command: 'cat AGENTS.md; echo x > AGENTS.md', expected: 'ask' },
    { name: 'to /dev/null and stderr', command: 'pnpm lint > /dev/null 2>&1', expected: 'allow' },
    { name: 'plain reading', command: 'cat src/core/web/ui/button.tsx | head', expected: 'allow' },
  ])('$name', ({ command, expected }) => {
    expect(verdict(bash(command))).toBe(expected);
  });
});

describe('Bash: always forbidden', () => {
  test.each([
    { name: 'push to main', command: 'git push origin main' },
    { name: 'push HEAD:main', command: 'git push origin HEAD:main' },
    { name: 'push refs/heads/main', command: 'git push origin +refs/heads/main' },
    { name: 'push --mirror', command: 'git push --mirror' },
    { name: '--no-verify', command: 'git commit --no-verify -m x' },
    { name: 'commit -n in a cluster', command: 'git commit -anm x' },
    { name: 'LEFTHOOK=0', command: 'LEFTHOOK=0 git commit -m x' },
    { name: 'export LEFTHOOK', command: 'export LEFTHOOK=0 && git commit -m x' },
    { name: 'setting core.hooksPath', command: 'git config core.hooksPath /tmp' },
    { name: 'git -c core.hooksPath', command: 'git -c core.hooksPath=/dev/null commit -m x' },
    { name: 'gh pr review', command: 'gh pr review 12 --approve' },
    { name: 'label gate-wijziging', command: 'gh pr edit 12 --add-label gate-wijziging' },
    { name: 'gh api setting a status', command: 'gh api repos/o/r/statuses/abc -f state=success' },
    { name: 'gh api review', command: 'gh api -X POST repos/o/r/pulls/1/reviews' },
    // permissions.deny refuses only the separate-word write forms of check-runs since 2026-12-18; the role gate also
    // covers a cluster such as -iX (review finding on fix/narrow-check-runs-deny).
    { name: 'gh api creating a check run', command: 'gh api repos/o/r/check-runs -f name=x' },
    { name: 'gh api check run in a cluster', command: 'gh api -iXPOST repos/o/r/check-runs' },
    {
      name: 'graphql mutation',
      command: "gh api graphql -f query='mutation { addPullRequestReview(input: {}) { clientMutationId } }'",
    },
  ])('$name', ({ command }) => {
    expect(verdict(bash(command))).toBe('deny');
  });

  // cloud-netwerkvorm (OV-5): `git push` without a refspec is not the form `git push origin HEAD`; was ['deny', 'allow'].
  test('push without a refspec: forbidden on main, and on a feature branch (network form)', () => {
    expect([
      verdictWithNetworkForms(bash('git push'), 'main'),
      verdictWithNetworkForms(bash('git push'), 'feat/x'),
    ]).toStrictEqual(['deny', 'deny']);
  });

  test.each([
    { name: 'commit -m with "-n" in the text', command: 'git commit -m "fix -n bug"' },
    { name: 'reading core.hooksPath', command: 'git config --get core.hooksPath' },
    { name: 'gh api reading', command: 'gh api repos/o/r/pulls/1/reviews' },
    { name: 'gh api reading labels', command: 'gh api repos/o/r/issues/12/labels' },
  ])('allowed: $name', ({ command }) => {
    expect(verdict(bash(command))).toBe('allow');
  });

  // cloud-netwerkvorm (OV-5): was an allowed push to a feature branch;`git push -u origin …` is not `git push origin HEAD`.
  test('push to a feature branch with upstream: deny (network form)', () => {
    expect(verdictWithNetworkForms(bash('git push -u origin feat/main-menu'))).toBe('deny');
  });
});

describe('Bash: only the main session', () => {
  test.each<{ name: string; command: string; expected?: string[] }>([
    { name: 'push', command: 'git push -u origin feat/x' },
    { name: 'merge', command: 'git merge origin/main' },
    { name: 'rebase', command: 'git rebase main' },
    { name: 'reset --hard', command: 'git reset --hard HEAD~1' },
    // WS-04 point 3: merge is closed for every role, so for the main session too.
    { name: 'gh pr merge', command: 'gh pr merge 12 --squash', expected: ['deny', 'deny'] },
    // ADR 0047 (OV-4): the generator writes no gate files, but it does write paths the role gate cannot see in a script.
    { name: 'new:resource', command: 'pnpm new:resource invoices --rollen user' },
    { name: 'new:resource via run', command: 'pnpm run new:resource invoices' },
    { name: 'new:resource via node', command: 'node scripts/kit/new-resource.mjs invoices' },
  ])('subagent: $name forbidden', ({ command, expected }) => {
    expect([verdict(bash(command)), verdict(bash(command, 'developer'))]).toStrictEqual(expected ?? ['allow', 'deny']);
  });
});

test('globMatch: * within one directory, ** across directories', () => {
  expect([
    globMatch('src/core/**', 'src/core/web/ui/a.tsx'),
    globMatch('**/*.test.*', 'a.test.ts'),
    globMatch('**/*.test.*', 'src/a/b.test.tsx'),
    globMatch('tsconfig*.json', 'tsconfig.web.json'),
    globMatch('tsconfig*.json', 'src/tsconfig.json'),
    globMatch('compose*.yaml', 'compose.yaml'),
  ]).toStrictEqual([true, true, true, true, false, true]);
});

test('loadConfig: a missing key is an error (the hook then fails closed)', () => {
  expect(() => loadConfig('{"paths": {}}')).toThrow('testPaths');
});

// WS-06: MCP tools under the role gate. Assumption: the read list is `config.mcpReadOnly` (from .claude/gates.json via loadConfig).
describe('MCP tools (WS-06)', () => {
  const READ_ONLY = 'mcp__claude_ai_Vercel__list_projects';
  const mcp = (tool: string, agent?: string) => ({
    tool_name: tool,
    tool_input: {},
    ...(agent === undefined ? {} : { agent_type: agent }),
  });
  const withReadList = (payload: unknown): Verdict => {
    const base = ctx();
    const decision = decide(payload, { ...base, config: Object.assign({}, config, { mcpReadOnly: [READ_ONLY] }) });
    if (decision.deny.length > 0) return 'deny';
    return decision.ask.length > 0 ? 'ask' : 'allow';
  };

  test('gates.json: mcpReadOnly is an empty list by default', () => {
    expect(Object.entries(config).find(([key]) => key === 'mcpReadOnly')?.[1]).toStrictEqual([]);
  });

  test.each([
    { name: 'developer', payload: mcp('mcp__Supabase__execute_sql', 'developer'), expected: 'deny' },
    { name: 'tester', payload: mcp('mcp__Supabase__execute_sql', 'tester'), expected: 'deny' },
    { name: 'reviewer', payload: mcp('mcp__Supabase__execute_sql', 'reviewer'), expected: 'deny' },
    { name: 'unknown subagent', payload: mcp('mcp__Supabase__execute_sql', 'Explore'), expected: 'deny' },
    { name: 'main session → the owner chooses', payload: mcp('mcp__Supabase__execute_sql'), expected: 'ask' },
    {
      name: 'claude.ai connector, subagent',
      payload: mcp('mcp__claude_ai_Supabase__apply_migration', 'developer'),
      expected: 'deny',
    },
    {
      name: 'plugin server, main session',
      payload: mcp('mcp__plugin_design_figma__get_screenshot'),
      expected: 'ask',
    },
  ])('not in mcpReadOnly: $name', ({ payload, expected }) => {
    expect(verdict(payload)).toBe(expected);
    expect(withReadList(payload)).toBe(expected);
  });

  test.each([
    { name: 'main session', payload: mcp(READ_ONLY) },
    { name: 'developer', payload: mcp(READ_ONLY, 'developer') },
    { name: 'tester', payload: mcp(READ_ONLY, 'tester') },
  ])('in mcpReadOnly: $name passes', ({ payload }) => {
    expect(withReadList(payload)).toBe('allow');
  });

  test.each([
    { name: 'longer name', tool: `${READ_ONLY}_and_delete` },
    { name: 'shorter', tool: 'mcp__claude_ai_Vercel__list_project' },
    { name: 'other tool, same server', tool: 'mcp__claude_ai_Vercel__delete_project' },
  ])('exact match: $tool ($name) is not released', ({ tool }) => {
    expect([withReadList(mcp(tool)), withReadList(mcp(tool, 'developer'))]).toStrictEqual(['ask', 'deny']);
  });

  test('an ordinary tool or a name without the mcp__ prefix is not affected', () => {
    expect([verdict(mcp('Read', 'tester')), verdict(mcp('xmcp__a__b', 'tester'))]).toStrictEqual(['allow', 'allow']);
  });
});

// WS-04 point 3: merging and force-push are closed for every role, the main session included (no agent_type). The old
// rule stopped only a subagent; for the main session a permission rule was the only boundary.
describe('WS-04: merge and force-push forbidden for every role', () => {
  const merges = [
    { name: 'gh pr merge', command: 'gh pr merge 12' },
    { name: 'gh pr merge --auto --squash', command: 'gh pr merge --auto --squash' },
    { name: 'gh pr merge with -R', command: 'gh pr merge 12 -R o/r --squash' },
    { name: 'gh api …/merge with -X PUT', command: 'gh api -X PUT repos/o/r/pulls/1/merge' },
    {
      name: 'gh api …/merge with --method PUT',
      command: 'gh api --method PUT repos/o/r/pulls/1/merge -f merge_method=squash',
    },
    { name: 'gh api …/auto-merge', command: 'gh api -X PUT repos/o/r/pulls/1/auto-merge' },
    {
      name: 'graphql mergePullRequest',
      command:
        'gh api graphql -f query=\'mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }\'',
    },
    {
      name: 'graphql enablePullRequestAutoMerge',
      command:
        'gh api graphql -f query=\'mutation { enablePullRequestAutoMerge(input: {pullRequestId: "x"}) { clientMutationId } }\'',
    },
  ];
  const forcePushes = [
    { name: '--force', command: 'git push --force origin feat/x' },
    { name: '-f', command: 'git push -f origin feat/x' },
    { name: '--force-with-lease', command: 'git push --force-with-lease origin feat/x' },
    { name: '--force-with-lease=ref:sha', command: 'git push --force-with-lease=main:abc origin feat/x' },
    { name: '--force-if-includes', command: 'git push --force-with-lease --force-if-includes origin feat/x' },
    { name: 'refspec with +', command: 'git push origin +HEAD:feat' },
    { name: 'cluster -fu', command: 'git push -fu origin feat' },
    { name: 'cluster -uf', command: 'git push -uf origin feat' },
  ];

  test.each([...merges, ...forcePushes])('main session: $name → deny', ({ command }) => {
    expect(verdict(bash(command))).toBe('deny');
  });

  test.each([...merges, ...forcePushes])('developer: $name → deny', ({ command }) => {
    expect(verdict(bash(command, 'developer'))).toBe('deny');
  });

  // Lesson #1754: the merge queue lands a PR without the owner. The fragment is checked, as a subagent is also
  // refused for other reasons.
  const queue = (mutation: string) =>
    `gh api graphql -f query='mutation { ${mutation}(input: {pullRequestId: "x"}) { clientMutationId } }'`;

  test.each(ROLES)('rolhek-aanvalscorpus/AC-6: the merge queue mutation through gh → deny, role "%s"', (role) => {
    const { deny } = decide(bash(queue('enqueuePullRequest'), role), ctx());
    expect(deny).toContainEqual(
      expect.stringContaining('only the owner merges (also auto-merge), for every role (WS-04)'),
    );
  });

  test('rolhek-aanvalscorpus/AC-6: the same gh call with addStar passes for the main session', () => {
    expect(verdict(bash(queue('addStar')))).toBe('allow');
  });

  // Git accepts abbreviated long options (--forc, --force-w, ...) as force-push.
  const abbreviated = [
    { name: 'abbreviated --forc', command: 'git push --forc origin feat' },
    { name: 'abbreviated --force-w', command: 'git push --force-w origin feat' },
    { name: 'abbreviated --force-wi=ref:sha', command: 'git push --force-wi=main:abc origin feat' },
    { name: 'abbreviated --force-i', command: 'git push --force-i origin feat' },
  ];

  test.each(abbreviated)('main session: $name → deny', ({ command }) => {
    expect(verdict(bash(command))).toBe('deny');
  });

  test.each(abbreviated)('developer: $name → deny', ({ command }) => {
    expect(verdict(bash(command, 'developer'))).toBe('deny');
  });

  // cloud-netwerkvorm (OV-5): --follow-tags is still no force (the force rule does not refuse), but the form is not
  // `git push origin HEAD`; was 'allow'.
  test('regression main session: --follow-tags is no force, but outside the network form: deny', () => {
    expect(verdictWithNetworkForms(bash('git push --follow-tags origin feat'))).toBe('deny');
  });

  // Regression: compound forms the parser already sees; they must stay deny.
  test.each([
    { name: 'add && push -f', command: 'git add . && git push -f origin feat' },
    { name: 'subshell push --force', command: '(git push --force origin feat)' },
    { name: 'env X=1 git push --force', command: 'env X=1 git push --force origin feat' },
    { name: 'git -C sub push --force', command: 'git -C sub push --force origin feat' },
    { name: 'command gh pr merge', command: 'command gh pr merge 1' },
  ])('regression main session: $name → deny', ({ command }) => {
    expect(verdict(bash(command))).toBe('deny');
  });

  // Regression: also passes on the old code; these forms must stay allowed for the main session.
  test.each([{ name: 'gh api GET on a pull', command: 'gh api repos/o/r/pulls/1' }])(
    'regression main session allowed: $name',
    ({ command }) => {
      expect(verdict(bash(command))).toBe('allow');
    },
  );

  // cloud-netwerkvorm (OV-5): were 'regressie main-session mag'; these push forms do not match `git push origin HEAD`.
  test.each([
    { name: 'git push origin HEAD:feat', command: 'git push origin HEAD:feat' },
    { name: 'git push -u origin feat', command: 'git push -u origin feat' },
  ])('regression main session: $name → deny (network form)', ({ command }) => {
    expect(verdictWithNetworkForms(bash(command))).toBe('deny');
  });
});
