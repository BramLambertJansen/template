import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  ROOT,
  UPGRADE,
  checkLijst,
  endpointsVoor,
  faal,
  goedeAntwoorden,
  parameters,
  requiredChecks,
  ruimGhStubOp,
  zetGhStub,
  type Antwoorden,
  type Endpoints,
} from './helpers/gh-stub.ts';

// The command line of scripts/kit/ruleset-controle.mjs (spec docs/template/specs/old-app-route-removed.md, PR 2,
// AC-8 to AC-11), written before the build. A temporary repo with a copy of scripts/kit, its own `origin` and
// `.claude/decisions.json`; the script runs from the root of that repo. `gh` is the stub per endpoint of
// test/scripts/helpers/gh-stub.ts on a PATH that holds only it and git. Nothing goes to GitHub.

const REPO = 'a/b';
const ORIGIN = 'https://github.com/a/b.git';
const LIST_PATH = `repos/${REPO}/rulesets`;
const DETAIL_PATH = `repos/${REPO}/rulesets/42`;
const REPO_PATH = `repos/${REPO}`;
const WORKFLOW_PATH = `repos/${REPO}/actions/permissions/workflow`;
const ACTIONS_PATH = `repos/${REPO}/actions/permissions`;

const RULESET_GREEN = `✓ ruleset: ruleset main of ${REPO} equal to scripts/github-ruleset.sh`;
const SETTINGS_GREEN = `✓ settings: repo settings of ${REPO} equal to docs/app-naslag.md`;
const NO_GITHUB = '✗ ruleset-controle: origin is no GitHub repository';
const NO_CHECKS = '✗ ruleset-controle: .claude/decisions.json: requiredChecks is missing or empty';
const USAGE = 'Usage: node scripts/kit/ruleset-controle.mjs';

// The spec names docs/app-naslag.md for the repairs that named docs/nieuwe-app.md, not the place in that page.
const PAGE = String.raw`\(docs/app-naslag\.md(, [^)]+)?\)`;
const RERUN = `the owner runs scripts/github-ruleset.sh ${REPO} again `;
const READ_REPAIR =
  'check that gh is installed, gh auth status and your admin access to the repo, then run again; if it persists, ask the owner';
const SETTING_REPAIR = 'the owner sets it on GitHub (docs/app-naslag.md, "Ruleset and repo settings")';
const SHA_REPAIR = 'Settings → Actions → General → Require actions to be pinned to a full-length commit SHA';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  ruimGhStubOp();
});

interface Setup {
  change?: (a: Antwoorden) => void;
  extra?: Endpoints;
  /** `null`: no remote at all. */
  origin?: string | null;
  /** The content of `.claude/decisions.json`; `null`: no file. */
  decisions?: string | null;
}

interface Fixture {
  repo: string;
  stub: string;
  env: Record<string, string>;
}

function findCommand(name: string): string {
  const found = (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, name))
    .find((candidate) => existsSync(candidate));
  if (found === undefined) throw new Error(`${name} is not on PATH`);
  return found;
}

function git(cwd: string, env: Record<string, string>, ...args: string[]): void {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
}

const decisionsWith = (checks: unknown): string => JSON.stringify({ version: 1, requiredChecks: checks });

function setup(options: Setup = {}): Fixture {
  const home = mkdtempSync(path.join(tmpdir(), 'ruleset-cli-'));
  dirs.push(home);
  const repo = path.join(home, 'repo');
  const bin = path.join(home, 'bin');
  const stub = path.join(home, 'stub');
  const env = { PATH: bin, HOME: home, STUB_DIR: stub, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

  cpSync(path.join(ROOT, 'scripts/kit'), path.join(repo, 'scripts/kit'), { recursive: true });
  const decisions = options.decisions === undefined ? decisionsWith(requiredChecks()) : options.decisions;
  if (decisions !== null) {
    mkdirSync(path.join(repo, '.claude'), { recursive: true });
    writeFileSync(path.join(repo, '.claude/decisions.json'), decisions);
  }
  const answers = goedeAntwoorden();
  options.change?.(answers);
  zetGhStub({ bin, stub }, endpointsVoor(REPO, answers, options.extra));
  symlinkSync(findCommand('git'), path.join(bin, 'git'));
  git(repo, env, 'init', '-q', '-b', 'main');
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin !== null) git(repo, env, 'remote', 'add', 'origin', origin);
  return { repo, stub, env };
}

