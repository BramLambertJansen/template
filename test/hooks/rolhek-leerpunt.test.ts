import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { planAppInit } from '../../scripts/kit/app-init.mjs';
import { echteGates, object, prop, templateRepositoryVan } from '../rails/template-repo-kit';
import { onlyReplacedIssue } from '../support/replaced-issue.ts';

// Spec leerlus (docs/specs/leerlus.md) AC-5 to AC-7, ADR 0059 point 3: only the main session files a lesson, with
// `gh issue create --repo <template.repository> --label leerpunt …`; every other form is ask (with a reason), every
// subagent gets deny on `gh issue create` and on writing `gh issue` commands. Shape as test/hooks/rolhek.test.ts.
// CHANGED (template-repo, R-TEST-02: the spec names this file): the target is `template.repository` in gates.json, in
// the template and in an app; formerly `onderhoud.repository`, in an app the constant TEMPLATE_REPOSITORY, which is
// withdrawn.
// CHANGED (issue-leerpunt/AC-1, R-TEST-02): a lesson is filed with `pnpm issue:leerpunt`; every `gh issue` read and lesson
// form is refused for every role. The cases about flags, wrappers and aliases stay as proof that none of them gets through.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
// A missing key gives "undefined" here: the first test below then fails on an assertion (no crash on load).
const REPO = String(templateRepositoryVan(echteGates()));

function ctx() {
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
  };
}

type Verdict = 'allow' | 'ask' | 'deny' | 'context';

function verdict(payload: unknown): Verdict {
  const decision = decide(payload, ctx());
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

const bash = (command: string, agent?: string) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(agent === undefined ? {} : { agent_type: agent }),
});

const BODY = '--title "Lesson: Repeated manual work: x" --body "### Kind"';
const leerpunt = (repoFlag = `--repo ${REPO}`, labels = '--label leerpunt') =>
  `gh issue create ${repoFlag} ${labels} ${BODY}`;

const SUBAGENTS = ['developer', 'tester', 'reviewer', 'architect', 'Explore'];

/** Refused by the replacement and by no other rule, without a question. */
function expectOnlyReplaced(command: string, agent?: string, context = ctx()) {
  const decision = decide(bash(command, agent), context);
  expect(onlyReplacedIssue(decision.deny), decision.deny.join('\n')).toBe(true);
  expect(decision.ask).toStrictEqual([]);
}

test('gates.json: template.repository is an <owner>/<repo>', () => {
  expect(REPO).toMatch(/^[\w.-]+\/[\w.-]+$/);
});

describe('main session: gh issue create', () => {
  test.each([
    { name: 'right form', command: leerpunt() },
    { name: '-R instead of --repo', command: leerpunt(`-R ${REPO}`) },
    { name: 'repo in capitals', command: leerpunt(`--repo ${REPO.toUpperCase()}`) },
    { name: 'label before repo', command: `gh issue create --label leerpunt --repo ${REPO} ${BODY}` },
  ])('leerlus/AC-5: $name → refused', ({ command }) => {
    expectOnlyReplaced(command);
  });

  test.each([
    { name: 'no --repo', command: `gh issue create --label leerpunt ${BODY}` },
    { name: 'other repo', command: leerpunt('--repo someone/else') },
    { name: 'URL form', command: leerpunt(`--repo https://github.com/${REPO}`) },
    { name: 'host form', command: leerpunt(`--repo github.com/${REPO}`) },
    { name: 'no label', command: leerpunt(`--repo ${REPO}`, '') },
    { name: 'other label', command: leerpunt(`--repo ${REPO}`, '--label bug') },
    { name: '--label leerpunt,x', command: leerpunt(`--repo ${REPO}`, '--label leerpunt,x') },
    { name: 'two --label', command: leerpunt(`--repo ${REPO}`, '--label leerpunt --label x') },
    { name: 'GH_REPO=', command: `GH_REPO=someone/else ${leerpunt()}` },
    { name: 'GH_HOST=', command: `GH_HOST=example.com ${leerpunt()}` },
    { name: 'export GH_REPO', command: `export GH_REPO=someone/else && ${leerpunt()}` },
    { name: 'bash -c', command: `bash -c '${leerpunt()}'` },
  ])('leerlus/AC-5: $name → refused', ({ command }) => {
    const decision = decide(bash(command), ctx());
    // Spec guard-text-commands: the command in `bash -c` is judged as typed, so it is refused like the others.
    expect(verdict(bash(command))).toBe('deny');
    expect([...decision.deny, ...decision.ask].join(' ').trim().length).toBeGreaterThan(10);
  });
});

