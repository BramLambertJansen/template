import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { firstApprover } from '../../scripts/kit/codeowners.mjs';
import { mergeVerdict, recordedVerdicts, verdictReasons } from '../../scripts/kit/pr-merge.mjs';
import { fresh } from '../rails/path-table-kit.ts';

// Spec reviewer-verdict AC-12 to AC-15: the verdict reasons of `pnpm pr:merge`. A fake GitHub API per endpoint, as in
// pr-merge-route.test.ts.
const MODULE = path.join(import.meta.dirname, '../../scripts/kit/pr-merge.mjs');
const REPO = 'BramLambertJansen/template';
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const MAIN = 'b'.repeat(40);
const BOT = 999;
const APPROVER = firstApprover(fresh()) ?? 'owner';
const REQUIRED = ['gate:fast', 'check-core'];
const PULL = `repos/${REPO}/pulls/7`;
const FLOOR: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.kit/floor.json'), 'utf8'));
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

const ROUTE = '## Route\n\nChosen: lite: fixture\nminimum route: lite\n\n';
const PACKAGE = `${ROUTE}## Signals\n\n- tests changed: 0\n`;
const UNMEASURED = `${ROUTE}## Signals\n\n- refused then retried: unknown (no measurement data)\n`;
const MEASURED = `${ROUTE}## Signals\n\n- refused then retried: 1 (r-x a k)\n`;

const UNREADABLE = 'the reviewer verdicts of the head abcdef1 cannot be read: the owner lands it';
const BLOCKED =
  'a reviewer blocked the head abcdef1: fix it and have the new head reviewed, or send your answer to that same reviewer';
const RESERVED = 'the reviewer approved the head abcdef1 subject to runner checks: the owner lands it';
const CHANGED =
  'the review package of the head abcdef1 changed after the approval: have the agent reviewer review it again';
const NONE =
  'no reviewer verdict recorded for the head abcdef1: have the agent reviewer review this head in a session with the project hooks, or the owner lands it';

const approved = (text: string = PACKAGE) => ({ verdict: 'approved' as const, package: sha256(text) });
const reserved = { verdict: 'approved subject to runner checks' as const, package: sha256(PACKAGE) };
const blocked = (hash: string | null = sha256(PACKAGE)) => ({ verdict: 'blocked' as const, package: hash });

type Verdicts = Parameters<typeof verdictReasons>[0];

