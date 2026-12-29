import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  entered,
  readRenames,
  readSuppressions,
  suppressionsFromGit,
  suppressionMessages,
  suppressionMessagesFromGit,
  suppressionViolations,
  sumPerRule,
} from '../../scripts/kit/onderdrukkingen.mjs';
import { checks, messages, strict } from '../../scripts/kit/ratchet.mjs';
import { expectNegativeTable } from '../support/negative-table.ts';

// Spec onderdrukkingen-ratchet: no pair (file, lint rule) in eslint-suppressions.json rises against the merge base.

type Stand = Record<string, Record<string, number>>;
const json = (stand: Stand) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(stand).map(([file, lines]) => [
        file,
        Object.fromEntries(Object.entries(lines).map(([line, count]) => [line, { count }])),
      ]),
    ),
  );
const BASE: Stand = { 'a.ts': { complexity: 2, 'rails/x': 1 }, 'b.ts': { complexity: 1 } };
const keys = (
  baseRef: string | null | undefined,
  now: string | null,
  extra: { renamed?: Map<string, string>; config?: { baseRef: string; now: string } } = {},
) => suppressionViolations({ baseRef, now, ...extra }).map(({ key }) => key);

describe('onderdrukkingen-ratchet/AC-1: no pair (file, lint rule) rises', () => {
  test.each<[string, Stand, string[]]>([
    [
      'a new file with a suppression',
      { ...BASE, 'c.ts': { complexity: 1 } },
      ['onderdrukkingen:groei:complexity:c.ts'],
    ],
    ['more in an existing file', { ...BASE, 'b.ts': { complexity: 2 } }, ['onderdrukkingen:groei:complexity:b.ts']],
    [
      'cleaning up in a.ts does not cover a new one in c.ts under the same rule',
      { 'a.ts': { complexity: 1, 'rails/x': 1 }, 'b.ts': { complexity: 1 }, 'c.ts': { complexity: 1 } },
      ['onderdrukkingen:groei:complexity:c.ts'],
    ],
    [
      'a drop of one rule does not cover a rise of the other',
      { 'a.ts': { complexity: 0, 'rails/x': 3 }, 'b.ts': { complexity: 1 } },
      ['onderdrukkingen:groei:rails/x:a.ts'],
    ],
  ])('onderdrukkingen-ratchet/AC-1 %s is red', (_, now, expected) => {
    expect(keys(json(BASE), json(now))).toStrictEqual(expected);
  });

  test.each<[string, Stand]>([
    ['equal', BASE],
    ['smaller', { 'a.ts': { complexity: 1, 'rails/x': 1 } }],
    ['all cleaned up', {}],
  ])('onderdrukkingen-ratchet/AC-1 %s is green', (_, now) => {
    expect(keys(json(BASE), json(now))).toStrictEqual([]);
  });

  test('onderdrukkingen-ratchet/AC-1 the message names file, rule, counts and the spec', () => {
    const [violation] = suppressionViolations({
      baseRef: json(BASE),
      now: json({ ...BASE, 'b.ts': { complexity: 4 } }),
    });
    expect(violation?.message).toContain('b.ts → complexity from 1 to 4');
    expect(violation?.message).toContain('spec onderdrukkingen-ratchet');
  });

  test('onderdrukkingen-ratchet/AC-1 a rename according to git carries the count of the old path along', () => {
    const now = json({ 'a2.ts': { complexity: 2, 'rails/x': 1 }, 'b.ts': { complexity: 1 } });
    expect(keys(json(BASE), now)).toStrictEqual([
      'onderdrukkingen:groei:complexity:a2.ts',
      'onderdrukkingen:groei:rails/x:a2.ts',
    ]);
    expect(keys(json(BASE), now, { renamed: new Map([['a2.ts', 'a.ts']]) })).toStrictEqual([]);
  });

  test('onderdrukkingen-ratchet/AC-1 leesHernoemingen reads renames and skips copies and other lines', () => {
    const out = ['M', 'x.ts', 'R087', 'old.ts', 'new.ts', 'C100', 'source.ts', 'copy.ts', 'A', 'y.ts', ''].join('\0');
    expect(readRenames(out)).toStrictEqual(new Map([['new.ts', 'old.ts']]));
  });

  test('onderdrukkingen-ratchet/AC-1 somPerRegel counts over all files', () => {
    expect(sumPerRule(readSuppressions(json(BASE)).suppressions)).toStrictEqual(
      new Map([
        ['complexity', 3],
        ['rails/x', 1],
      ]),
    );
  });
});

