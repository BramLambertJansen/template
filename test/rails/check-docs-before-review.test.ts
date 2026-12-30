import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { derived } from '../../rails/hooks/lib/path-table.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersText, firstApprover, ownerOf } from '../../scripts/kit/codeowners.mjs';
import { rowsFor } from './path-table-kit.ts';

// ADR 0045 point 9 and ADR 0046 point 27, 28 and 32 (step 7): the `Edit(...)` rules in permissions.ask of
// .claude/settings.json are exactly the rows on `alwaysAsk` in .claude/gates.json; a row on `beforeReview` or `gate` needs
// none. CODEOWNERS follows the decision column of the path table (ADR 0089 point 3). Keys: `docs:mirror:ask:<path>` (an
// alwaysAsk row without an Edit rule) and `docs:mirror:before-review:<path>` (an Edit rule without an alwaysAsk row).
type Setup = {
  gates: string[];
  alwaysAsk: string[];
  ask: string[];
  owners?: string[];
  gatesJson?: Record<string, unknown>;
};

function repo(setup: Setup): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-voorreview-'));
  const gatesJson = setup.gatesJson ?? {
    paths: rowsFor(setup.gates, { alwaysAsk: setup.alwaysAsk }),
    approvers: ['owner'],
    jsonGates: { 'package.json': ['scripts'] },
  };
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS':
      setup.owners === undefined
        ? codeownersText(gatesJson, 'owner')
        : setup.owners.map((entry) => `/${entry.replace(/\/\*\*$/, '/')} @owner`).join('\n') + '\n',
    '.claude/settings.json': JSON.stringify({ permissions: { ask: setup.ask } }),
    '.claude/gates.json': JSON.stringify(gatesJson),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function keys(root: string): Promise<string[]> {
  return (await docsViolations(root)).map((violation) => violation.key).filter((key) => key.startsWith('docs:mirror'));
}

const GATES = ['scripts/**', 'docs/adr/**', 'src/core/**'];

test('ask = alwaysAsk, a gate outside alwaysAsk needs no Edit rule: no violations', async () => {
  const root = repo({
    gates: GATES,
    alwaysAsk: ['scripts/**', 'package.json'],
    ask: ['Edit(scripts/**)', 'Edit(package.json)'],
  });

  expect(await keys(root)).toStrictEqual([]);
});

test('Bash ask rules fall outside the mirror', async () => {
  const root = repo({
    gates: GATES,
    alwaysAsk: ['scripts/**'],
    ask: ['Edit(scripts/**)', 'Bash(pnpm add:*)', 'Bash(sed -i:*)'],
  });

  expect(await keys(root)).toStrictEqual([]);
});

test('an alwaysAsk row that is a key of jsonGates (package.json): allowed', async () => {
  const root = repo({ gates: GATES, alwaysAsk: ['package.json'], ask: ['Edit(package.json)'] });

  expect(await keys(root)).toStrictEqual([]);
});

test('an alwaysAsk row without an Edit rule in ask: violation', async () => {
  const root = repo({ gates: GATES, alwaysAsk: ['scripts/**', 'package.json'], ask: ['Edit(scripts/**)'] });

  expect(await keys(root)).toStrictEqual(['docs:mirror:ask:package.json']);
});

test('an Edit rule in ask that is no alwaysAsk row (even though it is a gate): violation', async () => {
  const root = repo({
    gates: GATES,
    alwaysAsk: ['scripts/**'],
    ask: ['Edit(scripts/**)', 'Edit(src/core/**)'],
  });

  expect(await keys(root)).toStrictEqual(['docs:mirror:before-review:src/core/**']);
});

// CHANGED (templateregime, ADR 0089 point 3): CODEOWNERS is no longer gates + jsonGates but the derivation from the
// path table; the fixture is in the new shape and a gate outside the Edit ask (src/core/**) that is missing from
// CODEOWNERS gives `docs:mirror:codeowners` instead of `docs:mirror:codeowners-gates:src/core/**`.
test('CODEOWNERS follows the path table: a gate outside the Edit ask must be in it', async () => {
  const STRICT = { write: 'alwaysAsk', decision: 'decision-pr' };
  const root = repo({
    gates: GATES,
    alwaysAsk: ['scripts/**'],
    ask: ['Edit(scripts/**)', 'Edit(package.json)'],
    owners: ['scripts/**', 'docs/adr/**', 'package.json'],
    gatesJson: {
      paths: {
        'scripts/**': STRICT,
        'package.json': STRICT,
        'docs/adr/**': { write: 'gate', decision: 'decision-pr' },
        'src/core/**': { write: 'gate' },
      },
      approvers: ['owner'],
    },
  });

  expect(await keys(root)).toStrictEqual(['docs:mirror:codeowners']);
});