describe('subagent: gh issue create', () => {
  test.each(SUBAGENTS)('leerlus/AC-6: %s → deny, also with the right repo and the right label', (agent) => {
    expect([
      verdict(bash(leerpunt(), agent)),
      verdict(bash(leerpunt(`-R ${REPO}`), agent)),
      verdict(bash(`gh issue create --title x --body y`, agent)),
      verdict(bash(`bash -c '${leerpunt()}'`, agent)),
    ]).toStrictEqual(['deny', 'deny', 'deny', 'deny']);
  });
});

const SCHRIJVEND = [
  'edit',
  'close',
  'reopen',
  'delete',
  'transfer',
  'lock',
  'unlock',
  'pin',
  'unpin',
  'comment',
  'develop',
];
const SCHRIJVENDE_COMMANDOS = SCHRIJVEND.map((sub) => `gh issue ${sub} 1`);
const API_SCHRIJVEND = [
  'gh api -X POST repos/o/r/issues/1/comments -f body=x',
  'gh api repos/o/r/issues -f title=x',
  'gh api --method PATCH repos/o/r/issues/1 -f state=closed',
];

describe('subagent: writing gh issue and gh api commands', () => {
  test.each(SUBAGENTS)('leerlus/AC-7: %s → deny on gh issue edit|close|…|develop', (agent) => {
    expect(SCHRIJVENDE_COMMANDOS.map((command) => verdict(bash(command, agent)))).toStrictEqual(
      SCHRIJVEND.map(() => 'deny'),
    );
  });

  test.each(SUBAGENTS)('leerlus/AC-7: %s → deny on writing gh api to …/issues (existing rule)', (agent) => {
    expect(API_SCHRIJVEND.map((command) => verdict(bash(command, agent)))).toStrictEqual(
      API_SCHRIJVEND.map(() => 'deny'),
    );
  });

  test('leerlus/AC-7: Explore (unknown role, so reviewer) → view|list meet the replacement only, status also the read list', () => {
    expectOnlyReplaced('gh issue view 1', 'Explore');
    expectOnlyReplaced('gh issue list --label leerpunt --state all', 'Explore');
    expect(decide(bash('gh issue status', 'Explore'), ctx()).deny).toHaveLength(2);
  });

  // The reviewer is left out: its Bash allowlist does not change and does not know gh issue status. An unknown subagent
  // (Explore) counts strictly as reviewer since R-ROLE-02 and so is left out too.
  test.each(SUBAGENTS.filter((agent) => agent !== 'reviewer' && agent !== 'Explore'))(
    'leerlus/AC-7: %s → gh issue view|list|status meet the replacement only',
    (agent) => {
      for (const command of ['gh issue view 1', 'gh issue list --label leerpunt --state all', 'gh issue status'])
        expectOnlyReplaced(command, agent);
    },
  );
});

describe('main session: other gh issue commands', () => {
  // Changed by ADR 0101 (leerlus-bewijs/AC-11): a writing gh issue outside the lesson forms, here without --repo, is
  // ask for the main session. CHANGED (issue-leerpunt/AC-1): comment, edit and close are replaced forms now.
  const REPLACED_WRITES = ['edit', 'close', 'comment'];
  test.each(SCHRIJVENDE_COMMANDOS)(
    'leerlus/AC-7: main session %s → refused when replaced, else ask (ADR 0101)',
    (command) => {
      const replaced = REPLACED_WRITES.some((action) => command === `gh issue ${action} 1`);
      expect(verdict(bash(command))).toBe(replaced ? 'deny' : 'ask');
    },
  );

  test('leerlus/AC-7: main session gh api write → no new deny or ask', () => {
    expect(verdict(bash('gh api -X POST repos/o/r/issues/1/comments -f body=x'))).toBe('allow');
  });

  test('leerlus/AC-7: main session gh issue view 1 → refused', () => {
    expectOnlyReplaced('gh issue view 1');
  });
});