/** A throw of the function under test is an assertion failure. */
function must<T>(action: () => T): T {
  try {
    return action();
  } catch (error) {
    return expect.fail(`threw: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const STATES: [string, Verdicts, string[]][] = [
  ['unreadable records', undefined, [UNREADABLE]],
  ['a block', [blocked()], [BLOCKED]],
  ['a block before an approval', [blocked(), approved()], [BLOCKED]],
  ['a block after an approval', [approved(), blocked()], [BLOCKED]],
  ['a block with another package hash', [approved(), blocked(null)], [BLOCKED]],
  ['a block next to a reservation', [reserved, blocked()], [BLOCKED]],
  ['a reservation', [reserved], [RESERVED]],
  ['a reservation next to an approval', [approved(), reserved], [RESERVED]],
  ['an approval of another package', [approved('other')], [CHANGED]],
  ['no record of the head', [], [NONE]],
  ['no folder', null, [NONE]],
  ['a matching approval', [approved()], []],
  ['a matching approval next to an older package', [approved('other'), approved()], []],
];

describe('reviewer-verdict/AC-12: verdictReasons', () => {
  test.each(STATES)('reviewer-verdict/AC-12: %s', (_name, verdicts, expected) => {
    expect(must(() => verdictReasons(verdicts, { head: HEAD, packageText: PACKAGE }))).toStrictEqual(expected);
  });

  test.each([null, undefined])('reviewer-verdict/AC-12: packageText %s gives approvals no reason', (packageText) => {
    expect(must(() => verdictReasons([approved('other')], { head: HEAD, packageText }))).toStrictEqual([]);
    expect(must(() => verdictReasons([blocked()], { head: HEAD, packageText }))).toStrictEqual([BLOCKED]);
  });
});

type World = Record<string, unknown>;

const fakeApi = (w: World) => (endpoint: string) => {
  const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
  if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
  const answer = w[key];
  if (answer instanceof Error) throw answer;
  return answer;
};

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: 15368 },
});

type Options = { body?: string; file?: string; draft?: boolean; comments?: unknown[] };

function world({
  body = 'Route: lite: a typo',
  file = 'docs/plans/a.md',
  draft = false,
  comments = [],
}: Options): World {
  const content = (value: unknown) => ({ content: b64(value) });
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: content({
      ...fresh(),
      leerpunt: { accounts: [{ id: 282014853, login: 'BramLambertJansen' }] },
    }),
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: content({ requiredChecks: REQUIRED }),
    [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
    [`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`]: content(FLOOR),
    [PULL]: { state: 'open', draft, base: { ref: 'main' }, head: { sha: HEAD, repo: { full_name: REPO } }, body },
    [`${PULL}/reviews`]: [{ id: 1, user: { login: APPROVER }, state: 'COMMENTED', commit_id: HEAD }],
    [`${PULL}/files`]: [{ filename: file, status: 'modified' }],
    [`${PULL}/comments`]: comments,
    [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: REQUIRED.map((name) => check(name, HEAD)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

const TARGET = {
  repo: REPO,
  number: 7,
  head: HEAD,
  branch: 'feat-x',
  packages: ['feat-x-abcdef1.md'],
  packageText: PACKAGE,
};

/** `mergeVerdict` with the extra key `verdicts`, which `extra` may leave out. */
function land(options: Options, extra: Record<string, unknown>) {
  const target = { ...TARGET, ...extra };
  return mergeVerdict(fakeApi(world(options)), target);
}

const protectedPath = (file: string) => `touches a protected path (${file}): the owner lands it`;
const refusal = (...reasons: string[]) => ({ reasons, notes: [] });

const openThread = {
  id: 1,
  user: { id: BOT, type: 'Bot' },
  subject_type: 'line',
  line: 10,
  created_at: '2026-12-20T00:00:00Z',
  html_url: 'https://github.com/x/pull/7#discussion_r1',
};

describe('reviewer-verdict/AC-13: mergeVerdict adds the verdict reason', () => {
  test.each(STATES)('reviewer-verdict/AC-13: %s', (_name, verdicts, expected) => {
    expect(land({}, { verdicts })).toStrictEqual(refusal(...expected));
  });

  test('reviewer-verdict/AC-13: without the key it refuses as unreadable', () => {
    expect(land({}, {})).toStrictEqual(refusal(UNREADABLE));
  });

  test('reviewer-verdict/AC-13: after the route reason and before the thread reason', () => {
    const { reasons } = land({ body: 'Route: ultra: x', comments: [openThread] }, { verdicts: [blocked()] });

    expect(reasons).toStrictEqual([
      'the route of the PR is ultra: the owner lands it',
      BLOCKED,
      expect.stringMatching(/^review threads open: 1,/),
    ]);
  });

  test('reviewer-verdict/AC-13: an owner path is refused, also with an approval', () => {
    const owned = { file: 'package.json' };

    expect(land(owned, { verdicts: [approved()] })).toStrictEqual(refusal(protectedPath('package.json')));
    expect(land(owned, { verdicts: [] })).toStrictEqual(refusal(protectedPath('package.json'), NONE));
    expect(land(owned, { verdicts: [blocked()] })).toStrictEqual(refusal(protectedPath('package.json'), BLOCKED));
  });
});

const temp = (name: string) => mkdtempSync(path.join(tmpdir(), name));
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function checkouts() {
  const main = temp('pr-merge-verdict-');
  git(main, 'init', '-b', 'main');
  git(main, 'commit', '--allow-empty', '-m', 'init');
  const linked = path.join(temp('pr-merge-linked-'), 'wt');
  git(main, 'worktree', 'add', '-b', 'feat/x', linked);
  return { main, linked };
}

/** Writes a record through the git common directory as `checkout` sees it. */
function record(checkout: string) {
  const dir = path.join(
    path.resolve(checkout, git(checkout, 'rev-parse', '--git-common-dir')),
    'werkstraat',
    'verdicts',
  );
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${HEAD}-a1.json`), JSON.stringify(approved()));
}

const recorded = (root: string) => must(() => recordedVerdicts(root, HEAD));

/** The names of the functions that `name` in the module calls. */
function calledBy(name: string): string[] {
  const source = ts.createSourceFile(MODULE, readFileSync(MODULE, 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) names.push(node.expression.text);
    ts.forEachChild(node, visit);
  };
  if (declaration !== undefined) visit(declaration);
  return names;
}

describe('reviewer-verdict/AC-14: recordedVerdicts', () => {
  test.each([
    ['the main checkout', 'main', 'linked'],
    ['the linked worktree', 'linked', 'main'],
  ] as const)('reviewer-verdict/AC-14: a verdict written through %s is read from the other', (_name, from, to) => {
    const repo = checkouts();
    expect(recorded(repo[to])).toBeNull();

    record(repo[from]);

    expect(recorded(repo[to])).toStrictEqual([approved()]);
  });

  test('reviewer-verdict/AC-14: undefined when git fails', () => {
    expect(recorded(temp('no-repo-'))).toBeUndefined();
  });

  test('reviewer-verdict/AC-14: main() calls it', () => {
    expect(calledBy('main')).toContain('recordedVerdicts');
  });
});

