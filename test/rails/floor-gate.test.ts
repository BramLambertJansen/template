import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, assert, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { snelleGates } from '../../scripts/kit/gate-fast.mjs';
import * as floor from '../../scripts/kit/floor.mjs';
import { floorShape } from '../../scripts/kit/floor.mjs';
import { gates } from '../../scripts/kit/gates.mjs';

// Spec floor-gate: `scripts/kit/floor-gate.mjs` (`pnpm check:floor`) refuses a PR whose floor list loses an entry or a
// title against the merge-base unless the PR body names the drop on a `Floor-drop:` line.
// API the tests expect: floorDrops(base, head) -> { outcome, file, title? }[]; declaredDrops(body) -> the parsed
// declarations as { outcome, file, title? }[] (title absent for a line without a title); floorGate({ base, head, read,
// body, strict }) -> { errors, notices } (string lists).

const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts/kit/floor-gate.mjs');
// scripts/kit/floor-gate.mjs is loaded dynamically and its results are parsed, so this file compiles and lints
// before the module exists (each test then fails on an assertion until the developer adds the module).
const mod: unknown = await import(SCRIPT).catch(() => null);
function call(name: string, ...args: unknown[]): unknown {
  const fn: unknown = typeof mod === 'object' && mod !== null ? Reflect.get(mod, name) : undefined;
  if (typeof fn !== 'function')
    assert.fail(`scripts/kit/floor-gate.mjs does not export ${name} (module missing or incomplete)`);
  return Reflect.apply(fn, undefined, args);
}
const dropShape = z.array(z.strictObject({ outcome: z.string(), file: z.string(), title: z.string().optional() }));
const gateShape = z.object({ errors: z.array(z.string()), notices: z.array(z.string()) });
const floorDrops = (base: unknown, head: unknown) => dropShape.parse(call('floorDrops', base, head));
const declaredDrops = (body: string | null) => dropShape.parse(call('declaredDrops', body));
const floorGate = (args: Record<string, unknown>) => gateShape.parse(call('floorGate', args));
const ORDER = [
  'authentication',
  'authorization',
  'data-isolation',
  'secrets',
  'supply-chain',
  'negative-security-tests',
  'review-of-risk-work',
  'required-checks',
  'agent-boundaries',
  'data-access',
];
const SQL = { file: 'db/tests/security.sql' };
const TS_FILE = 'test/floor/sample.test.ts';

type Entries = unknown[];

// A valid list; `over` replaces the entries of single outcomes.
const listWith = (over: Record<string, Entries>) => ({
  outcomes: Object.fromEntries(ORDER.map((name) => [name, over[name] ?? [SQL]])),
});
const tsEntry = (titles: string[], file = TS_FILE) => ({ file, titles });
// Every file exists and every title a, b, c is registered.
const readAll = (file: string): string =>
  file.endsWith('.sql') ? 'select 1;' : "test('a', () => {}); test('b', () => {}); test('c', () => {});";
const sortKey = (drops: readonly object[]) => drops.map((d) => JSON.stringify(d)).toSorted();

