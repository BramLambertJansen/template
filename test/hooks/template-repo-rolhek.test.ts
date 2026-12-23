import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { appGates, gatesMet } from '../rails/template-repo-kit';

// Spec template-repo (docs/template/specs/template-repo.md) AC-3 to AC-5: the role gate and `approvedBefore` read the
// template's repo from `template.repository` in the config, no longer from a constant. Shape as test/hooks/rolhek-leerpunt.test.ts
// and test/rails/functional-ui-akkoord.test.ts. The repos here are made up (no value from the real gates.json).
const TEMPLATE = 'acme/template';
const ANDER = 'someone/else';
const ROOT = '/repo';

type Config = ReturnType<typeof loadConfig>;

function ctxMet(config: Config, authority?: Parameters<typeof decide>[1]['authority']) {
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
const leerpunt = (repo: string, label = 'leerpunt') => `gh issue create --repo ${repo} --label ${label} ${BODY}`;

// AC-3 ---------------------------------------------------------------------------------------------------------------

const GEEN_TEMPLATE =
  'gh issue create outside the lesson form: template.repository is missing from .claude/gates.json (ADR 0059)';

describe('template-repo/AC-3: the lesson target is template.repository', () => {
  const app = loadConfig(appGates(TEMPLATE));

  test('template-repo/AC-3: an app (template.repository = x, without maintenance) → a lesson for x is no ask and no deny', () => {
    expect(decide(bash(leerpunt(TEMPLATE)), ctxMet(app))).toMatchObject({ deny: [], ask: [] });
  });

  test.each([
    { naam: '-R instead of --repo', command: `gh issue create -R ${TEMPLATE} --label leerpunt ${BODY}` },
    { naam: 'repo in upper case (case-insensitive)', command: leerpunt(TEMPLATE.toUpperCase()) },
    { naam: 'label before repo', command: `gh issue create --label leerpunt --repo ${TEMPLATE} ${BODY}` },
  ])('template-repo/AC-3: an app, $naam → no ask and no deny', ({ command }) => {
    expect(decide(bash(command), ctxMet(app))).toMatchObject({ deny: [], ask: [] });
  });

  test('template-repo/AC-3: an app, another repo → ask with the repo in the reason', () => {
    const decision = decide(bash(leerpunt(ANDER)), ctxMet(app));

    expect(decision.deny).toStrictEqual([]);
    expect(decision.ask.join('\n')).toContain(`--repo must be ${TEMPLATE} exactly once`);
  });

  test('template-repo/AC-3: an app, a label other than leerpunt → ask', () => {
    expect(decide(bash(leerpunt(TEMPLATE, 'bug')), ctxMet(app)).ask.length).toBeGreaterThan(0);
  });

  test('template-repo/AC-3: a fork: the target follows template.repository of the fork', () => {
    const fork = loadConfig(appGates('acme/fork'));

    expect(decide(bash(leerpunt('acme/fork')), ctxMet(fork))).toMatchObject({ deny: [], ask: [] });
    expect(decide(bash(leerpunt(TEMPLATE)), ctxMet(fork)).ask.length).toBeGreaterThan(0);
  });

  test('template-repo/AC-3: the template itself (maintenance and template equal) → a lesson for x is no ask', () => {
    const template = loadConfig(gatesMet({ template: { repository: TEMPLATE }, onderhoud: { repository: TEMPLATE } }));

    expect(decide(bash(leerpunt(TEMPLATE)), ctxMet(template))).toMatchObject({ deny: [], ask: [] });
  });

  test('template-repo/AC-3: template.repository leads, also when maintenance has another value', () => {
    const config = loadConfig(
      gatesMet({ template: { repository: TEMPLATE }, onderhoud: { repository: 'acme/maintenance' } }),
    );

    expect(decide(bash(leerpunt(TEMPLATE)), ctxMet(config))).toMatchObject({ deny: [], ask: [] });
    expect(decide(bash(leerpunt('acme/maintenance')), ctxMet(config)).ask.length).toBeGreaterThan(0);
  });

  test('template-repo/AC-3: without a template every gh issue create of the main session is ask, with the reason from the spec', () => {
    const zonder = loadConfig(appGates(undefined));

    expect(decide(bash(leerpunt(TEMPLATE)), ctxMet(zonder)).ask).toStrictEqual([GEEN_TEMPLATE]);
    expect(decide(bash(leerpunt(ANDER)), ctxMet(zonder)).ask).toStrictEqual([GEEN_TEMPLATE]);
  });

  test('template-repo/AC-3: without a template the role gate does not fall back on onderhoud.repository', () => {
    const zonder = loadConfig(gatesMet({ template: undefined, onderhoud: { repository: TEMPLATE } }));
    const decision = decide(bash(leerpunt(TEMPLATE)), ctxMet(zonder));

    expect(decision.deny).toStrictEqual([]);
    expect(decision.ask).toStrictEqual([GEEN_TEMPLATE]);
  });

  test('template-repo/AC-3: without a template a subagent stays deny on gh issue create', () => {
    const zonder = loadConfig(appGates(undefined));

    for (const agent of ['developer', 'tester', 'reviewer', 'architect', 'docs']) {
      expect(decide(bash(leerpunt(TEMPLATE), agent), ctxMet(zonder)).deny.length, agent).toBeGreaterThan(0);
    }
  });
});

// AC-4 ---------------------------------------------------------------------------------------------------------------

const FILE = 'src/core/web/ui/toast.tsx';
const MELDING = 'functional UI (ADR 0056)';
const files: Record<string, string> = { [FILE]: 'export const version = 1;\n' };

function schrijf(config: Config, origin: string) {
  return decide(
    {
      agent_type: 'developer',
      tool_name: 'Write',
      tool_input: { file_path: `${ROOT}/${FILE}`, content: 'export const version = 2;\n' },
    },
    ctxMet(config, {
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
    const result = schrijf(loadConfig(appGates(TEMPLATE)), TEMPLATE);

    expect(result.ask).toStrictEqual([]);
    expect(result.deny).toStrictEqual([]);
    expect(result.context.join('\n')).toContain(MELDING);
    // CHANGED (template-repo/AC-4, ADR 0128): the notice names the brief instead of the mini spec.
    expect(result.context).toContain(
      `${FILE}: functional UI (ADR 0056): no prior decision; new behavior starts from a brief in the PR, a new component in the kit from a spec, a limited fix from neither (ADR 0128); the owner reviews it in the PR`,
    );
  });

  test('template-repo/AC-4: the template itself (maintenance and template equal) gives the same outcome', () => {
    const config = loadConfig(gatesMet({ template: { repository: TEMPLATE }, onderhoud: { repository: TEMPLATE } }));

    expect(schrijf(config, TEMPLATE).context.join('\n')).toContain(MELDING);
  });

  test('template-repo/AC-4: another origin → not the notice, but the ordinary protected-path notice', () => {
    const result = schrijf(loadConfig(appGates(TEMPLATE)), ANDER);

    expect(result.context.join('\n')).not.toContain(MELDING);
    expect(result.context.join('\n')).toContain('gate path');
    expect(result.ask).toStrictEqual([]);
    expect(result.deny).toStrictEqual([]);
  });

  test('template-repo/AC-4: a missing key → not the notice (missing counts as unequal)', () => {
    const result = schrijf(loadConfig(appGates(undefined)), TEMPLATE);

    expect(result.context.join('\n')).not.toContain(MELDING);
  });

  test('template-repo/AC-4: case counts (the comparison is exact)', () => {
    const result = schrijf(loadConfig(appGates(TEMPLATE)), TEMPLATE.toUpperCase());

    expect(result.context.join('\n')).not.toContain(MELDING);
  });

  test('template-repo/AC-4: without authority no notice', () => {
    const zonder = decide(
      {
        agent_type: 'developer',
        tool_name: 'Write',
        tool_input: { file_path: `${ROOT}/${FILE}`, content: 'export const version = 2;\n' },
      },
      ctxMet(loadConfig(appGates(TEMPLATE))),
    );

    expect(zonder.context.join('\n')).not.toContain(MELDING);
  });
});

// CHANGED (spec gebouwd-zonder-nummer, ADR 0095): template-repo/AC-5 is withdrawn; `approvedBefore` and `openRefusal` are gone
// with `pnpm docs:status`, and with them the cases they checked.
