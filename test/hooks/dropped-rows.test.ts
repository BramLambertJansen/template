import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { vergelijkingsbasis, type Vergelijkingsbasis } from '../../scripts/kit/basis.mjs';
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
// of `dropped-rows.ts`. The assertions on the real repo are in `shell-lezer-differentieel.test.ts`. The rows are data;
// nothing here runs them.

const HINT_TEXT =
  'one line per dropped row in test/hooks/dropped-rows.json, landed by the owner (spec rolhek-leerpunten/AC-13)';

// ---------- AC-13 ----------

const entry = (row: string, corpus = 'PADCORPUS', reason = 'synthetic reason') => ({ corpus, row, reason });
const list = (...entries: unknown[]): string => JSON.stringify(entries);

describe('rolhek-leerpunten/AC-13 the approval of a dropped row', () => {
  test('rolhek-leerpunten/AC-13: a new entry counts 1', () => {
    expect(newApprovals(list(), list(entry('rm a')))).toStrictEqual({
      approvals: [{ corpus: 'PADCORPUS', row: 'rm a', approved: 1 }],
      errors: [],
    });
  });

  test('rolhek-leerpunten/AC-13: a second equal entry counts 1 more', () => {
    expect(newApprovals(list(entry('rm a')), list(entry('rm a'), entry('rm a'))).approvals).toStrictEqual([
      { corpus: 'PADCORPUS', row: 'rm a', approved: 1 },
    ]);
    expect(newApprovals(list(), list(entry('rm a'), entry('rm a'))).approvals).toStrictEqual([
      { corpus: 'PADCORPUS', row: 'rm a', approved: 2 },
    ]);
  });

  test('rolhek-leerpunten/AC-13: a base without the file is an empty list', () => {
    expect(newApprovals(null, list(entry('rm a'))).approvals).toStrictEqual([
      { corpus: 'PADCORPUS', row: 'rm a', approved: 1 },
    ]);
  });

  test.each(['BASISSEN', 'TOEGESTAAN', 'COMMENTAAR_RIJEN', 'PADCORPUS', 'guard.test.ts:no', 'guard.test.ts:(unnamed)'])(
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
    { name: 'on both sides, another reason', base: list(entry('rm a')), now: list(entry('rm a', 'PADCORPUS', 'new')) },
    { name: 'removed now', base: list(entry('rm a'), entry('rm a')), now: list(entry('rm a')) },
  ])('rolhek-leerpunten/AC-13: an entry $name approves nothing', ({ base, now }) => {
    expect(newApprovals(base, now)).toStrictEqual({ approvals: [], errors: [] });
  });

  test.each([
    { name: 'an unknown corpus', now: list(entry('rm a', 'VORMEN')) },
    { name: 'guard.test.ts without a name', now: list(entry('rm a', 'guard.test.ts:')) },
    { name: 'an empty reason', now: list(entry('rm a', 'PADCORPUS', '')) },
    { name: 'no reason', now: list({ corpus: 'PADCORPUS', row: 'rm a' }) },
    { name: 'no row', now: list({ corpus: 'PADCORPUS', reason: 'r' }) },
    { name: 'no corpus', now: list({ row: 'rm a', reason: 'r' }) },
    { name: 'a row that is no string', now: list({ corpus: 'PADCORPUS', row: 1, reason: 'r' }) },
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
  regel: 'git-verbod',
  commando: 'git push --force',
  rollen: [{ rol: '', uitkomst: 'deny' }],
  bron: 'a.test.ts',
};
const tee = {
  commando: 'tee x',
  ctx: { onderhoud: false, bestanden: { x: '1', y: '2' } },
  gecommit: ['x'],
};
const BASE: Corpora = {
  BASISSEN: [push, tee],
  TOEGESTAAN: [{ commando: 'git log -1', rollen: ['reviewer'] }],
  COMMENTAAR_RIJEN: [{ naam: 'a', tekst: 'cat;#x' }],
};
const metBasissen = (...rows: unknown[]): Corpora => ({ ...BASE, BASISSEN: rows });
const gone = (row: string, corpus = 'BASISSEN', dropped = 1) => ({ corpus, row, dropped, approved: 0 });
const approval = (row: string, corpus = 'BASISSEN', approved = 1): NewApproval => ({ corpus, row, approved });

describe('rolhek-leerpunten/AC-14 no row vanishes from a corpus', () => {
  test('rolhek-leerpunten/AC-14: git push --force gone from BASISSEN is a finding', () => {
    expect(vanishedRows(BASE, metBasissen(tee), [])).toStrictEqual([gone('git push --force')]);
  });

  test('rolhek-leerpunten/AC-14: a whole corpus gone is a finding per row, also from COMMENTAAR_RIJEN with its tekst', () => {
    const now: Corpora = { BASISSEN: [push, tee], TOEGESTAAN: BASE['TOEGESTAAN'] ?? [] };
    expect(vanishedRows(BASE, now, [])).toStrictEqual([gone('cat;#x', 'COMMENTAAR_RIJEN')]);
  });

  test('rolhek-leerpunten/AC-14: one of two equal rows gone is a finding', () => {
    expect(vanishedRows(metBasissen(tee, tee), metBasissen(tee), [])).toStrictEqual([gone('tee x')]);
  });

  test.each([
    {
      name: 'other bestanden',
      row: { ...tee, ctx: { onderhoud: false, bestanden: { x: '1', y: '3' } } },
    },
    { name: 'without gecommit', row: { commando: tee.commando, ctx: tee.ctx } },
    { name: 'a field that is added', row: { ...tee, nieuwVeld: true } },
  ])('rolhek-leerpunten/AC-14: the same text with $name is a finding', ({ row }) => {
    expect(vanishedRows(metBasissen(tee), metBasissen(row), [])).toStrictEqual([gone('tee x')]);
  });

  test('rolhek-leerpunten/AC-14: a row moved from BASISSEN to TOEGESTAAN is a finding', () => {
    const now: Corpora = { ...BASE, BASISSEN: [tee], TOEGESTAAN: [...(BASE['TOEGESTAAN'] ?? []), push] };
    expect(vanishedRows(BASE, now, [])).toStrictEqual([gone('git push --force')]);
  });

  test('rolhek-leerpunten/AC-14: two variants of one text add up per text', () => {
    const other = { ...tee, gecommit: [] };
    expect(vanishedRows(metBasissen(tee, other), metBasissen(), [])).toStrictEqual([gone('tee x', 'BASISSEN', 2)]);
  });

  test('rolhek-leerpunten/AC-14: two copies gone with one approval is a finding', () => {
    expect(vanishedRows(metBasissen(tee, tee), metBasissen(), [approval('tee x')])).toStrictEqual([
      { corpus: 'BASISSEN', row: 'tee x', dropped: 2, approved: 1 },
    ]);
  });

  test.each([
    { name: 'another corpus', given: approval('git push --force', 'PADCORPUS') },
    { name: 'another text', given: approval('git push -f') },
  ])('rolhek-leerpunten/AC-14: an approval for $name covers nothing', ({ given }) => {
    expect(vanishedRows(BASE, metBasissen(tee), [given])).toStrictEqual([gone('git push --force')]);
  });

  test.each(['bron', 'regel', 'naam', 'reden', 'rol', 'rollen', 'uitkomst', 'na', 'tmp', 'achteraf', 'alsVeranderd'])(
    'rolhek-leerpunten/AC-14: another %s is no finding',
    (field) => {
      expect(vanishedRows(metBasissen(tee), metBasissen({ ...tee, [field]: 'other' }), [])).toStrictEqual([]);
    },
  );

  test.each([
    { name: 'a new row', now: metBasissen(push, tee, { commando: 'rm y' }) },
    { name: 'another order', now: metBasissen(tee, push) },
    {
      name: 'another key order',
      now: metBasissen(push, {
        gecommit: ['x'],
        ctx: { bestanden: { y: '2', x: '1' }, onderhoud: false },
        commando: 'tee x',
      }),
    },
  ])('rolhek-leerpunten/AC-14: $name is no finding', ({ now }) => {
    expect(vanishedRows(BASE, now, [])).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-14: a drop with its approval is no finding', () => {
    expect(vanishedRows(BASE, metBasissen(tee), [approval('git push --force')])).toStrictEqual([]);
  });

  test('rolhek-leerpunten/AC-14: the finding line holds the full row as a JSON string, the counts and the hint', () => {
    const row = `printf "a"\n${'x'.repeat(200)}`;
    expect(vanishedLine({ corpus: 'PADCORPUS', row, dropped: 2, approved: 1 })).toBe(
      `PADCORPUS: ${JSON.stringify(row)}: 2 dropped, 1 approved: ${HINT_TEXT}`,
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

const ATTACK = 'test/hooks/rolhek-aanvalscorpus.ts';
const COMMENTS = 'test/hooks/shell-commentaar-rijen.ts';
const PATHS = 'test/hooks/rolhek-padcorpus.ts';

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
      `export const BASISSEN = [{ commando: '${text}', ctx: settings() }];`,
      "export const TOEGESTAAN = [{ commando: 'ls' }];",
    ].join('\n'),
    [COMMENTS]: `export const COMMENTAAR_RIJEN = [{ tekst: '${text}' }];`,
    [PATHS]: `export const PADCORPUS: readonly { commando: string }[] = [{ commando: '${text}' }];`,
  };
}

const loaded = (text: string): Corpora => ({
  BASISSEN: [{ commando: text, ctx: '{}' }],
  TOEGESTAAN: [{ commando: 'ls' }],
  COMMENTAAR_RIJEN: [{ tekst: text }],
  PADCORPUS: [{ commando: text }],
});

const SHA = '0123456789abcdef0123456789abcdef01234567';
const AT: Vergelijkingsbasis = { basis: SHA, opMain: false, fout: null };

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

  test('rolhek-leerpunten/AC-17: a corpus file that is not on the base is an empty side without a cause', async () => {
    const files = Object.fromEntries(Object.entries(corpusFiles('old')).filter(([file]) => file !== COMMENTS));
    const result = await loadCorpora(worktree(corpusFiles('new')), AT, fakeGit(files));
    expect(result.causes).toStrictEqual([]);
    expect(result.base['COMMENTAAR_RIJEN'] ?? []).toStrictEqual([]);
    expect(result.base['PADCORPUS']).toStrictEqual([{ commando: 'old' }]);
  });

  test('rolhek-leerpunten/AC-17: without a base commit the base is empty, without a cause', async () => {
    const first: Vergelijkingsbasis = { basis: null, opMain: true, fout: null };
    const result = await loadCorpora(worktree(corpusFiles('new')), first, fakeGit({}, 'ls-tree'));
    expect(result).toStrictEqual({ base: {}, now: loaded('new'), causes: [] });
  });

  test.each(['ls-tree', 'show'] as const)('rolhek-leerpunten/AC-17: a failing git %s is a cause', async (broken) => {
    const root = worktree(corpusFiles('new'));
    const result = await loadCorpora(root, AT, fakeGit(corpusFiles('old'), broken));
    expect(result.causes.join('\n')).toContain(`synthetic ${broken} failure`);
  });

  test.each([
    { name: 'a module without the export', text: 'export const OTHER = [];', names: 'PADCORPUS' },
    { name: 'an export that is no list', text: 'export const PADCORPUS = {};', names: 'PADCORPUS' },
    { name: 'a module that does not load', text: "throw new Error('synthetic load');", names: 'synthetic load' },
    {
      name: 'an import from outside test/hooks',
      text: "export { PADCORPUS } from '../../src/outside.ts';",
      names: 'outside',
    },
  ])('rolhek-leerpunten/AC-17: $name is a cause', async ({ text, names }) => {
    const root = worktree({ ...corpusFiles('new'), [PATHS]: text, 'src/outside.ts': 'export const PADCORPUS = [];' });
    const result = await loadCorpora(root, AT, fakeGit(corpusFiles('old')));
    expect(result.causes.join('\n')).toContain(names);
  });

  test('rolhek-leerpunten/AC-17: a directory that is no git repository is a cause with the fetch hint', async () => {
    const root = worktree(corpusFiles('new'));
    const result = await loadCorpora(root, vergelijkingsbasis(root), gitIn(root));
    expect(result.causes.join('\n')).toContain('git fetch origin main');
  });
});

// ---------- spec guard-hard-core/AC-7: the two lists of hard-core-rows.ts ----------

const HARD = 'test/hooks/hard-core-rows.ts';

const hardRow = (commando: string, more: object = {}) => ({
  commando,
  kit: { verdict: 'deny' },
  app: { verdict: 'deny' },
  ...more,
});
const plainRow = { commando: 'git log -1', kit: ['allow'], app: ['allow'] };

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