describe('floor-gate/AC-1: floorDrops', () => {
  test('floor-gate/AC-1: equal lists give no drops', () => {
    const list = listWith({ secrets: [tsEntry(['a', 'b'])] });
    expect(floorDrops(list, list)).toEqual([]);
  });

  test('floor-gate/AC-1: an added title and an added entry are no drop', () => {
    const base = listWith({ secrets: [tsEntry(['a'])] });
    const head = listWith({ secrets: [tsEntry(['a', 'b']), tsEntry(['a'], 'test/floor/other.test.ts')] });
    expect(floorDrops(base, head)).toEqual([]);
  });

  test('floor-gate/AC-1: a dropped title is listed with its outcome, file and title', () => {
    const base = listWith({ secrets: [tsEntry(['a', 'b'])] });
    const head = listWith({ secrets: [tsEntry(['a'])] });
    expect(floorDrops(base, head)).toEqual([{ outcome: 'secrets', file: TS_FILE, title: 'b' }]);
  });

  test('floor-gate/AC-1: a dropped entry is one drop without titles, not one per title', () => {
    const base = listWith({ secrets: [tsEntry(['a', 'b']), tsEntry(['c'], 'test/floor/other.test.ts')] });
    const head = listWith({ secrets: [tsEntry(['c'], 'test/floor/other.test.ts')] });
    const drops = floorDrops(base, head);
    expect(drops).toStrictEqual([{ outcome: 'secrets', file: TS_FILE }]);
  });

  test('floor-gate/AC-1: a dropped .sql entry is a drop of its file', () => {
    const base = listWith({ authorization: [SQL, { file: 'db/tests/other.sql' }] });
    const head = listWith({ authorization: [SQL] });
    expect(floorDrops(base, head)).toEqual([{ outcome: 'authorization', file: 'db/tests/other.sql' }]);
  });

  test('floor-gate/AC-1: a file that moves to another outcome is a drop from the old outcome', () => {
    const base = listWith({ secrets: [SQL, tsEntry(['a'])] });
    const head = listWith({ secrets: [SQL], authorization: [SQL, tsEntry(['a'])] });
    expect(floorDrops(base, head)).toEqual([{ outcome: 'secrets', file: TS_FILE }]);
  });

  test('floor-gate/AC-1: several drops are all returned', () => {
    const base = listWith({ secrets: [tsEntry(['a', 'b', 'c'])], authentication: [SQL, { file: 'db/tests/x.sql' }] });
    const head = listWith({ secrets: [tsEntry(['b'])], authentication: [SQL] });
    expect(sortKey(floorDrops(base, head))).toEqual(
      sortKey([
        { outcome: 'secrets', file: TS_FILE, title: 'a' },
        { outcome: 'secrets', file: TS_FILE, title: 'c' },
        { outcome: 'authentication', file: 'db/tests/x.sql' },
      ]),
    );
  });
});

const line = (rest: string) => `Floor-drop: ${rest}`;

describe('floor-gate/AC-2: declaredDrops', () => {
  test('floor-gate/AC-2: a title line names outcome, file and title', () => {
    const body = line(`required-checks ${TS_FILE} "a renamed title" -- renamed by the conversion`);
    expect(declaredDrops(body)).toEqual([{ outcome: 'required-checks', file: TS_FILE, title: 'a renamed title' }]);
  });

  test('floor-gate/AC-2: a file line names outcome and file without a title', () => {
    expect(declaredDrops(line(`secrets ${TS_FILE} -- file replaced`))).toEqual([{ outcome: 'secrets', file: TS_FILE }]);
  });

  test('floor-gate/AC-2: a reason of one character is enough', () => {
    expect(declaredDrops(line(`secrets ${TS_FILE} -- x`))).toEqual([{ outcome: 'secrets', file: TS_FILE }]);
  });

  test('floor-gate/AC-2: a line without a reason declares nothing', () => {
    expect(declaredDrops(line(`secrets ${TS_FILE} --`))).toEqual([]);
    expect(declaredDrops(line(`secrets ${TS_FILE} --   `))).toEqual([]);
    expect(declaredDrops(line(`secrets ${TS_FILE} "a" -- `))).toEqual([]);
    expect(declaredDrops(line(`secrets ${TS_FILE}`))).toEqual([]);
  });

  test('floor-gate/AC-2: an unknown outcome declares nothing', () => {
    expect(declaredDrops(line(`not-an-outcome ${TS_FILE} -- why`))).toEqual([]);
  });

  test('floor-gate/AC-2: another shape declares nothing', () => {
    expect(declaredDrops(`Floor-drop secrets ${TS_FILE} -- why`)).toEqual([]);
    expect(declaredDrops(`floor-drop: secrets ${TS_FILE} -- why`)).toEqual([]);
    expect(declaredDrops(`Floor-drop: ${TS_FILE} -- why`)).toEqual([]);
    expect(declaredDrops(`Floor-drop: secrets ${TS_FILE} - why`)).toEqual([]);
  });

  test('floor-gate/AC-2: null and an empty body declare nothing', () => {
    expect(declaredDrops(null)).toEqual([]);
    expect(declaredDrops('')).toEqual([]);
  });

  test('floor-gate/AC-2: a "- " or "* " list prefix is allowed', () => {
    const body = [`- ${line(`secrets ${TS_FILE} "a" -- why`)}`, `* ${line(`authorization ${TS_FILE} -- why`)}`].join(
      '\n',
    );
    expect(declaredDrops(body)).toEqual([
      { outcome: 'secrets', file: TS_FILE, title: 'a' },
      { outcome: 'authorization', file: TS_FILE },
    ]);
  });

  test('floor-gate/AC-2: a \\r\\n body reads like a \\n body', () => {
    const body = `Intro\r\n${line(`secrets ${TS_FILE} "a" -- why`)}\r\n${line(`authorization ${TS_FILE} -- why`)}\r\nOutro\r\n`;
    expect(declaredDrops(body)).toEqual([
      { outcome: 'secrets', file: TS_FILE, title: 'a' },
      { outcome: 'authorization', file: TS_FILE },
    ]);
  });

  test('floor-gate/AC-2: a title may hold double quotes', () => {
    const body = line(`secrets ${TS_FILE} "says "hi" twice" -- why`);
    expect(declaredDrops(body)).toEqual([{ outcome: 'secrets', file: TS_FILE, title: 'says "hi" twice' }]);
  });

  test('floor-gate/AC-2: lines between prose are found, prose is ignored', () => {
    const body = `## Summary\n\nSome text about Floor-drop.\n\n${line(`secrets ${TS_FILE} -- why`)}\n\nMore text`;
    expect(declaredDrops(body)).toEqual([{ outcome: 'secrets', file: TS_FILE }]);
  });
});

