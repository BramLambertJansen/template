// Tests for deel E of docs/template/specs/english-conversion-tools.md: the `glossary` strict channel.
// The module is loaded dynamically so a missing module or export is a failed assertion with a clear message.
//
// API pinned here (scripts/kit/glossary.mjs):
//   glossaryViolations(root)   Violation[] | Promise<Violation[]>, strict channel `glossary`. Violation = { key, message },
//                              key a non-empty string, unique per violation.
//   Not the template (`inTemplate`): [] and no exception, with or without docs/glossary.md, git or rename map.
//   In the template, docs/glossary.md is parsed (working tree) as Markdown tables with rows `| Dutch | English |` or
//   `| Dutch | English | Avoid |`; the header row (first cell `Dutch`) and the separator row are skipped; cells are trimmed,
//   the Avoid cell is a comma-separated list (backticks around a term are dropped), an empty or absent cell is none.
//   Checks and messages:
//     docs/glossary.md missing        `glossary: docs/glossary.md missing`
//     one Dutch cell, two Englishes   `docs/glossary.md:<line of the second row>: "<dutch>" has two translations: "<first>" and "<second>"`
//                                     (the Dutch cell compared as trimmed text without backticks, case-insensitive; the
//                                     same Dutch with the same English twice is not red)
//     token without a glossary row    `.kit/rename-map.json: token "<old>" has no row in docs/glossary.md`, for each
//                                     `token` entry of .kit/rename-map.json whose `old` is not a whole word (case-insensitive,
//                                     backticks removed) in the Dutch cell of any row; entries of other kinds are free.
//                                     A missing or unreadable rename map gives no token violation here (the rename-map
//                                     channel reports that).
//     avoid term in an added line     `<file>:<line>: "<term>" is not the frozen translation of "<dutch>"; use "<english>"`
//                                     <dutch> and <english> are the trimmed cells of the row, as written (backticks kept).
//                                     Lines are the lines added by `git diff -M <basis>` (working tree against the
//                                     comparison base of `vergelijkingsbasis`, new line numbers), in any file except
//                                     docs/glossary.md; a renamed file keeps its unchanged lines. Inline code spans
//                                     (CODESPAN of scripts/kit/markdown.mjs) are removed from the line first; a term
//                                     matches as a whole word. One violation per term per line.
//     no comparison base              at least one violation, each message starting `glossary: `, never a skip; this
//                                     applies when the glossary has at least one Avoid term.
//   Violation keys: avoid violations are one per term per row per line (the key ends with the Dutch cell, so two rows
//   with the same Avoid term on one line give two violations). A failing `git diff` gives the key `glossary:git-diff`.
//   The module also exports `parseAdded(diff)`.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { strict } from '../../scripts/kit/ratchet.mjs';
import { GATES_APP, GATES_TEMPLATE, git } from '../rails/repo-kit.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/glossary.mjs');
const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion/glossary');
const GLOSSARY = 'docs/glossary.md';
const EMPTY_MAP = '{ "version": 1, "entries": [] }\n';

interface Violation {
  key: string;
  message: string;
}
interface GlossaryModule {
  glossaryViolations: (root: string) => Violation[] | Promise<Violation[]>;
  parseAdded: (diff: string) => { file: string; line: number; text: string }[];
  glossaryRows: (text: string) => { line: number; dutch: string; english: string; avoid: string[] }[];
}

async function load(): Promise<GlossaryModule> {
  expect(existsSync(MODULE), 'scripts/kit/glossary.mjs does not exist yet (spec english-conversion-tools part E)').toBe(
    true,
  );
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
  expect(typeof mod['glossaryViolations'], 'glossary.mjs does not export glossaryViolations').toBe('function');
  return unsafeCast<GlossaryModule>(mod, 'shape checked above');
}

const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Setup {
  gates?: string;
  /** Files of the base commit (origin/main); `docs/glossary.md` and `.kit/rename-map.json` get defaults. */
  base?: Record<string, string>;
  /** Files written before the head commit, on top of the base. */
  head?: Record<string, string>;
  /** `[from, to]` renames done before the head files are written. */
  rename?: [string, string];
  /** Delete docs/glossary.md from both commits. */
  withoutGlossary?: boolean;
  withoutOrigin?: boolean;
}

