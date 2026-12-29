// Tests for deel F of docs/template/specs/english-conversion-tools.md: the `parser-keywords` strict channel.
// The module is loaded dynamically so a missing module or export is a failed assertion with a clear message.
//
// API pinned here (scripts/kit/parser-keywords.mjs):
//   parserLiterals(root)            { file, literal }[]: the Dutch parser literals found in the scanned files of <root>,
//                                   one per distinct (file, literal), sorted by file then literal. Also what the scan uses
//                                   to regenerate .kit/parser-keywords.json.
//   parserKeywordsViolations(root)  Violation[] | Promise<Violation[]>, strict channel `parser-keywords`.
//                                   Violation = { key, message }; key a non-empty string, unique per violation.
//   Scanned files (working tree): `scripts/kit/*.mjs` (not recursive) and `rails/hooks/**/*.mjs` (recursive). Not
//   scanned: `.claude/hooks/` (mirror), `src/`, `test/`, any other path. Lexing is by scripts/kit/lexer.mjs (deel B), so
//   a parser pattern inside a comment is not a literal.
//   A parser literal is a string or regex that a parser reads, in one of three forms:
//     a regex literal            the literal is its source without a leading `^`: `/^Toets:/` gives `Toets:`
//     a member of a Set          `new Set([ '<a>', '<b>' ])` gives `<a>` and `<b>` (the string value)
//     a call argument            `.startsWith('<x>')`, `.endsWith('<x>')`, `.includes('<x>')` give `<x>`
//   and it is Dutch (the deel B detector, or an equivalent: the fixtures use unambiguous words). English literals in the
//   same positions (`/^Summary:/`, `'proposed'`, `startsWith('Revised')`) and Dutch text outside those positions (error
//   messages, template literals, comments) are not parser literals.
//   .kit/parser-keywords.json: { "version": 1, "entries": [ { "literal": string, "file": string, "class": string } ] }
//   with `class` one of document, github, report, config, cli. Violations, in the template only (`inTemplate`):
//     `<file>: Dutch parser literal "<literal>" is not in .kit/parser-keywords.json`    found but not listed for that file
//     `<file>: Dutch parser literal "<literal>" ... listed but no longer in <file>`     listed for that file but not found
//                                                                                       (also when the file is gone)
//     `parser keywords: .kit/parser-keywords.json missing | not valid JSON | not version 1`   one file-level violation
//   Not the template: [] (and [] from parserKeywordsViolations without throwing); parserLiterals is not guarded.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { strict } from '../../scripts/kit/ratchet.mjs';
import { GATES_APP, GATES_TEMPLATE } from '../rails/repo-kit.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/parser-keywords.mjs');
const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion/parser-keywords');
const KEYWORDS = '.kit/parser-keywords.json';
const PARSER = 'scripts/kit/parser.mjs';

interface Violation {
  key: string;
  message: string;
}
interface Literal {
  file: string;
  literal: string;
}
interface ParserKeywordsModule {
  parserLiterals: (root: string) => Literal[] | Promise<Literal[]>;
  parserKeywordsViolations: (root: string) => Violation[] | Promise<Violation[]>;
}

async function load(): Promise<ParserKeywordsModule> {
  expect(
    existsSync(MODULE),
    'scripts/kit/parser-keywords.mjs does not exist yet (spec english-conversion-tools part F)',
  ).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
  for (const name of ['parserLiterals', 'parserKeywordsViolations'])
    expect(typeof mod[name], `parser-keywords.mjs does not export ${name}`).toBe('function');
  return unsafeCast<ParserKeywordsModule>(mod, 'shape checked above');
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');

interface Setup {
  gates?: string;
  /** Published path to fixture name; the fixture is copied there. */
  files?: Record<string, string>;
  /** Fixture name or literal text of .kit/parser-keywords.json; null or absent: no file. */
  keywords?: { fixture: string } | { text: string } | null;
}

function repo(setup: Setup = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'parser-keywords-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), setup.gates ?? GATES_TEMPLATE);
  for (const [filePath, name] of Object.entries(setup.files ?? {})) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), fixture(name));
  }
  const keywords = setup.keywords ?? null;
  if (keywords !== null) {
    mkdirSync(path.join(dir, '.kit'), { recursive: true });
    writeFileSync(path.join(dir, KEYWORDS), 'fixture' in keywords ? fixture(keywords.fixture) : keywords.text);
  }
  return dir;
}

