import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  RULESET_ID,
  ROOT,
  UPGRADE,
  endpointsFor,
  fail,
  ghFunction,
  goodAnswers,
  json,
  list,
  checkList,
  obj,
  parameters,
  requiredChecks,
  text,
  type Answers,
  type Endpoints,
  type GhFunction,
} from './helpers/gh-stub.ts';

// Tests for scripts/kit/ruleset-controle.mjs (spec nieuwe-app-script, build step 2, AC-19), written before the build.
// The module is a read-only check with an injected `gh`; the expected ruleset is the payload that
// `scripts/github-ruleset.sh` really writes (via the helper), not a copy. The module is loaded dynamically: if it is
// missing, the tests fail on an assertion with a clear message instead of on an import error.
const MODULE = path.join(ROOT, 'scripts/kit/ruleset-controle.mjs');
const MIST =
  'scripts/kit/ruleset-controle.mjs does not exist: the developer builds it (spec nieuwe-app-script, build step 2)';
const REPO = 'a/b';
const ID = String(RULESET_ID);
const LIST_PATH = `repos/${REPO}/rulesets`;
const DETAIL_PATH = `repos/${REPO}/rulesets/${ID}`;
const REPO_PATH = `repos/${REPO}`;
const WORKFLOW_PATH = `repos/${REPO}/actions/permissions/workflow`;
const ACTIONS_PATH = `repos/${REPO}/actions/permissions`;

const Findings = z.array(z.object({ code: z.string(), details: z.array(z.string()) }));
type Findings = z.infer<typeof Findings>;

interface Module {
  checkRuleset: (gh: GhFunction, options: { repo: string; requiredChecks: string[] }) => unknown;
  checkSettings: (gh: GhFunction, options: { repo: string }) => unknown;
}

async function load(): Promise<Module> {
  expect(existsSync(MODULE), MIST).toBe(true);
  const mod: unknown = await import(pathToFileURL(MODULE).href);
  return unsafeCast<Module>(mod, 'dynamic import; the shape is in Module and is checked with zod per call');
}

interface Run {
  findings: Findings;
  log: string[][];
}

// `await` works on a synchronous as well as an asynchronous module (the spec leaves that open).
async function ruleset(endpoints: Endpoints, checks: string[] = requiredChecks()): Promise<Run> {
  const log: string[][] = [];
  const mod = await load();
  const out = await mod.checkRuleset(ghFunction(endpoints, log), { repo: REPO, requiredChecks: checks });
  return { findings: Findings.parse(out), log };
}

async function settings(endpoints: Endpoints): Promise<Run> {
  const log: string[][] = [];
  const mod = await load();
  const out = await mod.checkSettings(ghFunction(endpoints, log), { repo: REPO });
  return { findings: Findings.parse(out), log };
}

/** Endpoints of a healthy repo, after a change of the answers. */
function withIt(update: (a: Answers) => void, extra: Endpoints = {}): Endpoints {
  const a = goodAnswers();
  update(a);
  return endpointsFor(REPO, a, extra);
}

function withoutEntry(a: Answers, type: string): void {
  a.detail['rules'] = list(a.detail['rules'])
    .map(obj)
    .filter((candidate) => candidate['type'] !== type);
}

interface TestCase {
  name: string;
  code: string;
  /** The endpoints with one deviation. */
  build: () => Endpoints;
  /** Exactly the details (any order); omit when the spec does not pin the name, with `bevat` as the lower bound. */
  details?: string[];
  /** The details are exactly one name that contains this text (the spec says "endpoint (path) or the field name"). */
  contains?: string;
}

function requirementCase(run: Run, testCase: TestCase): void {
  expect(
    run.findings.map((finding) => finding.code),
    `exactly the code ${testCase.code}, once`,
  ).toStrictEqual([testCase.code]);
  const details = run.findings[0]?.details ?? [];
  if (testCase.details !== undefined) expect(details.toSorted()).toStrictEqual(testCase.details.toSorted());
  if (testCase.contains !== undefined) {
    expect(details, `details contains one name with ${testCase.contains}`).toHaveLength(1);
    expect(details[0]).toContain(testCase.contains);
  }
}