function write(dir: string, files: Record<string, string>): void {
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
}

/** A repo with a base commit (origin/main) and a head commit on top of it. */
function repo(setup: Setup = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'glossary-'));
  dirs.push(dir);
  const files: Record<string, string> = {
    '.claude/gates.json': setup.gates ?? GATES_TEMPLATE,
    '.kit/rename-map.json': EMPTY_MAP,
    ...(setup.withoutGlossary === true ? {} : { [GLOSSARY]: fixture('valid.md') }),
    ...setup.base,
  };
  write(dir, files);
  git(dir, undefined, 'init', '-q');
  git(dir, '2026-10-01T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-01T12:00:00Z', 'commit', '-qm', 'base');
  if (setup.withoutOrigin !== true) git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  if (setup.rename !== undefined) renameSync(path.join(dir, setup.rename[0]), path.join(dir, setup.rename[1]));
  write(dir, setup.head ?? {});
  git(dir, '2026-10-02T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-02T12:00:00Z', 'commit', '-q', '--allow-empty', '-m', 'head');
  return dir;
}

async function run(root: string): Promise<Violation[]> {
  const mod = await load();
  return await mod.glossaryViolations(root);
}
const messages = (violations: readonly Violation[]): string[] => violations.map((v) => v.message).toSorted();
const avoidMessage = (file: string, line: number, term: string): string =>
  `${file}:${String(line)}: "${term}" is not the frozen translation of "eigenaar"; use "owner"`;

describe('english-conversion-tools/AC-16: glossary consistency', () => {
  test('english-conversion-tools/AC-16: a consistent glossary and a rename map without tokens is green', async () => {
    expect(await run(repo())).toEqual([]);
  });

  test('english-conversion-tools/AC-16: the committed glossary and rename map are green', async () => {
    expect(existsSync(path.join(ROOT, GLOSSARY))).toBe(true);
    expect(await run(ROOT)).toEqual([]);
  });

  test('english-conversion-tools/AC-16: one Dutch term mapped to two English terms is red on the second row', async () => {
    const text = fixture('two-translations.md');
    const line = text.split('\n').findIndex((row) => row.includes('proprietor')) + 1;
    expect(line).toBeGreaterThan(0);
    const violations = await run(repo({ base: { [GLOSSARY]: text } }));
    expect(violations.map((v) => v.message)).toEqual([
      `${GLOSSARY}:${String(line)}: "eigenaar" has two translations: "owner" and "proprietor"`,
    ]);
    expect(violations[0]?.key).not.toBe('');
  });

  test('english-conversion-tools/AC-16: the same Dutch term with the same English term twice is not red', async () => {
    const text = `${fixture('valid.md')}| eigenaar | owner |\n`;
    expect(await run(repo({ base: { [GLOSSARY]: text } }))).toEqual([]);
  });

  test('english-conversion-tools/AC-16: a token entry without a glossary row is red, one with a row is not', async () => {
    const violations = await run(repo({ base: { '.kit/rename-map.json': fixture('rename-map-token-missing.json') } }));
    expect(violations.map((v) => v.message)).toEqual([
      '.kit/rename-map.json: token "werkplaats" has no row in docs/glossary.md',
    ]);
    expect(violations[0]?.key).not.toBe('');
  });

  test('english-conversion-tools/AC-16: token entries found in a list cell, a backticked cell and a plain cell are green', async () => {
    const dir = repo({ base: { '.kit/rename-map.json': fixture('rename-map-token-listed.json') } });
    expect(await run(dir)).toEqual([]);
  });

  test('english-conversion-tools/AC-16: a token that is only part of a word in the Dutch cell is red', async () => {
    const dir = repo({ base: { '.kit/rename-map.json': fixture('rename-map-token-partial.json') } });
    expect(messages(await run(dir))).toEqual(['.kit/rename-map.json: token "modus" has no row in docs/glossary.md']);
  });

  test('english-conversion-tools/AC-16: entries of other kinds need no glossary row', async () => {
    const dir = repo({ base: { '.kit/rename-map.json': fixture('rename-map-other-kind.json') } });
    expect(await run(dir)).toEqual([]);
  });

  test('english-conversion-tools/AC-16: a template without docs/glossary.md is red, never silent', async () => {
    expect(messages(await run(repo({ withoutGlossary: true })))).toEqual(['glossary: docs/glossary.md missing']);
  });

  test('english-conversion-tools/AC-16: glossary is a strict channel of the ratchet', () => {
    expect(Object.keys(strict)).toContain('glossary');
  });

  describe.each([
    ['a missing rename map', undefined],
    ['a rename map that is not valid JSON', '{ "version": 1, "entries": [ '],
  ])('with %s next to a P4 conflict and an avoid hit', (_name, map) => {
    test('english-conversion-tools/AC-16: no token violation, no throw, P4 and avoid still reported', async () => {
      const dir = repo({
        base: {
          [GLOSSARY]: fixture('avoid-and-conflict.md'),
          ...(map === undefined ? {} : { '.kit/rename-map.json': map }),
        },
        head: { 'docs/new.md': 'The proprietor signs.\n' },
      });
      if (map === undefined) rmSync(path.join(dir, '.kit/rename-map.json'));
      const violations = await Promise.resolve().then(() => run(dir));
      expect(violations.filter((v) => v.key.startsWith('glossary:token') || v.message.includes('rename-map'))).toEqual(
        [],
      );
      expect(messages(violations)).toEqual(
        [
          `${GLOSSARY}:6: "eigenaar" has two translations: "owner" and "holder"`,
          avoidMessage('docs/new.md', 1, 'proprietor'),
        ].toSorted(),
      );
    });
  });
});