// Review of the build PR: gh also finds the subcommand after flags (`gh -R x issue create`), and command substitution
// in a command that matches the allow rule may not hide a writing gh command.
describe('lesson form: flags before the subcommand and substitution', () => {
  test.each(SUBAGENTS)(
    'leerlus/AC-6: %s → deny on gh -R <repo> issue create and gh issue -R <repo> create',
    (agent) => {
      expect(verdict(bash(`gh -R ${REPO} issue create --label leerpunt ${BODY}`, agent))).toBe('deny');
      expect(verdict(bash(`gh issue -R ${REPO} create --label leerpunt ${BODY}`, agent))).toBe('deny');
    },
  );

  test.each(SUBAGENTS)('leerlus/AC-7: %s → deny on gh issue --repo=<repo> comment', (agent) => {
    expect(verdict(bash(`gh issue --repo=${REPO} comment 5 -b x`, agent))).toBe('deny');
  });

  test.each([
    { name: 'gh -R other repo issue create', command: `gh -R someone/else issue create --label leerpunt ${BODY}` },
  ])('leerlus/AC-5: $name → refused', ({ command }) => {
    expectOnlyReplaced(command);
  });

  // Stricter than ask (owner choice 2026-10-27): the role gate refuses a variable word next to a gh subcommand for
  // every role.
  test.each([
    { name: '$( ) in the body', command: `${leerpunt()} --body "$(gh issue comment 42 -R someone/else -b x)"` },
    { name: 'backticks in the body', command: `${leerpunt()} --body "\`gh issue close 1\`"` },
  ])('leerlus/AC-5: $name → deny', ({ command }) => {
    expect(verdict(bash(command))).toBe('deny');
  });

  test.each([
    { name: '--repo=<repo> --label=leerpunt', command: `gh issue create --repo=${REPO} --label=leerpunt ${BODY}` },
    { name: '-R<repo> -lleerpunt', command: `gh issue create -R${REPO} -lleerpunt ${BODY}` },
    { name: '--label Leerpunt', command: leerpunt(`--repo ${REPO}`, '--label Leerpunt') },
    {
      name: '--body-file',
      command: `gh issue create --repo ${REPO} --label leerpunt --title x --body-file /tmp/leerpunt.md`,
    },
  ])('leerlus/AC-5: $name → refused', ({ command }) => {
    expectOnlyReplaced(command);
  });

  test('leerlus/AC-5: GH_REPO= in a grep pattern adds no question to the refusal', () => {
    expectOnlyReplaced(`grep -n 'GH_REPO=' docs/x.md && ${leerpunt()}`);
  });
});

// Re-review: cobra skips every flag with a value, also unknown ones; wrappers and substitution in other programs.
describe('lesson form: unknown flags, wrappers and substitution', () => {
  test.each([
    'gh --add-label x issue edit 1',
    'gh issue --remove-label x edit 1',
    'gh --duplicate-of 3 issue close 1',
    "gh --recover '' issue create -t a -b b",
    'echo "$(gh issue create -t a -b b)"',
    'sh -lc "gh issue create -t a -b b"',
    'xargs gh issue create -t a -b b',
    'eval gh issue close 1',
  ])('leerlus/AC-6/AC-7: developer → deny on %s', (command) => {
    expect(verdict(bash(command, 'developer'))).toBe('deny');
  });

  // Stricter than ask (owner choice 2026-10-27): an unknown gh group or flag can be an alias; deny for every role.
  test('leerlus/AC-5: main session, unknown flag before issue with another repo → deny', () => {
    expect(verdict(bash(`gh --recover '' issue create --label leerpunt -R someone/else ${BODY}`))).toBe('deny');
  });
});

// Re-review round 3: aliases, backticks without quotes and find -exec.
describe('lesson form: aliases and bare backticks', () => {
  test.each([
    "gh alias set ic 'issue create'",
    'gh alias import aliases.yml',
    'gh ic -R o/x -t a -b b',
    'gh co -R o/x -t a -b b',
    'echo `gh issue create -t a`',
    'find . -maxdepth 0 -exec gh issue create -t a -b b ;',
  ])('leerlus/AC-6/AC-7: developer → deny on %s', (command) => {
    expect(verdict(bash(command, 'developer'))).toBe('deny');
  });

  // github-route/AC-16 (R-TEST-02): `gh pr view` and `gh run` reads are refused, so `gh issue` carries these forms.
  test.each(['gh alias list', 'gh version'])('leerlus/AC-7: developer → no deny on %s', (command) => {
    expect(decide(bash(command, 'developer'), ctx()).deny).toStrictEqual([]);
  });

  test.each(['gh issue view 12', 'gh -R o/x issue view 5', 'gh --repo o/x issue list'])(
    'leerlus/AC-7: developer → only the replacement refuses %s',
    (command) => {
      expectOnlyReplaced(command, 'developer');
    },
  );
});

