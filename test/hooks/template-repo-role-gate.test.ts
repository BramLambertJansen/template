import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { appGates, gatesWith } from '../rails/template-repo-kit';
import { onlyReplacedIssue } from '../support/replaced-issue.ts';

// Spec template-repo (docs/template/specs/template-repo.md) AC-3 to AC-5: the role gate and `approvedBefore` read the
// template's repo from `template.repository` in the config, no longer from a constant. Shape as test/hooks/role-gate-lesson.test.ts
// and test/rails/functional-ui-akkoord.test.ts. The repos here are made up (no value from the real gates.json).
const TEMPLATE = 'acme/template';
const OTHER = 'someone/else';
const ROOT = '/repo';

type Config = ReturnType<typeof loadConfig>;

function ctxWith(config: Config, authority?: Parameters<typeof decide>[1]['authority']) {
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    ...(authority === undefined ? {} : { authority }),
  };
}

const bash = (command: string, agent?: string) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(agent === undefined ? {} : { agent_type: agent }),
});

const BODY = '--title "Lesson: Repeated manual work: x" --body "### Kind"';
const lesson = (repo: string, label = 'leerpunt') => `gh issue create --repo ${repo} --label ${label} ${BODY}`;
const read = (repo: string) => `gh api "repos/${repo}/issues/7"`;

// AC-3 ---------------------------------------------------------------------------------------------------------------

// CHANGED (issue-leerpunt/AC-1 and AC-2, R-TEST-02): the role gate no longer releases `gh issue create` to a target; the
// script `issue:lesson` reads `template.repository`. In the gate the key now sets the repo of the reviewer's lesson
// read, so the cases about the target move to that read, and the `gh issue create` cases turn into the refusal.
describe('template-repo/AC-3: the lesson target is template.repository', () => {
  const app = loadConfig(appGates(TEMPLATE));
  const reads = (config: Config, repo: string) =>
    decide(bash(read(repo), 'reviewer'), ctxWith(config)).deny.length === 0;

  test.each([
    { name: 'the template repo', command: lesson(TEMPLATE) },
    { name: '-R instead of --repo', command: `gh issue create -R ${TEMPLATE} --label leerpunt ${BODY}` },
    { name: 'repo in upper case', command: lesson(TEMPLATE.toUpperCase()) },
    { name: 'label before repo', command: `gh issue create --label leerpunt --repo ${TEMPLATE} ${BODY}` },
    { name: 'another repo', command: lesson(OTHER) },
    { name: 'a label other than leerpunt', command: lesson(TEMPLATE, 'bug') },
  ])('template-repo/AC-3: an app, $name → refused by the replacement only', ({ command }) => {
    const decision = decide(bash(command), ctxWith(app));

    expect(onlyReplacedIssue(decision.deny)).toBe(true);
    expect(decision.ask).toStrictEqual([]);
  });

  test('template-repo/AC-3: an app (template.repository = x, without maintenance) → the lesson read of x, not another repo', () => {
    expect(reads(app, TEMPLATE)).toBe(true);
    expect(reads(app, OTHER)).toBe(false);
  });

  test('template-repo/AC-3: a fork: the target follows template.repository of the fork', () => {
    const fork = loadConfig(appGates('acme/fork'));

    expect(reads(fork, 'acme/fork')).toBe(true);
    expect(reads(fork, TEMPLATE)).toBe(false);
  });

  test('template-repo/AC-3: template.repository leads, also when maintenance has another value', () => {
    const config = loadConfig(
      gatesWith({ template: { repository: TEMPLATE }, maintenance: { repository: 'acme/maintenance' } }),
    );

    expect(reads(config, TEMPLATE)).toBe(true);
    expect(reads(config, 'acme/maintenance')).toBe(false);
  });

  test('template-repo/AC-3: without a template the role gate does not fall back on maintenance.repository', () => {
    const without = loadConfig(gatesWith({ template: undefined, maintenance: { repository: TEMPLATE } }));

    expect(reads(without, TEMPLATE)).toBe(false);
  });

  test('template-repo/AC-3: without a template a subagent stays deny on gh issue create', () => {
    const without = loadConfig(appGates(undefined));

    for (const agent of ['developer', 'tester', 'reviewer', 'architect']) {
      expect(decide(bash(lesson(TEMPLATE), agent), ctxWith(without)).deny.length, agent).toBeGreaterThan(0);
    }
  });
});