describe('english-conversion-tools/AC-16: aligned separator rows', () => {
  test('english-conversion-tools/AC-16: an aligned separator row (:---, ---:, :---:) is no glossary row', async () => {
    const mod = await load();
    const table = (separator: string): string =>
      `| Dutch | English | Avoid |\n${separator}\n| eigenaar | owner | proprietor |\n`;
    for (const separator of ['|:---|---:|:---:|', '| :--- | ---: | :---: |', '|---|---|---|']) {
      expect(mod.glossaryRows(table(separator)).map((row) => row.dutch)).toEqual(['eigenaar']);
    }
  });

  test('english-conversion-tools/AC-16: two tables whose separators differ only in alignment are not a two-translations violation', async () => {
    const text =
      '# Glossary\n\n| Dutch | English |\n|:---|---:|\n| eigenaar | owner |\n\n' +
      '## More\n\n| Dutch | English |\n|---|:---:|\n| hoofdsessie | main session |\n';
    expect(await run(repo({ base: { [GLOSSARY]: text } }))).toEqual([]);
  });
});

describe('english-conversion-tools/AC-17: avoid terms in added lines', () => {
  const NOTES = 'The landlord approved the plan.\nSecond line.\n';

  test('english-conversion-tools/AC-17: an added line with an avoid term outside a code span is red with the frozen term', async () => {
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid.md'), 'docs/notes.md': NOTES },
      head: { 'docs/notes.md': `${NOTES}The proprietor signs the file.\n` },
    });
    const violations = await run(dir);
    expect(violations.map((v) => v.message)).toEqual([avoidMessage('docs/notes.md', 3, 'proprietor')]);
    expect(violations[0]?.key).not.toBe('');
  });

  test('english-conversion-tools/AC-17: the same word in an unchanged line is not reported', async () => {
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid.md'), 'docs/notes.md': NOTES },
      head: { 'docs/notes.md': `${NOTES}A plain added line.\n` },
    });
    expect(NOTES).toContain('landlord');
    expect(await run(dir)).toEqual([]);
  });

  test('english-conversion-tools/AC-17: the same word inside a code span is not reported, and text after the span still is', async () => {
    const added = 'The field `proprietor` stays untouched.\nThe `proprietor` field and the proprietor.\n';
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid.md'), 'docs/notes.md': NOTES },
      head: { 'docs/notes.md': `${NOTES}${added}` },
    });
    expect((await run(dir)).map((v) => v.message)).toEqual([avoidMessage('docs/notes.md', 4, 'proprietor')]);
  });

  test('english-conversion-tools/AC-17: the same word added to docs/glossary.md itself is not reported', async () => {
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid.md') },
      head: { [GLOSSARY]: `${fixture('avoid.md')}\nNever write proprietor in prose.\n` },
    });
    expect(await run(dir)).toEqual([]);
  });

  test('english-conversion-tools/AC-17: a new file and a code comment are checked, every avoid term of the row counts', async () => {
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid.md') },
      head: {
        'src/new.ts': 'export {};\n// The proprietor owns it.\n',
        'docs/new.md': 'The landlord is here.\n',
      },
    });
    expect(messages(await run(dir))).toEqual([
      avoidMessage('docs/new.md', 1, 'landlord'),
      avoidMessage('src/new.ts', 2, 'proprietor'),
    ]);
  });

  test('english-conversion-tools/AC-17: a backticked Dutch cell and its avoid term give the cell as written in the message', async () => {
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid.md') },
      head: { 'docs/new.md': 'The jail is closed.\n' },
    });
    expect((await run(dir)).map((v) => v.message)).toEqual([
      'docs/new.md:1: "jail" is not the frozen translation of "`kooi`"; use "cage"',
    ]);
  });

  test('english-conversion-tools/AC-17: a renamed file with unchanged lines is not reported, an added line in it is', async () => {
    const body = 'The landlord stays.\nSecond line.\nThird line of the old file.\nFourth line of the old file.\n';
    const base = { [GLOSSARY]: fixture('avoid.md'), 'docs/old.md': body };
    const unchanged = repo({ base, rename: ['docs/old.md', 'docs/renamed.md'] });
    expect(await run(unchanged)).toEqual([]);
    const changed = repo({
      base,
      rename: ['docs/old.md', 'docs/renamed.md'],
      head: { 'docs/renamed.md': `${body}The proprietor is new.\n` },
    });
    expect((await run(changed)).map((v) => v.message)).toEqual([avoidMessage('docs/renamed.md', 5, 'proprietor')]);
  });

  test('english-conversion-tools/AC-17: a glossary without an Avoid column reports nothing for any added line', async () => {
    const dir = repo({ head: { 'docs/new.md': 'The proprietor and the landlord.\n' } });
    expect(await run(dir)).toEqual([]);
  });

  test('english-conversion-tools/AC-17: a failing git diff is red with glossary:git-diff, not an empty diff', async () => {
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid.md'), 'docs/notes.md': NOTES },
      head: { 'docs/notes.md': `${NOTES}The proprietor signs the file.\n` },
    });
    const probe = spawnSync('git', ['rev-parse', 'origin/main:docs/notes.md'], { cwd: dir, encoding: 'utf8' });
    const blob = probe.stdout.trim();
    expect(blob).toMatch(/^[0-9a-f]{40,64}$/);
    const loose = path.join(dir, '.git/objects', blob.slice(0, 2), blob.slice(2));
    expect(existsSync(loose), 'base blob is a loose object').toBe(true);
    rmSync(loose, { force: true });
    const violations = await run(dir);
    expect(violations.map((v) => v.key)).toEqual(['glossary:git-diff']);
    expect(violations[0]?.message).toMatch(/^glossary: git diff failed \(.+\)$/);
  });

  test('english-conversion-tools/AC-17: a non-ASCII path is reported unquoted', async () => {
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid.md') },
      head: { 'docs/café.md': 'The proprietor signs.\n' },
    });
    expect((await run(dir)).map((v) => v.message)).toEqual([avoidMessage('docs/café.md', 1, 'proprietor')]);
  });

  test('english-conversion-tools/AC-17: two rows with the same Avoid term give two violations with distinct keys', async () => {
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid-shared.md') },
      head: { 'docs/new.md': 'The proprietor signs.\n' },
    });
    const violations = await run(dir);
    expect(violations).toHaveLength(2);
    expect(new Set(violations.map((v) => v.key)).size).toBe(2);
    expect(violations.map((v) => v.key).toSorted()).toEqual([
      'glossary:avoid:docs/new.md:1:proprietor:bezitter',
      'glossary:avoid:docs/new.md:1:proprietor:eigenaar',
    ]);
    expect(messages(violations)).toEqual([
      'docs/new.md:1: "proprietor" is not the frozen translation of "bezitter"; use "holder"',
      'docs/new.md:1: "proprietor" is not the frozen translation of "eigenaar"; use "owner"',
    ]);
  });

  test('english-conversion-tools/AC-17: a configured diff.interHunkContext does not hide an avoid term in the next file', async () => {
    const lines = (a: string, c: string): string => `${a}\nkeep\n${c}\nend one\nend two\n`;
    const dir = repo({
      base: { [GLOSSARY]: fixture('avoid.md'), 'docs/a-notes.md': lines('alpha', 'gamma') },
      head: { 'docs/a-notes.md': lines('alpha edited', 'gamma edited'), 'docs/b-new.md': 'The proprietor signs.\n' },
    });
    git(dir, undefined, 'config', 'diff.interHunkContext', '1');
    expect((await run(dir)).map((v) => v.message)).toEqual([avoidMessage('docs/b-new.md', 1, 'proprietor')]);
  });

  describe.each<[string, [string, string][]]>([
    ['diff.noprefix=true', [['diff.noprefix', 'true']]],
    ['diff.mnemonicPrefix=true', [['diff.mnemonicPrefix', 'true']]],
    [
      'diff.srcPrefix=old/ and diff.dstPrefix=new/',
      [
        ['diff.srcPrefix', 'old/'],
        ['diff.dstPrefix', 'new/'],
      ],
    ],
  ])('with a user git config of %s', (_name, settings) => {
    const configure = (dir: string): void => {
      for (const [key, value] of settings) git(dir, undefined, 'config', key, value);
    };

    test('english-conversion-tools/AC-17: an avoid term in a new file is reported with the right file and line', async () => {
      const dir = repo({
        base: { [GLOSSARY]: fixture('avoid.md') },
        head: { 'docs/new.md': 'First line.\nThe proprietor signs.\n' },
      });
      configure(dir);
      expect((await run(dir)).map((v) => v.message)).toEqual([avoidMessage('docs/new.md', 2, 'proprietor')]);
    });

    test('english-conversion-tools/AC-17: an avoid term added to docs/glossary.md itself stays excluded', async () => {
      const dir = repo({
        base: { [GLOSSARY]: fixture('avoid.md') },
        head: { [GLOSSARY]: `${fixture('avoid.md')}\nNever write proprietor in prose.\n` },
      });
      configure(dir);
      expect(await run(dir)).toEqual([]);
    });
  });

  test('english-conversion-tools/AC-17: without a comparison base the channel is red, not skipped', async () => {
    const dir = repo({ base: { [GLOSSARY]: fixture('avoid.md') }, withoutOrigin: true });
    const violations = await run(dir);
    expect(violations.length).toBeGreaterThan(0);
    for (const violation of violations) expect(violation.message).toMatch(/^glossary: /);
    expect(violations.some((violation) => violation.message.includes('no comparison base'))).toBe(true);
  });
});