// Re-review round 4: `gh issue new` is the built-in alias of `gh issue create`; an unknown flag without `=` takes the
// next word along; a write word as an option value does not make a read command a write command.
describe('lesson form: gh issue new and write words as option value', () => {
  test.each(SUBAGENTS)('leerlus/AC-6: %s → deny on gh issue new and hidden issue create', (agent) => {
    expect(
      [
        'gh issue new -R someone/else -t a -b b',
        `gh issue -R ${REPO} new --label leerpunt -t a -b b`,
        'sh -c "gh issue new -t a -b b"',
        'gh --foo pr issue create -t a -b b',
      ].map((command) => verdict(bash(command, agent))),
    ).toStrictEqual(['deny', 'deny', 'deny', 'deny']);
  });

  test.each([
    'gh issue list --search create',
    'gh issue list --label comment',
    'gh issue ls --search close',
    // github-route/AC-16 (R-TEST-02): was `gh pr list`, now refused for every role.
    'gh issue list --label issue --search create',
    'gh issue view 5 --comments',
    'gh issue status',
  ])('leerlus/AC-7: developer → only the replacement, no write rule, on %s', (command) => {
    expectOnlyReplaced(command, 'developer');
  });

  test('leerlus/AC-5: main session, gh issue new in the lesson form and with another repo → refused', () => {
    expectOnlyReplaced(`gh issue new --repo ${REPO} --label leerpunt ${BODY}`);
    expectOnlyReplaced(`gh issue new -R someone/else --label leerpunt ${BODY}`);
  });

  test('leerlus/AC-7: main session, gh issue list --search create → only the replacement', () => {
    expectOnlyReplaced('gh issue list --search create');
  });
});

// Re-review: gh (cobra) skips empty words when looking for a subcommand; an empty word or a bare `-` before the alias
// may not escape the deny for subagents.
describe('lesson form: empty words and a bare - before the subcommand', () => {
  test.each(SUBAGENTS)('leerlus/AC-6: %s → deny on gh with an empty word or bare - before issue create', (agent) => {
    expect(
      ['gh "" ic -t a -b b', "gh '' issue new -t a -b b", 'gh - ic -t a -b b'].map((command) =>
        verdict(bash(command, agent)),
      ),
    ).toStrictEqual(['deny', 'deny', 'deny']);
  });
});

// Issue #317: `pnpm app:init` removes `onderhoud` from gates.json; the lesson form must then keep working with
// `template.repository` as target (leerlus AC-5/AC-6, ADR 0059; template-repo AC-3). Planned gates.json from
// planAppInit.
describe('after pnpm app:init: gates.json without onderhoud', () => {
  // Planning works only in the template (in an app package.json is already renamed and planAppInit throws); there the
  // real gates.json already has the app form.
  const gatesText = (): string => {
    const real = readFileSync('.claude/gates.json', 'utf8');
    if (config.onderhoud === undefined) return real;
    const options = { slug: 'timesheet', name: 'Timesheet', sha: 'abc1234' };
    return planAppInit(process.cwd(), options).find((change) => change.pad === '.claude/gates.json')?.inhoud ?? real;
  };
  const appConfig = loadConfig(gatesText());
  const appCtx = () => ({ ...ctx(), config: appConfig });
  const appVerdict = (payload: unknown): Verdict => {
    const decision = decide(payload, appCtx());
    if (decision.deny.length > 0) return 'deny';
    return decision.ask.length > 0 ? 'ask' : 'allow';
  };
  const FORM = leerpunt(`--repo ${REPO}`);

  test('the planned gates.json contains no onderhoud, but does contain template.repository', () => {
    expect(appConfig.onderhoud).toBeUndefined();
    expect(prop(appConfig, 'template')).toStrictEqual({ repository: REPO });
  });

  test('leerlus/AC-5: main session, template repo and another repo → refused', () => {
    expectOnlyReplaced(FORM, undefined, appCtx());
    expectOnlyReplaced(leerpunt('--repo someone/else'), undefined, appCtx());
  });

  test.each(SUBAGENTS)('leerlus/AC-6: %s → deny, also without onderhoud in gates.json', (agent) => {
    expect(appVerdict(bash(FORM, agent))).toBe('deny');
  });
});

// CHANGED (template-repo AC-3): no longer `onderhoud.repository` but `template.repository` sets the target.
// CHANGED (issue-leerpunt/AC-1): the gate releases no target any more; the script reads `template.repository`
// (test/scripts/issue-leerpunt.test.ts) and the reviewer's lesson read follows it (template-repo-rolhek.test.ts).
describe('template.repository opens no gh issue form', () => {
  const forkConfig = loadConfig(
    JSON.stringify({
      ...object(JSON.parse(readFileSync('.claude/gates.json', 'utf8'))),
      onderhoud: { repository: 'someone/maintenance' },
      template: { repository: 'someone/fork' },
    }),
  );

  test.each([REPO, 'someone/fork', 'someone/maintenance'])('leerlus/AC-5: --repo %s → refused', (repo) => {
    expectOnlyReplaced(leerpunt(`--repo ${repo}`), undefined, { ...ctx(), config: forkConfig });
  });
});