const joined = (lines: readonly string[]) => lines.join('\n');

describe('floor-gate/AC-3: floorGate', () => {
  const base = listWith({ secrets: [tsEntry(['a', 'b'])], authorization: [SQL, { file: 'db/tests/x.sql' }] });
  const head = listWith({ secrets: [tsEntry(['a'])], authorization: [SQL] });
  const gate = (over: Record<string, unknown>) =>
    floorGate({ base, head, read: readAll, body: null, strict: true, ...over });

  test('floor-gate/AC-3: strict, undeclared drops are errors, one line per drop, and no notices', () => {
    const { errors, notices } = gate({});
    expect(errors).toHaveLength(2);
    expect(joined(errors)).toContain(`secrets: ${TS_FILE}: test "b" dropped from the floor list`);
    expect(joined(errors)).toContain('authorization: db/tests/x.sql: dropped from the floor list');
    expect(notices).toEqual([]);
  });

  test('floor-gate/AC-3: not strict, the same drops are notices and no errors', () => {
    const { errors, notices } = gate({ strict: false });
    expect(errors).toEqual([]);
    expect(notices).toHaveLength(2);
    expect(joined(notices)).toContain(`secrets: ${TS_FILE}: test "b" dropped from the floor list`);
    expect(joined(notices)).toContain('authorization: db/tests/x.sql: dropped from the floor list');
  });

  test('floor-gate/AC-3: declared drops are no error', () => {
    const body = [
      line(`secrets ${TS_FILE} "b" -- renamed`),
      line('authorization db/tests/x.sql -- replaced by security.sql'),
    ].join('\n');
    expect(gate({ body }).errors).toEqual([]);
  });

  test('floor-gate/AC-3: a line without a title declares every title drop of that file and outcome', () => {
    const both = listWith({ secrets: [tsEntry(['a', 'b', 'c'])] });
    const one = listWith({ secrets: [tsEntry(['a'])] });
    const run = (body: string | null) => floorGate({ base: both, head: one, read: readAll, body, strict: true });
    expect(run(line(`secrets ${TS_FILE} -- reworked`)).errors).toEqual([]);
    expect(run(line(`secrets ${TS_FILE} "b" -- reworked`)).errors).toHaveLength(1);
    expect(run(null).errors).toHaveLength(2);
  });

  test('floor-gate/AC-3: a declaration for another title, file or outcome does not cover a drop', () => {
    const one = listWith({ secrets: [tsEntry(['a'])], authorization: [SQL] });
    for (const wrong of [
      line(`secrets ${TS_FILE} "other" -- why`),
      line(`secrets test/floor/other.test.ts "b" -- why`),
      line(`authorization ${TS_FILE} "b" -- why`),
      line(`secrets ${TS_FILE} "b" --`),
    ]) {
      const { errors } = floorGate({ base, head: one, read: readAll, body: wrong, strict: true });
      expect(joined(errors), wrong).toContain(`secrets: ${TS_FILE}: test "b" dropped from the floor list`);
    }
  });

  test('floor-gate/AC-3: a declared drop that did not happen is ignored', () => {
    const body = line(`data-isolation test/floor/never.test.ts "x" -- why`);
    const same = floorGate({ base: head, head, read: readAll, body, strict: true });
    expect(same).toEqual({ errors: [], notices: [] });
  });

  test('floor-gate/AC-3: base null compares nothing, equal drops are not reported', () => {
    expect(floorGate({ base: null, head, read: readAll, body: null, strict: true })).toEqual({
      errors: [],
      notices: [],
    });
  });

  test('floor-gate/AC-3: base null still checks the shape of head', () => {
    const bad = { outcomes: { secrets: [SQL] } };
    const { errors } = floorGate({ base: null, head: bad, read: readAll, body: null, strict: false });
    expect(joined(errors)).toContain('floor list: outcome authentication is missing');
  });

  test('floor-gate/AC-3: head shape errors are errors, not only when strict', () => {
    const bad = { outcomes: { ...listWith({}).outcomes, secrets: [] } };
    for (const strict of [true, false]) {
      const { errors } = floorGate({ base: null, head: bad, read: readAll, body: null, strict });
      expect(joined(errors), String(strict)).toContain('secrets: needs at least one entry');
    }
  });

  test('floor-gate/AC-3: a violation of head against the tree passes through as an error', () => {
    const missing = (file: string) => (file === TS_FILE ? null : readAll(file));
    const only = listWith({ secrets: [tsEntry(['a'])] });
    for (const strict of [true, false]) {
      const { errors } = floorGate({ base: only, head: only, read: missing, body: null, strict });
      expect(joined(errors), String(strict)).toContain(`secrets: ${TS_FILE}: file missing`);
    }
    const noTitle = (file: string) => (file === TS_FILE ? "test('z', () => {});" : readAll(file));
    const { errors } = floorGate({ base: only, head: only, read: noTitle, body: null, strict: false });
    expect(joined(errors)).toContain(`secrets: ${TS_FILE}: test "a" missing`);
  });

  test('floor-gate/AC-3: a shape error in base is an error, strict or not, never a silent pass', () => {
    const badBase = { outcomes: { secrets: 'nope' } };
    for (const strict of [true, false]) {
      const { errors, notices } = floorGate({ base: badBase, head, read: readAll, body: null, strict });
      expect(errors.length, String(strict)).toBeGreaterThan(0);
      expect(notices, String(strict)).toEqual([]);
    }
  });

  test('floor-gate/AC-3: a declared drop leaves a violation of the tree as the only error', () => {
    const body = [line(`secrets ${TS_FILE} "b" -- renamed`), line('authorization db/tests/x.sql -- replaced')].join(
      '\n',
    );
    const missing = (file: string) => (file === 'db/tests/security.sql' ? null : readAll(file));
    const { errors } = floorGate({ base, head, read: missing, body, strict: true });
    expect(joined(errors)).toContain('file missing');
    expect(joined(errors)).not.toContain('dropped from the floor list');
  });

  test('floor-gate/AC-2: a line with a title never declares a whole-entry drop', () => {
    const whole = listWith({ secrets: [tsEntry(['a'])] });
    const without = listWith({});
    const run = (body: string) => floorGate({ base: whole, head: without, read: readAll, body, strict: true });
    expect(joined(run(line(`secrets ${TS_FILE} "a" -- why`)).errors)).toContain(
      `secrets: ${TS_FILE}: dropped from the floor list`,
    );
    expect(run(line(`secrets ${TS_FILE} -- why`)).errors).toEqual([]);
  });
});

