import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { comparisonBase, type ComparisonBase } from '../../scripts/kit/base.mjs';
import {
  baseFile,
  gitIn,
  literalRows,
  loadCorpora,
  newApprovals,
  vanishedLine,
  vanishedRows,
  type Corpora,
  type Git,
  type NewApproval,
} from './dropped-rows.ts';

// Spec rolhek-leerpunten/AC-13, AC-14, AC-16 and AC-17 (#1347), synthetic cases only: the comparers and the base read
// of `dropped-rows.ts`. The assertions on the real repo are in `shell-reader-differential.test.ts`. The rows are data;
// nothing here runs them.

const HINT_TEXT =
  'one line per dropped row in test/hooks/dropped-rows.json, landed by the owner (spec rolhek-leerpunten/AC-13)';

const RENAMES = z
  .object({ entries: z.array(z.object({ old: z.string().optional(), new: z.string().optional() })) })
  .parse(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.kit/rename-map.json'), 'utf8')));

/** The old name of a renamed file or pnpm script, from the rename map. */
function oldName(now: string): string {
  const old = RENAMES.entries.find((one) => one.new === now)?.old;
  if (old === undefined) throw new Error(`${now} has no old name in .kit/rename-map.json`);
  return old;
}

// ---------- AC-13 ----------

const entry = (row: string, corpus = 'PATH_CORPUS', reason = 'synthetic reason') => ({ corpus, row, reason });
const list = (...entries: unknown[]): string => JSON.stringify(entries);

describe('rolhek-leerpunten/AC-13 the approval of a dropped row', () => {
  test('rolhek-leerpunten/AC-13: a new entry counts 1', () => {
    expect(newApprovals(list(), list(entry('rm a')))).toStrictEqual({
      approvals: [{ corpus: 'PATH_CORPUS', row: 'rm a', approved: 1 }],
      errors: [],
    });
  });

  test('rolhek-leerpunten/AC-13: a second equal entry counts 1 more', () => {
    expect(newApprovals(list(entry('rm a')), list(entry('rm a'), entry('rm a'))).approvals).toStrictEqual([
      { corpus: 'PATH_CORPUS', row: 'rm a', approved: 1 },
    ]);
    expect(newApprovals(list(), list(entry('rm a'), entry('rm a'))).approvals).toStrictEqual([
      { corpus: 'PATH_CORPUS', row: 'rm a', approved: 2 },
    ]);
  });

  test('rolhek-leerpunten/AC-13: a base without the file is an empty list', () => {
    expect(newApprovals(null, list(entry('rm a'))).approvals).toStrictEqual([
      { corpus: 'PATH_CORPUS', row: 'rm a', approved: 1 },
    ]);
  });

  test.each(['BASES', 'PERMITTED', 'COMMENT_ROWS', 'PATH_CORPUS', 'guard.test.ts:no', 'guard.test.ts:(unnamed)'])(
    'rolhek-leerpunten/AC-13: the corpus %s is known',
    (corpus) => {
      expect(newApprovals(list(), list(entry('rm a', corpus)))).toStrictEqual({
        approvals: [{ corpus, row: 'rm a', approved: 1 }],
        errors: [],
      });
    },
  );

  test.each([
    { name: 'on both sides', base: list(entry('rm a')), now: list(entry('rm a')) },
    {
      name: 'on both sides, another reason',
      base: list(entry('rm a')),
      now: list(entry('rm a', 'PATH_CORPUS', 'new')),
    },
    { name: 'removed now', base: list(entry('rm a'), entry('rm a')), now: list(entry('rm a')) },
  ])('rolhek-leerpunten/AC-13: an entry $name approves nothing', ({ base, now }) => {
    expect(newApprovals(base, now)).toStrictEqual({ approvals: [], errors: [] });
  });

  test.each([
    { name: 'an unknown corpus', now: list(entry('rm a', 'FORMS')) },
    { name: 'guard.test.ts without a name', now: list(entry('rm a', 'guard.test.ts:')) },
    { name: 'an empty reason', now: list(entry('rm a', 'PATH_CORPUS', '')) },
    { name: 'no reason', now: list({ corpus: 'PATH_CORPUS', row: 'rm a' }) },
    { name: 'no row', now: list({ corpus: 'PATH_CORPUS', reason: 'r' }) },
    { name: 'no corpus', now: list({ row: 'rm a', reason: 'r' }) },
    { name: 'a row that is no string', now: list({ corpus: 'PATH_CORPUS', row: 1, reason: 'r' }) },
    { name: 'another field', now: list({ ...entry('rm a'), count: 2 }) },
    { name: 'an entry that is a string', now: list('rm a') },
    { name: 'an entry that is null', now: list(null) },
    { name: 'no list', now: JSON.stringify(entry('rm a')) },
    { name: 'no JSON', now: '[' },
    { name: 'a missing file', now: null },
  ])('rolhek-leerpunten/AC-13: $name is an error', ({ now }) => {
    expect(newApprovals(list(), now).errors).not.toStrictEqual([]);
  });
});

// ---------- AC-14 ----------

const push = {
  line: 'git-verbod',
  command: 'git push --force',
  roles: [{ role: '', outcome: 'deny' }],
  source: 'a.test.ts',
};
const tee = {
  command: 'tee x',
  ctx: { onderhoud: false, files: { x: '1', y: '2' } },
  committed: ['x'],
};
const BASE: Corpora = {
  BASES: [push, tee],
  PERMITTED: [{ command: 'git log -1', roles: ['reviewer'] }],
  COMMENT_ROWS: [{ name: 'a', text: 'cat;#x' }],
};
const withBases = (...rows: unknown[]): Corpora => ({ ...BASE, BASES: rows });
const gone = (row: string, corpus = 'BASES', dropped = 1) => ({ corpus, row, dropped, approved: 0 });
const approval = (row: string, corpus = 'BASES', approved = 1): NewApproval => ({ corpus, row, approved });

describe('rolhek-leerpunten/AC-14 no row vanishes from a corpus', () => {
  test('rolhek-leerpunten/AC-14: git push --force gone from BASES is a finding', () => {
    expect(vanishedRows(BASE, withBases(tee), [])).toStrictEqual([gone('git push --force')]);
  });

  test('rolhek-leerpunten/AC-14: a whole corpus gone is a finding per row, also from COMMENT_ROWS with its text', () => {
    const now: Corpora = { BASES: [push, tee], PERMITTED: BASE['PERMITTED'] ?? [] };
    expect(vanishedRows(BASE, now, [])).toStrictEqual([gone('cat;#x', 'COMMENT_ROWS')]);
  });

  test('rolhek-leerpunten/AC-14: one of two equal rows gone is a finding', () => {
    expect(vanishedRows(withBases(tee, tee), withBases(tee), [])).toStrictEqual([gone('tee x')]);
  });

  test.each([
    {
      name: 'other bestanden',
      row: { ...tee, ctx: { onderhoud: false, files: { x: '1', y: '3' } } },
    },
    { name: 'without gecommit', row: { command: tee.command, ctx: tee.ctx } },
    { name: 'a field that is added', row: { ...tee, nieuwVeld: true } },
  ])('rolhek-leerpunten/AC-14: the same text with $name is a finding', ({ row }) => {
    expect(vanishedRows(withBases(tee), withBases(row), [])).toStrictEqual([gone('tee x')]);
  });

  test('rolhek-leerpunten/AC-14: a row moved from BASES to PERMITTED is a finding', () => {
    const now: Corpora = { ...BASE, BASES: [tee], PERMITTED: [...(BASE['PERMITTED'] ?? []), push] };
    expect(vanishedRows(BASE, now, [])).toStrictEqual([gone('git push --force')]);
  });

  test('rolhek-leerpunten/AC-14: two variants of one text add up per text', () => {
    const other = { ...tee, committed: [] };
    expect(vanishedRows(withBases(tee, other), withBases(), [])).toStrictEqual([gone('tee x', 'BASES', 2)]);
  });

  test('rolhek-leerpunten/AC-14: two copies gone with one approval is a finding', () => {
    expect(vanishedRows(withBases(tee, tee), withBases(), [approval('tee x')])).toStrictEqual([
      { corpus: 'BASES', row: 'tee x', dropped: 2, approved: 1 },
    ]);
  });

  test.each([
    { name: 'another corpus', given: approval('git push --force', 'PATH_CORPUS') },
    { name: 'another text', given: approval('git push -f') },
  ])('rolhek-leerpunten/AC-14: an approval for $name covers nothing', ({ given }) => {
    expect(vanishedRows(BASE, withBases(tee), [given])).toStrictEqual([gone('git push --force')]);
  });

  test.each([
    'source',
    'line',
    'name',
    'reason',
    'role',
    'roles',
    'outcome',
    'after',
    'tmp',
    'afterwards',
    'asChanged',
  ])('rolhek-leerpunten/AC-14: another %s is no finding', (field) => {
    expect(vanishedRows(withBases(tee), withBases({ ...tee, [field]: 'other' }), [])).toStrictEqual([]);
  });

  test.each([
    { name: 'a new row', now: withBases(push, tee, { command: 'rm y' }) },
    { name: 'another order', now: withBases(tee, push) },
    {
      name: 'another key order',
      now: withBases(push, {
        committed: ['x'],
        ctx: { files: { y: '2', x: '1' }, onderhoud: false },
        command: 'tee x',
      }),
    },
  ])('rolhek-leerpunten/AC-14: $name is no finding', ({ now }) => {
    expect(vanishedRows(BASE, now, [])).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-14: a drop with its approval is no finding', () => {
    expect(vanishedRows(BASE, withBases(tee), [approval('git push --force')])).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-14: the finding line holds the full row as a JSON string, the counts and the hint', () => {
    const row = `printf "a"\n${'x'.repeat(200)}`;
    expect(vanishedLine({ corpus: 'PATH_CORPUS', row, dropped: 2, approved: 1 })).toBe(
      `PATH_CORPUS: ${JSON.stringify(row)}: 2 dropped, 1 approved: ${HINT_TEXT}`,
    );
  });
});

// ---------- AC-16 ----------

const GUARD = `
const ROWS = [{ n: 1, name: 'secrets', no: ['cat .env', \`gh auth token\`], yes: ['ls'] }, { no: ['git push -f'] }];
const ask = ['git config --get core.pager'];
for (const c of ['git config --list']) run(c);
`;
const NO = 'guard.test.ts:no';
const literalDrops = (now: string) => vanishedRows(literalRows(GUARD).corpora, literalRows(now).corpora, []);

describe('rolhek-leerpunten/AC-16 no row vanishes from the literal lists of a test source', () => {
  test('rolhek-leerpunten/AC-16: every literal directly in an array, per the name of its holder', () => {
    expect(literalRows(GUARD)).toStrictEqual({
      corpora: {
        [NO]: ['cat .env', 'gh auth token', 'git push -f'],
        'guard.test.ts:yes': ['ls'],
        'guard.test.ts:ask': ['git config --get core.pager'],
        'guard.test.ts:(unnamed)': ['git config --list'],
      },
      errors: [],
    });
  });

  test.each([
    { name: 'a row gone from no', from: `'cat .env', `, to: '', row: 'cat .env', corpus: NO },
    {
      name: 'a row moved from no to yes',
      from: `'cat .env', \`gh auth token\`], yes: ['ls'`,
      to: `\`gh auth token\`], yes: ['ls', 'cat .env'`,
      row: 'cat .env',
      corpus: NO,
    },
    {
      name: 'a row gone from an unnamed list',
      from: `'git config --list'`,
      to: '',
      row: 'git config --list',
      corpus: 'guard.test.ts:(unnamed)',
    },
    { name: 'a literal that became a sum', from: `'cat .env'`, to: `'cat ' + '.env'`, row: 'cat .env', corpus: NO },
    {
      name: 'a literal that became a template with a substitution',
      from: `'cat .env'`,
      to: '`cat ${file}`',
      row: 'cat .env',
      corpus: NO,
    },
  ])('rolhek-leerpunten/AC-16: $name is a finding', ({ from, to, row, corpus }) => {
    expect(literalDrops(GUARD.replace(from, to))).toStrictEqual([gone(row, corpus)]);
  });

  test.each(['', 'export const no = 1;\n// no: ["cat .env"]\n', 'const no: string[] = [];\n'])(
    'rolhek-leerpunten/AC-16: a source without any row is an error: %j',
    (source) => {
      expect(literalRows(source).errors).not.toStrictEqual([]);
    },
  );

  test.each([
    { name: 'a comment', now: GUARD.replace(`'cat .env', `, `'cat .env', // why\n`) },
    { name: 'another order', now: GUARD.replace(`'cat .env', \`gh auth token\``, `\`gh auth token\`, 'cat .env'`) },
    {
      name: 'a row moved between two lists no',
      now: GUARD.replace(`'cat .env', `, '').replace(`'git push -f'`, `'git push -f', 'cat .env'`),
    },
  ])('rolhek-leerpunten/AC-16: $name is no finding', ({ now }) => {
    expect(literalDrops(now)).toStrictEqual([]);
  });
});

// ---------- AC-17 ----------

const TMP: string[] = [];
afterAll(() => {
  for (const dir of TMP.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Files = Readonly<Record<string, string>>;

function tree(files: Files): string {
  const root = mkdtempSync(path.join(tmpdir(), 'dropped-rows-'));
  TMP.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

const ATTACK = 'test/hooks/role-gate-attack-corpus.ts';
const COMMENTS = 'test/hooks/shell-comment-rows.ts';
const PATHS = 'test/hooks/role-gate-path-corpus.ts';

/** Three synthetic corpus modules; the attack corpus reads the settings file relative to itself, through a helper. */
function corpusFiles(text: string): Files {
  return {
    'test/hooks/kit.ts': [
      "import { readFileSync } from 'node:fs';",
      "import path from 'node:path';",
      'export const settings = (): string =>',
      "  readFileSync(path.resolve(import.meta.dirname, '../../.claude/settings.json'), 'utf8');",
    ].join('\n'),
    [ATTACK]: [
      "import { settings } from './kit.ts';",
      `export const BASES = [{ command: '${text}', ctx: settings() }];`,
      "export const PERMITTED = [{ command: 'ls' }];",
    ].join('\n'),
    [COMMENTS]: `export const COMMENT_ROWS = [{ text: '${text}' }];`,
    [PATHS]: `export const PATH_CORPUS: readonly { command: string }[] = [{ command: '${text}' }];`,
  };
}

const loaded = (text: string): Corpora => ({
  BASES: [{ command: text, ctx: '{}' }],
  PERMITTED: [{ command: 'ls' }],
  COMMENT_ROWS: [{ text }],
  PATH_CORPUS: [{ command: text }],
});

const SHA = '0123456789abcdef0123456789abcdef01234567';
const AT: ComparisonBase = { baseRef: SHA, opMain: false, error: null };

/** A git that holds `files` on the base commit and fails on the subcommand `broken`. */
function fakeGit(files: Files, broken?: 'ls-tree' | 'show'): Git {
  return (args) => {
    const command = args[0];
    const last = args.at(-1) ?? '';
    if (command === broken) return { ok: false, out: '', err: `fatal: synthetic ${String(broken)} failure` };
    if (command === 'ls-tree') {
      const found = Object.keys(files).filter((file) => file === last || file.startsWith(`${last}/`));
      return { ok: true, out: found.map((file) => `${file}\n`).join(''), err: '' };
    }
    const text = command === 'show' ? files[last.slice(SHA.length + 1)] : undefined;
    return text === undefined
      ? { ok: false, out: '', err: `fatal: unexpected ${args.join(' ')}` }
      : { ok: true, out: text, err: '' };
  };
}

const worktree = (files: Files): string => tree({ '.claude/settings.json': '{}', ...files });

describe('rolhek-leerpunten/AC-17 the base file read', () => {
  test('rolhek-leerpunten/AC-17: a file on the base gives its text', () => {
    expect(baseFile(SHA, 'a/b.json', fakeGit({ 'a/b.json': '[]\n' }))).toStrictEqual({ text: '[]\n', cause: null });
  });

  test('rolhek-leerpunten/AC-17: a file that ls-tree does not find is an empty side without a cause', () => {
    expect(baseFile(SHA, 'a/b.json', fakeGit({}))).toStrictEqual({ text: null, cause: null });
  });

  test.each(['ls-tree', 'show'] as const)('rolhek-leerpunten/AC-17: a failing git %s is a cause', (broken) => {
    const read = baseFile(SHA, 'a/b.json', fakeGit({ 'a/b.json': '[]' }, broken));
    expect(read.cause).toContain(`synthetic ${broken} failure`);
  });

  test('rolhek-leerpunten/AC-17: gitIn runs git in its directory', () => {
    const result = gitIn(tree({}))(['rev-parse', '--git-dir']);
    expect(result.ok).toBe(false);
    expect(result.err).toContain('not a git repository');
  });
});

describe('rolhek-leerpunten/AC-17 the corpora of the base and of now', () => {
  test('rolhek-leerpunten/AC-17: both sides load through the same step, each with its own rows', async () => {
    const root = worktree(corpusFiles('new'));
    expect(await loadCorpora(root, AT, fakeGit(corpusFiles('old')))).toStrictEqual({
      base: loaded('old'),
      now: loaded('new'),
      causes: [],
    });
  });

  test('rolhek-leerpunten/AC-17: a base from before the English names loads under the English names', async () => {
    const dutch: Files = {
      [ATTACK]:
        "export const BASISSEN = [{ commando: 'old', ctx: '{}' }];\nexport const TOEGESTAAN = [{ commando: 'ls' }];",
      [COMMENTS]: "export const COMMENTAAR_RIJEN = [{ tekst: 'old' }];",
      [PATHS]:
        "export const PADCORPUS = [{ commando: 'old' }, { commando: 'gone', bestanden: { a: 'naam' }, reden: 'x' }];",
    };
    const { base, now, causes } = await loadCorpora(worktree(corpusFiles('old')), AT, fakeGit(dutch));
    expect(causes).toStrictEqual([]);
    expect(vanishedRows(base, now, [])).toStrictEqual([gone('gone', 'PATH_CORPUS')]);
    expect(newApprovals(list(entry('rm a', 'PADCORPUS')), list(entry('rm a'))).approvals).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-17: a base from before the renamed files loads its corpora, and a dropped row still shows', async () => {
    const {
      [ATTACK]: attack = '',
      [PATHS]: paths = '',
      ...rest
    } = corpusFiles(`node ${oldName('scripts/kit/facts.mjs')} specs`);
    const old: Files = {
      ...rest,
      [oldName(ATTACK)]: attack,
      [oldName(PATHS)]: paths.replace(' }]', " }, { command: 'gone' }]"),
    };
    const root = worktree(corpusFiles('node scripts/kit/facts.mjs specs'));
    const { base, now, causes } = await loadCorpora(root, AT, fakeGit(old));
    expect(causes).toStrictEqual([]);
    expect(base['BASES']).toHaveLength(1);
    expect(vanishedRows(base, now, [])).toStrictEqual([gone('gone', 'PATH_CORPUS')]);
  });

  test('rolhek-leerpunten/AC-14: a row under a new name counts only for the row with the old name', () => {
    const base = { BASES: [{ command: `pnpm ${oldName('metrics')} --all` }, { command: 'node my-kooi.mjs' }] };
    const now = { BASES: [{ command: 'pnpm metrics --all' }, { command: 'node my-cage.mjs' }] };
    expect(vanishedRows(base, now, [])).toStrictEqual([gone('node my-kooi.mjs', 'BASES')]);
  });

  test('rolhek-leerpunten/AC-17: a list under its former name in the worktree does not hide a dropped row', async () => {
    const files = corpusFiles('old');
    const both = {
      ...files,
      [PATHS]: "export const PATH_CORPUS = [];\nexport const PADCORPUS = [{ command: 'old' }];",
    };
    const { base, now, causes } = await loadCorpora(worktree(both), AT, fakeGit(files));
    expect(causes).toStrictEqual([]);
    expect(vanishedRows(base, now, [])).toStrictEqual([gone('old', 'PATH_CORPUS')]);
  });

  test('rolhek-leerpunten/AC-17: a corpus file that is not on the base is an empty side without a cause', async () => {
    const files = Object.fromEntries(Object.entries(corpusFiles('old')).filter(([file]) => file !== COMMENTS));
    const result = await loadCorpora(worktree(corpusFiles('new')), AT, fakeGit(files));
    expect(result.causes).toStrictEqual([]);
    expect(result.base['COMMENT_ROWS'] ?? []).toStrictEqual([]);
    expect(result.base['PATH_CORPUS']).toStrictEqual([{ command: 'old' }]);
  });

  test('rolhek-leerpunten/AC-17: without a base commit the base is empty, without a cause', async () => {
    const first: ComparisonBase = { baseRef: null, opMain: true, error: null };
    const result = await loadCorpora(worktree(corpusFiles('new')), first, fakeGit({}, 'ls-tree'));
    expect(result).toStrictEqual({ base: {}, now: loaded('new'), causes: [] });
  });

  test.each(['ls-tree', 'show'] as const)('rolhek-leerpunten/AC-17: a failing git %s is a cause', async (broken) => {
    const root = worktree(corpusFiles('new'));
    const result = await loadCorpora(root, AT, fakeGit(corpusFiles('old'), broken));
    expect(result.causes.join('\n')).toContain(`synthetic ${broken} failure`);
  });

  test.each([
    { name: 'a module without the export', text: 'export const OTHER = [];', names: 'PATH_CORPUS' },
    { name: 'an export that is no list', text: 'export const PATH_CORPUS = {};', names: 'PATH_CORPUS' },
    { name: 'a module that does not load', text: "throw new Error('synthetic load');", names: 'synthetic load' },
    {
      name: 'an import from outside test/hooks',
      text: "export { PATH_CORPUS } from '../../src/outside.ts';",
      names: 'outside',
    },
  ])('rolhek-leerpunten/AC-17: $name is a cause', async ({ text, names }) => {
    const root = worktree({ ...corpusFiles('new'), [PATHS]: text, 'src/outside.ts': 'export const PATH_CORPUS = [];' });
    const result = await loadCorpora(root, AT, fakeGit(corpusFiles('old')));
    expect(result.causes.join('\n')).toContain(names);
  });

  test('rolhek-leerpunten/AC-17: a directory that is no git repository is a cause with the fetch hint', async () => {
    const root = worktree(corpusFiles('new'));
    const result = await loadCorpora(root, comparisonBase(root), gitIn(root));
    expect(result.causes.join('\n')).toContain('git fetch origin main');
  });
});

// ---------- spec guard-hard-core/AC-7: the two lists of hard-core-rows.ts ----------

const HARD = 'test/hooks/hard-core-rows.ts';

const hardRow = (command: string, more: object = {}) => ({
  command,
  kit: { verdict: 'deny' },
  app: { verdict: 'deny' },
  ...more,
});
const plainRow = { command: 'git log -1', kit: ['allow'], app: ['allow'] };

const hardFiles = (rows: readonly object[], ordinary: readonly object[] = [plainRow]): Files => ({
  ...corpusFiles('same'),
  [HARD]: [
    `export const HARD_CORE = ${JSON.stringify(rows)};`,
    `export const ORDINARY = ${JSON.stringify(ordinary)};`,
  ].join('\n'),
});

/** The findings between a base commit with `base` and a worktree with `now`, both loaded through `loadCorpora`. */
async function findings(base: Files, now: Files) {
  const loadedSides = await loadCorpora(worktree(now), AT, fakeGit(base));
  expect(loadedSides.causes).toStrictEqual([]);
  return { ...loadedSides, found: vanishedRows(loadedSides.base, loadedSides.now, []) };
}

describe('guard-hard-core/AC-7 a row of the hard core does not vanish unseen', () => {
  const both = [hardRow('git push origin main'), hardRow('git push -f')];

  test('guard-hard-core/AC-7: a vanished row of HARD_CORE is a finding', async () => {
    const { found } = await findings(hardFiles(both), hardFiles([hardRow('git push -f')]));
    expect(found).toStrictEqual([gone('git push origin main', 'HARD_CORE')]);
  });

  test('guard-hard-core/AC-7: a vanished row of ORDINARY is a finding', async () => {
    const { found } = await findings(hardFiles(both), hardFiles(both, []));
    expect(found).toStrictEqual([gone('git log -1', 'ORDINARY')]);
  });

  test.each([
    { name: 'a verdict that went from deny to ask', more: { kit: { verdict: 'ask' } } },
    { name: 'another reason', more: { reason: 'other' } },
  ])('guard-hard-core/AC-7: $name is a finding', async ({ more }) => {
    const now = [hardRow('git push origin main', more), hardRow('git push -f')];
    const { found } = await findings(hardFiles(both), hardFiles(now));
    expect(found).toStrictEqual([gone('git push origin main', 'HARD_CORE')]);
  });

  test('guard-hard-core/AC-7: a base without the file is an empty side, the rows of now are loaded', async () => {
    const { base, now, found } = await findings(corpusFiles('same'), hardFiles(both));
    expect(now['HARD_CORE']).toStrictEqual(both);
    expect(now['ORDINARY']).toStrictEqual([plainRow]);
    expect(base['HARD_CORE'] ?? []).toStrictEqual([]);
    expect(found).toStrictEqual([]);
  });

  test.each(['HARD_CORE', 'ORDINARY'])('guard-hard-core/AC-7: the owner can approve a drop from %s', (corpus) => {
    expect(newApprovals(list(), list(entry('rm a', corpus)))).toStrictEqual({
      approvals: [{ corpus, row: 'rm a', approved: 1 }],
      errors: [],
    });
  });
});
