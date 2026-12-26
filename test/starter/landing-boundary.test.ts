import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { applyRuleset, parseArgs, rulesetProblems } from '../../starter/scripts/github-ruleset.mjs';
import {
  checkReasons,
  FLOOR,
  judgeMerge,
  mergeArgs,
  numberFrom,
  ownedPatterns,
  ownerFiles,
  pathReasons,
  prReasons,
  requiredChecks,
} from '../../starter/scripts/kit/pr-merge.mjs';

// The starter landing boundary (docs/plans/backlog/starter-design.md section 6): CODEOWNERS, merge script, ruleset.
// GitHub is a fake `api` function; nothing leaves the process.
const STARTER = path.join(import.meta.dirname, '../../starter');
const CODEOWNERS = readFileSync(path.join(STARTER, 'github/CODEOWNERS'), 'utf8');
const rulesetSchema = z.looseObject({
  bypass_actors: z.array(z.unknown()),
  rules: z.array(z.looseObject({ parameters: z.record(z.string(), z.unknown()).optional() })),
});
type Ruleset = z.infer<typeof rulesetSchema>;
const RULESET = rulesetSchema.parse(JSON.parse(readFileSync(path.join(STARTER, 'github/ruleset.json'), 'utf8')));
const REPO = 'acme/app';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);

const b64 = (content: string) => ({ content: Buffer.from(content).toString('base64') });
const pr = (over: Record<string, unknown> = {}) => ({
  state: 'open',
  draft: false,
  base: { ref: 'main' },
  head: { ref: 'feature', sha: HEAD, repo: { full_name: REPO } },
  mergeable_state: 'clean',
  changed_files: 1,
  ...over,
});

type FakeOptions = {
  files?: string[];
  pull?: object;
  runs?: object[];
  rules?: unknown;
  codeowners?: string;
  override?: Record<string, () => unknown>;
  calls?: string[];
};

/** A page of a list as GitHub serves it: honours `per_page` and `page`. */
function paged(list: unknown[], endpoint: string): unknown[] {
  const size = Number(/per_page=(\d+)/.exec(endpoint)?.[1] ?? '30');
  const page = Number(/&page=(\d+)/.exec(endpoint)?.[1] ?? '1');
  return list.slice((page - 1) * size, page * size);
}

/** A fake GitHub: `files` are the changed files of the PR, `runs` the check runs on the head. */
function fakeApi(opts: FakeOptions = {}) {
  const files = opts.files ?? ['src/api/routes/notes.ts'];
  const names = requiredChecks(RULESET.rules);
  const green = names.map((name, id) => ({
    name,
    id: id + 1,
    app: { id: 15368 },
    status: 'completed',
    conclusion: 'success',
  }));
  const runs = opts.runs ?? green;
  return (endpoint: string): unknown => {
    opts.calls?.push(endpoint);
    const hit = Object.entries(opts.override ?? {}).find(([key]) => endpoint.includes(key));
    if (hit) return hit[1]();
    if (endpoint === `repos/${REPO}/branches/main`) return { commit: { sha: MAIN } };
    if (endpoint.includes('/rules/branches/main'))
      return paged(Array.isArray(opts.rules) ? opts.rules : RULESET.rules, endpoint);
    if (endpoint.includes('/contents/.github/CODEOWNERS')) return b64(opts.codeowners ?? CODEOWNERS);
    if (endpoint.includes('/pulls/7/files'))
      return paged(
        files.map((filename) => ({ filename })),
        endpoint,
      );
    if (endpoint.includes('/pulls/7')) return opts.pull ?? pr({ changed_files: files.length });
    if (endpoint.includes('/check-runs')) return { check_runs: paged(runs, endpoint) };
    throw new Error(`unexpected ${endpoint}`);
  };
}

const judge = (opts?: FakeOptions) => judgeMerge(fakeApi(opts), { repo: REPO, prNumber: 7, head: HEAD });

