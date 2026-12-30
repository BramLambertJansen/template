import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// This proves only configuration; native Claude, hooks and GitHub each need real evidence of their own in the PR.
function section(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

const settings = section(JSON.parse(readFileSync('.claude/settings.json', 'utf8')));
const permissions = section(settings['permissions']);
const allow = strings(permissions['allow']);
const sandbox = section(settings['sandbox']);
const filesystem = section(sandbox['filesystem']);
// Recorded before implementation from the accepted design baseline; no runtime baseline from the changed settings.
const boundaries = section(
  JSON.parse(readFileSync('test/rails/fixtures/claude-sandbox-workflow/boundaries.json', 'utf8')),
);

// claude-sandbox-werkstraat/AC-7: mandatory sandbox and existing permission boundaries stay set.
test('sandbox runs ordinary Bash explicitly automatically within the existing mandatory boundary', () => {
  expect(sandbox['autoAllowBashIfSandboxed']).toBe(true);
  expect(sandbox['enabled']).toBe(true);
  expect(sandbox['failIfUnavailable']).toBe(true);
  expect(sandbox['allowUnsandboxedCommands']).toBe(false);
  expect(permissions['disableBypassPermissionsMode']).toBe('disable');
  expect(permissions['defaultMode']).toBe('acceptEdits');
});

// claude-sandbox-werkstraat/AC-3 and claude-sandbox-werkstraat/AC-4 (config part): targeted Git permissions.
// This runs no native commit, pre-push or GitHub command; that evidence belongs separately in the PR.
test.each(['Bash(git add *)', 'Bash(git commit *)', 'Bash(git push origin HEAD)'])(
  'targeted ordinary work command gets permission: %s',
  (rule) => {
    expect(allow).toContain(rule);
  },
);

// github-route/AC-16 (R-TEST-02): these forms are refused by the role gate, so no allow rule may invite them.
test.each(['create', 'view', 'list', 'diff', 'checks'])('gh pr %s has no allow rule', (action) => {
  expect(allow.filter((rule) => rule.startsWith(`Bash(gh pr ${action}`))).toStrictEqual([]);
});

// claude-sandbox-werkstraat/AC-5 (config part): no broad Git rights or new upstream permission.
// The real trial in the main checkout and a linked worktree stays separate native evidence in the PR.
test('no broad Git, gh or upstream permission for the daily HEAD push', () => {
  const broad = ['Bash(git *)', 'Bash(git push *)', 'Bash(gh *)', 'Bash(gh pr *)'];
  expect(allow.filter((rule) => broad.includes(rule))).toEqual([]);
  expect(allow.filter((rule) => /^Bash\(git push .*(?: -u|--set-upstream)/.test(rule))).toEqual([]);
});

// CHANGED (spec read-design-link, R-TEST-02): the rule on the whole server `claude-artifacts` in the recorded deny list
// is replaced by one line per kind of tool that does more than read a design.
test('deny and ask stay unchanged next to the targeted new allows', () => {
  expect(permissions['deny']).toEqual(boundaries['deny']);
  expect(permissions['ask']).toEqual(boundaries['ask']);
});

// cloud-pr-route/AC-1: the nine runner exceptions plus the five commands of the cloud route (ADR 0061, revised).
// Changed by spec cloud-pr-route (R-TEST-02): the boundary changes on purpose; the comparison with the fixture stays.
// CHANGED (spec ci-log, ADR 0102 point 2, R-TEST-02): `pnpm pr:log *` is added, under the same anchor test.
// CHANGED (owner decision, ADR 0119 point 3, R-TEST-02): `pnpm pr:snapshot *` is added, under the same anchor test.
// CHANGED (owner decision, spec github-route/AC-14, ADR 0120, R-TEST-02): `pnpm pr:create *` is added, under the anchor check.
// CHANGED (owner decision, 2026-12-22, spec github-route/AC-14, R-TEST-02; AC text holds): `pnpm pr:reply *`
// replaces the close script.
// CHANGED (issue-leerpunt/AC-1, R-TEST-02): `pnpm issue:leerpunt *` is added, under the anchor check.
// CHANGED (owner decision, spec starter-release, ADR 0130, R-TEST-02): `pnpm starter:release *` is added, under the anchor check.
// CHANGED (owner decision, spec english-conversion-names, rule 5 point 6, R-TEST-02): `pnpm issue:lesson *` and
// `pnpm metrics *` are added, the English names of two scripts that are in the list already.
const RUNNER = [
  'pnpm pr:merge *',
  'pnpm pr:log *',
  'pnpm pr:snapshot *',
  'pnpm pr:create *',
  'pnpm pr:reply *',
  'pnpm issue:lesson *',
  'pnpm starter:release *',
  'pnpm test:db *',
  'pnpm ui:check *',
  'pnpm gate:slow *',
  'pnpm db:generate *',
  'pnpm check:snapshot *',
];
// CHANGED (lesson #899, owner decision, R-TEST-02): `pnpm meting *` is added, so the trend reaches `gh`.
// CHANGED (spec retro, AC-13 and OV-4, R-TEST-02): the signal search and the retro are added.
const CLOUD_ROUTE = [
  'git commit *',
  'git push origin HEAD',
  'gh api *',
  'pnpm pr:verify *',
  'pnpm metrics *',
  'node scripts/kit/signal-search.mjs *',
  'node scripts/kit/retro.mjs *',
];

test('runner exceptions and the cloud route, equal to the recorded boundary', () => {
  expect(sandbox['excludedCommands']).toEqual(boundaries['excludedCommands']);
  expect(boundaries['excludedCommands']).toEqual([...RUNNER, ...CLOUD_ROUTE]);
});

// retro/AC-13 (OV-4): the signal search and the retro run outside the sandbox, and nothing broader of `node` does.
const RETRO_ROUTE = ['node scripts/kit/signal-search.mjs *', 'node scripts/kit/retro.mjs *'];

test('retro/AC-13: excludedCommands ends with exactly the signal search and the retro', () => {
  expect(strings(sandbox['excludedCommands']).slice(-2)).toStrictEqual(RETRO_ROUTE);
});

test('retro/AC-13: they are the only node patterns, and neither is in allow', () => {
  const nodePatterns = strings(sandbox['excludedCommands']).filter((rule) => /^node\b/.test(rule));
  expect(nodePatterns).toStrictEqual(RETRO_ROUTE);
  expect(
    allow.filter((rule) => /signal-search|retro\.mjs|^Bash\(node \*|^Bash\(node scripts\/(?:kit\/)?\*/.test(rule)),
  ).toStrictEqual([]);
});

// cloud-pr-route/AC-2: regression guard, no generic pnpm, Git or gh exclusion.
test('no generic pnpm, Git or gh exclusion', () => {
  const generic = ['git *', 'git push *', 'gh *', 'pnpm *', 'pnpm run *'];
  expect(strings(sandbox['excludedCommands']).filter((rule) => generic.includes(rule))).toEqual([]);
});

test('network and read boundary stay equal; only the proven gh cache may additionally become writable', () => {
  expect(sandbox['network']).toEqual(boundaries['network']);
  expect(filesystem['allowRead']).toEqual(boundaries['allowRead']);
  expect(filesystem['denyRead']).toEqual(boundaries['denyRead']);
  expect([[], ['~/.cache/gh']]).toContainEqual(filesystem['allowWrite'] ?? []);
});

// claude-sandbox-werkstraat/AC-11 (ADR 0085): only the worktree install script is allowed; install forms of pnpm
// stay on ask and no global pnpm directory becomes writable.
const ask = strings(permissions['ask']);

test('the worktree install script is literally in allow', () => {
  expect(allow).toContain('Bash(node scripts/kit/worktree-install.mjs)');
});

// The full set of pnpm forms that change dependencies. Every form must be on ask (a lower bound, so the list cannot
// shrink); besides that the set is derived from ask itself, so a form added later is guarded too.
const INSTALL_VERBS = ['add', 'install', 'i', 'update', 'up', 'upgrade', 'remove', 'rm', 'uninstall', 'un'];
const INSTALL_RULE = new RegExp(`^Bash\\(pnpm (${INSTALL_VERBS.join('|')})[ )]`);
const askInstallLines = ask.filter((rule) => INSTALL_RULE.test(rule));

test.each(INSTALL_VERBS.map((verb) => `Bash(pnpm ${verb} *)`))(
  'install form stays on ask and does not enter allow: %s',
  (rule) => {
    expect(ask).toContain(rule);
    expect(allow).not.toContain(rule);
  },
);

test('every install rule on ask (derived from settings.json) is missing from allow', () => {
  expect(askInstallLines.length).toBeGreaterThanOrEqual(INSTALL_VERBS.length);
  expect(allow.filter((rule) => askInstallLines.includes(rule))).toEqual([]);
});

test('allow holds no pnpm install form and no broad node or pnpm rule', () => {
  expect(allow.filter((rule) => INSTALL_RULE.test(rule))).toEqual([]);
  expect(allow).not.toContain('Bash(node *)');
  expect(allow).not.toContain('Bash(node scripts/kit/*)');
  expect(allow).not.toContain('Bash(pnpm *)');
});

// Owner decision of 17 December 2026 (D25, ticket 36): these nine rules were temporary and end before 1 January 2027.
// `gh api` runs outside the sandbox and an allow rule on it also covers writes, so no form of it returns to allow.
test.each([
  'Bash(pnpm exec vitest run *)',
  'Bash(pnpm exec eslint *)',
  'Bash(pnpm exec prettier --check *)',
  'Bash(git fetch origin *)',
  'Bash(git switch --no-track -c *)',
  'Bash(git checkout * -- *)',
  'Bash(git merge origin/main --no-commit --no-ff)',
  'Bash(node scripts/kit/starter-assemble.mjs *)',
  'Bash(gh api repos/BramLambertJansen/template/pulls*)',
])('temporary allow rule stays gone: %s', (rule) => {
  expect(allow).not.toContain(rule);
});

test('no gh api rule in allow', () => {
  expect(allow.filter((rule) => rule.startsWith('Bash(gh api'))).toEqual([]);
});

test('no global pnpm directory made writable or readable in sandbox.filesystem', () => {
  const paths = [...strings(filesystem['allowWrite']), ...strings(filesystem['allowRead'])];
  expect(paths.filter((path) => /pnpm|\.local\/(share|state)|\.cache/i.test(path) && path !== '~/.cache/gh')).toEqual(
    [],
  );
});

// claude-sandbox-werkstraat/AC-8 (config part): supplychain and verifyDepsBeforeRun stay set.
// The real run/exec refusal behaviour is in test/scripts/dependency-readiness.test.ts.
// CHANGED (spec floor-list/AC-8, ticket 40, R-TEST-02): the expected settings stand here, no longer in the fixture, so
// a change of the file together with its copy cannot pass. Only whole comment lines and blank lines are left out.
const PNPM_SETTINGS = [
  'packages:',
  '  - "."',
  'verifyDepsBeforeRun: error',
  'minimumReleaseAge: 10080',
  'minimumReleaseAgeExclude:',
  '  - minimatch@11.0.25',
  '  - "@isaacs/nonrecursive-glob-match@1.1.13"',
  'trustPolicy: no-downgrade',
  'trustPolicyExclude:',
  '  - semver@6.3.1',
  'strictDepBuilds: true',
  'allowBuilds:',
  '  lefthook: false',
  'enableGlobalVirtualStore: false',
];

test('supplychain and refusal of a deviating install stay intact', () => {
  const lines = readFileSync('pnpm-workspace.yaml', 'utf8').split('\n');
  expect(lines.filter((line) => !/^\s*(?:#|$)/.test(line))).toEqual(PNPM_SETTINGS);
});

// read-design-link: the tools of the server on 30 December 2026, written out here and not derived from the settings.
const ARTIFACTS = 'mcp__claude-artifacts__';
const deny = strings(permissions['deny']);

// A rule covers a tool when the whole tool name fits it, with `*` for any text, or when it is the bare server name.
function covers(rule: string, tool: string): boolean {
  const pattern = rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
  return tool.startsWith(`${rule}__`) || new RegExp(`^${pattern}$`).test(tool);
}

test('read-design-link/AC-1 and AC-2: a rule covers a whole tool name or a whole server, nothing partial', () => {
  expect(covers('mcp__claude-artifacts', `${ARTIFACTS}read_file`)).toBe(true);
  expect(covers('mcp__*', `${ARTIFACTS}read_file`)).toBe(true);
  expect(covers('mcp__claude-*', `${ARTIFACTS}read_file`)).toBe(true);
  expect(covers(`${ARTIFACTS}db_*`, `${ARTIFACTS}db_get`)).toBe(true);
  expect(covers(`${ARTIFACTS}watch`, `${ARTIFACTS}watch`)).toBe(true);
  expect(covers('mcp__claude', `${ARTIFACTS}read_file`)).toBe(false);
  expect(covers(`${ARTIFACTS}watch`, `${ARTIFACTS}watch_all`)).toBe(false);
  expect(covers(`${ARTIFACTS}pin_*`, `${ARTIFACTS}unpin_artifact`)).toBe(false);
  expect(covers('artifacts__db_*', `${ARTIFACTS}db_get`)).toBe(false);
});

// The last two names are made up: a later tool of a refused kind.
test.each([
  'copy_asset',
  'copy_file',
  'create_folder',
  'create_from_type',
  'db_get',
  'db_list',
  'db_profiles',
  'db_query',
  'db_rules_get',
  'db_str_replace',
  'db_usage',
  'db_whoami',
  'db_write',
  'db_write_files',
  'declare_capabilities',
  'delete_artifact',
  'delete_asset',
  'edit_version',
  'move_to_folder',
  'pin_artifact',
  'publish_files',
  'publish_version',
  'reply_comment',
  'reply_shared_comment',
  'resolve_comment',
  'unpin_artifact',
  'unwatch',
  'upload_asset',
  'watch',
  'delete_comment',
  'publish_page',
])('read-design-link/AC-1: a deny rule covers the artifact tool %s', (name) => {
  expect(deny.filter((rule) => covers(rule, `${ARTIFACTS}${name}`))).not.toStrictEqual([]);
});

test.each([
  'describe_capabilities',
  'describe_type',
  'emulator_type_files',
  'get_artifact',
  'guide',
  'list_artifacts',
  'list_assets',
  'list_files',
  'list_folders',
  'list_types',
  'read_all_comments',
  'read_artifact',
  'read_asset',
  'read_comments',
  'read_declaration',
  'read_file',
  'read_shared_artifact',
])('read-design-link/AC-2: no deny rule covers the reading artifact tool %s', (name) => {
  expect(deny.filter((rule) => covers(rule, `${ARTIFACTS}${name}`))).toStrictEqual([]);
});

// AC-3, both directions: a rule that names something of either server, or a broader rule that covers one of its tools.
function opensArtifactsOrDocs(rule: string): boolean {
  const named = /^mcp__(claude-artifacts|Claude_Docs)/.test(rule);
  return named || [`${ARTIFACTS}read_artifact`, 'mcp__Claude_Docs__read'].some((tool) => covers(rule, tool));
}

test.each([`${ARTIFACTS}read_file`, 'mcp__Claude_Docs__create', `${ARTIFACTS}list_*`, 'mcp__*', 'mcp__claude-*'])(
  'read-design-link/AC-3: an allow rule like %s would be caught',
  (rule) => {
    expect(opensArtifactsOrDocs(rule)).toBe(true);
  },
);

test('read-design-link/AC-3: a rule of another server is not caught', () => {
  expect(opensArtifactsOrDocs('mcp__context7__query-docs')).toBe(false);
});

test('read-design-link/AC-3: no allow rule covers a tool of the artifact or docs server', () => {
  expect(allow.filter(opensArtifactsOrDocs)).toStrictEqual([]);
});