describe('onderdrukkingen-ratchet/AC-2: a lint rule without a suppression on the base', () => {
  const now = json({ ...BASE, 'c.ts': { 'rails/new': 4, '@typescript-eslint/no-explicit-any': 1 } });
  const config = (name: string) => ({
    baseRef: "rules: { 'rails/x': 1 }",
    now: `rules: { 'rails/x': 1 }, restrict('${name}')`,
  });

  test('onderdrukkingen-ratchet/AC-2 is red when this PR does not introduce the rule (--suppress-rule on a preset rule)', () => {
    expect(keys(json(BASE), now)).toStrictEqual([
      'onderdrukkingen:groei:rails/new:c.ts',
      'onderdrukkingen:groei:@typescript-eslint/no-explicit-any:c.ts',
    ]);
  });

  test('onderdrukkingen-ratchet/AC-2 is red after a prune to zero and suppressing again', () => {
    const baseRef = json({ 'a.ts': { 'rails/x': 1 } });
    const empty = json({});
    expect(keys(empty, baseRef, { config: { baseRef: "restrict('x')", now: "restrict('x')" } })).toStrictEqual([
      'onderdrukkingen:groei:rails/x:a.ts',
    ]);
  });

  test('onderdrukkingen-ratchet/AC-2 is a notice when the name is new in eslint.config.js', () => {
    expect(keys(json(BASE), now, { config: config('new') })).toStrictEqual([
      'onderdrukkingen:groei:@typescript-eslint/no-explicit-any:c.ts',
    ]);
    const messages = suppressionMessages({ baseRef: json(BASE), now, changed: [], config: config('new') });
    expect(messages.filter((m) => m.includes('introduces lint rule rails/new with 4'))).toHaveLength(1);
  });

  test.each([
    ['rails/x', "restrict('x')"],
    ['rails/x', 'restrict("x")'],
    ['@typescript-eslint/no-explicit-any', "'@typescript-eslint/no-explicit-any': 'error'"],
  ])('onderdrukkingen-ratchet/AC-2 ingevoerd(%s) with config %s', (line, currentConfig) => {
    expect(entered(line, { baseRef: '', now: currentConfig })).toBe(true);
  });

  test('onderdrukkingen-ratchet/AC-2 not introduced: each row makes one condition false', () => {
    expectNegativeTable({
      base: { line: 'rails/x', baseRef: '', now: "restrict('x')" },
      check: ({ line, baseRef, now }) => entered(line, { baseRef, now }),
      cases: [
        { name: 'the name was already in the config on the base', change: (b) => ({ ...b, baseRef: b.now }) },
        { name: 'the name is in the config without quotes', change: (b) => ({ ...b, now: 'restrict(x)' }) },
        { name: 'another name', change: (b) => ({ ...b, now: "restrict('xx')" }) },
        {
          name: 'a key without quotes',
          change: (b) => ({ ...b, line: 'complexity', now: "complexity: ['error', 15]" }),
        },
      ],
    });
  });

  test('onderdrukkingen-ratchet/AC-2 if the file is missing on the base, the same holds', () => {
    expect(keys(null, json({ 'a.ts': { complexity: 1 } }))).toStrictEqual(['onderdrukkingen:groei:complexity:a.ts']);
  });
});