// The real list, literally from the list in ADR 0046 point 27, plus `rails/**` (ADR 0045 point 3: the hook source code)
// and `docs/normen-vervallen.md` (ADR 0067, krimp-op-normen/AC-4).
const BEFORE_REVIEW = [
  'AGENTS.md',
  'CLAUDE.md',
  'docs/framework.md',
  'docs/normen-vervallen.md',
  'docs/dod.md',
  '.claude/**',
  'scripts/**',
  'rails/**',
  '.github/**',
  'lefthook.yml',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.pnpmfile.cjs',
  'compose*.yaml',
  'db/init/**',
  'db/docker/**',
  'db/test.env',
  'Dockerfile',
  '.dockerignore',
  'mise.toml',
  'vitest.config.ts',
  'playwright.config.ts',
  'vite.config.ts',
  'eslint.config.*',
  '.dependency-cruiser.*',
  'tsconfig*.json',
  '.prettierrc.json',
  '.prettierignore',
  '.kit/**',
  'eslint-suppressions.json',
  'osv-scanner.toml',
  '.betterleaksignore',
  '.env.example',
];

function read(file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
}

// The real lists are derived from the path table (ADR 0079); the expected lists are unchanged.
const REAL = derived(read('.claude/gates.json'));

test('the real .claude/gates.json: beforeReview is exactly the list from ADR 0046 point 27', () => {
  const beforeReview = REAL.beforeReview;

  // CHANGED (spec padtabel AC-10, ADR 0079, owner approval 2026-11-04): the floor gives four `.claude/` paths a row of
  // their own; they already fell under `.claude/**`, so the level does not change, but they are now also in the derived
  // list.
  // CHANGED (spec app-padtabel, floor; R-TEST-02): `.claude/gates.app.json` is the eighth floor row and also falls
  // under `.claude/**`.
  const FLOOR_ROWS = [
    '.claude/hooks/**',
    '.claude/settings.json',
    '.claude/gates.json',
    '.claude/gates.app.json',
    '.claude/decisions.json',
  ];
  expect(Array.isArray(beforeReview) ? beforeReview.map(String).sort() : beforeReview).toStrictEqual(
    [...BEFORE_REVIEW, ...FLOOR_ROWS].sort(),
  );
});

test.each([
  'src/core/**',
  'docs/roadmap.md',
  'docs/adr/**',
  'docs/specs/**',
  'docs/new-app.md',
  'src/api/kit.ts',
  'src/api/server.ts',
  'src/api/env.ts',
  'deploy/**',
  'renovate.json',
  '.gitattributes',
  '**/*.test.*',
  '**/*.spec.*',
  'e2e/**',
  'db/tests/**',
  'test/**',
])('the real beforeReview does not contain %s', (path) => {
  const beforeReview = REAL.beforeReview;

  expect(Array.isArray(beforeReview) ? beforeReview : null).not.toContain(path);
});

// CHANGED (templateregime, ADR 0089 point 3): CODEOWNERS follows the decision column of the path table; these two paths
// are still not in gates, but (decision `owner`) now do have the owner in CODEOWNERS (`ownerOf`, last pattern
// wins).
test.each(['src/api/app.ts', 'src/shared/permissions.ts'])(
  'point 18: %s is not in gates but has the owner in CODEOWNERS',
  (path) => {
    const gates = REAL.gates;
    const owner = firstApprover(read('.claude/gates.json'));

    expect(Array.isArray(gates) ? gates : null).not.toContain(path);
    expect(owner).not.toBeNull();
    expect(ownerOf(readFileSync('.github/CODEOWNERS', 'utf8'), path)).toBe(`@${owner ?? ''}`);
  },
);

// ADR 0045 point 9 (contract B4): the Edit rules in `ask` are exactly `alwaysAsk` (no longer `beforeReview`). The real alwaysAsk list is in check-docs-maintenance.test.ts.
// CHANGED (spec app-padtabel, floor; R-TEST-02): `.claude/gates.app.json` is alwaysAsk and so has an Edit rule in
// `ask`.
const ALWAYS_ASK = [
  '.github/**',
  '.claude/hooks/**',
  '.claude/settings.json',
  '.claude/gates.json',
  '.claude/gates.app.json',
  '.claude/decisions.json',
  'package.json',
  'pnpm-lock.yaml',
];

test('the real repo: the Edit rules in permissions.ask equal alwaysAsk and the mirror is clean', async () => {
  const settings = read('.claude/settings.json');
  const permissions = settings['permissions'];
  const ask =
    typeof permissions === 'object' && permissions !== null && 'ask' in permissions && Array.isArray(permissions.ask)
      ? permissions.ask.map(String)
      : [];
  const edits = ask.flatMap((line) => /^Edit\((.+)\)$/.exec(line)?.[1] ?? []);

  expect([...edits].sort()).toStrictEqual([...ALWAYS_ASK].sort());
  expect(await keys('.')).toStrictEqual([]);
});
