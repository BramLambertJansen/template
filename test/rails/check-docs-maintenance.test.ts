import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { derived } from '../../rails/hooks/lib/path-table.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersText } from '../../scripts/kit/codeowners.mjs';
import { rowsFor } from './path-table-kit.ts';

// ADR 0045 point 8 and 9 (contract B4): the Edit rules in `permissions.ask` of .claude/settings.json are exactly
// the rows on `alwaysAsk`, a row on `beforeReview` needs none, and `maintenance` has exactly the shape `{ "repository": "<owner>/<repo>" }`. The keys of the reports are not fixed; the
// tests search for the path and for the name of the key (`alwaysAsk`, `maintenance`) in the key or text of the report.

interface Setup {
  gates: string[];
  beforeReview?: string[];
  alwaysAsk: string[];
  ask: string[];
  maintenance?: unknown;
}

function repo(setup: Setup): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-onderhoud-'));
  const gates: Record<string, unknown> = {
    paths: rowsFor(setup.gates, { beforeReview: setup.beforeReview ?? [], alwaysAsk: setup.alwaysAsk }),
    approvers: ['owner'],
    jsonGates: { 'package.json': ['scripts'] },
    ...('maintenance' in setup ? { maintenance: setup.maintenance } : {}),
  };
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': codeownersText(gates, 'owner'),
    '.claude/settings.json': JSON.stringify({ permissions: { ask: setup.ask } }),
    '.claude/gates.json': JSON.stringify(gates),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

type Message = { key: string; message: string };

async function messages(root: string): Promise<Message[]> {
  return (await docsViolations(root)).map(({ key, message }) => ({ key, message }));
}

const names = (list: Message[], ...words: RegExp[]) =>
  list.filter(({ key, message }) => words.every((word) => word.test(`${key} ${message}`)));
const mirror = (list: Message[]) => list.filter(({ key }) => key.startsWith('docs:mirror'));

const GATES = ['scripts/**', 'docs/adr/**', '.github/**'];

test('B4: with alwaysAsk the Edit rules in ask are exactly alwaysAsk; beforeReview may be broader: no mirror reports', async () => {
  const root = repo({
    gates: GATES,
    beforeReview: ['scripts/**', '.github/**', 'package.json'],
    alwaysAsk: ['.github/**', 'package.json'],
    ask: ['Edit(.github/**)', 'Edit(package.json)', 'Bash(pnpm add *)'],
  });

  expect(mirror(await messages(root))).toStrictEqual([]);
});

test('B4: with alwaysAsk an Edit rule for a beforeReview path outside alwaysAsk is a report', async () => {
  const root = repo({
    gates: GATES,
    beforeReview: ['scripts/**', '.github/**'],
    alwaysAsk: ['.github/**'],
    ask: ['Edit(.github/**)', 'Edit(scripts/**)'],
  });

  expect(names(await messages(root), /docs:mirror/, /scripts\/\*\*/, /alwaysAsk/)).not.toStrictEqual([]);
});

test('B4: with alwaysAsk an alwaysAsk path without an Edit rule in ask is a report', async () => {
  const root = repo({
    gates: GATES,
    beforeReview: ['scripts/**', '.github/**'],
    alwaysAsk: ['.github/**', 'scripts/**'],
    ask: ['Edit(.github/**)'],
  });

  expect(names(await messages(root), /docs:mirror/, /scripts\/\*\*/, /alwaysAsk/)).not.toStrictEqual([]);
});

test('B4: alwaysAsk falls within beforeReview also when a beforeReview glob covers the path (.claude/hooks/** under .claude/**)', async () => {
  const root = repo({
    gates: ['.claude/**', 'scripts/**'],
    beforeReview: ['.claude/**', 'scripts/**'],
    alwaysAsk: ['.claude/hooks/**'],
    ask: ['Edit(.claude/hooks/**)'],
  });

  expect(mirror(await messages(root))).toStrictEqual([]);
});

test('B4: alwaysAsk within beforeReview and ask = alwaysAsk: no report about alwaysAsk', async () => {
  const root = repo({
    gates: GATES,
    beforeReview: ['scripts/**', '.github/**'],
    alwaysAsk: ['.github/**'],
    ask: ['Edit(.github/**)'],
  });

  expect(mirror(await messages(root))).toStrictEqual([]);
});