// AC-4 ---------------------------------------------------------------------------------------------------------------

const FILE = 'src/core/web/ui/toast.tsx';
const MESSAGE = 'functional UI (ADR 0056)';
const files: Record<string, string> = { [FILE]: 'export const version = 1;\n' };

function write(config: Config, origin: string) {
  return decide(
    {
      agent_type: 'developer',
      tool_name: 'Write',
      tool_input: { file_path: `${ROOT}/${FILE}`, content: 'export const version = 2;\n' },
    },
    ctxWith(config, {
      registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
      repository: origin,
      branch: 'fix/toasts',
      trusted: (file) => files[file] ?? null,
      working: (file) => files[file] ?? null,
      safe: () => true,
    }),
  );
}

describe('template-repo/AC-4: the core UI notice compares origin with template.repository', () => {
  test('template-repo/AC-4: origin equal to template.repository (an app or fork) → the notice, without ask or deny', () => {
    const result = write(loadConfig(appGates(TEMPLATE)), TEMPLATE);

    expect(result.ask).toStrictEqual([]);
    expect(result.deny).toStrictEqual([]);
    expect(result.context.join('\n')).toContain(MESSAGE);
    // CHANGED (template-repo/AC-4, ADR 0128): the notice names the brief instead of the mini spec.
    expect(result.context).toContain(
      `${FILE}: functional UI (ADR 0056): no prior decision; new behavior starts from a brief in the PR, a new component in the kit from a spec, a limited fix from neither (ADR 0128); the owner reviews it in the PR`,
    );
  });

  test('template-repo/AC-4: the template itself (maintenance and template equal) gives the same outcome', () => {
    const config = loadConfig(gatesWith({ template: { repository: TEMPLATE }, maintenance: { repository: TEMPLATE } }));

    expect(write(config, TEMPLATE).context.join('\n')).toContain(MESSAGE);
  });

  test('template-repo/AC-4: another origin → not the notice, but the ordinary protected-path notice', () => {
    const result = write(loadConfig(appGates(TEMPLATE)), OTHER);

    expect(result.context.join('\n')).not.toContain(MESSAGE);
    expect(result.context.join('\n')).toContain('gate path');
    expect(result.ask).toStrictEqual([]);
    expect(result.deny).toStrictEqual([]);
  });

  test('template-repo/AC-4: a missing key → not the notice (missing counts as unequal)', () => {
    const result = write(loadConfig(appGates(undefined)), TEMPLATE);

    expect(result.context.join('\n')).not.toContain(MESSAGE);
  });

  test('template-repo/AC-4: case counts (the comparison is exact)', () => {
    const result = write(loadConfig(appGates(TEMPLATE)), TEMPLATE.toUpperCase());

    expect(result.context.join('\n')).not.toContain(MESSAGE);
  });

  test('template-repo/AC-4: without authority no notice', () => {
    const without = decide(
      {
        agent_type: 'developer',
        tool_name: 'Write',
        tool_input: { file_path: `${ROOT}/${FILE}`, content: 'export const version = 2;\n' },
      },
      ctxWith(loadConfig(appGates(TEMPLATE))),
    );

    expect(without.context.join('\n')).not.toContain(MESSAGE);
  });
});

// CHANGED (spec gebouwd-zonder-nummer, ADR 0095): template-repo/AC-5 is withdrawn; `approvedBefore` and `openRefusal` are gone
// with `pnpm docs:status`, and with them the cases they checked.