interface Run {
  status: number | null;
  stdout: string;
  output: string;
  lines: string[];
  calls: string[][];
}

function run(fx: Fixture, args: string[] = [], cwd = fx.repo): Run {
  const r = spawnSync(process.execPath, [path.join(fx.repo, 'scripts/kit/ruleset-controle.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 30_000,
    env: fx.env,
  });
  const output = `${r.stdout}\n${r.stderr}`;
  const call = z.array(z.string());
  const calls = readFileSync(path.join(fx.stub, 'gh.log'), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => call.parse(JSON.parse(line)));
  return { status: r.status, stdout: r.stdout, output, lines: output.split('\n'), calls };
}

interface Finding {
  code: string;
  what: string;
  /** The repair, literally or as a pattern for the whole text. */
  repair: string | RegExp;
}

function expectFinding(r: Run, finding: Finding): void {
  const line = `✗ ${finding.code}: ${finding.what}`;
  const i = r.lines.indexOf(line);
  expect(i, `the output has the line "${line}":\n${r.output}`).toBeGreaterThanOrEqual(0);
  const below = (r.lines[i + 1] ?? '').trim();
  if (typeof finding.repair === 'string') expect(below).toBe(`→ ${finding.repair}`);
  else expect(below).toMatch(new RegExp(`^→ ${finding.repair.source}$`));
}

/** Exactly these findings, each with its repair, and exit code 1. */
function expectFindings(r: Run, findings: Finding[]): void {
  expect(r.status, r.output).toBe(1);
  for (const finding of findings) expectFinding(r, finding);
  expect(r.lines.filter((line) => line.startsWith('✗')).toSorted()).toStrictEqual(
    findings.map((finding) => `✗ ${finding.code}: ${finding.what}`).toSorted(),
  );
}

const rerun = new RegExp(RERUN.replaceAll('.', String.raw`\.`) + PAGE);

interface Case {
  name: string;
  setup: Setup;
  findings: Finding[];
  /** The green line of the half without a finding. */
  green: string[];
}

const NOT_AVAILABLE: Finding = {
  code: 'RULESETS_NIET_BESCHIKBAAR',
  what: `GitHub gives no rulesets on ${REPO}: a private repo needs GitHub Pro or Team`,
  repair: new RegExp(
    `the owner chooses Pro, an organisation with Team, or public; then they run scripts/github-ruleset\\.sh ${REPO} ${PAGE}`,
  ),
};
const NO_RULESET: Finding = {
  code: 'GEEN_RULESET',
  what: `no ruleset main on ${REPO}`,
  repair: new RegExp(`the owner runs scripts/github-ruleset\\.sh ${REPO} ${PAGE}`),
};
const notActive = (what: string): Finding => ({
  code: 'RULESET_NIET_ACTIEF',
  what: `ruleset main is not active on the default branch: ${what}`,
  repair: rerun,
});
const bypass = (what: string): Finding => ({
  code: 'BYPASS',
  what: `ruleset main has a bypass: ${what}`,
  repair: rerun,
});
const rules = (what: string): Finding => ({
  code: 'REGELS',
  what: `rules of ruleset main differ: ${what}`,
  repair: rerun,
});
const checks = (what: string): Finding => ({
  code: 'CHECKS',
  what: `required checks on main differ from requiredChecks: ${what}`,
  repair: rerun,
});
const rulesetUnreadable = (what: string): Finding => ({
  code: 'RULESET_ONLEESBAAR',
  what: `ruleset main cannot be read: ${what}`,
  repair: READ_REPAIR,
});
const mergeMethods = (what: string): Finding => ({
  code: 'MERGE_METHODEN',
  what: `merge settings differ: ${what}`,
  repair: SETTING_REPAIR,
});
const workflowRights = (what: string): Finding => ({
  code: 'WORKFLOW_RECHTEN',
  what: `workflow permissions differ: ${what}`,
  repair: SETTING_REPAIR,
});
const actions = (what: string): Finding => ({
  code: 'ACTIONS',
  what: `Actions settings differ: ${what}`,
  repair: SETTING_REPAIR,
});
const SHA_UNKNOWN: Finding = { code: 'SHA_PINNING_ONBEKEND', what: 'sha_pinning_required unknown', repair: SHA_REPAIR };
const settingsUnreadable = (what: string): Finding => ({
  code: 'INSTELLINGEN_ONLEESBAAR',
  what: `repo settings cannot be read: ${what}`,
  repair: READ_REPAIR,
});

const rulesetCase = (name: string, options: Setup, finding: Finding): Case => ({
  name,
  setup: options,
  findings: [finding],
  green: [SETTINGS_GREEN],
});
const settingCase = (name: string, options: Setup, finding: Finding): Case => ({
  name,
  setup: options,
  findings: [finding],
  green: [RULESET_GREEN],
});

const CASES: Case[] = [
  rulesetCase('a private repo without Pro', { extra: { [LIST_PATH]: faal(UPGRADE) } }, NOT_AVAILABLE),
  rulesetCase(
    'a private repo without Pro, said on stdout',
    { extra: { [LIST_PATH]: { stdout: UPGRADE, stderr: '', exit: 1 } } },
    NOT_AVAILABLE,
  ),
  rulesetCase(
    'no ruleset main',
    {
      change: (a) => {
        a.lijst = [];
      },
    },
    NO_RULESET,
  ),
  rulesetCase(
    'enforcement disabled',
    {
      change: (a) => {
        a.detail['enforcement'] = 'disabled';
      },
    },
    notActive('enforcement'),
  ),
  rulesetCase(
    'a bypass actor',
    {
      change: (a) => {
        a.detail['bypass_actors'] = [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }];
      },
    },
    bypass('bypass_actors'),
  ),
  rulesetCase(
    'code owner review required',
    {
      change: (a) => {
        parameters(a, 'pull_request')['require_code_owner_review'] = true;
      },
    },
    rules('pull_request.require_code_owner_review'),
  ),
  rulesetCase(
    'a check that requiredChecks does not name',
    {
      change: (a) => {
        parameters(a, 'required_status_checks')['required_status_checks'] = [
          ...checkLijst(a),
          { context: 'extra-check', integration_id: 15368 },
        ];
      },
    },
    checks('extra-check'),
  ),
  rulesetCase(
    'a name in decisions.json that the ruleset lacks',
    { decisions: decisionsWith([...requiredChecks(), 'only-in-decisions']) },
    checks('only-in-decisions'),
  ),
  rulesetCase(
    'an unreadable ruleset',
    { extra: { [DETAIL_PATH]: faal('gh: Not Found (HTTP 404)') } },
    rulesetUnreadable(DETAIL_PATH),
  ),
  settingCase(
    'rebase merge allowed',
    {
      change: (a) => {
        a.repo['allow_rebase_merge'] = true;
      },
    },
    mergeMethods('allow_rebase_merge'),
  ),
  settingCase(
    'two merge settings under one code',
    {
      change: (a) => {
        a.repo['allow_rebase_merge'] = true;
        a.repo['allow_auto_merge'] = true;
      },
    },
    mergeMethods('allow_rebase_merge, allow_auto_merge'),
  ),
  settingCase(
    'workflow permissions write',
    {
      change: (a) => {
        a.workflow['default_workflow_permissions'] = 'write';
      },
    },
    workflowRights('default_workflow_permissions'),
  ),
  settingCase(
    'selected actions only',
    {
      change: (a) => {
        a.actions['allowed_actions'] = 'selected';
      },
    },
    actions('allowed_actions'),
  ),
  settingCase(
    'no sha_pinning_required',
    {
      change: (a) => {
        Reflect.deleteProperty(a.actions, 'sha_pinning_required');
      },
    },
    SHA_UNKNOWN,
  ),
  settingCase(
    'a failing actions/permissions',
    { extra: { [ACTIONS_PATH]: faal('gh: boom (HTTP 500)') } },
    settingsUnreadable(ACTIONS_PATH),
  ),
  {
    name: 'every finding that can occur together, on both halves',
    setup: {
      change: (a) => {
        a.detail['enforcement'] = 'disabled';
        a.detail['current_user_can_bypass'] = 'always';
        Reflect.deleteProperty(a.detail, 'target');
        parameters(a, 'pull_request')['require_code_owner_review'] = true;
        parameters(a, 'required_status_checks')['required_status_checks'] = [
          ...checkLijst(a),
          { context: 'extra-check', integration_id: 15368 },
        ];
        a.repo['allow_rebase_merge'] = true;
        Reflect.deleteProperty(a.repo, 'allow_auto_merge');
        a.workflow['default_workflow_permissions'] = 'write';
        a.actions['allowed_actions'] = 'selected';
        Reflect.deleteProperty(a.actions, 'sha_pinning_required');
      },
    },
    findings: [
      notActive('enforcement'),
      bypass('current_user_can_bypass'),
      rules('pull_request.require_code_owner_review'),
      checks('extra-check'),
      rulesetUnreadable('target'),
      mergeMethods('allow_rebase_merge'),
      settingsUnreadable('allow_auto_merge'),
      workflowRights('default_workflow_permissions'),
      actions('allowed_actions'),
      SHA_UNKNOWN,
    ],
    green: [],
  },
];