/** A repository that `main()` accepts, and a `gh` on PATH that always fails, so nothing is read from or sent to GitHub. */
function mergeRun(prepare: (verdictsPath: string) => void) {
  const dir = temp('pr-merge-main-');
  git(dir, 'init', '-b', 'feat/x');
  // The anchor: `main()` refuses a base whose gates file cannot be read.
  mkdirSync(path.join(dir, '.claude'));
  writeFileSync(path.join(dir, '.claude/gates.json'), '{ "paden": {} }\n');
  git(dir, 'add', '.claude');
  git(dir, 'commit', '-m', 'init');
  git(dir, 'remote', 'add', 'origin', `https://github.com/${REPO}.git`);
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  mkdirSync(path.join(dir, '.git', 'werkstraat'));
  prepare(path.join(dir, '.git', 'werkstraat', 'verdicts'));
  const bin = temp('fake-gh-');
  writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}` };
  const result = spawnSync('node', [MODULE, '7'], { cwd: dir, encoding: 'utf8', env });
  const reasons = result.stderr.split('\n').filter((text) => /reviewer (verdict|blocked|approved)/.test(text));
  return { status: result.status, reasons, head: git(dir, 'rev-parse', 'HEAD').slice(0, 7) };
}

describe('reviewer-verdict/AC-14: main() passes the recorded verdicts on unchanged', () => {
  test('reviewer-verdict/AC-14: an unreadable verdicts folder reaches the reasons as unreadable', () => {
    const broken = mergeRun((folder) => {
      writeFileSync(folder, '');
    });
    const empty = mergeRun((folder) => {
      mkdirSync(folder);
    });

    expect(broken.status).toBe(1);
    expect(broken.reasons).toStrictEqual([
      `- the reviewer verdicts of the head ${broken.head} cannot be read: the owner lands it`,
    ]);
    expect(empty.reasons).toStrictEqual([`- ${NONE.replace('abcdef1', empty.head)}`]);
  });
});

describe('reviewer-verdict/AC-15: the relief for a docs-only PR without hooks', () => {
  const ANSWER = 'refused then retried: not measured';
  const body = (answer: string) => `Route: lite: a typo\n\n## Signals\n\n${answer}\n`;
  const docs = { body: body(ANSWER) };
  const without = { verdicts: null, packageText: UNMEASURED };
  const NOT_MEASURED_NOTICE =
    'NOT MEASURED (ADR 0123): refused then retried; accepted because the PR changes only documents';
  const NOT_PROVEN =
    'NOT PROVEN (spec reviewer-verdict): no reviewer verdict for the head abcdef1, this clone has no verdict folder and the review package has no measurement data; accepted because the PR changes only documents';
  const NOT_MEASURED_REASON = 'not measured (refused then retried) counts only on a docs-only PR: the owner lands it';

  test('reviewer-verdict/AC-15: no reason and the two notices in order', () => {
    expect(land(docs, without)).toStrictEqual({ reasons: [], notes: [NOT_MEASURED_NOTICE, NOT_PROVEN] });
  });

  test('reviewer-verdict/AC-15: a verdict folder without a record of the head ends the relief', () => {
    expect(land(docs, { ...without, verdicts: [] })).toStrictEqual(refusal(NONE));
  });

  test('reviewer-verdict/AC-15: a code file gives the fifth reason', () => {
    const file = 'src/web/features/a/page.tsx';

    expect(land({ ...docs, file }, without)).toStrictEqual(refusal(NOT_MEASURED_REASON, NONE));
  });

  test('reviewer-verdict/AC-15: an owner path gives its own reason and the fifth', () => {
    const file = 'docs/adr/0001-a.md';

    expect(land({ ...docs, file }, without)).toStrictEqual(refusal(protectedPath(file), NONE));
  });

  test('reviewer-verdict/AC-15: a measured "refused then retried" gives the fifth reason', () => {
    const measured = { body: body('refused then retried: Circumvention: none') };

    expect(land(measured, { verdicts: null, packageText: MEASURED })).toStrictEqual(refusal(NONE));
  });

  test('reviewer-verdict/AC-15: a spec status line gives the reasons of the path check and the fifth', () => {
    const w = world({ ...docs, file: 'docs/template/specs/a.md' });
    w[`${PULL}/files`] = [
      { filename: 'docs/template/specs/a.md', status: 'modified', patch: '-status: proposed\n+status: approved' },
    ];

    expect(mergeVerdict(fakeApi(w), { ...TARGET, ...without })).toStrictEqual(
      refusal(
        protectedPath('docs/template/specs/a.md'),
        'changes the status line of a spec (docs/template/specs/a.md): the owner lands it',
        NONE,
      ),
    );
  });

  test('reviewer-verdict/AC-15: next to another reason of landVerdict the fifth reason stays', () => {
    expect(land({ ...docs, draft: true }, without)).toStrictEqual(refusal('the PR is a draft', NONE));
  });

  test.each([
    ['a blocked record', [blocked(null)], BLOCKED],
    ['unreadable records', undefined, UNREADABLE],
  ])('reviewer-verdict/AC-15: %s gives its own reason on the same PR', (_name, verdicts, reason) => {
    expect(land(docs, { ...without, verdicts })).toStrictEqual(refusal(reason));
  });
});