describe('onderdrukkingen-ratchet/AC-3: invalid file and missing base', () => {
  test.each([
    ['broken JSON', '{', 'onderdrukkingen:vorm:no valid JSON'],
    ['a list', '[]', 'onderdrukkingen:vorm:no object'],
    [
      'count 1.5',
      '{"a.ts":{"complexity":{"count":1.5}}}',
      'onderdrukkingen:vorm:a.ts → complexity: count is no whole number ≥ 0',
    ],
    [
      'count -1',
      '{"a.ts":{"complexity":{"count":-1}}}',
      'onderdrukkingen:vorm:a.ts → complexity: count is no whole number ≥ 0',
    ],
    [
      'count as text',
      '{"a.ts":{"complexity":{"count":"2"}}}',
      'onderdrukkingen:vorm:a.ts → complexity: count is no whole number ≥ 0',
    ],
    ['file without an object', '{"a.ts":3}', 'onderdrukkingen:vorm:a.ts: no object'],
  ])('onderdrukkingen-ratchet/AC-3 %s in the worktree is red, also without a base', (_, now, key) => {
    expect(keys(json(BASE), now)).toStrictEqual([key]);
    expect(keys(undefined, now)).toStrictEqual([key]);
  });

  test('onderdrukkingen-ratchet/AC-3 a missing file in the worktree counts as 0', () => {
    expect(keys(json(BASE), null)).toStrictEqual([]);
  });

  test('onderdrukkingen-ratchet/AC-3 with an invalid base it does not compare', () => {
    expect(keys('{', json({ 'a.ts': { complexity: 99 } }))).toStrictEqual([]);
  });

  test('onderdrukkingen-ratchet/AC-3 without a base it does not compare', () => {
    expect(keys(undefined, json({ 'a.ts': { complexity: 99 } }))).toStrictEqual([]);
  });
});

describe('onderdrukkingen-ratchet/AC-4: state and suppressions to clean up', () => {
  test('onderdrukkingen-ratchet/AC-4 the state per lint rule now and on the base', () => {
    const messages = suppressionMessages({
      baseRef: json(BASE),
      now: json({ 'a.ts': { complexity: 1, 'rails/x': 1 } }),
      changed: [],
    });
    // CHANGED (roadmap-removed, ADR 0134): the target per lint rule is named by its rule; was "in docs/roadmap.md".
    expect(messages).toStrictEqual([
      'eslint-suppressions.json: complexity 1 (base 3), rails/x 1 (base 1); target per lint rule: R-CI-02',
    ]);
    expect(suppressionMessages({ baseRef: json(BASE), now: json({}), changed: [] })).toStrictEqual([
      'eslint-suppressions.json: complexity 0 (base 3), rails/x 0 (base 1); target per lint rule: R-CI-02',
    ]);
  });

  test('onderdrukkingen-ratchet/AC-4 a changed file with suppressions is named, another is not', () => {
    const messages = suppressionMessages({ baseRef: json(BASE), now: json(BASE), changed: ['a.ts', 'z.ts'] });
    const cleanUp = messages.filter((m) => m.includes('clean them up'));
    expect(cleanUp).toHaveLength(1);
    expect(cleanUp[0]).toContain('a.ts: 2× complexity; a.ts: 1× rails/x');
    expect(cleanUp[0]).not.toContain('b.ts');
    expect(cleanUp[0]).not.toContain('z.ts');
  });
});

