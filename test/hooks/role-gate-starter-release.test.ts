// Spec starter-release (ADR 0130), "Role gate": black box, `decide` with the real `roleGateContext` on real git
// repositories.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide } from '../../rails/hooks/lib/role-gate.mjs';
import { projectRoot } from '../../rails/hooks/lib/root.mjs';
import { commit, git, removeFixtures, repository, worktree, write } from '../support/github-route-fixture.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(() => {
  vi.unstubAllEnvs();
  removeFixtures();
});

const SUBAGENT = 'Only the main session releases to the starter via pnpm starter:release (ADR 0130)';
const FORM =
  'The starter release runs only as exactly `pnpm starter:release template-v<x.y.z>` or `pnpm starter:release --trial <40-character SHA>` (ADR 0130)';
const FALLBACK =
  'Run it in a worktree on main: git fetch origin main, then git worktree add --detach <dir> origin/main; set it up as in docs/operations/kit-release.md.';
const ORIGIN = 'starter:release: origin is not the repository that .claude/gates.json on main names';
const RELEASE = 'pnpm starter:release template-v0.5.0';
const TRIAL = `pnpm starter:release --trial ${'0123456789'.repeat(4)}`;

function decision(cwd: string, command: string, { root, agent = '' }: { root: string; agent?: string }) {
  vi.stubEnv('CLAUDE_PROJECT_DIR', root);
  vi.stubEnv('CLAUDE_CODE_REMOTE', undefined);
  vi.stubEnv('RAILS_ANCHOR', undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  try {
    const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: agent };
    const verdict = decide(payload, roleGateContext(projectRoot(cwd), cwd));
    return { allow: verdict.allow === true, deny: verdict.deny, ask: verdict.ask };
  } finally {
    vi.unstubAllEnvs();
  }
}

/** Refused with a reason that starts with `message` (a card or route may follow). */
function expectRefused(verdict: ReturnType<typeof decision>, message: string): void {
  expect(verdict.allow).toBe(false);
  expect(verdict.deny.map((reason) => reason.slice(0, message.length))).toContain(message);
}

describe('the main session under the anchor check', () => {
  test.each(['session root', 'worktree'])('starter-release/AC-21: allows exactly the two forms in the %s', (place) => {
    const repo = repository();
    const cwd = place === 'worktree' ? worktree(repo, 'w') : repo.root;
    for (const command of [RELEASE, TRIAL]) {
      expect(decision(cwd, command, { root: repo.root }), command).toStrictEqual({ allow: true, deny: [], ask: [] });
    }
  });

  test.each([
    ['an extra word', `${RELEASE} now`],
    ['no argument', 'pnpm starter:release'],
    ['another tag form', 'pnpm starter:release v0.5.0'],
    ['a tag with a leading zero', 'pnpm starter:release template-v0.05.0'],
    ['a short SHA', 'pnpm starter:release --trial 0123456'],
    ['a pipe', `${RELEASE} | tail -1`],
    ['the script itself', 'node scripts/kit/starter-release.mjs template-v0.5.0'],
  ])('starter-release/AC-21: another form (%s) gets the form message', (_kind, command) => {
    const { root } = repository();
    expectRefused(decision(root, command, { root }), FORM);
  });

  test.each(['developer', 'tester', 'architect', 'reviewer', 'unknown'])(
    'starter-release/AC-21: the subagent %s gets the subagent message',
    (agent) => {
      const { root } = repository();
      for (const command of [RELEASE, TRIAL]) expectRefused(decision(root, command, { root, agent }), SUBAGENT);
    },
  );

  test('starter-release/AC-21: an origin that is not the repository of the anchor gets the origin refusal', () => {
    const { root } = repository();
    git(root, ['config', 'remote.origin.url', 'https://github.com/other/widget.git']);
    expectRefused(decision(root, RELEASE, { root }), ORIGIN);
  });
});

describe('a branch that changes a checked file', () => {
  test('starter-release/AC-21: gets the branch fallback, and its git commands are not refused', () => {
    const { root } = repository();
    const file = 'scripts/kit/github-rest.mjs';
    write(root, file, `${readFileSync(`${root}/${file}`, 'utf8')}// changed on the branch\n`);
    commit(root, [file]);
    for (const command of [RELEASE, TRIAL]) {
      const verdict = decision(root, command, { root });
      expect(verdict.allow).toBe(false);
      expect(verdict.deny.join('\n'), command).toContain(FALLBACK);
    }
    for (const command of ['git fetch origin main', 'git worktree add --detach ../main-copy origin/main']) {
      expect(decision(root, command, { root }).deny, command).toStrictEqual([]);
    }
  });
});
