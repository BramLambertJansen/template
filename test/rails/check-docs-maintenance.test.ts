import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { derived } from '../../rails/hooks/lib/path-table.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// ADR 0045 point 8 and 9 (contract B4): the Edit rules in `permissions.ask` of .claude/settings.json are exactly
// `altijdVragen` (if that is missing: exactly `voorReview`, as before), `altijdVragen` falls within `voorReview`, and
// `onderhoud` has exactly the shape `{ "repository": "<owner>/<repo>" }`. The keys of the reports are not fixed; the
// tests search for the path and for the name of the key (`altijdVragen`, `onderhoud`) in the key or text of the report.

interface Setup {
  gates: string[];
  voorReview: string[];
  ask: string[];
  altijdVragen?: string[];
  onderhoud?: unknown;
}

function repo(setup: Setup): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-onderhoud-'));
  const gates: Record<string, unknown> = {
    gates: setup.gates,
    voorReview: setup.voorReview,
    jsonGates: { 'package.json': ['scripts'] },
    ...(setup.altijdVragen === undefined ? {} : { altijdVragen: setup.altijdVragen }),
    ...('onderhoud' in setup ? { maintenance: setup.onderhoud } : {}),
  };
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS':
      [...setup.gates, 'package.json'].map((entry) => `/${entry.replace(/\/\*\*$/, '/')} @eigenaar`).join('\n') + '\n',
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
const mirror = (list: Message[]) => list.filter(({ key }) => key.startsWith('docs:spiegel'));

const GATES = ['scripts/**', 'docs/adr/**', '.github/**'];

test('B4: with altijdVragen the Edit rules in ask are exactly altijdVragen; voorReview may be broader: no mirror reports', async () => {
  const root = repo({
    gates: GATES,
    voorReview: ['scripts/**', '.github/**', 'package.json'],
    altijdVragen: ['.github/**', 'package.json'],
    ask: ['Edit(.github/**)', 'Edit(package.json)', 'Bash(pnpm add *)'],
  });

  expect(mirror(await messages(root))).toStrictEqual([]);
});

test('B4: with altijdVragen an Edit rule for a voorReview path outside altijdVragen is a report', async () => {
  const root = repo({
    gates: GATES,
    voorReview: ['scripts/**', '.github/**'],
    altijdVragen: ['.github/**'],
    ask: ['Edit(.github/**)', 'Edit(scripts/**)'],
  });

  expect(names(await messages(root), /scripts\/\*\*/, /altijdVragen/)).not.toStrictEqual([]);
});

test('B4: with altijdVragen an altijdVragen path without an Edit rule in ask is a report', async () => {
  const root = repo({
    gates: GATES,
    voorReview: ['scripts/**', '.github/**'],
    altijdVragen: ['.github/**', 'scripts/**'],
    ask: ['Edit(.github/**)'],
  });

  expect(names(await messages(root), /scripts\/\*\*/, /altijdVragen/)).not.toStrictEqual([]);
});

// CHANGED (spec padtabel, How it works 6, OV-1 ii): the rule altijdVragen ⊆ voorReview is dropped; in the path table
// every altijdVragen path is voorReview by definition (ADR 0079). An altijdVragen path outside voorReview gives no
// report any more.
test('B4: altijdVragen outside voorReview: no report any more (padtabel)', async () => {
  const root = repo({
    gates: GATES,
    voorReview: ['scripts/**'],
    altijdVragen: ['scripts/**', '.github/**'],
    ask: ['Edit(scripts/**)', 'Edit(.github/**)'],
  });

  expect(names(await messages(root), /\.github\/\*\*/, /altijdVragen/)).toStrictEqual([]);
});

test('B4: altijdVragen falls within voorReview also when a voorReview glob covers the path (.claude/hooks/** under .claude/**)', async () => {
  const root = repo({
    gates: ['.claude/**', 'scripts/**'],
    voorReview: ['.claude/**', 'scripts/**'],
    altijdVragen: ['.claude/hooks/**'],
    ask: ['Edit(.claude/hooks/**)'],
  });

  expect(names(await messages(root), /altijdVragen/)).toStrictEqual([]);
  expect(mirror(await messages(root))).toStrictEqual([]);
});

test('B4: altijdVragen within voorReview and ask = altijdVragen: no report about altijdVragen', async () => {
  const root = repo({
    gates: GATES,
    voorReview: ['scripts/**', '.github/**'],
    altijdVragen: ['.github/**'],
    ask: ['Edit(.github/**)'],
  });

  expect(names(await messages(root), /altijdVragen/)).toStrictEqual([]);
});