describe('nieuwe-app-script/AC-19: controleerRuleset', () => {
  test('nieuwe-app-script/AC-19 a ruleset equal to the payload of scripts/github-ruleset.sh gives an empty list', async () => {
    const { findings } = await ruleset(withIt(() => undefined));
    expect(findings).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-19 the healthy ruleset really contains the checks from requiredChecks (the expectation is the real payload)', () => {
    const a = goodAnswers();
    const names = checkList(a).map((check) => check['context']);
    expect(names).toStrictEqual(requiredChecks());
    expect(checkList(a).every((check) => check['integration_id'] === 15368)).toBe(true);
  });

  const LEAN: TestCase[] = [
    {
      name: 'ruleset list fails with "Upgrade to GitHub Pro" in stderr',
      code: 'RULESETS_NIET_BESCHIKBAAR',
      details: [],
      build: () => withIt(() => undefined, { [LIST_PATH]: fail(UPGRADE) }),
    },
    {
      name: 'ruleset list fails with "Upgrade to GitHub Pro" in stdout',
      code: 'RULESETS_NIET_BESCHIKBAAR',
      details: [],
      build: () => withIt(() => undefined, { [LIST_PATH]: { stdout: UPGRADE, stderr: '', exit: 1 } }),
    },
    {
      name: 'no ruleset at all',
      code: 'GEEN_RULESET',
      details: [],
      build: () =>
        withIt((a) => {
          a.list = [];
        }),
    },
    {
      name: 'only a ruleset with another name',
      code: 'GEEN_RULESET',
      details: [],
      build: () =>
        withIt((a) => {
          a.list = [{ id: RULESET_ID, name: 'develop', source_type: 'Repository' }];
        }),
    },
    {
      name: 'only an org ruleset main (source_type Organization)',
      code: 'GEEN_RULESET',
      details: [],
      build: () =>
        withIt((a) => {
          a.list = [{ id: 7, name: 'main', source_type: 'Organization' }];
        }),
    },
  ];

  const NOT_ACTIVE: TestCase[] = [
    {
      name: 'enforcement disabled',
      code: 'RULESET_NIET_ACTIEF',
      details: ['enforcement'],
      build: () =>
        withIt((a) => {
          a.detail['enforcement'] = 'disabled';
        }),
    },
    {
      name: 'target tag',
      code: 'RULESET_NIET_ACTIEF',
      details: ['target'],
      build: () =>
        withIt((a) => {
          a.detail['target'] = 'tag';
        }),
    },
    {
      name: 'conditions.ref_name include differs',
      code: 'RULESET_NIET_ACTIEF',
      contains: 'ref_name',
      build: () =>
        withIt((a) => {
          obj(obj(a.detail['conditions'])['ref_name'])['include'] = ['refs/heads/main'];
        }),
    },
    {
      name: 'conditions.ref_name exclude is not empty',
      code: 'RULESET_NIET_ACTIEF',
      contains: 'ref_name',
      build: () =>
        withIt((a) => {
          obj(obj(a.detail['conditions'])['ref_name'])['exclude'] = ['refs/heads/x'];
        }),
    },
  ];

  const BYPASS: TestCase[] = [
    {
      name: 'bypass_actors is not empty',
      code: 'BYPASS',
      details: ['bypass_actors'],
      build: () =>
        withIt((a) => {
          a.detail['bypass_actors'] = [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }];
        }),
    },
    {
      name: 'current_user_can_bypass always',
      code: 'BYPASS',
      details: ['current_user_can_bypass'],
      build: () =>
        withIt((a) => {
          a.detail['current_user_can_bypass'] = 'always';
        }),
    },
    {
      name: 'current_user_can_bypass pull_requests_only',
      code: 'BYPASS',
      details: ['current_user_can_bypass'],
      build: () =>
        withIt((a) => {
          a.detail['current_user_can_bypass'] = 'pull_requests_only';
        }),
    },
  ];

  const LINES: TestCase[] = [
    ...['deletion', 'non_fast_forward', 'pull_request'].map((type): TestCase => ({
      name: `the rule ${type} is missing`,
      code: 'REGELS',
      details: [type],
      build: () =>
        withIt((a) => {
          withoutEntry(a, type);
        }),
    })),
    {
      name: 'a rule type besides the four',
      code: 'REGELS',
      details: ['required_linear_history'],
      build: () =>
        withIt((a) => {
          list(a.detail['rules']).push({ type: 'required_linear_history' });
        }),
    },
    ...[
      ['required_approving_review_count', 1],
      ['dismiss_stale_reviews_on_push', false],
      ['require_code_owner_review', true],
      ['require_last_push_approval', true],
      // CHANGED (spec github-route/AC-14, ADR 0120, R-TEST-02; AC-tekst klopt): false is the expected value now.
      ['required_review_thread_resolution', true],
      ['allowed_merge_methods', ['merge', 'squash', 'rebase']],
      ['allowed_merge_methods', ['merge']],
    ].map(([name = '', value]): TestCase => ({
      name: `pull_request.${String(name)} differs`,
      code: 'REGELS',
      details: [`pull_request.${String(name)}`],
      build: () =>
        withIt((a) => {
          parameters(a, 'pull_request')[String(name)] = value;
        }),
    })),
  ];

  const CHECKS: TestCase[] = [
    {
      name: 'one required check fewer than requiredChecks',
      code: 'CHECKS',
      details: ['osv-scanner'],
      build: () =>
        withIt((a) => {
          parameters(a, 'required_status_checks')['required_status_checks'] = checkList(a).filter(
            (check) => check['context'] !== 'osv-scanner',
          );
        }),
    },
    {
      name: 'one required check more than requiredChecks',
      code: 'CHECKS',
      details: ['extra-check'],
      build: () =>
        withIt((a) => {
          parameters(a, 'required_status_checks')['required_status_checks'] = [
            ...checkList(a),
            { context: 'extra-check', integration_id: 15368 },
          ];
        }),
    },
    {
      name: 'a check with a different integration_id',
      code: 'CHECKS',
      details: ['gate:fast'],
      build: () =>
        withIt((a) => {
          const first = checkList(a).find((check) => check['context'] === 'gate:fast');
          if (first === undefined) throw new Error('gate:fast is missing in the payload');
          first['integration_id'] = 1;
        }),
    },
    {
      name: 'strict_required_status_checks_policy true',
      code: 'CHECKS',
      details: ['strict_required_status_checks_policy'],
      build: () =>
        withIt((a) => {
          parameters(a, 'required_status_checks')['strict_required_status_checks_policy'] = true;
        }),
    },
    {
      name: 'the rule required_status_checks is missing',
      code: 'CHECKS',
      details: ['required_status_checks'],
      build: () =>
        withIt((a) => {
          withoutEntry(a, 'required_status_checks');
        }),
    },
  ];

  const UNREADABLE: TestCase[] = [
    {
      name: 'the ruleset list fails with another gh error',
      code: 'RULESET_ONLEESBAAR',
      details: [LIST_PATH],
      build: () => withIt(() => undefined, { [LIST_PATH]: fail('gh: Bad credentials (HTTP 401)') }),
    },
    {
      name: 'the ruleset list is not JSON',
      code: 'RULESET_ONLEESBAAR',
      details: [LIST_PATH],
      build: () => withIt(() => undefined, { [LIST_PATH]: text('<html>not json</html>') }),
    },
    {
      name: 'the rules API of the ruleset fails',
      code: 'RULESET_ONLEESBAAR',
      details: [DETAIL_PATH],
      build: () => withIt(() => undefined, { [DETAIL_PATH]: fail('gh: Not Found (HTTP 404)') }),
    },
    {
      name: 'the rules API of the ruleset gives no JSON',
      code: 'RULESET_ONLEESBAAR',
      details: [DETAIL_PATH],
      build: () => withIt(() => undefined, { [DETAIL_PATH]: text('not json') }),
    },
    {
      name: 'a list item without source_type',
      code: 'RULESET_ONLEESBAAR',
      contains: '',
      build: () =>
        withIt((a) => {
          a.list = [{ id: RULESET_ID, name: 'main' }];
        }),
    },
    ...['enforcement', 'target', 'conditions', 'bypass_actors', 'current_user_can_bypass', 'rules'].map(
      (field): TestCase => ({
        name: `the top-level field ${field} is missing`,
        code: 'RULESET_ONLEESBAAR',
        contains: field,
        build: () =>
          withIt((a) => {
            Reflect.deleteProperty(a.detail, field);
          }),
      }),
    ),
    ...[
      'required_approving_review_count',
      'dismiss_stale_reviews_on_push',
      'require_code_owner_review',
      'require_last_push_approval',
      'required_review_thread_resolution',
      'allowed_merge_methods',
    ].map((field): TestCase => ({
      name: `pull_request.${field} is missing in a present rule (no REGELS)`,
      code: 'RULESET_ONLEESBAAR',
      details: [`pull_request.${field}`],
      build: () =>
        withIt((a) => {
          Reflect.deleteProperty(parameters(a, 'pull_request'), field);
        }),
    })),
    ...['strict_required_status_checks_policy', 'required_status_checks'].map((field): TestCase => ({
      name: `${field} is missing in the present rule required_status_checks (no CHECKS)`,
      code: 'RULESET_ONLEESBAAR',
      details: [`required_status_checks.${field}`],
      build: () =>
        withIt((a) => {
          Reflect.deleteProperty(parameters(a, 'required_status_checks'), field);
        }),
    })),
    {
      name: 'a check without integration_id (no CHECKS)',
      code: 'RULESET_ONLEESBAAR',
      details: ['required_status_checks.integration_id'],
      build: () =>
        withIt((a) => {
          const first = checkList(a).find((check) => check['context'] === 'gate:fast');
          if (first === undefined) throw new Error('gate:fast is missing in the payload');
          Reflect.deleteProperty(first, 'integration_id');
        }),
    },
  ];

  describe.each([
    { group: 'RULESETS_NIET_BESCHIKBAAR and GEEN_RULESET', testCases: LEAN },
    { group: 'RULESET_NIET_ACTIEF', testCases: NOT_ACTIVE },
    { group: 'BYPASS', testCases: BYPASS },
    { group: 'REGELS', testCases: LINES },
    { group: 'CHECKS', testCases: CHECKS },
    { group: 'RULESET_ONLEESBAAR and the precedence rule', testCases: UNREADABLE },
  ])('$groep', ({ testCases }) => {
    test.each(testCases)('nieuwe-app-script/AC-19 $naam gives exactly $code', async (testCase) => {
      requirementCase(await ruleset(testCase.build()), testCase);
    });
  });

  test('nieuwe-app-script/AC-19 an extra ruleset main of an organization and extra fields do not change the outcome', async () => {
    const endpoints = withIt((a) => {
      a.list = [{ id: 7, name: 'main', source_type: 'Organization' }, ...a.list];
      parameters(a, 'required_status_checks')['do_not_enforce_on_create'] = true;
      parameters(a, 'pull_request')['required_reviewers'] = [];
    });
    const { findings } = await ruleset(endpoints);
    expect(findings).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-19 an org ruleset main whose detail is missing is not even fetched', async () => {
    const endpoints = withIt((a) => {
      a.list = [{ id: 7, name: 'main', source_type: 'Organization' }, ...a.list];
    });
    const { findings, log } = await ruleset(endpoints);
    expect(findings).toStrictEqual([]);
    expect(
      log.map((args) => args[1]),
      'only the list and the repo ruleset',
    ).toStrictEqual([LIST_PATH, DETAIL_PATH]);
  });

  test('nieuwe-app-script/AC-19 two deviations in different codes give both codes, each once', async () => {
    const endpoints = withIt((a) => {
      a.detail['enforcement'] = 'disabled';
      a.detail['bypass_actors'] = [{ actor_id: 5 }];
    });
    const { findings } = await ruleset(endpoints);
    expect(findings.map((finding) => finding.code).toSorted()).toStrictEqual(['BYPASS', 'RULESET_NIET_ACTIEF']);
  });

  test('nieuwe-app-script/AC-19 another list requiredChecks gives CHECKS with the missing name', async () => {
    const { findings } = await ruleset(
      withIt(() => undefined),
      [...requiredChecks(), 'new-check'],
    );
    expect(findings).toStrictEqual([{ code: 'CHECKS', details: ['new-check'] }]);
  });

  test('nieuwe-app-script/AC-19 no details contain a value from an answer', async () => {
    const MARK = 'SECRET-VALUE-98765';
    const endpoints = withIt((a) => {
      a.detail['enforcement'] = MARK;
      a.detail['target'] = MARK;
      a.detail['current_user_can_bypass'] = MARK;
      parameters(a, 'pull_request')['required_approving_review_count'] = 98765;
      parameters(a, 'pull_request')['allowed_merge_methods'] = [MARK];
      parameters(a, 'required_status_checks')['strict_required_status_checks_policy'] = MARK;
      const first = checkList(a)[0];
      if (first !== undefined) first['integration_id'] = 98765;
    });
    const { findings } = await ruleset(endpoints);
    expect(findings.length, 'there are findings').toBeGreaterThan(0);
    expect(JSON.stringify(findings)).not.toContain('98765');
    expect(JSON.stringify(findings)).not.toContain(MARK);
  });
});