// The list from before `agent-boundaries` and `data-access`: exactly the first eight outcomes.
const EIGHT = ORDER.slice(0, 8);
const NEW_OUTCOMES = ORDER.slice(8);
const listOf = (names: readonly string[], over: Record<string, Entries> = {}) => ({
  outcomes: Object.fromEntries(names.map((name) => [name, over[name] ?? [SQL]])),
});
const missingOutcome = (name: string) => `floor list: outcome ${name} is missing`;

describe('floor-gate/AC-8: a base with the first eight outcomes', () => {
  const over = { secrets: [tsEntry(['a', 'b'])] };
  const eight = listOf(EIGHT, over);
  const ten = listWith(over);
  const dropped = listWith({ secrets: [tsEntry(['a'])] });
  const run = (base: unknown, head: unknown, over: { strict: boolean; body?: string }) =>
    floorGate({ base, head, read: readAll, body: null, ...over });

  test('floor-gate/AC-8: a base with only the first eight is refused with exactly its two lines, and no drop is reported', () => {
    const declared = [
      line(`secrets ${TS_FILE} "b" -- renamed`),
      ...NEW_OUTCOMES.map((name) => line(`${name} ${SQL.file} -- reverted`)),
    ].join('\n');
    const refusal = { errors: NEW_OUTCOMES.map((name) => `base ${missingOutcome(name)}`), notices: [] };
    expect(run(eight, dropped, { strict: true }), 'strict').toEqual(refusal);
    expect(run(eight, dropped, { strict: false }), 'not strict').toEqual(refusal);
    expect(run(eight, dropped, { strict: true, body: declared }), 'strict with Floor-drop lines').toEqual(refusal);
  });

  const swap = (names: readonly string[], at: number) =>
    names.toSpliced(at, 2, ...names.slice(at, at + 2).toReversed());
  const [boundaries = '', access = ''] = NEW_OUTCOMES;
  const refused: { name: string; base: unknown; shows: string[] }[] = [
    {
      name: 'only agent-boundaries added',
      base: listOf([...EIGHT, boundaries]),
      shows: [missingOutcome(access)],
    },
    { name: 'only data-access added', base: listOf([...EIGHT, access]), shows: [missingOutcome(boundaries)] },
    {
      name: 'seven of the eight',
      base: listOf(EIGHT.filter((n) => n !== 'secrets')),
      shows: [missingOutcome('secrets'), ...NEW_OUTCOMES.map(missingOutcome)],
    },
    {
      name: 'ten with one of the eight missing',
      base: listOf(ORDER.filter((n) => n !== 'secrets')),
      shows: [missingOutcome('secrets')],
    },
    {
      name: 'eight plus an unknown outcome',
      base: listOf([...EIGHT, 'bonus']),
      shows: ['unknown outcome bonus', ...NEW_OUTCOMES.map(missingOutcome)],
    },
    { name: 'ten plus an unknown outcome', base: listOf([...ORDER, 'bonus']), shows: ['unknown outcome bonus'] },
    {
      name: 'eight in the wrong order',
      base: listOf(swap(EIGHT, 0)),
      shows: ['out of order', ...NEW_OUTCOMES.map(missingOutcome)],
    },
    { name: 'the two new outcomes swapped', base: listOf(swap(ORDER, 8)), shows: ['out of order'] },
    { name: 'no outcomes', base: {}, shows: ['outcomes is missing'] },
    {
      name: 'eight with an empty outcome',
      base: listOf(EIGHT, { secrets: [] }),
      shows: ['secrets: needs at least one entry', ...NEW_OUTCOMES.map(missingOutcome)],
    },
    {
      name: 'eight with an unknown top-level key',
      base: { ...listOf(EIGHT), surprise: 1 },
      shows: ['unknown top-level key surprise', ...NEW_OUTCOMES.map(missingOutcome)],
    },
  ];
  const modes = refused.flatMap((row) => [true, false].map((strict) => ({ ...row, strict })));

  test.each(modes)('floor-gate/AC-8: a base with $name is refused, strict $strict', ({ base, shows, strict }) => {
    const { errors, notices } = run(base, listWith({}), { strict });
    expect(notices).toEqual([]);
    // The head is a valid ten-outcome list, so every error is about the base.
    expect(errors.filter((l) => !l.startsWith('base '))).toEqual([]);
    for (const part of shows) expect(joined(errors)).toContain(part);
  });

  test.each([
    { from: 'eight', base: eight, strict: true },
    { from: 'eight', base: eight, strict: false },
    { from: 'ten', base: ten, strict: true },
    { from: 'ten', base: ten, strict: false },
  ])(
    'floor-gate/AC-8: a head with eight outcomes is a shape error (base $from, strict $strict), also with Floor-drop lines',
    ({ base, strict }) => {
      const body = NEW_OUTCOMES.map((name) => line(`${name} ${SQL.file} -- reverted`)).join('\n');
      const { errors } = run(base, eight, { strict, body });
      for (const name of NEW_OUTCOMES) expect(errors).toContain(missingOutcome(name));
    },
  );

  test('floor-gate/AC-8: floorShape refuses a list with eight outcomes: the last two are missing', () => {
    expect(floorShape(listOf(EIGHT))).toEqual(NEW_OUTCOMES.map(missingOutcome));
  });

  test('floor-gate/AC-8: floorShape takes only the list: the eight names as an extra argument change nothing', () => {
    // Reflect.apply: the signature takes one argument, so a direct call with two would not type-check.
    const errors: unknown = Reflect.apply(floorShape, undefined, [listOf(EIGHT), EIGHT]);
    expect(errors).toEqual(NEW_OUTCOMES.map(missingOutcome));
  });

  test('floor-gate/AC-8: floor.mjs has one frozen list of the ten outcomes and exports no FIRST_FLOOR_OUTCOMES', () => {
    expect(floor.FLOOR_OUTCOMES).toEqual(ORDER);
    expect(Object.isFrozen(floor.FLOOR_OUTCOMES)).toBe(true);
    expect(Object.keys(floor)).not.toContain('FIRST_FLOOR_OUTCOMES');
  });

  test.each(NEW_OUTCOMES)('floor-gate/AC-1: an entry dropped from %s is a drop that a line can declare', (name) => {
    const other = { file: 'db/tests/x.sql' };
    const base = listWith({ [name]: [SQL, other] });
    const head = listWith({});
    expect(run(base, head, { strict: true }).errors).toEqual([`${name}: ${other.file}: dropped from the floor list`]);
    expect(run(base, head, { strict: true, body: line(`${name} ${other.file} -- replaced`) })).toEqual({
      errors: [],
      notices: [],
    });
  });
});