describe('old-app-route-removed/AC-8: a right ruleset and right settings', () => {
  test.each([
    { name: 'an https origin', origin: ORIGIN },
    { name: 'an ssh origin in capitals', origin: 'git@github.com:A/B.git' },
    { name: 'an ssh url', origin: 'ssh://git@github.com/a/b.git' },
    { name: 'an origin without .git', origin: 'https://github.com/a/b' },
  ])('old-app-route-removed/AC-8 $name: exactly the two green lines and exit code 0', ({ origin }) => {
    const r = run(setup({ origin }));

    expect(r.status, r.output).toBe(0);
    expect(r.stdout.trimEnd().split('\n'), r.output).toStrictEqual([RULESET_GREEN, SETTINGS_GREEN]);
  });

  test('old-app-route-removed/AC-8 every gh call goes to github.com, also when the session names another host', () => {
    const fx = setup();
    const r = run({ ...fx, env: { ...fx.env, GH_HOST: 'ghe.example.com' } });
    const hosts = readFileSync(path.join(fx.stub, 'gh-host.log'), 'utf8').trimEnd().split('\n');

    expect(r.status, r.output).toBe(0);
    expect(hosts).toHaveLength(r.calls.length);
    expect(new Set(hosts)).toStrictEqual(new Set(['github.com']));
  });

  test('old-app-route-removed/AC-8 started from another repo, it still checks the repo it belongs to', () => {
    const other = setup({ origin: 'https://github.com/c/d.git' });
    const r = run(setup(), [], other.repo);

    expect(r.status, r.output).toBe(0);
    expect(r.stdout.trimEnd().split('\n'), r.output).toStrictEqual([RULESET_GREEN, SETTINGS_GREEN]);
  });
});