describe('nieuwe-app-script/AC-19: controleerInstellingen', () => {
  test('nieuwe-app-script/AC-19 settings equal to playbook 6.2 give an empty list', async () => {
    const { findings } = await settings(withIt(() => undefined));
    expect(findings).toStrictEqual([]);
  });

  const testCase = (
    name: string,
    code: string,
    ...rest: [build: () => Endpoints, extra?: Partial<TestCase>]
  ): TestCase => ({
    name,
    code,
    build: rest[0],
    ...rest[1],
  });
  const repoField = (field: string, value: unknown): (() => Endpoints) => {
    return () =>
      withIt((a) => {
        a.repo[field] = value;
      });
  };

  const SETTINGS: TestCase[] = [
    testCase('allow_merge_commit false', 'MERGE_METHODEN', repoField('allow_merge_commit', false), {
      details: ['allow_merge_commit'],
    }),
    testCase('allow_squash_merge false', 'MERGE_METHODEN', repoField('allow_squash_merge', false), {
      details: ['allow_squash_merge'],
    }),
    testCase('allow_rebase_merge true', 'MERGE_METHODEN', repoField('allow_rebase_merge', true), {
      details: ['allow_rebase_merge'],
    }),
    testCase('allow_auto_merge true', 'MERGE_METHODEN', repoField('allow_auto_merge', true), {
      details: ['allow_auto_merge'],
    }),
    testCase('delete_branch_on_merge false', 'MERGE_METHODEN', repoField('delete_branch_on_merge', false), {
      details: ['delete_branch_on_merge'],
    }),
    testCase(
      'default_workflow_permissions write',
      'WORKFLOW_RECHTEN',
      () =>
        withIt((a) => {
          a.workflow['default_workflow_permissions'] = 'write';
        }),
      { details: ['default_workflow_permissions'] },
    ),
    testCase(
      'can_approve_pull_request_reviews true',
      'WORKFLOW_RECHTEN',
      () =>
        withIt((a) => {
          a.workflow['can_approve_pull_request_reviews'] = true;
        }),
      { details: ['can_approve_pull_request_reviews'] },
    ),
    testCase(
      'enabled false',
      'ACTIONS',
      () =>
        withIt((a) => {
          a.actions['enabled'] = false;
        }),
      { details: ['enabled'] },
    ),
    testCase(
      'allowed_actions selected',
      'ACTIONS',
      () =>
        withIt((a) => {
          a.actions['allowed_actions'] = 'selected';
        }),
      { details: ['allowed_actions'] },
    ),
    testCase(
      'sha_pinning_required false',
      'ACTIONS',
      () =>
        withIt((a) => {
          a.actions['sha_pinning_required'] = false;
        }),
      { details: ['sha_pinning_required'] },
    ),
    testCase(
      'sha_pinning_required missing: only SHA_PINNING_ONBEKEND',
      'SHA_PINNING_ONBEKEND',
      () =>
        withIt((a) => {
          Reflect.deleteProperty(a.actions, 'sha_pinning_required');
        }),
      { details: [] },
    ),
    testCase(
      'repos/<repo> fails',
      'INSTELLINGEN_ONLEESBAAR',
      () => withIt(() => undefined, { [REPO_PATH]: fail('gh: Not Found (HTTP 404)') }),
      {
        details: [REPO_PATH],
      },
    ),
    testCase(
      'the workflow permissions give no JSON',
      'INSTELLINGEN_ONLEESBAAR',
      () => withIt(() => undefined, { [WORKFLOW_PATH]: text('not json') }),
      { details: [WORKFLOW_PATH] },
    ),
    testCase(
      'actions/permissions fails',
      'INSTELLINGEN_ONLEESBAAR',
      () => withIt(() => undefined, { [ACTIONS_PATH]: fail('gh: boom (HTTP 500)') }),
      {
        details: [ACTIONS_PATH],
      },
    ),
    ...['allow_merge_commit', 'allow_rebase_merge', 'delete_branch_on_merge'].map((field) =>
      testCase(
        `${field} missing: INSTELLINGEN_ONLEESBAAR, no MERGE_METHODEN`,
        'INSTELLINGEN_ONLEESBAAR',
        () =>
          withIt((a) => {
            Reflect.deleteProperty(a.repo, field);
          }),
        { contains: field },
      ),
    ),
    testCase(
      'default_workflow_permissions missing',
      'INSTELLINGEN_ONLEESBAAR',
      () =>
        withIt((a) => {
          Reflect.deleteProperty(a.workflow, 'default_workflow_permissions');
        }),
      { contains: 'default_workflow_permissions' },
    ),
    testCase(
      'allowed_actions missing',
      'INSTELLINGEN_ONLEESBAAR',
      () =>
        withIt((a) => {
          Reflect.deleteProperty(a.actions, 'allowed_actions');
        }),
      { contains: 'allowed_actions' },
    ),
  ];

  test.each(SETTINGS)('nieuwe-app-script/AC-19 $naam gives exactly $code', async (g) => {
    requirementCase(await settings(g.build()), g);
  });

  test('nieuwe-app-script/AC-19 deviations in different codes each give their code, once', async () => {
    const endpoints = withIt((a) => {
      a.repo['allow_rebase_merge'] = true;
      a.workflow['default_workflow_permissions'] = 'write';
      a.actions['allowed_actions'] = 'selected';
    });
    const { findings } = await settings(endpoints);
    expect(findings.map((finding) => finding.code).toSorted()).toStrictEqual([
      'ACTIONS',
      'MERGE_METHODEN',
      'WORKFLOW_RECHTEN',
    ]);
  });

  test('nieuwe-app-script/AC-19 no details contain a value from an answer', async () => {
    const MARK = 'SECRET-VALUE-54321';
    const endpoints = withIt((a) => {
      a.repo['allow_rebase_merge'] = MARK;
      a.workflow['default_workflow_permissions'] = MARK;
      a.actions['allowed_actions'] = MARK;
    });
    const { findings } = await settings(endpoints);
    expect(findings.length, 'there are findings').toBeGreaterThan(0);
    expect(JSON.stringify(findings)).not.toContain(MARK);
  });
});

