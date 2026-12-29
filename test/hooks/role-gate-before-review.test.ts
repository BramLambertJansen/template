import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { OLD_GATES_TEXT } from '../rails/path-table-kit.ts';

// ADR 0046 point 28 (step 7): the role gate asks (main session ask, developer deny) only on paths in `voorReview` now
// (.claude/gates.json). On the other gate paths the write action is allowed, with a notice "beschermd pad ... noem het
// in de PR". Migrations, generated files, existing tests and the other roles stay unchanged.
// Loads the real .claude/gates.json: fails until `voorReview` is in it.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'x', scripts: { lint: 'eslint .' }, dependencies: { a: '1' } }, null, 2),
  'db/migrations/20261009000000_baseline.sql': 'create table a();',
  'src/api/routes/a.test.ts': "test('a', () => {});\ntest('b', () => {});\n",
  'test/rails/fixtures/secdef/good.sql': 'create function f() returns void;\n',
  'docs/adr/0001-x.md': '# x\n',
  'src/core/web/ui/button.tsx': 'export {}',
};

function run(payload: unknown) {
  return decide(payload, {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => FILES[rel] ?? null,
    committed: (rel: string) => rel in FILES,
    isDir: () => false,
    branch: 'feat/x',
  });
}

type Verdict = 'allow' | 'ask' | 'deny' | 'context';
function verdict(payload: unknown): Verdict {
  const decision = run(payload);
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

const as = (agent: string | undefined) => (agent === undefined ? {} : { agent_type: agent });
const bash = (command: string, agent?: string) => ({ tool_name: 'Bash', tool_input: { command }, ...as(agent) });
const write = (file: string, content: string, agent?: string) => ({
  tool_name: 'Write',
  tool_input: { file_path: `${ROOT}/${file}`, content },
  ...as(agent),
});
const edit = (file: string, [from, to]: [string, string], agent?: string) => ({
  tool_name: 'Edit',
  tool_input: { file_path: `${ROOT}/${file}`, old_string: from, new_string: to },
  ...as(agent),
});

const OUTSIDE_BEFORE_REVIEW = [
  'docs/adr/0099-x.md',
  // CHANGED (roadmap-removed, ADR 0134): the cases with docs/roadmap.md use another file of level gate.
  'starter/renovate.json',
  'docs/nieuwe-app.md',
  'src/api/kit.ts',
  'src/api/server.ts',
  'src/api/env.ts',
  'deploy/x/y.ts',
  'renovate.json',
  '.gitattributes',
  'src/core/web/ui/x.tsx',
];

const IN_BEFORE_REVIEW = [
  'scripts/kit/x.mjs',
  '.claude/gates.json',
  '.claude/hooks/lib/x.mjs',
  '.github/workflows/x.yml',
  'tsconfig.json',
  'tsconfig.build.json',
  '.env.example',
  'AGENTS.md',
  'docs/framework.md',
  'vite.config.ts',
  'eslint.config.js',
  'Dockerfile',
  'pnpm-lock.yaml',
  '.kit/baseline.json',
  'db/init/x.sql',
];

describe('gate path outside voorReview: allowed with a notice (main session and developer)', () => {
  test.each(OUTSIDE_BEFORE_REVIEW.flatMap((file) => [[file, undefined] as const, [file, 'developer'] as const]))(
    '%s (%s): no ask or deny, but the notice',
    (file, agent) => {
      const decision = run(write(file, 'x', agent));

      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
      const message = decision.context.join('\n');
      expect(message).toContain('gate path');
      expect(message).toContain('name it in the PR');
    },
  );

  test('Edit on an existing path outside voorReview (docs/adr) follows the same rule', () => {
    const decision = run(edit('docs/adr/0001-x.md', ['# x', '# y']));

    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    expect(decision.context.join('\n')).toContain('name it in the PR');
  });

  test.each([
    { command: 'echo x > deploy/a.ts', agent: undefined },
    { command: 'echo x > deploy/a.ts', agent: 'developer' },
    { command: 'echo {} > renovate.json', agent: undefined },
    { command: "sed -i 's/a/b/' docs/nieuwe-app.md", agent: undefined },
  ])('Bash $command ($agent): no ask or deny', ({ command, agent }) => {
    expect(['context', 'allow']).toContain(verdict(bash(command, agent)));
    expect(run(bash(command, agent)).context.join('\n')).toContain('gate path');
  });
});

// ADR 0046 point 32: no gate any more, so no gate notice either.
describe('src/api/app.ts and src/shared/permissions.ts: no gate any more', () => {
  test.each(
    ['src/api/app.ts', 'src/shared/permissions.ts'].flatMap((f) => [
      [f, undefined] as const,
      [f, 'developer'] as const,
    ]),
  )('%s (%s): no ask, deny or notice', (file, agent) => {
    const decision = run(write(file, 'x', agent));

    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    expect(decision.context.join('\n')).not.toContain('gate path');
  });
});

describe('gate path in voorReview: unchanged (main session ask, developer deny)', () => {
  test.each(IN_BEFORE_REVIEW)('%s', (file) => {
    expect([verdict(write(file, 'x')), verdict(write(file, 'x', 'developer'))]).toStrictEqual(['ask', 'deny']);
  });

  test('package.json: changing the scripts key stays a gate', () => {
    const payload = (agent?: string) => edit('package.json', ['"lint": "eslint ."', '"lint": "true"'], agent);

    expect([verdict(payload()), verdict(payload('developer'))]).toStrictEqual(['ask', 'deny']);
  });

  test('package.json: changing a dependency is not a gate', () => {
    expect(verdict(edit('package.json', ['"a": "1"', '"a": "2"']))).toBe('allow');
  });

  test.each([
    { command: 'echo x > scripts/a.sh', expected: ['ask', 'deny'] },
    { command: 'echo x > tsconfig.json', expected: ['ask', 'deny'] },
  ])('Bash $command', ({ command, expected }) => {
    expect([verdict(bash(command)), verdict(bash(command, 'developer'))]).toStrictEqual(expected);
  });
});

describe('unchanged: migrations, generated files, existing tests, fixtures', () => {
  test.each([
    { name: 'change a committed migration', payload: edit('db/migrations/20261009000000_baseline.sql', ['a', 'b']) },
    { name: 'write a generated file', payload: write('src/api/db/schema.ts', 'x') },
    { name: 'delete an existing test', payload: bash('rm src/api/routes/a.test.ts') },
    {
      name: 'remove test cases',
      payload: write('src/api/routes/a.test.ts', "test('a', () => {});\n"),
    },
    { name: 'change a fixture', payload: edit('test/rails/fixtures/secdef/good.sql', ['void', 'int']) },
  ])('$name: main session still asks or refuses, developer refuses', ({ payload }) => {
    expect(['ask', 'deny']).toContain(verdict(payload));
    expect(verdict({ ...payload, agent_type: 'developer' })).toBe('deny');
  });
});

describe('other roles: write access unchanged', () => {
  test.each([
    { agent: 'architect', file: 'docs/adr/0099-x.md', expected: 'allow' },
    { agent: 'architect', file: 'docs/specs/y.md', expected: 'allow' },
    { agent: 'architect', file: 'src/core/web/ui/x.tsx', expected: 'deny' },
    { agent: 'architect', file: 'deploy/x/y.ts', expected: 'deny' },
    { agent: 'tester', file: 'docs/adr/0099-x.md', expected: 'deny' },
    { agent: 'tester', file: 'deploy/x/y.ts', expected: 'deny' },
    { agent: 'tester', file: 'src/api/routes/b.test.ts', expected: 'allow' },
    { agent: 'reviewer', file: 'docs/adr/0099-x.md', expected: 'deny' },
    // CHANGED (shared-agents/AC-14): no agent has the role docs any more; an unknown subagent only reads, so its
    // docs paths went from allow to deny.
    { agent: 'general-purpose', file: 'docs/adr/0099-x.md', expected: 'deny' },
    { agent: 'general-purpose', file: 'docs/nieuwe-app.md', expected: 'deny' },
    { agent: 'general-purpose', file: 'docs/operations/x.md', expected: 'deny' },
  ])('$agent writes $file → $expected', ({ agent, file, expected }) => {
    expect(verdict(write(file, 'x', agent))).toBe(expected);
  });
});

// Review N1: without the key `voorReview` every gate counts as voorReview (fails closed); a non-list is a config error.
describe('voorReview missing or invalid', () => {
  // Only the old form (30cc352) knows a missing voorReview; in the path table an empty list is empty (ADR 0079).
  const raw: unknown = JSON.parse(OLD_GATES_TEXT);
  const without = Object.fromEntries(
    Object.entries(typeof raw === 'object' && raw !== null ? raw : {}).filter(([k]) => k !== 'voorReview'),
  );
  const bare = loadConfig(JSON.stringify(without));
  const verdictBare = (payload: unknown): Verdict => {
    const decision = decide(payload, {
      root: ROOT,
      cwd: ROOT,
      config: bare,
      read: (rel: string) => FILES[rel] ?? null,
      committed: (rel: string) => rel in FILES,
      isDir: () => false,
      branch: 'feat/x',
    });
    if (decision.deny.length > 0) return 'deny';
    return decision.ask.length > 0 ? 'ask' : 'allow';
  };

  test.each(['docs/adr/0099-x.md', 'src/core/web/ui/x.tsx'])(
    'without voorReview: %s is ask (main session) and deny (developer)',
    (file) => {
      expect([verdictBare(write(file, 'x')), verdictBare(write(file, 'x', 'developer'))]).toStrictEqual([
        'ask',
        'deny',
      ]);
    },
  );

  test('voorReview not a list: loadConfig throws', () => {
    expect(() => loadConfig(JSON.stringify({ ...without, voorReview: 'x' }))).toThrow(/voorReview/);
  });
});