describe('onderdrukkingen-ratchet: integration with git', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const map of dirs.splice(0)) rmSync(map, { recursive: true, force: true });
  });

  function run(cwd: string, ...args: string[]) {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  }

  function repo(baseRef: Stand | null) {
    const root = mkdtempSync(path.join(tmpdir(), 'onderdrukkingen-'));
    dirs.push(root);
    run(root, 'init', '-q', '-b', 'main');
    run(root, 'config', 'user.email', 't@example.invalid');
    run(root, 'config', 'user.name', 'Test');
    writeFileSync(path.join(root, 'a.ts'), 'x\n');
    if (baseRef !== null) writeFileSync(path.join(root, 'eslint-suppressions.json'), json(baseRef));
    run(root, 'add', '-A');
    run(root, 'commit', '-q', '-m', 'base');
    run(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    return root;
  }

  test('onderdrukkingen-ratchet/AC-1 a rise in the worktree against origin/main is red', () => {
    const root = repo(BASE);
    writeFileSync(path.join(root, 'eslint-suppressions.json'), json({ ...BASE, 'c.ts': { complexity: 1 } }));
    expect(suppressionsFromGit(root, false).map(({ key }) => key)).toStrictEqual([
      'onderdrukkingen:groei:complexity:c.ts',
    ]);
    expect(suppressionsFromGit(repo(BASE), false)).toStrictEqual([]);
  });

  test('onderdrukkingen-ratchet/AC-1 a git mv carries the suppressions along', () => {
    const root = repo({ 'a.ts': { complexity: 1 } });
    run(root, 'mv', 'a.ts', 'a2.ts');
    writeFileSync(path.join(root, 'eslint-suppressions.json'), json({ 'a2.ts': { complexity: 1 } }));
    expect(suppressionsFromGit(root, false)).toStrictEqual([]);
  });

  test('onderdrukkingen-ratchet/AC-3 an invalid base is red in CI', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'onderdrukkingen-'));
    dirs.push(root);
    run(root, 'init', '-q', '-b', 'main');
    run(root, 'config', 'user.email', 't@example.invalid');
    run(root, 'config', 'user.name', 'Test');
    writeFileSync(path.join(root, 'eslint-suppressions.json'), '{');
    run(root, 'add', '-A');
    run(root, 'commit', '-q', '-m', 'base');
    run(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(path.join(root, 'eslint-suppressions.json'), json({}));
    expect(suppressionsFromGit(root, true).map(({ key }) => key)).toStrictEqual(['onderdrukkingen:ongeldige-basis']);
    expect(suppressionMessagesFromGit(root)[0]).toContain('on the merge-base is invalid');
  });

  test('onderdrukkingen-ratchet/AC-4 a changed file comes from git diff against the base', () => {
    const root = repo(BASE);
    writeFileSync(path.join(root, 'a.ts'), 'y\n');
    expect(suppressionMessagesFromGit(root).some((m) => m.includes('a.ts: 2× complexity'))).toBe(true);
  });

  // CHANGED (gate-basis/AC-5): without origin/main the result is now red locally and in CI (`<wat>: no base: …`; AC text holds);
  // `inCi` stays only for an invalid eslint-suppressions.json on the base, and there is no "let op" notice any more.
  test('onderdrukkingen-ratchet/AC-3 without origin/main: red locally and in CI, no heads-up notice', () => {
    const root = repo(BASE);
    run(root, 'update-ref', '-d', 'refs/remotes/origin/main');
    for (const inCi of [true, false]) {
      const violations = suppressionsFromGit(root, inCi);
      expect(violations.map(({ key }) => key)).toStrictEqual(['onderdrukkingen:geen-basis']);
      expect(violations[0]?.message.startsWith('the ratchet on eslint-suppressions.json: no base: ')).toBe(true);
      expect(violations[0]?.message).toContain('git fetch origin main');
    }
    expect(suppressionMessagesFromGit(root)).toStrictEqual([]);
  });
});

describe('onderdrukkingen-ratchet/AC-1: strict channel, never in the baseline', () => {
  test('onderdrukkingen-ratchet/AC-1 the check is in strikt and meldingen of pnpm ratchet, not in the baseline checks', () => {
    expect(Object.keys(strict)).toContain('eslint-onderdrukkingen');
    expect(Object.keys(messages)).toContain('eslint-onderdrukkingen');
    expect(Object.keys(checks)).toStrictEqual(['dependency-cruiser', 'check-docs']);
  });
});