test('B4: maintenance with exactly { repository: "<owner>/<repo>" } is valid, also together with alwaysAsk', async () => {
  const root = repo({
    gates: GATES,
    beforeReview: ['scripts/**', '.github/**'],
    alwaysAsk: ['.github/**'],
    ask: ['Edit(.github/**)'],
    maintenance: { repository: 'BramLambertJansen/template' },
  });

  expect(names(await messages(root), /maintenance/i)).toStrictEqual([]);
});

test('B4: without maintenance there is no report about maintenance', async () => {
  const root = repo({ gates: GATES, alwaysAsk: ['scripts/**'], ask: ['Edit(scripts/**)'] });

  expect(names(await messages(root), /maintenance/i)).toStrictEqual([]);
});

test.each([
  { name: 'a text', maintenance: 'BramLambertJansen/template' },
  { name: 'a list', maintenance: ['BramLambertJansen/template'] },
  { name: 'null', maintenance: null },
  { name: 'an empty object', maintenance: {} },
  { name: 'repository no text', maintenance: { repository: 1 } },
  { name: 'repository without owner', maintenance: { repository: 'template' } },
  { name: 'repository with an extra segment', maintenance: { repository: 'a/b/c' } },
  { name: 'repository with a space', maintenance: { repository: 'a b/c' } },
  { name: 'repository empty', maintenance: { repository: '' } },
  { name: 'extra keys', maintenance: { repository: 'BramLambertJansen/template', extra: true } },
])('B4: maintenance as $name is a report', async ({ maintenance }) => {
  const root = repo({ gates: GATES, alwaysAsk: ['scripts/**'], ask: ['Edit(scripts/**)'], maintenance });

  expect(names(await messages(root), /maintenance/i)).not.toStrictEqual([]);
});

// ---------- the real repo ----------

// CHANGED (spec app-padtabel, floor; R-TEST-02): `.claude/gates.app.json` is alwaysAsk and so has an Edit rule in
// `ask`.
const REAL_ALWAYS_ASK = [
  '.github/**',
  '.claude/hooks/**',
  '.claude/settings.json',
  '.claude/gates.json',
  '.claude/gates.app.json',
  '.claude/decisions.json',
  'package.json',
  'pnpm-lock.yaml',
];

function read(file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
}

test('B4: maintenance belongs to the template, not to a renamed app', () => {
  const expected =
    read('package.json')['name'] === 'app-template' ? { repository: 'BramLambertJansen/template' } : undefined;
  expect(read('.claude/gates.json')['maintenance']).toStrictEqual(expected);
});

// The real lists are derived from the path table (ADR 0079); the expected lists are unchanged.
const REAL = derived(read('.claude/gates.json'));

test('B4: the real .claude/gates.json: alwaysAsk is exactly the list from ADR 0045 point 9', () => {
  const alwaysAsk = REAL.alwaysAsk;

  expect(Array.isArray(alwaysAsk) ? alwaysAsk.map(String).sort() : alwaysAsk).toStrictEqual(
    [...REAL_ALWAYS_ASK].sort(),
  );
});

test('B4: the real alwaysAsk falls within the real beforeReview', () => {
  const beforeReview = REAL.beforeReview;
  const alwaysAsk = REAL.alwaysAsk;
  const globs = Array.isArray(beforeReview) ? beforeReview.map(String) : [];
  // Covered: equal to a beforeReview glob, or under a `<directory>/**` glob (`.claude/hooks/**` falls under `.claude/**`).
  const covered = (path: string) =>
    globs.some((glob) => glob === path || (glob.endsWith('/**') && path.startsWith(glob.slice(0, -2))));

  expect(Array.isArray(alwaysAsk) ? alwaysAsk.map(String).filter((path) => !covered(path)) : null).toStrictEqual([]);
});

test('B4: the real repo: the Edit rules in permissions.ask are exactly alwaysAsk, and the real reports about maintenance and the mirror are clean', async () => {
  const permissions = read('.claude/settings.json')['permissions'];
  const ask =
    typeof permissions === 'object' && permissions !== null && 'ask' in permissions && Array.isArray(permissions.ask)
      ? permissions.ask.map(String)
      : [];
  const edits = ask.flatMap((line) => /^Edit\((.+)\)$/.exec(line)?.[1] ?? []);
  const list = await messages('.');

  expect([...edits].sort()).toStrictEqual([...REAL_ALWAYS_ASK].sort());
  expect(mirror(list)).toStrictEqual([]);
  // Budget keys (AC-9, compacte-kennisbasis-rails) contain file names and fall outside this search rule.
  expect(
    names(
      list.filter(({ key }) => !/:(?:budget|lines):/.test(key)),
      /maintenance|alwaysAsk/i,
    ),
  ).toStrictEqual([]);
});