describe('english-conversion-tools/AC-17: parseAdded', () => {
  const HEAD = 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n';
  const parse = async (diff: string) => (await loadParse())(diff);
  async function loadParse(): Promise<GlossaryModule['parseAdded']> {
    const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
    expect(typeof mod['parseAdded'], 'glossary.mjs does not export parseAdded').toBe('function');
    return unsafeCast<GlossaryModule>(mod, 'shape checked above').parseAdded;
  }

  test('english-conversion-tools/AC-17: an added line whose content starts with "++ " is an added line, not a header', async () => {
    const diff = `${HEAD}@@ -1,0 +2,2 @@\n+first\n+++ foo\n`;
    expect(await parse(diff)).toEqual([
      { file: 'a.md', line: 2, text: 'first' },
      { file: 'a.md', line: 3, text: '++ foo' },
    ]);
  });

  test('english-conversion-tools/AC-17: an added "++ /dev/null" content line does not switch off the rest of the file', async () => {
    const diff = `${HEAD}@@ -1,0 +1,3 @@\n+++ /dev/null\n+after\n+later\n`;
    expect(await parse(diff)).toEqual([
      { file: 'a.md', line: 1, text: '++ /dev/null' },
      { file: 'a.md', line: 2, text: 'after' },
      { file: 'a.md', line: 3, text: 'later' },
    ]);
  });

  test('english-conversion-tools/AC-17: a trailing tab after the path is stripped', async () => {
    const diff =
      'diff --git a/docs/x y.md b/docs/x y.md\n--- a/docs/x y.md\t\n+++ b/docs/x y.md\t\n@@ -0,0 +1 @@\n+hi\n';
    expect(await parse(diff)).toEqual([{ file: 'docs/x y.md', line: 1, text: 'hi' }]);
  });

  test('english-conversion-tools/AC-17: a hunk without a count adds one line', async () => {
    const diff = `${HEAD}@@ -4 +5 @@\n-old\n+new\n`;
    expect(await parse(diff)).toEqual([{ file: 'a.md', line: 5, text: 'new' }]);
  });

  test('english-conversion-tools/AC-17: several hunks and files are numbered from their own header', async () => {
    const diff =
      `${HEAD}@@ -1,0 +2,2 @@\n+a\n+b\n@@ -9 +12,1 @@\n-x\n+c\n` +
      'diff --git a/b.md b/b.md\n--- /dev/null\n+++ b/b.md\n@@ -0,0 +1,2 @@\n+d\n+e\n';
    expect(await parse(diff)).toEqual([
      { file: 'a.md', line: 2, text: 'a' },
      { file: 'a.md', line: 3, text: 'b' },
      { file: 'a.md', line: 12, text: 'c' },
      { file: 'b.md', line: 1, text: 'd' },
      { file: 'b.md', line: 2, text: 'e' },
    ]);
  });

  test('english-conversion-tools/AC-17: a deleted file (header +++ /dev/null) adds no lines', async () => {
    const diff = 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-x\n-y\n';
    expect(await parse(diff)).toEqual([]);
  });

  test('english-conversion-tools/AC-17: CRLF line endings are tolerated', async () => {
    const diff = `${HEAD}@@ -1,0 +1,2 @@\n+one\n+++ two\n`.replaceAll('\n', '\r\n');
    expect(await parse(diff)).toEqual([
      { file: 'a.md', line: 1, text: 'one' },
      { file: 'a.md', line: 2, text: '++ two' },
    ]);
  });
});