// Spec issue-leerpunt: the file name of the script also ends the spec and the changelog fragment; only `<name>.md` is a
// document, every name that could run the script stays refused.
describe('the script name in a document name', () => {
  test.each([
    'git add docs/template/specs/issue-leerpunt.md',
    'git add docs/template-changelog.d/claude-issue-leerpunt.md docs/x.md',
    'git log --oneline -- docs/template/specs/issue-leerpunt.md',
    'git add docs/template/specs/issue-leerpunt.md && git status',
    'git commit -F .pr-text/m.txt "docs/template/specs/issue-leerpunt.md"',
    'git -C /repo add docs/template/specs/issue-leerpunt.md',
    'pnpm exec prettier --check docs/template/specs/issue-leerpunt.md',
    'git mv docs/template/specs/issue-leerpunt.md docs/template/specs/archive/issue-leerpunt.md',
  ])('issue-leerpunt/AC-1: %s names a document → not refused', (command) => {
    expect(decide(bash(command), ctx()).deny).toStrictEqual([]);
  });

  test.each([
    'node scripts/kit/issue-leerpunt',
    'node scripts/kit/issue-leerpunt.mjs comment 5 b.txt',
    'node scripts/kit/issue-leerpunt.js',
    'node scripts/kit/issue-leerpunt.ts',
    'node x/issue-leerpunt.md.mjs',
    'node x/issue-leerpunt.mdx',
    'node x/issue-leerpunt.md-run',
    'node x/issue-leerpunt.md/run.mjs',
    'node x/issue-leerpunt.md*',
    'node x/issue-leerpunt.md{,.mjs}',
    'node x/issue-leerpunt.md$EXT',
    'git add docs/issue-leerpunt.md; node scripts/kit/issue-leerpunt.mjs',
  ])('issue-leerpunt/AC-1: %s could run the script → refused', (command) => {
    expect(decide(bash(command), ctx()).deny).not.toStrictEqual([]);
  });
});

// Review of the build: the wrappers of the role gate run another command too, like the command runners.
describe('gh issue behind a command wrapper', () => {
  // CHANGED (gate-launchers/AC-17, R-TEST-02: the spec names these rows): `setsid`, `stdbuf`, `flock` and `doas` are
  // read past now, so they moved to the block below.
  test.each(['unbuffer gh issue delete 5', 'chroot / gh issue lock 5'])(
    'leerlus/AC-6: %s → ask for the main session, deny for a subagent',
    (command) => {
      expect(decide(bash(command), ctx()).ask.join('\n')).toContain('gh issue inside');
      expect(verdict(bash(command))).not.toBe('allow');
      for (const agent of SUBAGENTS) expect(verdict(bash(command, agent)), agent).toBe('deny');
    },
  );

  test('leerlus/AC-6: sudo is peeled off, so the replacement refuses the command itself', () => {
    expect(decide(bash('sudo gh issue close 5'), ctx()).deny.join('\n')).toContain('`gh issue close` is replaced');
  });
});

describe('gate-launchers/AC-17 gh issue behind a launcher', () => {
  const reasons = (command: string, agent?: string): string[] => {
    const decision = decide(bash(command, agent), ctx());
    return [...decision.deny, ...decision.ask];
  };
  const rank = (command: string, agent?: string): number =>
    ({ allow: 0, context: 0, ask: 1, deny: 2 })[verdict(bash(command, agent))];

  test.each([
    { launcher: 'setsid', bare: 'gh issue comment 5 --body x' },
    { launcher: 'stdbuf -o0', bare: 'gh issue create -t a -b b' },
    { launcher: 'flock /tmp/l', bare: 'gh issue edit 5 --title t' },
    { launcher: 'doas', bare: 'gh issue reopen 5' },
  ])('gate-launchers/AC-17: $launcher $bare', ({ launcher, bare }) => {
    const command = `${launcher} ${bare}`;
    const failures = [undefined, ...SUBAGENTS].flatMap((agent) => {
      const missing = reasons(bare, agent).filter((reason) => !reasons(command, agent).includes(reason));
      const lower = rank(command, agent) < rank(bare, agent);
      return lower || missing.length > 0
        ? [`${agent ?? 'main session'}: ${String(missing.length)} reason(s) lost`]
        : [];
    });

    expect(failures).toStrictEqual([]);
  });
});