describe('owner paths', () => {
  test.each([
    'db/migrations/20260101_add_notes.sql',
    'src/shared/permissions.ts',
    'src/core/api/auth/session.ts',
    'src/core/api/integrations/mail.ts',
    'src/core/api/http/partner-route.ts',
    'src/api/integrations/crm.ts',
    'scripts/kit/pr-merge.mjs',
    '.github/workflows/ci.yml',
    '.claude/settings.json',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    '.npmrc',
    'mise.toml',
    'scripts/github-ruleset.mjs',
  ])('%s is an owner path', (file) => {
    expect(ownerFiles([file], { codeowners: CODEOWNERS })).toEqual([file]);
  });

  test.each(['src/api/routes/notes.ts', 'src/shared/permissions.test.ts', 'db/tests/notes.test.sql', 'docs/app.md'])(
    '%s is not an owner path',
    (file) => {
      expect(ownerFiles([file], { codeowners: CODEOWNERS })).toEqual([]);
    },
  );

  test('the floor holds when CODEOWNERS in the PR is emptied of patterns', () => {
    const files = ['db/migrations/1.sql', 'src/shared/permissions.ts', '.github/CODEOWNERS', 'package.json'];
    expect(ownerFiles(files, { codeowners: '# nothing\n' })).toEqual(files);
  });

  test('an app-added money path counts, a line without owner does not lift anything', () => {
    const codeowners = `${CODEOWNERS}/src/api/payments/ @owner\n/src/api/notes/\n`;
    expect(ownerFiles(['src/api/payments/charge.ts', 'src/api/notes/a.ts'], { codeowners })).toEqual([
      'src/api/payments/charge.ts',
    ]);
  });

  test('wildcard and unanchored patterns', () => {
    const codeowners = '*.sql @o\n/src/**/secret.ts @o\ndocs/ @o\n';
    expect(ownerFiles(['a/b/c.sql', 'src/x/y/secret.ts', 'x/docs/y.md', 'src/x/other.ts'], { codeowners })).toEqual([
      'a/b/c.sql',
      'src/x/y/secret.ts',
      'x/docs/y.md',
    ]);
  });
});

// Spec app-extensions, AC-15 to AC-17: the agent instructions of an app, at every depth, and its additions are the
// owner's. `docs/app.md` stays outside (the row above).
const AGENT_TEXT = [
  'AGENTS.md',
  'CLAUDE.md',
  'CLAUDE.kit.md',
  'CLAUDE.app.md',
  'src/api/CLAUDE.md',
  'docs/app-skills/spec.md',
];
const AGENT_PATTERNS = ['AGENTS.md', 'CLAUDE*.md', 'docs/app-skills/'];

