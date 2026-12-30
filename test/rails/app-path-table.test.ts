import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { derived, pathLevel, rowErrors, FLOOR } from '../../rails/hooks/lib/path-table.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { codeownersText, firstApprover, ownerOf } from '../../scripts/kit/codeowners.mjs';
import { APP_PAYMENTS, loadAppGlobs, loadLoadConfig, loadCombined, pathsOf } from './app-path-table-kit.ts';
import { OLD, REPO, fresh, newPaths, object } from './path-table-kit.ts';

// Spec app-padtabel (docs/template/specs/app-padtabel.md): `.claude/gates.app.json` extends the path table of the
// template, only adding or tightening. These tests cover the pure merge (rails/hooks/lib/path-table.mjs), `loadConfig`
// and the role gate on the merged object (AC-1 to AC-3, AC-5, AC-6, AC-9) and the CODEOWNERS text (AC-11).
const RAW = fresh();
const real = (): Record<string, unknown> =>
  object(JSON.parse(readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8')));

/** A complete row in the result of `combined`. */
const row = (together: Record<string, unknown>, glob: string): unknown => pathsOf(together)[glob];

describe('app-padtabel/AC-1 merging without and with an app row', () => {
  test('app-padtabel/AC-1: samengevoegd(ruw, null) returns ruw unchanged (deeply equal)', async () => {
    const together = await loadCombined();

    expect(together(RAW, null)).toEqual(RAW);
    expect(together(real(), null)).toEqual(real());
  });

  test('app-padtabel/AC-1: the old shape without an app file stays unchanged (no throw)', async () => {
    const together = await loadCombined();

    expect(together(OLD.raw, null)).toEqual(OLD.raw);
  });

  test('app-padtabel/AC-1: pathLevel gives beforeReview and decision-pr on payments/x.ts, with payments/** as the source', async () => {
    const together = (await loadCombined())(RAW, APP_PAYMENTS);

    expect(pathLevel('payments/x.ts', together)).toEqual({
      write: 'beforeReview',
      decision: 'decision-pr',
      sources: { write: ['payments/**'], decision: ['payments/**'] },
    });
    expect(pathLevel('payments/x.ts', RAW).write).toBe('free');
  });

  test('app-padtabel/AC-1: afgeleid has payments/** in gates, beforeReview and critical, not in alwaysAsk', async () => {
    const together = (await loadCombined())(RAW, APP_PAYMENTS);
    const lists = derived(together);

    expect(lists.gates).toContain('payments/**');
    expect(lists.beforeReview).toContain('payments/**');
    expect(lists.critical).toContain('payments/**');
    expect(lists.alwaysAsk).not.toContain('payments/**');
    // The rest of the derivation does not change.
    const without = derived(RAW);
    expect(lists.alwaysAsk).toEqual(without.alwaysAsk);
    expect(lists.gates).toEqual([...without.gates, 'payments/**']);
  });

  test('app-padtabel/AC-1: the template rows stay in order, then the app globs; ruw and app stay untouched', async () => {
    const rawFor = structuredClone(RAW);
    const appFor = structuredClone(APP_PAYMENTS);
    const together = (await loadCombined())(RAW, APP_PAYMENTS);

    expect(Object.keys(pathsOf(together))).toEqual([...Object.keys(pathsOf(RAW)), 'payments/**']);
    expect({ ...together, paths: null }).toEqual({ ...RAW, paths: null });
    expect(RAW).toEqual(rawFor);
    expect(APP_PAYMENTS).toEqual(appFor);
  });

  test('app-padtabel/AC-1: a $comment in the app file is allowed and changes nothing', async () => {
    const together = await loadCombined();

    expect(together(RAW, { $comment: 'explanation', ...APP_PAYMENTS })).toEqual(together(RAW, APP_PAYMENTS));
  });

  test('app-padtabel/AC-1: other keys in the app file are not read and overwrite nothing', async () => {
    const together = await loadCombined();
    const out = together(RAW, {
      paths: {},
      merge: 'owner',
      autoRunner: false,
      writeAccess: { developer: [] },
      maintenance: { repository: 'x/y' },
      approvers: ['someone'],
      template: 'x',
    });

    expect(out).toEqual(RAW);
  });
});

describe('app-padtabel/AC-2 the same glob in template and app: per column the strictest', () => {
  test('app-padtabel/AC-2: template src/core/** gate + app src/core/** decision-pr gives gate and decision-pr', async () => {
    const together = (await loadCombined())(RAW, { paths: { 'src/core/**': { decision: 'decision-pr' } } });

    expect(row(together, 'src/core/**')).toEqual({ write: 'gate', decision: 'decision-pr' });
    expect(pathLevel('src/core/x.ts', together)).toMatchObject({ write: 'gate', decision: 'decision-pr' });
    expect(derived(together).critical).toContain('src/core/**');
    expect(Object.keys(pathsOf(together)).filter((glob) => glob === 'src/core/**')).toHaveLength(1);
  });

  test('app-padtabel/AC-2: app .claude/** {} leaves .claude/** beforeReview', async () => {
    const together = (await loadCombined())(RAW, { paths: { '.claude/**': {} } });

    expect(pathLevel('.claude/x.json', together)).toMatchObject({ write: 'beforeReview', decision: 'owner' });
    expect(derived(together).beforeReview).toContain('.claude/**');
  });

  test.each([
    {
      name: 'tightening write',
      app: { write: 'beforeReview' },
      expected: { write: 'beforeReview', decision: 'decision-pr' },
    },
    {
      name: 'weakening write does not count',
      app: { write: 'gate' },
      expected: { write: 'gate', decision: 'decision-pr' },
    },
    {
      name: 'weakening decision does not count',
      app: { decision: 'owner' },
      expected: { write: 'gate', decision: 'decision-pr' },
    },
  ])('app-padtabel/AC-2: docs/adr/** (gate, decision-pr) with app $name', async ({ app, expected }) => {
    const together = (await loadCombined())(RAW, { paths: { 'docs/adr/**': app } });

    expect(row(together, 'docs/adr/**')).toEqual(expected);
    expect(pathLevel('docs/adr/0001-x.md', together)).toMatchObject(expected);
  });

  test('app-padtabel/AC-2: an app row may never loosen a template row (src/core/** stays at least gate)', async () => {
    const together = (await loadCombined())(RAW, { paths: { 'src/core/**': { decision: 'agent' } } });

    expect(pathLevel('src/core/x.ts', together).write).toBe('gate');
    expect(pathLevel('src/core/x.ts', together).decision).not.toBe('agent');
  });

  test('app-padtabel/AC-2: an unreadable template row plus a valid app row on the same glob gives alwaysAsk and decision-pr', async () => {
    const broken = fresh({ ...newPaths(), 'extra/**': { write: 'bestaat-niet' } });
    const together = (await loadCombined())(broken, { paths: { 'extra/**': { write: 'gate' } } });

    expect(pathLevel('extra/x.ts', together)).toMatchObject({ write: 'alwaysAsk', decision: 'decision-pr' });
    expect(row(together, 'extra/**')).toEqual({ write: 'alwaysAsk', decision: 'decision-pr' });
  });

  test('app-padtabel/AC-2: a readable row stays readable, also when the merged write is free', async () => {
    const paths = { ...newPaths(), 'src/api/app.ts': { decision: 'owner' } };
    const together = (await loadCombined())(fresh(paths), { paths: { 'src/api/app.ts': { decision: 'decision-pr' } } });

    expect(rowErrors(row(together, 'src/api/app.ts')).filter((error) => error !== 'row without a column')).toEqual([]);
    expect(pathLevel('src/api/app.ts', together)).toMatchObject({ write: 'free', decision: 'decision-pr' });
    expect(derived(together).critical).toContain('src/api/app.ts');
    expect(derived(together).gates).not.toContain('src/api/app.ts');
  });

  test.each([
    { name: 'a list', app: [] },
    { name: 'a string', app: 'x' },
    { name: 'a number', app: 42 },
    { name: 'without paths', app: {} },
    { name: 'with paths as a list', app: { paths: [] } },
    { name: 'with paths as a string', app: { paths: 'x' } },
    { name: 'with paths null', app: { paths: null } },
  ])('app-padtabel/AC-2: samengevoegd throws when the app file is $name', async ({ app }) => {
    const together = await loadCombined();

    expect(() => together(RAW, app)).toThrow();
  });

  test('app-padtabel/AC-2: samengevoegd throws for gates.json in the old shape with an app file', async () => {
    const together = await loadCombined();

    expect(() => together(OLD.raw, APP_PAYMENTS)).toThrow();
  });
});

describe('app-padtabel/AC-3 an app row never loosens anything when read', () => {
  test('app-padtabel/AC-3: decision agent on a path without a template row gives decision owner', async () => {
    const together = (await loadCombined())(RAW, { paths: { 'payments/**': { decision: 'agent' } } });

    expect(pathLevel('payments/x.ts', together)).toMatchObject({ write: 'free', decision: 'owner' });
  });

  test('app-padtabel/AC-3: CODEOWNERS keeps the owner on a path with an app row with decision agent', async () => {
    const together = (await loadCombined())(RAW, { paths: { 'payments/**': { decision: 'agent' } } });

    expect(ownerOf(codeownersText(together, 'bram'), 'payments/x.ts')).toBe('@bram');
  });

  test('app-padtabel/AC-3: an app row with decision-pr or owner on a src/** path gives the owner back in CODEOWNERS', async () => {
    const together = (await loadCombined())(RAW, {
      paths: { 'src/payments/**': { decision: 'decision-pr' }, 'src/billing/**': { decision: 'owner' } },
    });
    const text = codeownersText(together, 'bram');

    expect(ownerOf(text, 'src/payments/x.ts')).toBe('@bram');
    expect(ownerOf(text, 'src/billing/x.ts')).toBe('@bram');
    expect(ownerOf(text, 'src/web/x.ts')).toBeNull();
  });

  test.each([
    { name: 'an unknown value', row: { write: 'bestaat-niet' } },
    { name: 'an unknown column', row: { unknown: 'gate' } },
    { name: 'a row that is no object', row: 'x' },
    { name: 'a row that is a list', row: ['gate'] },
  ])(
    'app-padtabel/AC-3: an unreadable app row ($name) gives alwaysAsk and decision-pr',
    async ({ row: unreadable }) => {
      const together = (await loadCombined())(RAW, { paths: { 'payments/**': unreadable } });

      expect(pathLevel('payments/x.ts', together)).toMatchObject({ write: 'alwaysAsk', decision: 'decision-pr' });
      expect(derived(together).alwaysAsk).toContain('payments/**');
    },
  );

  test('app-padtabel/AC-3: a forbidden alwaysAsk in an app row stays alwaysAsk (stricter is always possible)', async () => {
    const together = (await loadCombined())(RAW, {
      paths: { 'payments/**': { write: 'alwaysAsk', decision: 'decision-pr' } },
    });

    expect(pathLevel('payments/x.ts', together)).toMatchObject({ write: 'alwaysAsk', decision: 'decision-pr' });
  });
});

describe('app-padtabel/AC-5 without an app file nothing changes', () => {
  test('app-padtabel/AC-5: pathLevel per path from git ls-files is equal with and without samengevoegd(ruw, null)', async () => {
    const together = (await loadCombined())(real(), null);
    const files = execFileSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8' }).split('\n').filter(Boolean);

    expect(files.length).toBeGreaterThan(100);
    expect(
      files.filter((path) => JSON.stringify(pathLevel(path, together)) !== JSON.stringify(pathLevel(path, real()))),
    ).toEqual([]);
  });

  test('app-padtabel/AC-5: afgeleid and codeownersText are equal with and without samengevoegd(ruw, null)', async () => {
    const together = (await loadCombined())(real(), null);
    const owner = firstApprover(real()) ?? '';

    expect(owner).not.toBe('');
    expect(derived(together)).toEqual(derived(real()));
    expect(codeownersText(together, owner)).toBe(codeownersText(real(), owner));
  });

  test('app-padtabel/AC-5: loadConfig with one argument and with null equals the current behavior', async () => {
    const load = await loadLoadConfig();
    const text = readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8');

    expect(load(text)).toEqual(loadConfig(text));
    expect(load(text, null)).toEqual(loadConfig(text));
  });
});

describe('app-padtabel/AC-6 the floor counts eight paths, with .claude/gates.app.json', () => {
  test('app-padtabel/AC-6: VLOER holds .claude/gates.app.json and counts eight paths', () => {
    expect(FLOOR).toContain('.claude/gates.app.json');
    expect(FLOOR).toHaveLength(8);
  });

  test('app-padtabel/AC-6: the real .claude/gates.json has its own row alwaysAsk and decision-pr for every floor path', () => {
    const paths = object(real()['paths']);

    for (const glob of [...FLOOR, '.claude/gates.app.json'])
      expect([glob, paths[glob]]).toEqual([glob, { write: 'alwaysAsk', decision: 'decision-pr' }]);
  });
});

/** The role gate with a configuration; `.claude/gates.app.json` and `payments/x.ts` do not exist on disk. */
function verdictOf(config: ReturnType<typeof loadConfig>, file: string, agent?: string) {
  const payload = {
    tool_name: 'Write',
    tool_input: { file_path: `/repo/${file}`, content: 'x\n' },
    ...(agent === undefined ? {} : { agent_type: agent }),
  };
  const decision = decide(payload, {
    root: '/repo',
    cwd: '/repo',
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
  });
  if (decision.deny.length > 0) return 'deny';
  return decision.ask.length > 0 ? 'ask' : 'allow';
}

describe('app-padtabel/AC-6 role gate on .claude/gates.app.json', () => {
  test.each([
    { name: 'the fixture with the floor row', text: JSON.stringify(RAW) },
    { name: 'the real .claude/gates.json', text: readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8') },
  ])('app-padtabel/AC-6: $name: the developer is refused and the main session asks', ({ text }) => {
    const config = loadConfig(text);

    expect(config.alwaysAsk).toContain('.claude/gates.app.json');
    expect(verdictOf(config, '.claude/gates.app.json', 'developer')).toBe('deny');
    expect(verdictOf(config, '.claude/gates.app.json')).toBe('ask');
  });

  test.each(['architect', 'tester', 'reviewer'])(
    'app-padtabel/AC-6: %s may not write .claude/gates.app.json',
    (role) => {
      expect(verdictOf(loadConfig(JSON.stringify(RAW)), '.claude/gates.app.json', role)).toBe('deny');
    },
  );
});

describe('app-padtabel/AC-9 loadConfig(text, appText)', () => {
  const GATES = JSON.stringify(RAW);
  const APP = JSON.stringify(APP_PAYMENTS);

  test('app-padtabel/AC-9: loadConfig(text) with one argument works as now', async () => {
    const load = await loadLoadConfig();
    const config = load(GATES);

    expect(config).toEqual(loadConfig(GATES));
    expect(config.beforeReview).not.toContain('payments/**');
  });

  test('app-padtabel/AC-9: loadConfig(text, appText) merges the app rows into gates, beforeReview and critical, not into alwaysAsk', async () => {
    const load = await loadLoadConfig();
    const config = load(GATES, APP);
    const without = load(GATES);

    expect(config.gates).toContain('payments/**');
    expect(config.beforeReview).toContain('payments/**');
    expect(config.critical).toContain('payments/**');
    expect(config.alwaysAsk).not.toContain('payments/**');
    expect({ ...config, gates: [], beforeReview: [], critical: [] }).toEqual({
      ...without,
      gates: [],
      beforeReview: [],
      critical: [],
    });
  });

  test('app-padtabel/AC-9: invalid JSON in appText throws', async () => {
    const load = await loadLoadConfig();

    expect(() => load(GATES, '{broken')).toThrow();
    expect(() => load(GATES, '')).toThrow();
  });

  test('app-padtabel/AC-9: an appText without paths throws (the role gate fails closed)', async () => {
    const load = await loadLoadConfig();

    expect(() => load(GATES, '{}')).toThrow();
    expect(() => load(GATES, '[]')).toThrow();
  });

  test('app-padtabel/AC-9: the role gate refuses the developer on an app path with beforeReview and asks the main session', async () => {
    const load = await loadLoadConfig();
    const withIt = load(GATES, APP);
    const without = load(GATES);

    expect([verdictOf(withIt, 'payments/x.ts', 'developer'), verdictOf(withIt, 'payments/x.ts')]).toEqual([
      'deny',
      'ask',
    ]);
    expect([verdictOf(without, 'payments/x.ts', 'developer'), verdictOf(without, 'payments/x.ts')]).toEqual([
      'allow',
      'allow',
    ]);
  });

  test('app-padtabel/AC-9: an app row cannot loosen: an app row with agent on src/core/** leaves that gate in place', async () => {
    const load = await loadLoadConfig();
    const config = load(GATES, JSON.stringify({ paths: { 'src/core/**': { decision: 'agent' } } }));

    expect(verdictOf(config, 'src/core/x.ts', 'developer')).toBe(verdictOf(load(GATES), 'src/core/x.ts', 'developer'));
  });
});

describe('app-padtabel/AC-11 CODEOWNERS from the merged object', () => {
  test('app-padtabel/AC-11: codeownersText on the merged object holds the app row with the owner', async () => {
    const together = (await loadCombined())(RAW, APP_PAYMENTS);
    const lines = codeownersText(together, 'bram').split('\n');

    expect(lines.some((line) => /^\/payments\/\s+@bram$/.test(line))).toBe(true);
    expect(
      codeownersText(RAW, 'bram')
        .split('\n')
        .some((line) => line.startsWith('/payments/')),
    ).toBe(false);
    expect(ownerOf(codeownersText(together, 'bram'), 'payments/x.ts')).toBe('@bram');
  });

  test('app-padtabel/AC-11: the header of the generated CODEOWNERS also names .claude/gates.app.json', () => {
    const heading = codeownersText(RAW, 'bram')
      .split('\n')
      .filter((line) => line.startsWith('#'))
      .join('\n');

    expect(heading).toContain('.claude/gates.app.json');
    expect(heading).toContain('.claude/gates.json');
  });
});

describe('app-padtabel appGlobs (origin in facts.mjs path)', () => {
  // `appGlobs(app)` gets only the app file; in a green repo it does not overlap the template (check-docs), so they are
  // exactly the keys of `paths`.
  test('app-padtabel/AC-10: appGlobs gives the globs from the app file', async () => {
    const globs = await loadAppGlobs();

    expect(globs(APP_PAYMENTS)).toEqual(['payments/**']);
    expect(
      globs({ paths: { 'payments/**': { decision: 'owner' }, 'billing/**': { decision: 'decision-pr' } } }),
    ).toEqual(['payments/**', 'billing/**']);
    expect(globs({ paths: {} })).toEqual([]);
  });
});