describe('old-app-route-removed/AC-9: every finding is reported with its repair', () => {
  test.each(CASES)('old-app-route-removed/AC-9 $name: the ✗ and → lines and exit code 1', (c) => {
    const r = run(setup(c.setup));

    expectFindings(r, c.findings);
    expect(r.lines.filter((line) => line.startsWith('✓'))).toStrictEqual(c.green);
    expect(r.output).not.toContain('docs/nieuwe-app.md');
  });

  test('old-app-route-removed/AC-9 a failing ruleset list does not stop the check of the settings', () => {
    const r = run(
      setup({
        extra: { [LIST_PATH]: faal('gh: boom (HTTP 500)') },
        change: (a) => {
          a.repo['allow_rebase_merge'] = true;
        },
      }),
    );

    expectFindings(r, [rulesetUnreadable(LIST_PATH), mergeMethods('allow_rebase_merge')]);
  });
});

const NO_CALLS: string[][] = [];

describe('old-app-route-removed/AC-10: refusals before any gh call', () => {
  test.each([
    { name: 'another host', origin: 'https://gitlab.com/a/b.git' },
    { name: 'a host that ends on github.com', origin: 'https://notgithub.com/a/b.git' },
    { name: 'github.com in the path of another host', origin: 'https://gitlab.com/github.com/a/b.git' },
    { name: 'github.com as the user name of another host', origin: 'https://github.com:x@evil.com/b' },
    { name: 'a parent folder as owner', origin: 'https://github.com/../b' },
    { name: 'a parent folder as repo', origin: 'https://github.com/a/..' },
    { name: 'a query', origin: 'https://github.com/a/b?x=1' },
    { name: 'a fragment', origin: 'https://github.com/a/b#z' },
    { name: 'a second command', origin: 'https://github.com/a/b;id' },
    { name: 'a local path', origin: '/srv/git/a/b.git' },
    { name: 'no origin', origin: null },
  ])('old-app-route-removed/AC-10 $name: the origin text, exit code 1 and no gh call', ({ origin }) => {
    const r = run(setup({ origin }));

    expect(r.status, r.output).toBe(1);
    expect(r.lines, r.output).toContain(NO_GITHUB);
    expect(r.calls).toStrictEqual(NO_CALLS);
  });

  test.each([
    { name: 'no decisions.json', decisions: null },
    { name: 'no requiredChecks', decisions: JSON.stringify({ version: 1 }) },
    { name: 'an empty requiredChecks', decisions: decisionsWith([]) },
    { name: 'requiredChecks that is no list', decisions: decisionsWith('gate:fast') },
    { name: 'a name that is no text', decisions: decisionsWith(['gate:fast', 1]) },
    { name: 'an empty name', decisions: decisionsWith(['gate:fast', '']) },
    { name: 'null', decisions: 'null' },
    { name: 'no JSON', decisions: '{' },
  ])('old-app-route-removed/AC-10 $name: the requiredChecks text, exit code 1 and no gh call', ({ decisions }) => {
    const r = run(setup({ decisions }));

    expect(r.status, r.output).toBe(1);
    expect(r.lines, r.output).toContain(NO_CHECKS);
    expect(r.calls).toStrictEqual(NO_CALLS);
  });

  test.each([
    { args: ['--help'] },
    { args: ['--controleer'] },
    { args: ['--repo', REPO] },
    { args: [REPO] },
    { args: [''] },
  ])('old-app-route-removed/AC-10 the arguments $args: the usage line, exit code 2 and no gh call', ({ args }) => {
    const r = run(setup(), args);

    expect(r.status, r.output).toBe(2);
    expect(r.lines, r.output).toContain(USAGE);
    expect(r.calls).toStrictEqual(NO_CALLS);
  });
});

describe('old-app-route-removed/AC-11: the check only reads', () => {
  const RIGHT: Case = { name: 'all right', setup: {}, findings: [], green: [RULESET_GREEN, SETTINGS_GREEN] };

  test.each([RIGHT, ...CASES])('old-app-route-removed/AC-11 $name: every gh call is `api <endpoint>`', (c) => {
    const r = run(setup(c.setup));

    const endpoints = r.calls.map((args) => args[1] ?? '');
    for (const expected of [LIST_PATH, REPO_PATH, WORKFLOW_PATH, ACTIONS_PATH]) expect(endpoints).toContain(expected);
    for (const args of r.calls) {
      expect(args, `gh ${args.join(' ')}`).toStrictEqual(['api', expect.stringMatching(/^repos\/a\/b(\/|$)/)]);
    }
  });
});