describe('english-conversion-tools/AC-27: not the template', () => {
  test('english-conversion-tools/AC-27: an app with an avoid term in an added line gives no hit and does not throw', async () => {
    const dir = repo({
      gates: GATES_APP,
      base: { [GLOSSARY]: fixture('avoid.md') },
      head: { 'docs/new.md': 'The proprietor signs the file.\n' },
    });
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-tools/AC-27: an app without docs/glossary.md gives no hit and does not throw', async () => {
    const dir = repo({ gates: GATES_APP, withoutGlossary: true });
    expect(existsSync(path.join(dir, GLOSSARY))).toBe(false);
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-tools/AC-27: an app with a two-translation glossary and an unlisted token gives no hit', async () => {
    const dir = repo({
      gates: GATES_APP,
      base: {
        [GLOSSARY]: fixture('two-translations.md'),
        '.kit/rename-map.json': fixture('rename-map-token-missing.json'),
      },
    });
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-tools/AC-27: an app without a comparison base gives no hit', async () => {
    const dir = repo({ gates: GATES_APP, base: { [GLOSSARY]: fixture('avoid.md') }, withoutOrigin: true });
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-tools/AC-27: a directory without git and without gates.json gives no hit', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'glossary-'));
    dirs.push(dir);
    const probe = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: dir, encoding: 'utf8' });
    expect(probe.status === 0 ? 'inside a repo' : 'no repo').toBe('no repo');
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });
});