describe('nieuwe-app-script/AC-19: read only, without exception, only node: imports', () => {
  const INVALID_FLAG = new Set(['-X', '--method', '--input', '-f', '-F', '--field']);

  function requireReadOnly(log: string[][]): void {
    expect(log.length, 'there is at least one gh call').toBeGreaterThan(0);
    for (const args of log) {
      expect(args[0], `gh ${args.join(' ')} starts with api`).toBe('api');
      expect(
        args.filter((arg) => INVALID_FLAG.has(arg) || arg.startsWith('--method=') || arg.startsWith('--field=')),
        `gh ${args.join(' ')} contains a writing flag`,
      ).toStrictEqual([]);
    }
  }

  test('nieuwe-app-script/AC-19 every gh call starts with api and contains no -X, --method, --input, -f, -F or --field', async () => {
    const healthy = withIt(() => undefined);
    const piece = withIt((a) => {
      a.detail['enforcement'] = 'disabled';
      a.repo['allow_rebase_merge'] = true;
    });
    for (const endpoints of [healthy, piece, {}]) {
      requireReadOnly((await ruleset(endpoints)).log);
      requireReadOnly((await settings(endpoints)).log);
    }
  });

  test('nieuwe-app-script/AC-19 a gh that fails or gives no JSON yields an ONLEESBAAR code and no exception', async () => {
    const mod = await load();
    const noJson = (): ReturnType<GhFunction> => ({ ok: true, stdout: 'not json', stderr: '' });
    const fails = (): ReturnType<GhFunction> => ({ ok: false, stdout: '', stderr: 'network gone' });
    for (const gh of [noJson, fails]) {
      const r = Findings.parse(await mod.checkRuleset(gh, { repo: REPO, requiredChecks: requiredChecks() }));
      expect(r.map((finding) => finding.code)).toStrictEqual(['RULESET_ONLEESBAAR']);
      expect(r[0]?.details).toStrictEqual([LIST_PATH]);
      const i = Findings.parse(await mod.checkSettings(gh, { repo: REPO }));
      expect(i.map((finding) => finding.code)).toStrictEqual(['INSTELLINGEN_ONLEESBAAR']);
      expect(i[0]?.details.toSorted()).toStrictEqual([ACTIONS_PATH, REPO_PATH, WORKFLOW_PATH].toSorted());
    }
  });

  test('nieuwe-app-script/AC-19 the module has only static imports with prefix node: and no dynamic import()', () => {
    expect(existsSync(MODULE), MIST).toBe(true);
    const source = readFileSync(MODULE, 'utf8');
    const imports = [
      ...[...source.matchAll(/^\s*(?:import|export)\s[^;]*?\sfrom\s+['"]([^'"]+)['"]/gm)].map((m) => m[1] ?? ''),
      ...[...source.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)].map((m) => m[1] ?? ''),
    ];
    expect(imports.filter((name) => !name.startsWith('node:'))).toStrictEqual([]);
    expect([...source.matchAll(/\bimport\s*\(/g)]).toHaveLength(0);
  });

  test('nieuwe-app-script/AC-19 the module exports controleerRuleset and controleerInstellingen', async () => {
    const mod = await load();
    expect(typeof mod.checkRuleset).toBe('function');
    expect(typeof mod.checkSettings).toBe('function');
  });
});

// The helper itself: json() delivers an answer that the module can read as JSON.
test('nieuwe-app-script/AC-19 the helper builds a ruleset answer with id and current_user_can_bypass never', () => {
  const a = goodAnswers();
  expect(a.detail['id']).toBe(RULESET_ID);
  expect(a.detail['current_user_can_bypass']).toBe('never');
  expect(json(a.detail).exit).toBe(0);
});
