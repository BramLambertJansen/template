import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { applyRuleset, parseArgs, rulesetProblems } from '../../starter/scripts/github-ruleset.mjs';
import {
  checkReasons,
  judgeMerge,
  numberFrom,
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
  head: { sha: HEAD, repo: { full_name: REPO } },
  mergeable_state: 'clean',
  changed_files: 1,
  ...over,
});

/** A fake GitHub: `files` are the changed files of the PR, `runs` the check runs on the head. */
function fakeApi(
  opts: { files?: string[]; pull?: object; runs?: object[]; rules?: unknown; codeowners?: string } = {},
) {
  const files = opts.files ?? ['src/api/routes/notes.ts'];
  const names = requiredChecks(RULESET.rules);
  const runs = opts.runs ?? names.map((name, id) => ({ name, id: id + 1, status: 'completed', conclusion: 'success' }));
  return (endpoint: string): unknown => {
    if (endpoint === `repos/${REPO}/branches/main`) return { commit: { sha: MAIN } };
    if (endpoint.includes('/rules/branches/main')) return opts.rules ?? RULESET.rules;
    if (endpoint.includes('/contents/.github/CODEOWNERS')) return b64(opts.codeowners ?? CODEOWNERS);
    if (endpoint.includes('/pulls/7/files')) return files.map((filename) => ({ filename }));
    if (endpoint.includes('/pulls/7')) return opts.pull ?? pr({ changed_files: files.length });
    if (endpoint.includes('/check-runs')) return { check_runs: runs };
    throw new Error(`unexpected ${endpoint}`);
  };
}

const judge = (opts?: Parameters<typeof fakeApi>[0]) =>
  judgeMerge(fakeApi(opts), { repo: REPO, nummer: 7, head: HEAD });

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
    const files = ['db/migrations/1.sql', 'src/shared/permissions.ts', '.github/CODEOWNERS'];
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
    expect(pathReasons(api, { repo: REPO, nummer: 7, mainSha: MAIN })).toEqual([expect.stringContaining('owner path')]);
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
    expect(pathReasons(api, { repo: REPO, nummer: 7, mainSha: MAIN })).toHaveLength(1);
  });

  test.each([
    [{ state: 'closed' }, 'not open'],
    [{ draft: true }, 'draft'],
    [{ base: { ref: 'dev' } }, 'base is not main'],
    [{ head: { sha: HEAD, repo: { full_name: 'x/y' } } }, 'fork'],
    [{ head: { sha: 'c'.repeat(40), repo: { full_name: REPO } } }, 'not the local HEAD'],
    [{ mergeable_state: 'blocked' }, 'not clean (mergeable_state: blocked)'],
    [{ mergeable_state: 'behind' }, 'not clean'],
    [{ mergeable_state: undefined }, 'unknown'],
  ])('PR %j is refused', (over, reason) => {
    expect(prReasons(pr(over), { repo: REPO, head: HEAD })).toEqual([expect.stringContaining(reason)]);
  });

  test('a red, pending, missing or empty check list is refused', () => {
    const names = ['lint', 'test:db'];
    const run = (name: string, status: string, conclusion: string | null) => ({ name, id: 1, status, conclusion });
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
      { name: 'lint', id: 1, status: 'completed', conclusion: 'failure' },
      { name: 'lint', id: 2, status: 'completed', conclusion: 'success' },
    ];
    expect(checkReasons(runs, { names: ['lint'] })).toEqual([]);
  });

  test('required checks missing from the ruleset on main refuse the merge', () => {
    expect(judge({ rules: [] }).reasons).toEqual([expect.stringContaining('empty or unreadable')]);
  });

  test('a red check on the head refuses the merge', () => {
    const runs = [{ name: 'lint', id: 1, status: 'completed', conclusion: 'failure' }];
    expect(judge({ runs }).reasons[0]).toContain('required checks not green');
  });

  test('an invalid local HEAD refuses before any call', () => {
    expect(judgeMerge(fakeApi(), { repo: REPO, nummer: 7, head: 'abc' }).reasons).toEqual(['no valid local HEAD']);
  });

  test('the number argument must be one positive integer', () => {
    expect(numberFrom(['12'])).toBe(12);
    for (const args of [[], ['0'], ['1', '2'], ['x'], ['-1']]) expect(() => numberFrom(args)).toThrow('Usage');
  });
});

describe('ruleset', () => {
  test('the shipped ruleset is safe and CODEOWNERS review is on', () => {
    expect(rulesetProblems(RULESET)).toEqual([]);
  });

  test('a bypass actor, a missing code owner review or a foreign check source is refused', () => {
    const clone = (): Ruleset => structuredClone(RULESET);
    const bypass = clone();
    bypass.bypass_actors = [{ actor_id: 1 }];
    expect(rulesetProblems(bypass)[0]).toContain('bypass_actors');
    const review = clone();
    const rule = review.rules.find((r) => r.parameters?.['require_code_owner_review'] !== undefined);
    if (rule?.parameters) rule.parameters['require_code_owner_review'] = false;
    expect(rulesetProblems(review)).toEqual(['require_code_owner_review must be true']);
    expect(rulesetProblems({ rules: [] }).length).toBeGreaterThan(2);
    expect(rulesetProblems({})).toEqual(['rules is missing']);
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

  test('arguments: exactly one valid owner/repo', () => {
    expect(parseArgs([REPO]).repo).toBe(REPO);
    for (const args of [[], ['x'], [REPO, 'extra'], ['a/b;rm']]) expect(() => parseArgs(args)).toThrow('Usage');
  });
});