// AC-4: the registry, the package script, ci.yml and the CLI on a temporary git repo.
describe('floor-gate/AC-4: gate registry, package script and ci.yml', () => {
  test('floor-gate/AC-4: check:floor is a fast gate and gate:fast runs it', () => {
    expect(gates.find((g) => g.script === 'check:floor')?.snel).toBe(true);
    expect(snelleGates()).toContain('check:floor');
  });

  test('floor-gate/AC-4: package.json has a check:floor script that runs floor-gate.mjs', () => {
    const pkg: unknown = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const scripts = typeof pkg === 'object' && pkg !== null && 'scripts' in pkg ? pkg.scripts : null;
    const script =
      typeof scripts === 'object' && scripts !== null && 'check:floor' in scripts ? scripts['check:floor'] : null;
    expect(script).toEqual(expect.stringContaining('scripts/kit/floor-gate.mjs'));
  });

  test('floor-gate/AC-4: gate-fast-part hands the PR body over as an environment variable, never in a run line', () => {
    const ci = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    const start = ci.search(/^ {2}gate-fast-part:\s*$/m);
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = ci.slice(start).split('\n').slice(1).join('\n');
    const next = rest.search(/^ {2}[\w-]+:\s*$/m);
    const jobText = next === -1 ? rest : rest.slice(0, next);
    expect(jobText).toMatch(/^\s+PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}\s*$/m);
    const uses = jobText.split('\n').filter((l) => l.includes('github.event.pull_request.body'));
    expect(uses.every((l) => /^\s+PR_BODY: /.test(l))).toBe(true);
  });
});