async function run(root: string): Promise<Violation[]> {
  const mod = await load();
  return await mod.parserKeywordsViolations(root);
}
async function literals(root: string): Promise<Literal[]> {
  const mod = await load();
  return await mod.parserLiterals(root);
}

const notListed = (file: string, literal: string): string =>
  `${file}: Dutch parser literal "${literal}" is not in ${KEYWORDS}`;
const messages = (violations: readonly Violation[]): string[] => violations.map((v) => v.message).toSorted();

describe('english-conversion-tools/AC-18: parser literals', () => {
  test('english-conversion-tools/AC-18: a regex, a Set member and a startsWith argument are each found, English ones are not', async () => {
    const dir = repo({ files: { [PARSER]: 'all.mjs.txt' } });
    expect(await literals(dir)).toEqual(
      [
        { file: PARSER, literal: 'Herzien' },
        { file: PARSER, literal: 'Toets:' },
        { file: PARSER, literal: 'goedgekeurd' },
        { file: PARSER, literal: 'voorstel' },
      ].toSorted((x, y) => (x.literal < y.literal ? -1 : 1)),
    );
  });

  test('english-conversion-tools/AC-18: a literal that occurs twice in one file is one literal', async () => {
    const dir = repo({ files: { [PARSER]: 'twice.mjs.txt' } });
    expect(await literals(dir)).toEqual([{ file: PARSER, literal: 'Toets:' }]);
  });

  test('english-conversion-tools/AC-18: English parser literals, Dutch messages and Dutch comments are not parser literals', async () => {
    const dir = repo({ files: { [PARSER]: 'clean.mjs.txt' } });
    expect(await literals(dir)).toEqual([]);
  });
});