/** The patterns that `text` does not name as a code span, with or without the leading slash and `**\/`. */
function unnamed(text: string): string[] {
  const spans = [...text.matchAll(/`([^`]+)`/g)].map(([, span = '']) => span.replace(/^\/(\*\*\/)?/, ''));
  return AGENT_PATTERNS.filter((pattern) => !spans.includes(pattern) && !spans.includes(`${pattern}**`));
}

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
const starterText = (file: string): string =>
  existsSync(path.join(STARTER, file)) ? readFileSync(path.join(STARTER, file), 'utf8') : '';

describe('owner paths for agent instructions', () => {
  test('app-extensions/AC-15: the floor holds the agent instructions by itself, at every depth', () => {
    const files = [...AGENT_TEXT, 'src/web/AGENTS.md'];
    expect(ownerFiles(files, { codeowners: '# none\n' })).toEqual(files);
  });

  test.each([
    'docs/App-Skills/reviewer.md',
    'src/api/claude.md',
    'agents.md',
    '.Claude/skills/spec/SKILL.md',
    'docs/app-\u017Fkills/x.md',
  ])(
    'app-extensions/AC-15: %s is an owner path in another spelling too, because some disks read it as the same file',
    (file) => {
      expect(ownerFiles([file], { codeowners: '# none\n' })).toEqual([file]);
    },
  );

  test('app-extensions/AC-15: a nested .claude/ is an owner path, by the floor and by CODEOWNERS', () => {
    const file = 'src/web/.claude/skills/app-x/SKILL.md';
    expect(ownerFiles([file], { codeowners: '# none\n' })).toEqual([file]);
    expect(ownedPatterns(CODEOWNERS).some((pattern) => pattern.test(file))).toBe(true);
  });

  test('app-extensions/AC-16: the shipped CODEOWNERS matches the agent instructions without the floor', () => {
    const owned = ownedPatterns(CODEOWNERS);
    expect(AGENT_TEXT.filter((file) => !owned.some((pattern) => pattern.test(file)))).toEqual([]);
  });

  test.each(['/**/AGENTS.md', '/**/CLAUDE*.md', '/docs/app-skills/'])(
    'app-extensions/AC-16: %s is in the floor and a CODEOWNERS line with an owner',
    (pattern) => {
      expect(FLOOR).toContain(pattern);
      expect(CODEOWNERS.split('\n').map((line) => line.split(/\s+/)[0])).toContain(pattern);
    },
  );

  test('app-extensions/AC-17: "Merging" and the landing boundary name the three owner patterns', () => {
    const merging = /^## Merging$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(starterText('CLAUDE.kit.md'))?.[1] ?? '';
    const boundary = starterText('docs/landing-boundary.md');
    const ownerLands = /^- \*\*Owner lands:\*\*[\s\S]*?(?=^- )/m.exec(boundary)?.[0] ?? '';
    const floorList = /or the fixed floor in\s+the script \(([\s\S]*?)\)/.exec(boundary)?.[1] ?? '';

    expect(unnamed(merging)).toEqual([]);
    expect(merging).toContain(
      'the merge script, `AGENTS.md`, `CLAUDE*.md`, `docs/app-skills/**`, `.claude/**` and `.github/**`',
    );
    expect(ownerLands).toContain('.github/CODEOWNERS');
    expect(unnamed(ownerLands)).toEqual([]);
    expect(floorList).toContain('db/migrations/');
    expect(unnamed(floorList)).toEqual([]);
  });
});

// Spec check-kit-shared, AC-50: an exception for a vulnerability is the owner's to land.
describe('owner path for the exceptions of osv-scanner', () => {
  test('check-kit-shared/AC-50: a PR that touches osv-scanner.toml is refused, also when CODEOWNERS on main does not name it', () => {
    const codeowners = '# none\n';
    expect(judge({ files: ['src/ok.ts'], codeowners }).reasons).toEqual([]);

    expect(judge({ files: ['osv-scanner.toml'], codeowners }).reasons).toEqual([
      expect.stringContaining('touches an owner path (osv-scanner.toml)'),
    ]);
  });

  test('check-kit-shared/AC-50: the shipped CODEOWNERS names osv-scanner.toml', () => {
    expect(CODEOWNERS).toMatch(/^\/osv-scanner\.toml\s+@OWNER$/m);
  });
});

describe('merge refusal', () => {
  test('a clean PR outside owner paths is merged', () => {
    expect(judge().reasons).toEqual([]);
  });

  test('a PR that touches an owner path is refused', () => {
    expect(judge({ files: ['src/ok.ts', 'db/migrations/1.sql'] }).reasons).toEqual([
      expect.stringContaining('touches an owner path (db/migrations/1.sql)'),
    ]);
  });

  test('a rename out of an owner path is refused (previous_filename)', () => {
    const api = (endpoint: string) =>
      endpoint.includes('/pulls/7/files')
        ? [{ filename: 'src/moved.sql', previous_filename: 'db/migrations/1.sql' }]
        : fakeApi()(endpoint);
    expect(pathReasons(api, { repo: REPO, prNumber: 7, mainSha: MAIN })).toEqual([
      expect.stringContaining('owner path'),
    ]);
  });

  test('an incomplete file list (changed_files above the list) is refused', () => {
    expect(judge({ pull: pr({ changed_files: 3001 }) }).reasons).toEqual([
      expect.stringContaining('cannot be read: the owner lands it'),
    ]);
  });

  test('unreadable CODEOWNERS is refused', () => {
    const api = (endpoint: string) => {
      if (endpoint.includes('CODEOWNERS')) throw new Error('HTTP 404');
      return fakeApi()(endpoint);
    };
    expect(pathReasons(api, { repo: REPO, prNumber: 7, mainSha: MAIN })).toHaveLength(1);
  });

  test.each([
    [{ state: 'closed' }, 'not open'],
    [{ draft: true }, 'draft'],
    [{ base: { ref: 'dev' } }, 'base is not main'],
    [{ head: { ref: 'feature', sha: HEAD, repo: { full_name: 'x/y' } } }, 'fork'],
    [{ head: { ref: 'feature', sha: 'c'.repeat(40), repo: { full_name: REPO } } }, 'not the local HEAD'],
    [{ mergeable_state: 'blocked' }, 'not clean (mergeable_state: blocked)'],
    [{ mergeable_state: 'behind' }, 'not clean'],
    [{ mergeable_state: undefined }, 'unknown'],
  ])('PR %j is refused', (over, reason) => {
    expect(prReasons(pr(over), { repo: REPO, head: HEAD })).toEqual([expect.stringContaining(reason)]);
  });

  test('a red, pending, missing or empty check list is refused', () => {
    const names = ['lint', 'test:db'];
    const run = (name: string, status: string, conclusion: string | null) => ({
      name,
      id: 1,
      app: { id: 15368 },
      status,
      conclusion,
    });
    expect(
      checkReasons([run('lint', 'completed', 'success'), run('test:db', 'completed', 'success')], { names }),
    ).toEqual([]);
    expect(
      checkReasons([run('lint', 'completed', 'success'), run('test:db', 'completed', 'failure')], { names })[0],
    ).toContain('test:db');
    expect(
      checkReasons([run('lint', 'completed', 'success'), run('test:db', 'in_progress', null)], { names })[0],
    ).toContain('test:db');
    expect(checkReasons([run('lint', 'completed', 'success')], { names })[0]).toContain('test:db');
    expect(checkReasons([], { names: [] })[0]).toContain('empty or unreadable');
  });

  test('a restarted check counts by its latest run', () => {
    const runs = [
      { name: 'lint', id: 1, app: { id: 15368 }, status: 'completed', conclusion: 'failure' },
      { name: 'lint', id: 2, app: { id: 15368 }, status: 'completed', conclusion: 'success' },
    ];
    expect(checkReasons(runs, { names: ['lint'] })).toEqual([]);
  });

  test('required checks missing from the ruleset on main refuse the merge', () => {
    expect(judge({ rules: [] }).reasons).toEqual([expect.stringContaining('empty or unreadable')]);
  });

  test('a red check on the head refuses the merge', () => {
    const runs = [{ name: 'lint', id: 1, app: { id: 15368 }, status: 'completed', conclusion: 'failure' }];
    expect(judge({ runs }).reasons[0]).toContain('required checks not green');
  });

  test('an invalid local HEAD refuses before any call', () => {
    expect(judgeMerge(fakeApi(), { repo: REPO, prNumber: 7, head: 'abc' }).reasons).toEqual(['no valid local HEAD']);
  });

  test('the number argument must be one positive integer', () => {
    expect(numberFrom(['12'])).toBe(12);
    for (const args of [[], ['0'], ['1', '2'], ['x'], ['-1']]) expect(() => numberFrom(args)).toThrow('Usage');
  });
});

describe('fail-closed branches', () => {
  const CANNOT_READ = 'the files of the PR or CODEOWNERS on main cannot be read: the owner lands it';
  const of = (override: Record<string, () => unknown>, extraOpts: FakeOptions = {}) =>
    judge({ ...extraOpts, override }).reasons;

  test('the floor names package.json and CODEOWNERS lists it', () => {
    expect(FLOOR).toContain('/package.json');
    expect(ownerFiles(['package.json'], { codeowners: '# none\n' })).toEqual(['package.json']);
    expect(CODEOWNERS).toMatch(/^\/package\.json\s+@OWNER$/m);
  });

  test('the install files and the whole .github folder are in the floor and in CODEOWNERS', () => {
    for (const entry of ['/pnpm-lock.yaml', '/pnpm-workspace.yaml', '/.npmrc', '/mise.toml', '/.github/']) {
      expect(FLOOR).toContain(entry);
      expect(CODEOWNERS).toContain(`${entry} `);
    }
    expect(FLOOR).toContain('/scripts/github-ruleset.mjs');
    const lockOnly = ['pnpm-lock.yaml', 'mise.toml', '.github/workflows/ci.yml'];
    expect(ownerFiles(lockOnly, { codeowners: '# none\n' })).toEqual(lockOnly);
  });

  test.each(FLOOR)('floor entry %s is a CODEOWNERS line with an owner', (entry) => {
    const escaped = entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    expect(CODEOWNERS).toMatch(new RegExp(`^${escaped}\\s+@\\S+$`, 'm'));
  });

  test.each(FLOOR)('a path under floor entry %s is an owner file without CODEOWNERS lines', (entry) => {
    const sample = entry.endsWith('/') ? `${entry.slice(1)}nested/file.ts` : entry.slice(1);
    expect(ownerFiles([sample], { codeowners: '# none\n' })).toEqual([sample]);
  });

  test('a branches/main or PR read that fails gives a reason, not an exception', () => {
    const boom = () => {
      throw new Error('HTTP 500');
    };
    expect(of({ 'repos/acme/app/branches/main': boom })).toEqual(['GitHub cannot be read: the tip of main or the PR']);
    expect(of({ '/pulls/7?': boom, 'repos/acme/app/pulls/7': boom })).toEqual([
      'GitHub cannot be read: the tip of main or the PR',
    ]);
  });

  test('rules/branches/main unreadable or not a list is refused', () => {
    const empty = 'the required checks of the ruleset on main are empty or unreadable';
    expect(of({ '/rules/branches/main': () => ({}) })).toEqual([empty]);
    expect(
      of({
        '/rules/branches/main': () => {
          throw new Error('HTTP 404');
        },
      }),
    ).toEqual([empty]);
  });

  test('an earlier green run followed by a later red run of the same check is refused', () => {
    const run = (id: number, conclusion: string) => ({
      name: 'lint',
      id,
      app: { id: 15368 },
      status: 'completed',
      conclusion,
    });
    expect(checkReasons([run(1, 'success'), run(2, 'failure')], { names: ['lint'] })[0]).toContain('lint');
    expect(checkReasons([run(2, 'failure'), run(1, 'success')], { names: ['lint'] })[0]).toContain('lint');
  });

  test('the tip of main unreadable', () => {
    expect(of({ 'repos/acme/app/branches/main': () => ({}) })).toEqual(['the tip of main cannot be read']);
  });

  test('empty CODEOWNERS', () => {
    expect(judge({ codeowners: '  \n' }).reasons).toEqual([CANNOT_READ]);
  });

  test('CODEOWNERS is requested at the sha of the tip of main', () => {
    const calls: string[] = [];
    judge({ calls });
    expect(calls).toContain(`repos/${REPO}/contents/.github/CODEOWNERS?ref=${MAIN}`);
  });

  test('file list or check runs not a list', () => {
    expect(of({ '/pulls/7/files': () => ({}) })).toEqual([CANNOT_READ]);
    expect(of({ '/check-runs': () => ({}) })).toEqual(['the check runs on the head cannot be read']);
    expect(of({ '/check-runs': () => ({ check_runs: 'x' }) })).toEqual(['the check runs on the head cannot be read']);
  });

  test.each([
    [{}],
    [{ filename: '' }],
    [{ filename: 5 }],
    [{ filename: 'a.ts', previous_filename: 5 }],
    [{ filename: 'a.ts', previous_filename: '' }],
  ])('file item %j is refused', (item) => {
    expect(of({ '/pulls/7/files': () => [item] })).toEqual([CANNOT_READ]);
  });

  test.each([[{ changed_files: undefined }], [{ changed_files: 'x' }], [{ changed_files: 1.5 }]])(
    'pull %j without a usable changed_files is refused',
    (over) => {
      expect(judge({ pull: pr(over) }).reasons).toEqual([CANNOT_READ]);
    },
  );

  test('more than ten pages are refused', () => {
    const many = Array.from({ length: 1001 }, (_, i) => `src/f${String(i)}.ts`);
    expect(judge({ files: many }).reasons).toEqual([CANNOT_READ]);
  });

  test('an owner file on page 2 is found', () => {
    const files = [...Array.from({ length: 120 }, (_, i) => `src/f${String(i)}.ts`), 'db/migrations/9.sql'];
    expect(judge({ files }).reasons).toEqual([expect.stringContaining('db/migrations/9.sql')]);
  });

  test('a missing draft field counts as draft', () => {
    expect(prReasons(pr({ draft: undefined }), { repo: REPO, head: HEAD })).toEqual([expect.stringContaining('draft')]);
  });

  test('a same-named check run from another app does not count', () => {
    const runs = requiredChecks(RULESET.rules).map((name) => ({
      name,
      id: 1,
      app: { id: 99 },
      status: 'completed',
      conclusion: 'success',
    }));
    expect(judge({ runs }).reasons[0]).toContain('required checks not green');
  });

  test('required checks are the union over all rules and over pages of the rules answer', () => {
    const rule = (context: string) => ({
      type: 'required_status_checks',
      parameters: { required_status_checks: [{ context }] },
    });
    const filler = Array.from({ length: 100 }, () => ({ type: 'deletion' }));
    expect(requiredChecks([rule('a'), rule('b'), rule('a')])).toEqual(['a', 'b']);
    const runs = ['a', 'b'].map((name, id) => ({
      name,
      id,
      app: { id: 15368 },
      status: 'completed',
      conclusion: 'success',
    }));
    expect(judge({ rules: [...filler, rule('a'), rule('b')], runs }).reasons).toEqual([]);
    expect(judge({ rules: [...filler, rule('a'), rule('b')], runs: runs.slice(0, 1) }).reasons[0]).toContain('b');
  });

  test('the merge call carries the checked head as sha', () => {
    const args = mergeArgs({ repo: REPO, prNumber: 7, head: HEAD });
    expect(args).toContain(`sha=${HEAD}`);
    expect(args).toContain('merge_method=squash');
    expect(args).toContain(`repos/${REPO}/pulls/7/merge`);
  });
});

describe('ruleset', () => {
  test('the shipped ruleset is safe and requires no code owner review', () => {
    expect(rulesetProblems(RULESET)).toEqual([]);
    const review = RULESET.rules.find((r) => r.parameters?.['require_code_owner_review'] !== undefined);
    expect(review?.parameters?.['require_code_owner_review']).toBe(false);
  });

  test('a bypass actor or a foreign check source is refused', () => {
    const clone = (): Ruleset => structuredClone(RULESET);
    const bypass = clone();
    bypass.bypass_actors = [{ actor_id: 1 }];
    expect(rulesetProblems(bypass)[0]).toContain('bypass_actors');
    const foreign = clone();
    const checks = foreign.rules.find((r) => r.parameters?.['required_status_checks'] !== undefined);
    const list = checks?.parameters?.['required_status_checks'];
    if (Array.isArray(list)) list[0] = { context: 'lint', integration_id: 1 };
    expect(rulesetProblems(foreign)).toEqual(['every check needs integration_id 15368 (GitHub Actions)']);
    expect(rulesetProblems({ rules: [] }).length).toBeGreaterThan(2);
    expect(rulesetProblems({})).toEqual(['rules is missing']);
  });

  test('a ruleset that requires code owner review is refused: it would block every owner-path PR', () => {
    const review = structuredClone(RULESET);
    const rule = review.rules.find((r) => r.parameters?.['require_code_owner_review'] !== undefined);
    if (rule?.parameters) rule.parameters['require_code_owner_review'] = true;
    const problems = rulesetProblems(review);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('require_code_owner_review must not be true');
    expect(problems[0]).toContain('every owner-path PR would be blocked');
  });

  test('apply creates when absent and updates when present, never calling real gh', () => {
    const calls: Array<{ args: string[]; input: string | undefined }> = [];
    const make = (id: string) => (args: string[], input?: string) => {
      calls.push({ args, input });
      return args.includes('--jq') ? id : '';
    };
    expect(applyRuleset(make(''), { repo: REPO, payload: RULESET })).toContain('set on');
    expect(calls[1]?.args.slice(0, 3)).toEqual(['api', '-X', 'POST']);
    expect(applyRuleset(make('42'), { repo: REPO, payload: RULESET })).toContain('updated on');
    expect(calls[3]?.args.slice(0, 4)).toEqual(['api', '-X', 'PUT', `repos/${REPO}/rulesets/42`]);
    expect(() => applyRuleset(make('x'), { repo: REPO, payload: RULESET })).toThrow('Unexpected answer');
    expect(() => applyRuleset(make(''), { repo: REPO, payload: { rules: [] } })).toThrow('Ruleset refused');
  });

  test('target, empty ref include, missing pull_request rule and inactive enforcement are refused', () => {
    const problems = (change: (r: Record<string, unknown>) => void) => {
      const copy: Record<string, unknown> = structuredClone(RULESET);
      change(copy);
      return rulesetProblems(copy);
    };
    expect(problems((r) => (r['target'] = 'tag'))).toEqual(['target must be branch']);
    expect(problems((r) => (r['enforcement'] = 'evaluate'))).toEqual(['enforcement must be active']);
    expect(problems((r) => (r['conditions'] = { ref_name: { include: [] } }))).toEqual([
      'conditions.ref_name.include must not be empty',
    ]);
    expect(problems((r) => (r['conditions'] = undefined))[0]).toContain('include must not be empty');
    expect(problems((r) => (r['rules'] = RULESET.rules.filter((rule) => rule['type'] !== 'pull_request')))).toContain(
      'rule pull_request is missing',
    );
  });

  test('a check from a foreign source, a missing deletion or non_fast_forward rule is refused', () => {
    const copy: Record<string, unknown> = structuredClone(RULESET);
    const rules = RULESET.rules;
    const foreign = structuredClone(RULESET);
    const checks = foreign.rules.flatMap((rule): unknown[] => {
      const list = rule.parameters?.['required_status_checks'];
      const found: unknown[] = Array.isArray(list) ? list : [];
      return found;
    });
    for (const check of checks)
      if (typeof check === 'object' && check !== null) Object.assign(check, { integration_id: 1 });
    expect(rulesetProblems(foreign)).toEqual(['every check needs integration_id 15368 (GitHub Actions)']);
    expect(rulesetProblems({ ...copy, rules: rules.filter((r) => r['type'] !== 'deletion') })).toEqual([
      'rule deletion is missing',
    ]);
    expect(rulesetProblems({ ...copy, rules: rules.filter((r) => r['type'] !== 'non_fast_forward') })).toEqual([
      'rule non_fast_forward is missing',
    ]);
  });

  test('a ruleset without the required_status_checks rule or with an empty list is refused', () => {
    const without = structuredClone(RULESET);
    without.rules = without.rules.filter((rule) => rule['type'] !== 'required_status_checks');
    expect(rulesetProblems(without)).toEqual(['required_status_checks is empty']);
    const emptied = structuredClone(RULESET);
    for (const rule of emptied.rules)
      if (rule['type'] === 'required_status_checks' && rule.parameters) rule.parameters['required_status_checks'] = [];
    expect(rulesetProblems(emptied)).toEqual(['required_status_checks is empty']);
  });

  test('the ruleset lookup is paginated', () => {
    const seen: string[][] = [];
    applyRuleset(
      (args) => {
        seen.push(args);
        return '';
      },
      { repo: REPO, payload: RULESET },
    );
    expect(seen[0]).toContain('--paginate');
  });

  test('arguments: exactly one valid owner/repo', () => {
    expect(parseArgs([REPO]).repo).toBe(REPO);
    for (const args of [[], ['x'], [REPO, 'extra'], ['a/b;rm']]) expect(() => parseArgs(args)).toThrow('Usage');
  });
});