const tijdelijk: string[] = [];
afterAll(() => {
  for (const dir of tijdelijk) rmSync(dir, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
}

function schrijf(root: string, pad: string, tekst: string): void {
  mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
  writeFileSync(path.join(root, pad), tekst);
}

const FLOOR_FILES = ['db/tests/a.sql', 'db/tests/b.sql'];
const floorJson = (auth: string[]) =>
  `${JSON.stringify(listWith({ authentication: auth.map((file) => ({ file })) }), null, 2)}\n`;

// `main` (= origin/main) holds a.sql and b.sql under authentication; the branch `work` commits `head` (a floor.json
// text, null deletes the file) on top. Files of the list stay on disk, so only the list differs.
function repo(opts: { base: string | null; head: string | null }): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-floor-'));
  tijdelijk.push(root);
  git(root, 'init', '-q', '-b', 'main');
  for (const file of FLOOR_FILES) schrijf(root, file, 'select 1;\n');
  schrijf(root, 'db/tests/security.sql', 'select 1;\n');
  if (opts.base !== null) schrijf(root, '.kit/floor.json', opts.base);
  schrijf(root, 'README.md', 'base\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'switch', '-q', '-c', 'work');
  if (opts.head === null) rmSync(path.join(root, '.kit/floor.json'), { force: true });
  else schrijf(root, '.kit/floor.json', opts.head);
  schrijf(root, 'README.md', 'work\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'work');
  return root;
}

function cli(root: string, env: Record<string, string>) {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !['GITHUB_EVENT_NAME', 'PR_BODY', 'GITHUB_ACTIONS', 'GITHUB_STEP_SUMMARY'].includes(name),
    ),
  );
  const r = spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: 'utf8', env: { ...clean, ...env } });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