describe('english-conversion-tools/AC-18: parser-keywords strict channel', () => {
  test('english-conversion-tools/AC-18: a new /^Toets:/ regex is red until it is listed', async () => {
    const red = repo({ files: { [PARSER]: 'regex.mjs.txt' }, keywords: { fixture: 'keywords-empty.json' } });
    const violations = await run(red);
    expect(violations.map((v) => v.message)).toEqual([notListed(PARSER, 'Toets:')]);
    expect(violations[0]?.key).not.toBe('');
    const green = repo({ files: { [PARSER]: 'regex.mjs.txt' }, keywords: { fixture: 'keywords-toets.json' } });
    expect(await run(green)).toEqual([]);
  });

  test('english-conversion-tools/AC-18: a Dutch member of a constant Set is red until it is listed, the English member never', async () => {
    const red = repo({ files: { [PARSER]: 'set.mjs.txt' }, keywords: { fixture: 'keywords-empty.json' } });
    const violations = await run(red);
    expect(messages(violations)).toEqual([notListed(PARSER, 'goedgekeurd'), notListed(PARSER, 'voorstel')]);
    expect(new Set(violations.map((v) => v.key)).size).toBe(2);
    const green = repo({ files: { [PARSER]: 'set.mjs.txt' }, keywords: { fixture: 'keywords-set.json' } });
    expect(await run(green)).toEqual([]);
  });

  test("english-conversion-tools/AC-18: startsWith('Herzien') is red until it is listed", async () => {
    const red = repo({ files: { [PARSER]: 'starts-with.mjs.txt' }, keywords: { fixture: 'keywords-empty.json' } });
    expect((await run(red)).map((v) => v.message)).toEqual([notListed(PARSER, 'Herzien')]);
    const green = repo({ files: { [PARSER]: 'starts-with.mjs.txt' }, keywords: { fixture: 'keywords-herzien.json' } });
    expect(await run(green)).toEqual([]);
  });

  test('english-conversion-tools/AC-18: a literal listed for another file does not count for this file', async () => {
    const dir = repo({ files: { [PARSER]: 'regex.mjs.txt' }, keywords: { fixture: 'keywords-hooks.json' } });
    expect(messages(await run(dir))).toEqual(
      [
        notListed(PARSER, 'Toets:'),
        `rails/hooks/lib/parser.mjs: Dutch parser literal "Toets:" listed but no longer in rails/hooks/lib/parser.mjs`,
      ].toSorted(),
    );
  });

  test('english-conversion-tools/AC-18: a listed literal that no longer occurs is red', async () => {
    const dir = repo({ files: { [PARSER]: 'clean.mjs.txt' }, keywords: { fixture: 'keywords-toets.json' } });
    const violations = await run(dir);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toMatch(
      /^scripts\/kit\/parser\.mjs: Dutch parser literal "Toets:" .*listed but no longer in scripts\/kit\/parser\.mjs$/,
    );
    expect(violations[0]?.key).not.toBe('');
  });

  test('english-conversion-tools/AC-18: a listed literal of a file that is gone is red as well', async () => {
    const dir = repo({ keywords: { fixture: 'keywords-toets.json' } });
    expect(existsSync(path.join(dir, PARSER))).toBe(false);
    const violations = await run(dir);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toMatch(/"Toets:" .*listed but no longer in scripts\/kit\/parser\.mjs$/);
  });

  test('english-conversion-tools/AC-18: a parser file with only English parser literals and Dutch messages is green', async () => {
    const dir = repo({ files: { [PARSER]: 'clean.mjs.txt' }, keywords: { fixture: 'keywords-empty.json' } });
    expect(await run(dir)).toEqual([]);
  });

  test('english-conversion-tools/AC-18: a Dutch literal is also found under rails/hooks, nested', async () => {
    const dir = repo({
      files: { 'rails/hooks/lib/parser.mjs': 'regex.mjs.txt' },
      keywords: { fixture: 'keywords-empty.json' },
    });
    expect((await run(dir)).map((v) => v.message)).toEqual([notListed('rails/hooks/lib/parser.mjs', 'Toets:')]);
  });

  test('english-conversion-tools/AC-18: files outside scripts/kit/*.mjs and rails/hooks are not scanned', async () => {
    const dir = repo({
      files: {
        'src/web/parser.mjs': 'regex.mjs.txt',
        'test/parser.mjs': 'regex.mjs.txt',
        '.claude/hooks/parser.mjs': 'regex.mjs.txt',
        'scripts/kit/deep/parser.mjs': 'regex.mjs.txt',
      },
      keywords: { fixture: 'keywords-empty.json' },
    });
    expect(await literals(dir)).toEqual([]);
    expect(await run(dir)).toEqual([]);
  });

  test('english-conversion-tools/AC-18: a missing, malformed or other-version keyword file is one file-level violation', async () => {
    const cases: { keywords: { text: string } | null; reason: string }[] = [
      { keywords: null, reason: 'missing' },
      { keywords: { text: '{ "version": 1, "entries": [' }, reason: 'not valid JSON' },
      { keywords: { text: '{ "version": 2, "entries": [] }' }, reason: 'not version 1' },
    ];
    for (const { keywords, reason } of cases) {
      const dir = repo({ files: { [PARSER]: 'clean.mjs.txt' }, keywords });
      expect(messages(await run(dir))).toEqual([`parser keywords: ${KEYWORDS} ${reason}`]);
    }
  });

  test('english-conversion-tools/AC-18: the committed .kit/parser-keywords.json matches the real parsers', async () => {
    expect(existsSync(path.join(ROOT, KEYWORDS)), `${KEYWORDS} is not committed yet`).toBe(true);
    expect(await run(ROOT)).toEqual([]);
    // Reads every parser of the repo: 6 s alone, above the default 15 s in a full gate:fast run on a slow machine.
  }, 60_000);

  test('english-conversion-tools/AC-18: parser-keywords is a strict channel of the ratchet', () => {
    expect(Object.keys(strict)).toContain('parser-keywords');
  });
});

describe('english-conversion-tools/AC-28: not the template', () => {
  test('english-conversion-tools/AC-28: an app with a Dutch literal missing from the keyword file gives no hit and does not throw', async () => {
    const dir = repo({
      gates: GATES_APP,
      files: { [PARSER]: 'all.mjs.txt' },
      keywords: { fixture: 'keywords-empty.json' },
    });
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-tools/AC-28: an app without .kit/parser-keywords.json gives no hit and does not throw', async () => {
    const dir = repo({ gates: GATES_APP, files: { [PARSER]: 'all.mjs.txt' } });
    expect(existsSync(path.join(dir, KEYWORDS))).toBe(false);
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-tools/AC-28: an app with a stale listed literal gives no hit', async () => {
    const dir = repo({
      gates: GATES_APP,
      files: { [PARSER]: 'clean.mjs.txt' },
      keywords: { fixture: 'keywords-toets.json' },
    });
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-tools/AC-28: a directory without gates.json gives no hit and does not throw', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'parser-keywords-'));
    dirs.push(dir);
    mkdirSync(path.join(dir, 'scripts/kit'), { recursive: true });
    writeFileSync(path.join(dir, PARSER), fixture('all.mjs.txt'));
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });
});
