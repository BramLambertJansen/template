import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

const ctx = {
  root: '/repo',
  cwd: '/repo',
  config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/example',
};

function run(command: string, role?: string) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) },
    ctx,
  );
}

describe('indirect writers follow the role boundary', () => {
  test('broad formatting is not allowed automatically by the shared settings', () => {
    const settings = z
      .object({ permissions: z.object({ allow: z.array(z.string()), ask: z.array(z.string()) }) })
      .parse(JSON.parse(readFileSync('.claude/settings.json', 'utf8')));
    expect(settings.permissions.allow).not.toContain('Bash(pnpm format)');
    expect(settings.permissions.ask).toContain('Bash(pnpm format)');
  });
  test.each(['developer', 'tester', 'architect', 'docs', 'unknown'])(
    '%s cannot open a PR or run the broad formatter',
    (role) => {
      for (const command of ['gh pr create --title example --body example', 'pnpm format', 'pnpm run format']) {
        expect(run(command, role).deny.length).toBeGreaterThan(0);
      }
    },
  );

  test.each(['pnpm format', 'pnpm run format'])('main session asks explicit approval for %s', (command) => {
    expect(run(command).ask.length).toBeGreaterThan(0);
  });

  // github-route/AC-16 (R-TEST-02): `gh pr create|view` are refused; the PR route is `pnpm pr:create`, reads are `gh api`.
  test('the main session keeps PR creation and the read-only formatter check', () => {
    const create = { tool_name: 'Bash', tool_input: { command: 'pnpm pr:create title.txt body.txt' } };
    expect(decide(create, { ...ctx, kitTrusted: true }).deny).toEqual([]);
    expect(run('pnpm format:check').ask).toEqual([]);
    expect(run('pnpm format:check', 'developer').deny).toEqual([]);
  });

  test.each([
    'gh api -X POST repos/acme/example/pulls -f title=example',
    'gh api repos/acme/example/pulls -ftitle=example',
    'gh api --method=POST repos/acme/example/pulls --input=/tmp/pr.json',
    'gh api graphql -f "query=mutation { createPullRequest(input: {}) { pullRequest { id } } }"',
    'gh api graphql --input /tmp/query.json',
    'gh api graphql -F query=@/tmp/operation.graphql',
    'gh api graphql -Fquery=@/tmp/operation.graphql',
  ])('a subagent cannot reroute PR creation via the API: %s', (command) => {
    expect(run(command, 'developer').deny.length).toBeGreaterThan(0);
  });

  test.each(['gh api repos/acme/example/pulls/42'])('read-only gh stays available: %s', (command) => {
    expect(run(command, 'developer').deny).toEqual([]);
  });

  // Owner choice (gh-allowlist): subagents only read via REST; GraphQL is closed to them, even a read query.
  test('graphql is closed to a subagent, even a read query', () => {
    expect(run('gh api graphql -f "query=query { viewer { login } }"', 'developer').deny.length).toBeGreaterThan(0);
  });
});

describe('trusted Git base via stdin and target directory', () => {
  test.each([
    "printf 'update refs/remotes/origin/main HEAD\\n' | git update-ref --stdin",
    'git update-ref --stdin < /tmp/refs',
    'git update-ref --std < /tmp/refs',
    'ln -sf --target-directory=.git/refs/remotes/origin /tmp/main',
    'ln -sf --target-directory .git/refs/remotes/origin /tmp/main',
    'ln -sft.git/refs/remotes/origin /tmp/main',
    'cp --target-directory=.git/refs/remotes/origin /tmp/main',
    'mv -t .git/refs/remotes/origin /tmp/main',
    'mv -t /tmp/destination /tmp/ordinary .git/config',
    '/usr/bin/ln -sf --target-directory=.git/refs/remotes/origin /tmp/main',
  ])('%s is refused for the main session too', (command) => {
    expect(run(command).deny.length).toBeGreaterThan(0);
  });

  test('an explicit update of an own ref and an ordinary copy stay available', () => {
    expect(run('git update-ref refs/heads/feat/example HEAD').deny).toEqual([]);
    expect(run('cp --target-directory=src/web /tmp/example.ts').deny).toEqual([]);
  });
});