const DROP_LINE = 'check:floor: authentication: db/tests/b.sql: dropped from the floor list';
const BOTH = floorJson(FLOOR_FILES);
const ONE = floorJson(['db/tests/a.sql']);

describe('floor-gate/AC-4: the CLI, node scripts/kit/floor-gate.mjs', () => {
  test('floor-gate/AC-4: a pull_request run is strict: an undeclared drop exits 1 with the line', () => {
    const r = cli(repo({ base: BOTH, head: ONE }), { GITHUB_EVENT_NAME: 'pull_request' });
    expect(r.status).toBe(1);
    expect(r.out).toContain(DROP_LINE);
  });

  test('floor-gate/AC-4: a pull_request run reads the body from PR_BODY: a declared drop exits 0', () => {
    const body = 'Title\n\nFloor-drop: authentication db/tests/b.sql -- replaced by a.sql\n';
    const r = cli(repo({ base: BOTH, head: ONE }), { GITHUB_EVENT_NAME: 'pull_request', PR_BODY: body });
    expect(r.status).toBe(0);
    expect(r.out).not.toContain(DROP_LINE);
  });

  test.each([[{}], [{ GITHUB_EVENT_NAME: 'push' }], [{ GITHUB_EVENT_NAME: 'merge_group' }]])(
    'floor-gate/AC-4: %j is not strict: a drop is a notice and exit 0',
    (env) => {
      const r = cli(repo({ base: BOTH, head: ONE }), env);
      expect(r.status).toBe(0);
      expect(r.out).toContain(`check:floor: notice: ${DROP_LINE.replace('check:floor: ', '')}`);
      expect(r.out).toContain('CI on the PR refuses it unless the PR body names it');
    },
  );

  test('floor-gate/AC-4: an equal list exits 0 in both modes', () => {
    const root = repo({ base: BOTH, head: BOTH });
    expect(cli(root, { GITHUB_EVENT_NAME: 'pull_request' }).status).toBe(0);
    expect(cli(root, {}).status).toBe(0);
  });

  test('floor-gate/AC-4: no base (no origin/main) exits 1', () => {
    const root = repo({ base: BOTH, head: BOTH });
    git(root, 'update-ref', '-d', 'refs/remotes/origin/main');
    expect(cli(root, {}).status).toBe(1);
  });

  test('floor-gate/AC-4: a missing .kit/floor.json in the working tree exits 1, also not strict', () => {
    const r = cli(repo({ base: BOTH, head: null }), {});
    expect(r.status).toBe(1);
    expect(r.out).toContain('check:floor: ');
  });

  test('floor-gate/AC-4: an unparseable .kit/floor.json exits 1', () => {
    expect(cli(repo({ base: BOTH, head: '{ not json' }), {}).status).toBe(1);
  });

  test('floor-gate/AC-4: a base list with a shape error exits 1, also not strict', () => {
    const r = cli(repo({ base: '{"outcomes":{"secrets":"nope"}}\n', head: BOTH }), {});
    expect(r.status).toBe(1);
  });

  test('floor-gate/AC-4: a base without .kit/floor.json compares nothing and exits 0', () => {
    const r = cli(repo({ base: null, head: BOTH }), { GITHUB_EVENT_NAME: 'pull_request' });
    expect(r.status).toBe(0);
  });

  test('floor-gate/AC-4: a listed file that is gone exits 1 with the violation line, also not strict', () => {
    const root = repo({ base: BOTH, head: BOTH });
    rmSync(path.join(root, 'db/tests/b.sql'));
    const r = cli(root, {});
    expect(r.status).toBe(1);
    expect(r.out).toContain('check:floor: authentication: db/tests/b.sql: file missing');
  });
});

