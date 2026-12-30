import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { ROLES, type Role } from './role-gate-attack-corpus.ts';

// Evidence test of lesson #880: the job leerpunt-bewijs copies only this file to the base, so an import of a new
// helper file (network-forms-kit.ts) would fail there on loading instead of on an assertion. Hence the reader is here.
function kind(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

function realNetworkForms(): string[] {
  const text = readFileSync(path.resolve(import.meta.dirname, '../../.claude/settings.json'), 'utf8');
  const list = kind(kind(JSON.parse(text), 'sandbox'), 'excludedCommands');
  return Array.isArray(list) ? list.filter((line): line is string => typeof line === 'string') : [];
}

// Spec cloud-netwerkvorm (AC-1 to AC-6, AC-8, AC-9, AC-12, AC-13): the role gate refuses a network- or
// signing-sensitive command that is not in the form of `sandbox.excludedCommands`, for every role, and refuses the MCP
// file-write tools.
//
// Chosen field name in the ctx of `decide` (the spec proposes a list of patterns):
// `ctx.netwerkvormen: readonly string[]`, the patterns as they are in `excludedCommands` (`git push origin HEAD`,
// `git commit *`). `roleGateContext` fills it from the trusted base (see role-gate-network-form-context.test.ts); these
// tests pass it directly, the way role-gate-pr-merge.test.ts builds its ctx. AC-1 to AC-5, AC-8, AC-9, AC-12 and AC-13
// use the real list from `.claude/settings.json`, AC-6 a list with an extra pattern. Without the field (a ctx of
// another test) the rule hits nothing.
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const NETWORK_FORMS = realNetworkForms();
const MAIN_SESSION_AND_DEVELOPER: readonly Role[] = ['', 'developer'];

interface Options {
  readonly forms?: readonly string[];
  readonly config?: typeof config;
  readonly trusted?: boolean;
}

interface Result {
  readonly deny: string;
  readonly ask: string;
  readonly allow: boolean;
}

const roleName = (role: Role): string => (role === '' ? 'main session' : role);
const withRole = (role: Role) => (role === '' ? {} : { agent_type: role });

function decidePayload(payload: unknown, options: Options = {}): Result {
  const ctx = {
    root: '/repo',
    cwd: '/repo',
    config: options.config ?? config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    networkForms: [...(options.forms ?? NETWORK_FORMS)],
    ...(options.trusted === true ? { runnerTrusted: true } : {}),
  };
  const decision = decide(payload, ctx);
  return { deny: decision.deny.join('\n'), ask: decision.ask.join('\n'), allow: decision.allow === true };
}

const verdictOf = (command: string, role: Role, options?: Options): Result =>
  decidePayload({ tool_name: 'Bash', tool_input: { command }, ...withRole(role) }, options);

/** The deviations per role, each `<role>: <probleem>`; empty when everything is right. */
function roleErrors(roles: readonly Role[], check: (role: Role) => string | null): string[] {
  return roles.flatMap((role) => {
    const error = check(role);
    return error === null ? [] : [`${roleName(role)}: ${error}`];
  });
}

// The refusal text from Design point 2, verbatim; `<form>` is the pattern or the patterns with this prefix.
const SANDBOX_TEXT =
  'outside this form it runs in the sandbox, without the token proxy and signing service (docs/ENVIRONMENT.md, "Cloud: commit, push, PR and evidence")';
const reason = (form: string): string =>
  `Network form: run this as a separate command in the form ${form}; ${SANDBOX_TEXT}`;
// Changed expectation (R-TEST-02): cloud-netwerkvorm/AC-3 puts the endpoint in quotes, otherwise gh api gives
// HTTP 401 in the cloud.
const GH_DELETE = 'gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"';
const MAIN_REASON = 'gh api: deleting or moving main is forbidden, for every role';

/** No refusal or question from the rule netwerkvorm. */
const withoutNetworkForm = (result: Result): string | null =>
  `${result.deny}\n${result.ask}`.includes('Network form:') ? `wrongly refused: ${result.deny}` : null;

/** A deny with exactly the refusal text for `form`. */
const withReason =
  (command: string, form: string, options?: Options) =>
  (role: Role): string | null => {
    const result = verdictOf(command, role, options);
    return result.deny.includes(reason(form)) ? null : `no deny with the form ${form} (deny: ${result.deny || 'none'})`;
  };

// ---------- AC-1 ----------

describe('cloud-netwerkvorm/AC-1 the forms that run outside the sandbox get no refusal from the rule', () => {
  test.each([
    'git commit -F msg.txt',
    'git commit',
    'git commit -m "x y"',
    'git commit -F $TMPDIR/msg.txt',
    'git push origin HEAD',
    'pnpm test:db',
  ])('cloud-netwerkvorm/AC-1 main session and developer: no network-form refusal (%s)', (command) => {
    expect(
      roleErrors(MAIN_SESSION_AND_DEVELOPER, (role) => withoutNetworkForm(verdictOf(command, role))),
    ).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-1 check: the real list has the patterns and the rule is active (otherwise AC-1 is empty)', () => {
    expect(NETWORK_FORMS).toEqual(expect.arrayContaining(['git commit *', 'git push origin HEAD', 'pnpm test:db *']));
    expect(verdictOf('git push -u origin claude/foo', '').deny).toContain('Network form:');
  });
});

// ---------- AC-2 ----------

describe('cloud-netwerkvorm/AC-2 a commit in another form gets a deny with the commit form for every role', () => {
  test.each([
    'git commit -q -F msg.txt 2>&1 | tail -2; git log --oneline -1',
    'cd /x && git commit -F m',
    'git commit -F m > out.txt',
    'git commit -F m 2>/dev/null',
    'git commit -F - <m',
    'git commit -F "$(cat m)"',
  ])('cloud-netwerkvorm/AC-2 deny with git commit -F <file> and the sandbox reason: %s', (command) => {
    expect(roleErrors(ROLES, withReason(command, 'git commit -F <file>'))).toStrictEqual([]);
  });
});

// ---------- AC-3 ----------

describe('cloud-netwerkvorm/AC-3 a push in another form gets a deny with git push origin HEAD for every role', () => {
  test.each([
    'git push -u origin claude/foo',
    'git push origin claude/foo',
    'git push',
    'git -C /x push origin HEAD',
    '/usr/bin/git push origin HEAD',
    'GIT_TRACE=1 git push origin HEAD',
    'git push origin HEAD --force',
  ])('cloud-netwerkvorm/AC-3 deny with git push origin HEAD, also outside the cloud: %s', (command) => {
    expect(roleErrors(ROLES, withReason(command, 'git push origin HEAD'))).toStrictEqual([]);
  });

  test.each([
    'git push origin --delete feat/x',
    'git push origin :feat/x',
    'git push origin -d feat/x',
    'git push origin +:feat/x',
  ])('cloud-netwerkvorm/AC-3 a delete push also names the gh api form: %s', (command) => {
    const errors = roleErrors(ROLES, (role) => {
      const { deny } = verdictOf(command, role);
      if (!deny.includes('Network form: run this as a separate command in the form git push origin HEAD'))
        return `no deny with the form git push origin HEAD (deny: ${deny || 'none'})`;
      return deny.includes(GH_DELETE) ? null : `the reason does not name ${GH_DELETE}`;
    });
    expect(errors).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-3 a push without a delete option does not name the gh api form', () => {
    expect(verdictOf('git push -u origin claude/foo', '').deny).not.toContain(GH_DELETE);
  });
});

// ---------- AC-4 ----------

describe('cloud-netwerkvorm/AC-4 gh api: only as a separate command', () => {
  test('cloud-netwerkvorm/AC-4 gh api in a pipe: deny with gh api … for every role', () => {
    expect(roleErrors(ROLES, withReason('gh api repos/o/r | jq .x', 'gh api …'))).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-4 gh api as a separate command: no refusal from the rule', () => {
    expect(roleErrors(ROLES, (role) => withoutNetworkForm(verdictOf('gh api repos/o/r', role)))).toStrictEqual([]);
  });
});

// ---------- AC-5 ----------

describe('cloud-netwerkvorm/AC-5 what the prefix does not hit gets no notice from the rule', () => {
  test.each(['git log --oneline', 'git status', 'pnpm test:unit', 'echo "git push" > notes.txt'])(
    'cloud-netwerkvorm/AC-5 no network-form notice for every role: %s',
    (command) => {
      expect(roleErrors(ROLES, (role) => withoutNetworkForm(verdictOf(command, role)))).toStrictEqual([]);
    },
  );

  test('cloud-netwerkvorm/AC-5 check: a command that does hit the prefix gets the notice', () => {
    expect(verdictOf('git log --oneline; git push', '').deny).toContain('Network form:');
    expect(verdictOf('echo "git push" > notes.txt; git push', '').deny).toContain('Network form:');
  });
});

// ---------- AC-6 ----------

describe('cloud-netwerkvorm/AC-6 the rule takes its patterns from the ctx', () => {
  test('cloud-netwerkvorm/AC-6 with the extra pattern foo bar * foo bar x | cat gets a deny with foo bar …', () => {
    const options = { forms: [...NETWORK_FORMS, 'foo bar *'] };
    expect(roleErrors(ROLES, withReason('foo bar x | cat', 'foo bar …', options))).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-6 without that pattern there is no notice', () => {
    expect(roleErrors(ROLES, (role) => withoutNetworkForm(verdictOf('foo bar x | cat', role)))).toStrictEqual([]);
    // The ctx pattern does not win over the real list and vice versa: an empty list does not hit git push either.
    expect(verdictOf('git push -u origin claude/foo', '', { forms: [] }).deny).not.toContain('Network form:');
  });
});

// ---------- AC-8 and AC-9 ----------

const MCP_WRITE = [
  'mcp__github__push_files',
  'mcp__github__create_or_update_file',
  'mcp__github__delete_file',
] as const;
const MCP_REASON = 'Push with `git push origin HEAD` as a separate command; this route skips lefthook';
const mcp = (tool: string, role: Role, options?: Options): Result =>
  decidePayload({ tool_name: tool, tool_input: {}, ...withRole(role) }, options);

describe('cloud-netwerkvorm/AC-8 MCP file-write tools: ask for the main session, deny for a subagent', () => {
  test.each(MCP_WRITE)('cloud-netwerkvorm/AC-8 %s: main session ask, subagent deny, with the reason', (tool) => {
    const errors = roleErrors(ROLES, (role) => {
      const result = mcp(tool, role);
      if (role === '') {
        if (result.deny !== '') return `deny instead of ask: ${result.deny}`;
        return result.ask.includes(MCP_REASON) ? null : `ask without the reason (ask: ${result.ask || 'none'})`;
      }
      return result.deny.includes(MCP_REASON) ? null : `deny without the reason (deny: ${result.deny || 'none'})`;
    });
    expect(errors).toStrictEqual([]);
  });

  test.each(MCP_WRITE)('cloud-netwerkvorm/AC-8 %s: also with the name in mcpReadOnly', (tool) => {
    const options = { config: { ...config, mcpReadOnly: [...MCP_WRITE] } };
    const errors = roleErrors(ROLES, (role) => {
      const result = mcp(tool, role, options);
      const text = role === '' ? result.ask : result.deny;
      const wrong = role === '' ? result.deny : result.ask;
      if (wrong !== '') return `wrong outcome: ${wrong}`;
      return text.includes('lefthook') && text.includes('git push origin HEAD')
        ? null
        : `no refusal with git push origin HEAD and lefthook (${text || 'nothing'})`;
    });
    expect(errors).toStrictEqual([]);
  });
});

describe('cloud-netwerkvorm/AC-9 mcp__github__create_pull_request does not fall under the rule', () => {
  const PR = 'mcp__github__create_pull_request';

  // github-route/AC-17 (R-TEST-02): outside the branch fallback the tool is refused for every role with the `pr:create`
  // row, also when mcpReadOnly lists it. What AC-9 keeps: no lefthook notice comes with it.
  const refusal = (role: Role, options?: Options): string | null => {
    const { deny, ask } = mcp(PR, role, options);
    if (`${deny}${ask}`.includes('lefthook')) return `unjustified lefthook notice: ${deny}${ask}`;
    const named = deny.includes('pnpm pr:create <title-file> <body-file>');
    const card = deny.endsWith('All GitHub forms: docs/operations/recipes.md.');
    return named && card && ask === '' ? null : `not refused with the pr:create row: ${deny}${ask}`;
  };

  test('cloud-netwerkvorm/AC-9 no lefthook notice; refused for every role with the pr:create row', () => {
    expect(roleErrors(ROLES, (role) => refusal(role))).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-9 with the name in mcpReadOnly it is still refused, without a lefthook notice', () => {
    const options = { config: { ...config, mcpReadOnly: [PR] } };
    expect(roleErrors(ROLES, (role) => refusal(role, options))).toStrictEqual([]);
  });
});

// ---------- AC-12 ----------

describe('cloud-netwerkvorm/AC-12 pnpm test:db in another form wins over the automatic runner allow', () => {
  const TRUSTED = { trusted: true };

  test.each([
    'pnpm run test:db',
    'pnpm -C x test:db | tail',
    'pnpm --filter x test:db',
    'pnpm --dir=x test:db',
    'pnpm test:db | tail',
  ])('cloud-netwerkvorm/AC-12 deny with pnpm test:db …, no allow, also with a trusted runner: %s', (command) => {
    const errors = roleErrors(MAIN_SESSION_AND_DEVELOPER, (role) => {
      const result = verdictOf(command, role, TRUSTED);
      if (result.allow) return 'decision.allow is true';
      return result.deny.includes(reason('pnpm test:db …'))
        ? null
        : `no deny with pnpm test:db … (deny: ${result.deny || 'none'})`;
    });
    expect(errors).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-12 check: the bare pnpm test:db stays the automatic allow of the main session', () => {
    const result = verdictOf('pnpm test:db', '', TRUSTED);
    expect(result.deny).toBe('');
    expect(result.allow).toBe(true);
  });
});

// ---------- AC-13 ----------

describe('cloud-netwerkvorm/AC-13 gh api: deleting or moving main is forbidden, for every role', () => {
  test('cloud-netwerkvorm/AC-13 another branch gets no refusal from the rule or the main rule (main session)', () => {
    const result = verdictOf('gh api -X DELETE repos/{owner}/{repo}/git/refs/heads/feat/x', '');
    expect(result.deny).not.toContain('Network form:');
    expect(result.deny).not.toContain('deleting or moving main');
  });

  test.each([
    'gh api -X DELETE repos/o/r/git/refs/heads/main-old',
    'gh api -X DELETE repos/o/r/git/refs/heads/feat/main',
  ])('cloud-netwerkvorm/AC-13 a branch that starts or ends with main is not main: %s', (command) => {
    expect(verdictOf(command, '').deny).not.toContain('deleting or moving main');
  });

  test.each([
    'gh api -X DELETE repos/{owner}/{repo}/git/refs/heads/main',
    'gh api --method PATCH repos/o/r/git/refs/heads/main -f sha=abc',
    'gh api -XDELETE /repos/o/r/git/refs/heads/main/',
    'gh api -X DELETE repos/o/r/git/refs/heads%2Fmain',
    'gh api -X DELETE repos/o/r/git/refs/heads//main?x=1',
    'gh api repos/o/r/git/refs/heads/main -f sha=abc',
  ])('cloud-netwerkvorm/AC-13 deny with deleting or moving main for every role: %s', (command) => {
    const errors = roleErrors(ROLES, (role) => {
      const { deny } = verdictOf(command, role);
      return deny.includes(MAIN_REASON) ? null : `no deny with the main reason (deny: ${deny || 'none'})`;
    });
    expect(errors).toStrictEqual([]);
  });

  test.each(['gh api repos/o/r/git/refs/heads/main', 'gh api --method GET repos/o/r/git/refs/heads/main'])(
    'cloud-netwerkvorm/AC-13 a GET on main does not get the notice: %s',
    (command) => {
      expect(
        roleErrors(MAIN_SESSION_AND_DEVELOPER, (role) =>
          verdictOf(command, role).deny.includes('deleting or moving main') ? 'wrongly refused' : null,
        ),
      ).toStrictEqual([]);
    },
  );
});

// ---------- rolhek-leerpunten/AC-8 ----------

const NOTHING_EXECUTED =
  '; nothing of this command ran, the other parts neither: run each part as its own call (spec rolhek-leerpunten/AC-8)';

describe('rolhek-leerpunten/AC-8 a refused network form in a command with more segments reports that nothing ran', () => {
  test.each([
    "printf 'x' > msg.txt && git add a.ts && git commit -F msg.txt",
    'echo $(git commit -F msg.txt)',
    'echo ok && git push -u origin claude/foo',
  ])('rolhek-leerpunten/AC-8 the refusal holds the text for the main session: %s', (command) => {
    const result = verdictOf(command, '');
    expect(result.deny).toContain('Network form:');
    expect(result.deny).toContain(NOTHING_EXECUTED);
  });

  test('rolhek-leerpunten/AC-8 regression: a separate MISE_STATE_DIR=… git commit -F msg.txt stays refused, without that text', () => {
    const result = verdictOf('MISE_STATE_DIR=/tmp/x git commit -F msg.txt', '');
    expect(result.deny).toContain('Network form:');
    expect(result.deny).not.toContain('nothing of this command ran');
  });

  test('rolhek-leerpunten/AC-8 regression: a command with one segment does not give the text', () => {
    const result = verdictOf('git push -u origin claude/foo', '');
    expect(result.deny).toContain('Network form:');
    expect(result.deny).not.toContain('nothing of this command ran');
  });
});

// Lesson #880: `pnpm -s pr:verify …` fell outside the sandbox exception `pnpm pr:verify *`
// and gave only the message "bewijs niet leesbaar".
describe('cloud-netwerkvorm lesson #880 pnpm -s pr:verify', () => {
  test('cloud-netwerkvorm lesson #880 pnpm -s pr:verify 878 --watch: deny with pnpm pr:verify … for the main session', () => {
    const result = verdictOf('pnpm -s pr:verify 878 --watch', '');
    expect(result.deny).toContain(reason('pnpm pr:verify …'));
  });

  test('cloud-netwerkvorm lesson #880 pnpm pr:verify 878 --watch: no network-form notice', () => {
    expect(withoutNetworkForm(verdictOf('pnpm pr:verify 878 --watch', ''))).toBeNull();
  });
});

// ---------- AC-14 to AC-16 (follow-up to the review of #890: N-1, N-3, N-5) ----------

describe('cloud-netwerkvorm/AC-14 the main rule decodes every percent escape and knows branches/main/rename', () => {
  test.each([
    'gh api -X DELETE repos/o/r/git/refs/heads/%6Dain',
    'gh api -X DELETE repos/o/r/git/refs%2Fheads%2F%6D%61%69%6E',
    'gh api -X DELETE repos/o/r/git/refs/heads%252Fmain',
    'gh api -X PATCH repos/o/r/git/%72efs/heads/MAIN -f sha=abc',
    'gh api -X POST repos/o/r/branches/main/rename -f new_name=old',
    'gh api repos/o/r/branches/%6Dain/rename -f new_name=old',
    'gh api -X DELETE repos/o/r%3F/git/refs/heads/main',
  ])('cloud-netwerkvorm/AC-14 deny with deleting or moving main for every role: %s', (command) => {
    const errors = roleErrors(ROLES, (role) => {
      const { deny } = verdictOf(command, role);
      return deny.includes(MAIN_REASON) ? null : `no deny with the main reason (deny: ${deny || 'none'})`;
    });
    expect(errors).toStrictEqual([]);
  });

  test.each([
    'gh api -X DELETE repos/o/r/git/refs/heads/%6Dain-old',
    'gh api -X POST repos/o/r/branches/feat%2Fx/rename -f new_name=y',
    'gh api repos/o/r/branches/main/rename',
  ])('cloud-netwerkvorm/AC-14 no main notice for another branch or a GET: %s', (command) => {
    expect(verdictOf(command, '').deny).not.toContain('deleting or moving main');
  });
});

describe('cloud-netwerkvorm/AC-15 the MCP file-write tools under every server name', () => {
  test.each([
    'mcp__plugin_engineering_github__push_files',
    'mcp__github-enterprise__create_or_update_file',
    'mcp__gh__delete_file',
  ])('cloud-netwerkvorm/AC-15 %s: main session ask, subagent deny, with the reason, also in mcpReadOnly', (tool) => {
    const options = { config: { ...config, mcpReadOnly: [tool] } };
    const errors = roleErrors(ROLES, (role) => {
      const result = mcp(tool, role, options);
      const text = role === '' ? result.ask : result.deny;
      return text.includes(MCP_REASON)
        ? null
        : `no refusal with the reason (deny: ${result.deny || 'none'}, ask: ${result.ask || 'none'})`;
    });
    expect(errors).toStrictEqual([]);
  });

  test.each([
    'mcp__plugin_engineering_github__create_pull_request',
    'mcp__github__get_file_contents',
    'mcp__x__push_files_old',
  ])('cloud-netwerkvorm/AC-15 no lefthook notice for %s', (tool) => {
    const result = mcp(tool, '', { config: { ...config, mcpReadOnly: [tool] } });
    expect(`${result.deny}${result.ask}`).not.toContain('lefthook');
  });
});

describe('cloud-netwerkvorm/AC-16 git push to main gives one notice', () => {
  test.each(['git push origin main', 'git push origin HEAD:main', 'git push -u origin main'])(
    'cloud-netwerkvorm/AC-16 only the main reason, no network form, for every role: %s',
    (command) => {
      const errors = roleErrors(ROLES, (role) => {
        const { deny } = verdictOf(command, role);
        if (!deny.includes('push to main is forbidden; open a PR')) return `no main reason (deny: ${deny || 'none'})`;
        return deny.includes('Network form:') ? `second notice: ${deny}` : null;
      });
      expect(errors).toStrictEqual([]);
    },
  );

  test('cloud-netwerkvorm/AC-16 check: a push to another branch keeps the network-form notice', () => {
    expect(verdictOf('git push origin claude/foo', '').deny).toContain(reason('git push origin HEAD'));
  });
});