test('B4: without altijdVragen ask stays exactly voorReview (as before): a voorReview path without an Edit rule is a report', async () => {
  const root = repo({ gates: GATES, voorReview: ['scripts/**', '.github/**'], ask: ['Edit(.github/**)'] });

  expect(mirror(await messages(root)).map(({ key }) => key)).toStrictEqual(['docs:spiegel:ask:scripts/**']);
});

test('B4: without altijdVragen ask = voorReview is clean', async () => {
  const root = repo({ gates: GATES, voorReview: ['scripts/**'], ask: ['Edit(scripts/**)'] });

  expect(mirror(await messages(root))).toStrictEqual([]);
});

test('B4: onderhoud with exactly { repository: "<owner>/<repo>" } is valid, also together with altijdVragen', async () => {
  const root = repo({
    gates: GATES,
    voorReview: ['scripts/**', '.github/**'],
    altijdVragen: ['.github/**'],
    ask: ['Edit(.github/**)'],
    onderhoud: { repository: 'BramLambertJansen/template' },
  });

  expect(names(await messages(root), /maintenance|onderhoud/i)).toStrictEqual([]);
});

test('B4: without onderhoud there is no report about onderhoud', async () => {
  const root = repo({ gates: GATES, voorReview: ['scripts/**'], ask: ['Edit(scripts/**)'] });

  expect(names(await messages(root), /maintenance|onderhoud/i)).toStrictEqual([]);
});

test.each([
  { name: 'a text', onderhoud: 'BramLambertJansen/template' },
  { name: 'a list', onderhoud: ['BramLambertJansen/template'] },
  { name: 'null', onderhoud: null },
  { name: 'an empty object', onderhoud: {} },
  { name: 'repository no text', onderhoud: { repository: 1 } },
  { name: 'repository without owner', onderhoud: { repository: 'template' } },
  { name: 'repository with an extra segment', onderhoud: { repository: 'a/b/c' } },
  { name: 'repository with a space', onderhoud: { repository: 'a b/c' } },
  { name: 'repository empty', onderhoud: { repository: '' } },
  { name: 'extra keys', onderhoud: { repository: 'BramLambertJansen/template', extra: true } },
])('B4: onderhoud as $name is a report', async ({ onderhoud }) => {
  const root = repo({ gates: GATES, voorReview: ['scripts/**'], ask: ['Edit(scripts/**)'], onderhoud });

  expect(names(await messages(root), /maintenance|onderhoud/i)).not.toStrictEqual([]);
});

// ---------- the real repo ----------

// CHANGED (spec app-padtabel, floor; R-TEST-02): `.claude/gates.app.json` is altijdVragen and so has an Edit rule in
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

test('B4: onderhoud belongs to the template, not to a renamed app', () => {
  const expected =
    read('package.json')['name'] === 'app-template' ? { repository: 'BramLambertJansen/template' } : undefined;
  expect(read('.claude/gates.json')['maintenance']).toStrictEqual(expected);
});

// The real lists are derived from the path table (ADR 0079); the expected lists are unchanged.
const REAL = derived(read('.claude/gates.json'));

test('B4: the real .claude/gates.json: altijdVragen is exactly the list from ADR 0045 point 9', () => {
  const altijdVragen = REAL.altijdVragen;

  expect(Array.isArray(altijdVragen) ? altijdVragen.map(String).sort() : altijdVragen).toStrictEqual(
    [...REAL_ALWAYS_ASK].sort(),
  );
});

test('B4: the real altijdVragen falls within the real voorReview', () => {
  const voorReview = REAL.voorReview;
  const altijdVragen = REAL.altijdVragen;
  const globs = Array.isArray(voorReview) ? voorReview.map(String) : [];
  // Covered: equal to a voorReview glob, or under a `<map>/**` glob (`.claude/hooks/**` falls under `.claude/**`).
  const covered = (path: string) =>
    globs.some((glob) => glob === path || (glob.endsWith('/**') && path.startsWith(glob.slice(0, -2))));

  expect(Array.isArray(altijdVragen) ? altijdVragen.map(String).filter((path) => !covered(path)) : null).toStrictEqual(
    [],
  );
});

test('B4: the real repo: the Edit rules in permissions.ask are exactly altijdVragen, and the real reports about onderhoud and spiegel are clean', async () => {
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
      list.filter(({ key }) => !/:(?:budget|regels):/.test(key)),
      /onderhoud|altijdVragen/i,
    ),
  ).toStrictEqual([]);
});