describe('floor-gate/AC-8: the CLI on an eight-outcome base', () => {
  test('floor-gate/AC-8: a pull_request run against an eight-outcome base exits 1 with both base lines', () => {
    const authentication = FLOOR_FILES.map((file) => ({ file }));
    const base = `${JSON.stringify(listOf(EIGHT, { authentication }), null, 2)}\n`;
    const r = cli(repo({ base, head: BOTH }), { GITHUB_EVENT_NAME: 'pull_request' });
    expect(r.status).toBe(1);
    for (const name of NEW_OUTCOMES) expect(r.out).toContain(`check:floor: base ${missingOutcome(name)}`);
  });
});

describe('floor-gate/AC-5: .kit/floor.json lists the floor tests of the gate', () => {
  const list: unknown = JSON.parse(readFileSync(path.join(ROOT, '.kit/floor.json'), 'utf8'));
  const entries = (outcome: string): unknown[] => {
    const outcomes = typeof list === 'object' && list !== null && 'outcomes' in list ? list.outcomes : null;
    const pairs = typeof outcomes === 'object' && outcomes !== null ? Object.entries(outcomes) : [];
    const found: unknown = pairs.find(([name]) => name === outcome)?.[1];
    return Array.isArray(found) ? found : [];
  };

  test.each(['test/rails/floor-gate.test.ts', 'test/rails/floor-list.test.ts'])(
    'floor-gate/AC-5: required-checks lists %s with at least one title',
    (file) => {
      const entry = entries('required-checks').find(
        (e) => typeof e === 'object' && e !== null && 'file' in e && e.file === file,
      );
      expect(entry, `${file} is not listed under required-checks`).toBeDefined();
      const titles = typeof entry === 'object' && entry !== null && 'titles' in entry ? entry.titles : null;
      expect(Array.isArray(titles) && titles.length > 0).toBe(true);
    },
  );
});

describe('floor-gate/AC-7: the vision page and the two rules', () => {
  const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');
  const rule = (id: string) => {
    const found = read('docs/framework.md')
      .split('\n')
      .find((l) => l.startsWith(`- **${id}**`));
    expect(found, `${id} line in docs/framework.md`).toBeDefined();
    return found ?? '';
  };

  test('floor-gate/AC-7: docs/vision.md exists, stays under 60 lines and names V1 to V14', () => {
    expect(existsSync(path.join(ROOT, 'docs/vision.md')), 'docs/vision.md exists').toBe(true);
    const text = read('docs/vision.md');
    expect(text.split('\n').length).toBeLessThan(60);
    for (let n = 1; n <= 14; n += 1) expect(text, `V${String(n)}`).toMatch(new RegExp(`\\bV${String(n)}\\b`));
  });

  test('floor-gate/AC-7: docs/framework.md links to the vision page', () => {
    expect(read('docs/framework.md')).toMatch(/\]\([^)]*vision\.md[^)]*\)/);
  });

  test('floor-gate/AC-7: R-PRIN-09 is scoped to the floor, hands the rest to V5 and keeps stop and ask', () => {
    const text = rule('R-PRIN-09');
    for (const phrase of ['floor', '`.kit/floor.json`', 'V5', 'stop and ask', '0046']) expect(text).toContain(phrase);
    expect(text).toMatch(/never weaken a floor outcome/i);
  });

  test('floor-gate/AC-7: R-PRIN-10 names floor tests, negative security cases and independent review', () => {
    const text = rule('R-PRIN-10');
    for (const phrase of ['floor tests', 'negative security cases', 'independent review', '0057'])
      expect(text).toContain(phrase);
  });
});
