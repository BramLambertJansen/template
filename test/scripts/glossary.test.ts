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
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { strikt } from '../../scripts/kit/ratchet.mjs';
import { GATES_APP, GATES_TEMPLATE, git } from '../rails/schaduw-kit.ts';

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
}

async function load(): Promise<GlossaryModule> {
  expect(existsSync(MODULE), 'scripts/kit/glossary.mjs does not exist yet (spec english-conversion-tools deel E)').toBe(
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

interface Opzet {
  gates?: string;
  /** Files of the base commit (origin/main); `docs/glossary.md` and `.kit/rename-map.json` get defaults. */
  base?: Record<string, string>;
  /** Files written before the head commit, on top of the base. */
  head?: Record<string, string>;
  /** `[from, to]` renames done before the head files are written. */
  rename?: [string, string];
  /** Delete docs/glossary.md from both commits. */
  zonderGlossary?: boolean;
  zonderOrigin?: boolean;
}

function write(dir: string, files: Record<string, string>): void {
  for (const [pad, inhoud] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
}

/** A repo with a base commit (origin/main) and a head commit on top of it. */
function repo(opzet: Opzet = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'glossary-'));
  dirs.push(dir);
  const files: Record<string, string> = {
    '.claude/gates.json': opzet.gates ?? GATES_TEMPLATE,
    '.kit/rename-map.json': EMPTY_MAP,
    ...(opzet.zonderGlossary === true ? {} : { [GLOSSARY]: fixture('valid.md') }),
    ...opzet.base,
  };
  write(dir, files);
  git(dir, undefined, 'init', '-q');
  git(dir, '2026-10-01T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-01T12:00:00Z', 'commit', '-qm', 'base');
  if (opzet.zonderOrigin !== true) git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  if (opzet.rename !== undefined) renameSync(path.join(dir, opzet.rename[0]), path.join(dir, opzet.rename[1]));
  write(dir, opzet.head ?? {});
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
    expect(messages(await run(repo({ zonderGlossary: true })))).toEqual(['glossary: docs/glossary.md missing']);
  });

  test('english-conversion-tools/AC-16: glossary is a strict channel of the ratchet', () => {
    expect(Object.keys(strikt)).toContain('glossary');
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

  test('english-conversion-tools/AC-17: without a comparison base the channel is red, not skipped', async () => {
    const dir = repo({ base: { [GLOSSARY]: fixture('avoid.md') }, zonderOrigin: true });
    const violations = await run(dir);
    expect(violations.length).toBeGreaterThan(0);
    for (const violation of violations) expect(violation.message).toMatch(/^glossary: /);
    expect(violations.some((violation) => violation.message.includes('no comparison base'))).toBe(true);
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
    const dir = repo({ gates: GATES_APP, zonderGlossary: true });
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
    const dir = repo({ gates: GATES_APP, base: { [GLOSSARY]: fixture('avoid.md') }, zonderOrigin: true });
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
