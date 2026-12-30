// Tests for deel B of docs/template/specs/english-conversion-tools.md: the span lexer, the unit extractor, the closed
// exception list and the per-directory count (AC-6, AC-7), and for the check on new Dutch of
// docs/template/specs/english-part-tests-retired.md (AC-1 to AC-16, AC-24, AC-25). The API is pinned in the header of
// check-language-kit.ts. The Dutch data of the first group lives in the fixtures under test/scripts/fixtures/english-conversion/language/ (spec "Rules for every part").
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { GIT_ENV } from '../support/git-env.ts';
import {
  FIXTURES,
  GATES_APP_MIN,
  ROOT,
  tempDir,
  cleanup,
  corpusLines,
  gitOut,
  readJson,
  languageJson,
  loadCheckLanguage,
  loadDetector,
  loadLexer,
  makeRepo,
  runCli,
  type ExceptionEntry,
  type Unit,
} from './check-language-kit.ts';

afterEach(cleanup);

interface ExtractCase {
  kind: Unit['kind'];
  file: string;
  source: string;
  needle: string;
  line: number;
}
interface Samples {
  ts: string;
  tsInline: string;
  md: string;
  json: string;
  sql: string;
  english: string;
  keywordNote: string;
  proseLine: string;
  shortString: string;
  shortEnglishWord: string;
  threeWordString: string;
  testNameInline: string;
  dutchFileName: string;
}
interface ExceptionCase extends ExceptionEntry {
  ext: 'md' | 'json' | 'sql' | 'ts';
}

const samples = unsafeCast<Samples>(languageJson('samples.json'), 'fixture shape');
const extractCases = unsafeCast<ExtractCase[]>(languageJson('extract-cases.json'), 'fixture shape');
const exceptionCases = unsafeCast<ExceptionCase[]>(languageJson('exceptions.json'), 'fixture shape');
const tuple = (from: string, to: string): [string, string] => [from, to];
const total = (counts: Record<string, number>): number => Object.values(counts).reduce((sum, n) => sum + n, 0);
/** One Dutch comment unit per repetition. */
const dutchComments = (n: number): string => samples.ts.repeat(n);
/** What the check finds in the range of a repository: `<file>: +<new texts>` per finding. */
async function found(repo: string): Promise<string[]> {
  const { checkLanguage } = await loadCheckLanguage();
  const result = await checkLanguage(repo);
  expect(result.error).toBeNull();
  return result.findings.map(({ file, fresh }) => `${file}: +${String(fresh.length)}`);
}

describe('english-conversion-tools/AC-6: span lexer and unit extractor', () => {
  test('english-conversion-tools/AC-6: the lexer emits comments, strings, regexes and template parts with their line', async () => {
    const { lexSpans } = await loadLexer();
    const source = [
      '// first',
      "const a = 'x // not a comment';",
      '/* block',
      '   two */',
      'const re = /https?:\\/\\//;',
      'const t = `head ${a} tail`;',
      '',
    ].join('\n');
    const spans = lexSpans(source, { file: 'example.ts' });
    expect(spans.map((span) => `${span.kind}@${String(span.line)}`)).toEqual([
      'comment@1',
      'string@2',
      'comment@3',
      'regex@5',
      'template@6',
      'template@6',
    ]);
    expect(spans[0]?.text.trim()).toBe('first');
    expect(spans[1]?.text).toBe('x // not a comment');
    expect(spans[2]?.text).toContain('block');
    expect(spans[2]?.text).toContain('two');
    expect(spans[3]?.text).toContain('https');
    expect(spans[4]?.text).toBe('head ');
    expect(spans[5]?.text).toBe(' tail');
  });

  test('english-conversion-tools/AC-6: the lexer emits JSX text only for tsx files', async () => {
    const { lexSpans } = await loadLexer();
    const source = 'export const a = <p>Hello there</p>;\n';
    const spans = lexSpans(source, { file: 'example.tsx' });
    const jsx = spans.filter((span) => span.kind === 'jsxText');
    expect(jsx.map((span) => span.text.trim())).toEqual(['Hello there']);
    expect(jsx[0]?.line).toBe(1);
  });

  test.each(extractCases.map((item) => [item.kind, item] as const))(
    'english-conversion-tools/AC-6: a Dutch %s is reported with its kind and line',
    async (_kind, item) => {
      const mod = await loadCheckLanguage();
      const units = mod.extractUnits(item.file, item.source);
      const hit = units.find((unit) => unit.text.includes(item.needle));
      expect(hit, `no unit contains "${item.needle}"; units: ${JSON.stringify(units)}`).toBeDefined();
      expect(hit?.kind).toBe(item.kind);
      expect(hit?.line).toBe(item.line);
      // A unit is reported once: the same text never appears under a second kind.
      expect(units.filter((unit) => unit.text.includes(item.needle))).toHaveLength(1);
    },
  );

  // CommonMark fences as in scripts/kit/markdown.mjs (HEK, closingFence, visibleLines).
  const proseHits = async (source: string) => {
    const mod = await loadCheckLanguage();
    return mod.extractUnits('docs/example.md', source).filter((unit) => unit.text.includes(samples.proseLine));
  };

  test('english-conversion-tools/AC-6: a four-backtick fence holding a three-backtick line keeps everything inside as code', async () => {
    expect(await proseHits(`# Title\n\n\`\`\`\`\n\`\`\`\n${samples.proseLine}\n\`\`\`\`\n`)).toEqual([]);
  });

  test('english-conversion-tools/AC-6: a tilde line inside a backtick fence does not close it', async () => {
    expect(await proseHits(`# Title\n\n\`\`\`\n~~~\n${samples.proseLine}\n\`\`\`\n`)).toEqual([]);
  });

  test('english-conversion-tools/AC-6: a line indented four spaces that starts with a fence is not a fence', async () => {
    const hits = await proseHits(`# Title\n\n    \`\`\`\n\n${samples.proseLine}\n`);
    expect(hits.map((unit) => ({ kind: unit.kind, line: unit.line }))).toEqual([{ kind: 'prose', line: 5 }]);
  });

  test('english-conversion-tools/AC-6: an HTML comment yields no prose unit, on one line or over several', async () => {
    expect(await proseHits(`# Title\n\n<!-- ${samples.proseLine} -->\n`)).toEqual([]);
    expect(await proseHits(`# Title\n\n<!--\n${samples.proseLine}\n-->\n`)).toEqual([]);
  });

  test('english-conversion-tools/AC-6: a fence line inside a multi-line HTML comment is no fence, prose after the comment stays a unit', async () => {
    const hits = await proseHits(`# Title\n\n<!--\n\`\`\`\n-->\n\n${samples.proseLine}\n`);
    expect(hits.map((unit) => unit.line)).toEqual([7]);
  });
});

describe('english-conversion-tools/AC-7: closed exception list and per-directory count', () => {
  test('english-conversion-tools/AC-7: the exception list is frozen and equals the spec array entry by entry', async () => {
    const mod = await loadCheckLanguage();
    expect(Object.isFrozen(mod.EXCEPTIONS), 'EXCEPTIONS is not frozen').toBe(true);
    expect(mod.EXCEPTIONS.map((entry) => ({ path: entry.path, presentOnBase: entry.presentOnBase }))).toEqual(
      exceptionCases.map((entry) => ({ path: entry.path, presentOnBase: entry.presentOnBase })),
    );
  });

  test.each(exceptionCases.map((entry) => [entry.path, entry] as const))(
    'english-conversion-tools/AC-7: for %s only the Dutch file outside the entry is counted',
    async (_path, entry) => {
      const mod = await loadCheckLanguage();
      const sample = samples[entry.ext];
      const isDir = entry.path.endsWith('/');
      const dot = entry.path.lastIndexOf('.');
      const inside = isDir ? `${entry.path}sample.${entry.ext}` : entry.path;
      const outside = isDir
        ? `${entry.path.slice(0, -1)}-other/sample.${entry.ext}`
        : `${entry.path.slice(0, dot)}-copy${entry.path.slice(dot)}`;
      // The parser keyword file must stay readable by the detector when it is the file under test.
      const insideText =
        entry.path === '.kit/parser-keywords.json'
          ? JSON.stringify({ version: 1, entries: [], note: samples.keywordNote })
          : sample;
      const added = isDir ? `${entry.path}new-sample.${entry.ext}` : undefined;
      const repo = makeRepo({
        gates: null,
        base: entry.presentOnBase ? { [inside]: insideText } : {},
        head: {
          write: {
            ...(entry.presentOnBase ? {} : { [inside]: insideText }),
            [outside]: sample,
            ...(added === undefined ? {} : { [added]: sample }),
          },
        },
      });
      const counts = mod.perDirectory(repo);
      // The file inside is never counted; the file outside is; a file added under a `presentOnBase` entry is too.
      const expected = 1 + (entry.presentOnBase && added !== undefined ? 1 : 0);
      expect(total(counts), `counts: ${JSON.stringify(counts)}`).toBe(expected);
    },
  );

  test('english-conversion-tools/AC-7: a directory is the first two path segments and a root file counts under a dot', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      gates: null,
      base: {},
      head: {
        write: {
          'src/web/deep/nested/a.ts': samples.ts,
          'scripts/kit/b.ts': dutchComments(2),
          'README.md': samples.md,
        },
      },
    });
    expect(mod.perDirectory(repo)).toEqual({ 'src/web': 1, 'scripts/kit': 2, '.': 1 });
  });

  test('english-conversion-tools/AC-7: an English file adds nothing to the count', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ gates: null, base: {}, head: { write: { 'src/web/plain.ts': samples.english } } });
    expect(total(mod.perDirectory(repo))).toBe(0);
  });

  test('ui-language/AC-11: the Dutch set files are skipped and the English ones are counted', async () => {
    const mod = await loadCheckLanguage();
    const sets = [
      'src/core/api/mail/texts',
      'src/core/shared/account/mail-texts',
      'src/core/shared/account/validation-texts',
      'src/core/web/copy/account',
      'src/core/web/copy/errors',
      'src/core/web/copy/ui',
      'src/web/copy/errors',
      'src/web/copy/ui',
      'src/web/dev/texts',
    ];
    const written = (language: string): Record<string, string> =>
      Object.fromEntries(sets.map((set) => [`${set}.${language}.ts`, samples.ts]));

    const dutch = makeRepo({ gates: null, base: {}, head: { write: written('nl') } });
    expect(mod.perDirectory(dutch)).toEqual({});
    const english = makeRepo({ gates: null, base: {}, head: { write: written('en') } });
    expect(total(mod.perDirectory(english))).toBe(sets.length);
  });

  // CHANGED (english-conversion-tools/AC-7, shadow adjustment 2026-12-16): a test name counts, a string no longer does (AC-39).
  test('english-conversion-tools/AC-7: a Dutch test name inline in a test/scripts test file is counted', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ gates: null, base: { 'test/scripts/inline.test.ts': samples.testNameInline } });
    expect(mod.perDirectory(repo)['test/scripts']).toBe(1);
  });
});

describe('english-conversion-tools/AC-39: counting rules of the shadow adjustment', () => {
  /** Whether the extractor reports a unit of `kind` that the detector reads as Dutch: guards against a vacuous test. */
  const reportsDutch = async (file: string, source: string, kind: Unit['kind']): Promise<boolean> => {
    const [mod, detector] = await Promise.all([loadCheckLanguage(), loadDetector()]);
    const keywords = detector.readParserKeywords(process.cwd());
    return mod.extractUnits(file, source).some((unit) => unit.kind === kind && detector.isDutch(unit.text, keywords));
  };

  test('english-conversion-tools/AC-39: a Dutch string in a test file is reported but not counted', async () => {
    const file = 'test/scripts/inline.test.ts';
    expect(await reportsDutch(file, samples.tsInline, 'string')).toBe(true);
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ gates: null, base: { [file]: samples.tsInline } });
    expect(total(mod.perDirectory(repo))).toBe(0);
  });

  test.each([['src/web/a.test.tsx'], ['e2e/a.spec.ts'], ['scripts/kit/a.test.mjs'], ['templates/a.test.ts.tmpl']])(
    'english-conversion-tools/AC-39: %s counts as a test file',
    async (file) => {
      const mod = await loadCheckLanguage();
      const repo = makeRepo({ gates: null, base: { [file]: samples.tsInline } });
      expect(total(mod.perDirectory(repo))).toBe(0);
    },
  );

  test('english-conversion-tools/AC-39: a Dutch comment in a test file still counts', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ gates: null, base: { 'test/scripts/note.test.ts': samples.ts } });
    expect(mod.perDirectory(repo)['test/scripts']).toBe(1);
  });

  test('english-conversion-tools/AC-39: a Dutch string of three words outside a test file counts (the limit is two)', async () => {
    const file = 'src/web/three.ts';
    expect(await reportsDutch(file, samples.threeWordString, 'string')).toBe(true);
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ gates: null, base: { [file]: samples.threeWordString } });
    expect(mod.perDirectory(repo)['src/web']).toBe(1);
  });

  test('english-conversion-tools/AC-39: a long Dutch string outside a test file still counts', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ gates: null, base: { 'src/web/message.ts': samples.tsInline } });
    expect(mod.perDirectory(repo)['src/web']).toBe(1);
  });

  test.each([
    ['a Dutch string of two words', 'shortString'],
    ['an English word the detector reads as Dutch', 'shortEnglishWord'],
  ] as const)('english-conversion-tools/AC-39: %s is reported but not counted', async (_label, key) => {
    const file = 'src/web/short.ts';
    expect(await reportsDutch(file, samples[key], 'string')).toBe(true);
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ gates: null, base: { [file]: samples[key] } });
    expect(total(mod.perDirectory(repo))).toBe(0);
  });

  test('english-conversion-tools/AC-39: a Dutch file name is reported as a path unit but not counted', async () => {
    const file = `src/web/${samples.dutchFileName}.ts`;
    expect(await reportsDutch(file, samples.english, 'path')).toBe(true);
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ gates: null, base: { [file]: samples.english } });
    expect(total(mod.perDirectory(repo))).toBe(0);
  });

  // CHANGED (english-part-tests-retired, ADR 0132): the check reports per file, no longer per directory.
  // CHANGED (ui-language/AC-11): the excepted path is the Dutch set file, no longer the whole copy directory.
  test('english-conversion-tools/AC-39: the check applies the same rules to a range', async () => {
    const repo = makeRepo({
      base: {},
      head: {
        write: {
          'test/scripts/new.test.ts': samples.tsInline,
          'src/web/short.ts': samples.shortEnglishWord,
          [`src/web/${samples.dutchFileName}.ts`]: samples.english,
          'src/web/copy/errors.nl.ts': samples.tsInline,
          'src/api/note.ts': samples.ts,
        },
      },
    });
    expect(await found(repo)).toEqual(['src/api/note.ts: +1']);
  });
});

// REMOVED with owner approval (ADR 0132, 27 December 2026): english-conversion-tools/AC-8, AC-24 and AC-25, the shadow
// runner per directory. english-part-tests-retired/AC-1 to AC-16 and AC-24 below cover the check that replaced it.

// Part A of docs/template/specs/english-conversion-comments.md: comment units for `.sql`, the `#` files, `.css` and
// `.html` (AC-5, AC-29; "Check rules" rules 6 and 7). Dutch samples in fixtures/english-conversion/language/comment-samples.json.
interface CommentSamples {
  dutchHash: string;
  englishHash: string;
  dutchSql: string;
  englishSql: string;
  dutchCss: string;
  englishCss: string;
  dutchHtml: string;
  englishHtml: string;
}
const commentSamples = unsafeCast<CommentSamples>(languageJson('comment-samples.json'), 'fixture shape');
const lines = (...items: string[]): string => `${items.join('\n')}\n`;
const workflow = (comment: string): string => lines(comment, 'name: check', 'on: push');
const pgtap = (comment: string): string => lines('select plan(1);', comment, "select ok(true, 'rows');");

/** Every file type of rules 6 and 7 with a sample holding two comment blocks, on lines 1 and 4. */
const COMMENT_FILES: [string, string][] = [
  ['db/tests/a.sql', lines('-- one', '-- one more', 'select 1;', '-- two')],
  ['.github/workflows/ci.yml', lines('# one', '# one more', 'name: ci', '# two')],
  ['compose.yaml', lines('# one', '# one more', 'services: {}', '# two')],
  ['scripts/a.sh', lines('# one', '# one more', 'echo hi', '# two')],
  ['mise.toml', lines('# one', '# one more', '[tools]', '# two')],
  ['db/docker/Dockerfile', lines('# one', '# one more', 'FROM x', '# two')],
  ['db/docker/postgresql.conf', lines('# one', '# one more', 'a = 1', '# two')],
  ['.gitignore', lines('# one', '# one more', 'dist/', '# two')],
  ['.gitattributes', lines('# one', '# one more', '*.sh text', '# two')],
  ['.dockerignore', lines('# one', '# one more', 'dist', '# two')],
  ['.prettierignore', lines('# one', '# one more', 'dist', '# two')],
  ['.editorconfig', lines('; one', '; one more', 'root = true', '# two')],
  ['.env.example', lines('# one', '# one more', 'PORT=1', '# two')],
  ['.git-blame-ignore-revs', lines('# one', '# one more', '0123456789abcdef0123456789abcdef01234567', '# two')],
  ['src/web/styles/a.css', lines('/* one', '   one more */', 'a { b: c; }', '/* two */')],
  ['src/web/index.html', lines('<!-- one', '     one more -->', '<p>x</p>', '<!-- two -->')],
];

describe('english-conversion-comments/AC-5: comment units for .sql and the `#` files', () => {
  test('english-conversion-comments/AC-5: the Dutch samples are Dutch and their translations English (precondition)', async () => {
    const { isDutch, isEnglish } = await loadDetector();
    const { dutchHash, dutchSql, dutchCss, dutchHtml, englishHash, englishSql, englishCss, englishHtml } =
      commentSamples;
    for (const dutch of [dutchHash, dutchSql, dutchCss, dutchHtml]) expect(isDutch(dutch, []), dutch).toBe(true);
    for (const english of [englishHash, englishSql, englishCss, englishHtml])
      expect(isEnglish(english, []), english).toBe(true);
  });

  test.each(COMMENT_FILES)(
    'english-conversion-comments/AC-5: %s yields one comment unit per comment block',
    async (file, source) => {
      const mod = await loadCheckLanguage();
      const units = mod.extractUnits(file, source).filter((unit) => unit.kind === 'comment');
      expect(
        units.map((unit) => unit.line),
        JSON.stringify(units),
      ).toEqual([1, 4]);
      expect(units[0]?.text).toContain('one more');
      expect(units[1]?.text.trim()).toBe('two');
    },
  );

  test('english-conversion-comments/AC-5: a .sql file keeps its string units next to its comment units', async () => {
    const mod = await loadCheckLanguage();
    const units = mod.extractUnits('db/tests/a.sql', lines("select 'abc';", '-- note'));
    expect(units.filter((unit) => unit.kind !== 'path').map((unit) => `${unit.kind}:${unit.text.trim()}`)).toEqual([
      'string:abc',
      'comment:note',
    ]);
  });

  test('english-conversion-comments/AC-5: perDirectory reads a .yml file and counts its Dutch comment', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      gates: null,
      base: {},
      head: { write: { '.github/workflows/ci.yml': workflow(commentSamples.dutchHash) } },
    });
    expect(mod.perDirectory(repo)['.github/workflows']).toBe(1);
  });

  // CHANGED (english-part-tests-retired, ADR 0132): the cases on a range expect the finding per file.
  test('english-conversion-comments/AC-5: a branch that changes no comment reports nothing', async () => {
    const repo = makeRepo({
      base: {
        '.github/workflows/ci.yml': workflow(commentSamples.dutchHash),
        'db/tests/a.sql': pgtap(commentSamples.dutchSql),
      },
      head: {
        write: {
          '.github/workflows/ci.yml': workflow(commentSamples.dutchHash).replace('on: push', 'on: pull_request'),
        },
      },
    });
    expect(await found(repo)).toEqual([]);
  });

  test('english-conversion-comments/AC-5: a changed .yml file that gains a Dutch comment is a finding of 1', async () => {
    const repo = makeRepo({
      base: { '.github/workflows/ci.yml': workflow(commentSamples.englishHash) },
      head: {
        write: { '.github/workflows/ci.yml': `${commentSamples.dutchHash}\n${workflow(commentSamples.englishHash)}` },
      },
    });
    expect(await found(repo)).toEqual(['.github/workflows/ci.yml: +1']);
  });

  test('english-conversion-comments/AC-5: a changed .sql file that gains a Dutch comment is a finding of 1', async () => {
    const repo = makeRepo({
      base: { 'db/tests/a.sql': pgtap(commentSamples.englishSql) },
      head: { write: { 'db/tests/a.sql': `${commentSamples.dutchSql}\n${pgtap(commentSamples.englishSql)}` } },
    });
    expect(await found(repo)).toEqual(['db/tests/a.sql: +1']);
  });

  test('english-conversion-comments/AC-5: a translated Dutch comment lowers its directory and is not reported', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      base: {
        '.github/workflows/ci.yml': workflow(commentSamples.dutchHash),
        'db/tests/a.sql': pgtap(commentSamples.dutchSql),
      },
      head: {
        write: {
          '.github/workflows/ci.yml': workflow(commentSamples.englishHash),
          'db/tests/a.sql': pgtap(commentSamples.englishSql),
        },
      },
    });
    expect(await found(repo)).toEqual([]);
    const before = mod.perDirectory(repo, { ref: 'refs/remotes/origin/main' });
    const after = mod.perDirectory(repo, { ref: 'HEAD' });
    expect(before).toMatchObject({ '.github/workflows': 1, 'db/tests': 1 });
    expect(after['.github/workflows'] ?? 0).toBe(0);
    expect(after['db/tests'] ?? 0).toBe(0);
  });
});

describe('english-conversion-comments/AC-29: comment units for .css and .html', () => {
  test('english-conversion-comments/AC-29: a .css and an .html file yield one comment unit per comment', async () => {
    const mod = await loadCheckLanguage();
    const css = lines('/* one */', 'a { content: "/* not */"; }', '/* two */');
    const html = lines('<!-- one -->', '<script>', '  // two', '</script>', '<style>/* three */</style>');
    const commentLines = (file: string, source: string): number[] =>
      mod.extractUnits(file, source).flatMap((unit) => (unit.kind === 'comment' ? [unit.line] : []));
    expect(commentLines('src/web/styles/a.css', css)).toEqual([1, 3]);
    expect(commentLines('src/web/index.html', html)).toEqual([1, 3, 5]);
  });

  // CHANGED (english-part-tests-retired, ADR 0132): the finding is per file.
  test('english-conversion-comments/AC-29: a Dutch comment added to a .css file is a finding', async () => {
    const rule = ':root { --accent: #0a7; }';
    const repo = makeRepo({
      base: { 'src/web/styles/theme.css': lines(commentSamples.englishCss, rule) },
      head: { write: { 'src/web/styles/theme.css': lines(commentSamples.englishCss, commentSamples.dutchCss, rule) } },
    });
    expect(await found(repo)).toEqual(['src/web/styles/theme.css: +1']);
  });

  test('english-conversion-comments/AC-29: a Dutch comment added to an .html file is a finding', async () => {
    const repo = makeRepo({
      base: { 'src/web/index.html': lines(commentSamples.englishHtml, '<p>x</p>') },
      head: {
        write: { 'src/web/index.html': lines(commentSamples.englishHtml, commentSamples.dutchHtml, '<p>x</p>') },
      },
    });
    expect(await found(repo)).toEqual(['src/web/index.html: +1']);
  });
});

// Part A of docs/template/specs/english-conversion-strings.md, check rule 6 (AC-6): `string` units for the `#` files and
// for `.tmpl` files by the type before `.tmpl`. Dutch samples: fixtures/english-conversion/language/dutch/strings.txt and
// fixtures/english-conversion/strings-tools/samples.json (D14).
const dutchStrings = corpusLines('dutch', 'strings.txt');
const toolSamples = unsafeCast<{ heading: string }>(
  readJson(path.join(FIXTURES, 'strings-tools/samples.json')),
  'fixture shape',
);
const nlEcho = dutchStrings[1] ?? '';
const nlValue = dutchStrings[4] ?? '';
const nlRun = dutchStrings[9] ?? '';
const nlBody = dutchStrings[12] ?? '';

/** The units of a file (without its path unit) whose text holds `needle`. */
async function unitsHolding(file: string, source: string, needle: string): Promise<Unit[]> {
  const mod = await loadCheckLanguage();
  const found = mod.extractUnits(file, source).filter((unit) => unit.kind !== 'path' && unit.text.includes(needle));
  return found;
}

/** The one unit of a file that holds `needle`, with its kind and line. */
async function oneUnit(file: string, source: string, needle: string): Promise<{ kind: string; line: number }[]> {
  const found = await unitsHolding(file, source, needle);
  return found.map((unit) => ({ kind: unit.kind, line: unit.line }));
}

const SHELL = lines(
  '#!/usr/bin/env bash',
  '# Builds the app.',
  `echo "${nlEcho}"`,
  `MESSAGE='${nlValue}'`,
  'cat <<EOF',
  nlRun,
  'EOF',
);
const WORKFLOW = lines(
  'name: ci',
  'on: push',
  'jobs:',
  '  check:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  `      - name: ${nlValue}`,
  '        run: |',
  `          echo "${nlRun}"`,
  '          pnpm test',
);

describe('english-conversion-strings/AC-6: string units for the `#` files and templates', () => {
  test('english-conversion-strings/AC-6: the samples are Dutch (precondition)', async () => {
    const { isDutch } = await loadDetector();
    for (const sample of [nlEcho, nlValue, nlRun, nlBody, toolSamples.heading])
      expect(isDutch(sample, []), sample).toBe(true);
  });

  test('english-conversion-strings/AC-6: a Dutch echo argument of a .sh file is a string unit on its line', async () => {
    expect(await oneUnit('scripts/kit/build.sh', SHELL, nlEcho)).toEqual([{ kind: 'string', line: 3 }]);
  });

  test('english-conversion-strings/AC-6: a Dutch quoted value of a .sh file is a string unit on its line', async () => {
    expect(await oneUnit('scripts/kit/build.sh', SHELL, nlValue)).toEqual([{ kind: 'string', line: 4 }]);
  });

  test('english-conversion-strings/AC-6: a Dutch here-document body of a .sh file is one string unit', async () => {
    const found = await oneUnit('scripts/kit/build.sh', SHELL, nlRun);
    expect(found.map((unit) => unit.kind)).toEqual(['string']);
  });

  test('english-conversion-strings/AC-6: a Dutch YAML value is a string unit on its line', async () => {
    expect(await oneUnit('.github/workflows/ci.yml', WORKFLOW, nlValue)).toEqual([{ kind: 'string', line: 7 }]);
  });

  test('english-conversion-strings/AC-6: a Dutch string in a `run:` body is read as shell and is one string unit', async () => {
    expect(await oneUnit('.github/workflows/ci.yml', WORKFLOW, nlRun)).toEqual([{ kind: 'string', line: 9 }]);
  });

  test('english-conversion-strings/AC-6: a Dutch heading of spec.md.tmpl is a Markdown unit', async () => {
    const source = lines('# {{title}}', '', `## ${toolSamples.heading}`, '', 'Status: draft');
    const found = await unitsHolding('scripts/kit/templates/spec.md.tmpl', source, toolSamples.heading);
    expect(found.map((unit) => unit.line)).toEqual([3]);
    expect(['prose', 'string']).toContain(found[0]?.kind);
  });

  test('english-conversion-strings/AC-6: a Dutch string of route.ts.tmpl is a code string unit', async () => {
    const source = lines('// Route of the resource.', `export const message = '${nlBody}';`);
    expect(await oneUnit('scripts/kit/templates/route.ts.tmpl', source, nlBody)).toEqual([{ kind: 'string', line: 2 }]);
  });

  // CHANGED (english-part-tests-retired, ADR 0132): the finding is per file.
  test('english-conversion-strings/AC-6: a Dutch value added to a changed .sh file is a finding', async () => {
    const base = lines('#!/usr/bin/env bash', 'echo "Building the app"');
    const repo = makeRepo({
      base: { 'scripts/kit/build.sh': base },
      head: { write: { 'scripts/kit/build.sh': `${base}MESSAGE="${nlValue}"\n` } },
    });
    expect(await found(repo)).toEqual(['scripts/kit/build.sh: +1']);
  });

  test('english-conversion-strings/AC-6: a changed .sh file whose Dutch echo was already there raises nothing (both sides counted alike)', async () => {
    const base = lines('#!/usr/bin/env bash', `echo "${nlEcho}"`, 'exit 0');
    const repo = makeRepo({
      base: { 'scripts/kit/build.sh': base },
      head: { write: { 'scripts/kit/build.sh': base.replace('exit 0', 'exit 1') } },
    });
    expect(await found(repo)).toEqual([]);
  });
});

// Check rule 6 of docs/template/specs/english-conversion-strings.md for `.sql`: the `string` units are exactly the '…'
// literals outside comments (`''` decoded to `'`), also inside dollar-quoted bodies, where comments are skipped too.
describe('english-conversion-strings/AC-6: string units of a .sql file skip comments', () => {
  /** The `string` units of a `.sql` file as text and line. */
  async function sqlStrings(source: string): Promise<{ text: string; line: number }[]> {
    const mod = await loadCheckLanguage();
    return mod
      .extractUnits('db/tests/a.sql', source)
      .flatMap((unit) => (unit.kind === 'string' ? [{ text: unit.text, line: unit.line }] : []));
  }

  test('english-conversion-strings/AC-6: an apostrophe in a top-level `--` comment does not shift the .sql string units', async () => {
    const source = lines("-- a code owner's review", "select 'a',", "  'b';");
    expect(await sqlStrings(source)).toEqual([
      { text: 'a', line: 2 },
      { text: 'b', line: 3 },
    ]);
  });

  test('english-conversion-strings/AC-6: an apostrophe in a `/* */` block comment does not shift the .sql string units', async () => {
    const source = lines("/* it's */", "select 'a', 'b';");
    expect(await sqlStrings(source)).toEqual([
      { text: 'a', line: 2 },
      { text: 'b', line: 2 },
    ]);
  });

  test('english-conversion-strings/AC-6: a comment inside a dollar-quoted body is skipped, its literals stay units', async () => {
    const dollar = lines(
      'create function f() returns text language plpgsql as $$',
      'begin',
      "  -- don't",
      "  return 'x';",
      'end',
      '$$;',
      "select 'y';",
    );
    expect(await sqlStrings(dollar)).toEqual([
      { text: 'x', line: 4 },
      { text: 'y', line: 7 },
    ]);
    const tagged = lines(
      'create function g() returns text language plpgsql as $body$',
      "  /* it's */",
      "  begin return 'x'; end",
      '$body$;',
      "select 'y';",
    );
    expect(await sqlStrings(tagged)).toEqual([
      { text: 'x', line: 3 },
      { text: 'y', line: 5 },
    ]);
  });

  test('english-conversion-strings/AC-6: a doubled quote in a .sql literal decodes and an empty literal is a unit', async () => {
    expect(await sqlStrings(lines("select 'it''s', '';"))).toEqual([
      { text: "it's", line: 1 },
      { text: '', line: 1 },
    ]);
  });
});

// --- the check on new Dutch (spec english-part-tests-retired, ADR 0132) ---------------------------------------------------
// Dutch sample sentences live in strings of this test file, which the check does not count.
type Run = ReturnType<typeof runCli>;
const PR = { GITHUB_EVENT_NAME: 'pull_request' };

/** The CLI with only the environment that `env` names: the job around this test has its own event name and PR body. */
function cli(repo: string, args: readonly string[], env: Readonly<Record<string, string>>): Run {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-language-cli.mjs'), ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...GIT_ENV, PATH: process.env['PATH'] ?? '/usr/bin:/bin', HOME: repo, ...env },
    timeout: 60_000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/** `pnpm check:language` on a pull request, with this PR body. */
const check = (repo: string, body?: string): Run => cli(repo, [], body === undefined ? PR : { ...PR, PR_BODY: body });
const finding = (file: string, added: number, gone: number): string =>
  `check:language: ${file}: ${String(added)} new Dutch text(s), ${String(gone)} gone`;
const ASK =
  'check:language: write it in English, or name why it stays in the PR body on a line that starts with Dutch-kept: and gives the reason';
const WARNING = '⚠ check:language: new Dutch in docs/a.md; pnpm check:language lists it';
const DECLARED = 'check:language: the PR body declares it with a Dutch-kept: line';
const outputLines = (run: Run): string[] => run.output.split('\n');
const findingLines = (run: Run): string[] => outputLines(run).filter((line) => line.includes(' new Dutch text(s), '));
/** The listed texts of one file as `<line> <text>`. */
const listed = (run: Run, file: string): string[] =>
  outputLines(run).flatMap((line) => {
    if (!line.startsWith(`  ${file}:`)) return [];
    const match = /^(\d+): (.*)$/.exec(line.slice(file.length + 3));
    return match === null ? [line] : [`${match[1] ?? ''} ${(match[2] ?? '').trim()}`];
  });

/** Red on a pull request with exactly these findings (in any order) and the ask once. */
function expectFindings(run: Run, findings: readonly string[]): void {
  expect(findingLines(run).toSorted(), run.output).toEqual(findings.toSorted());
  expect(
    outputLines(run).filter((line) => line === ASK),
    run.output,
  ).toHaveLength(1);
  expect(run.status, run.output).toBe(1);
}

/** Green with the clean line; `changed` is the number of changed files when the case pins it. */
function expectClean(run: Run, changed?: number): void {
  const count = changed === undefined ? String.raw`\d+` : String(changed);
  const line = String.raw`^✓ check:language: no new Dutch in ${count} changed file\(s\)$`;
  expect(run.output).toMatch(new RegExp(line, 'm'));
  expect(findingLines(run), run.output).toEqual([]);
  expect(run.status, run.output).toBe(0);
}

const NL_A = 'De eigenaar keurt elke wijziging goed voordat de samenvoeging plaatsvindt.';
const NL_A_EDITED = 'De eigenaar keurt elke wijziging eerst goed voordat de samenvoeging plaatsvindt.';
const NL_B = 'Het bestand wordt niet gelezen als de controle al klaar is.';
const NL_C = 'Deze regel geldt ook voor de nieuwe mappen van het project.';
const NL_D = 'Wij zetten hier de lijst met alle meldingen die nog niet zijn opgelost.';

/** A Markdown page: an English heading, one paragraph per text and English filler, so a rename stays a rename. */
const page = (...texts: string[]): string =>
  `${['# Notes', ...texts, 'The first filler paragraph stays as it is.', 'The second filler paragraph stays too.'].join('\n\n')}\n`;
/** A repository with one new Dutch paragraph in docs/a.md, on line 3. */
const addsDutch = (options: { origin?: boolean; gates?: string | null } = {}): string =>
  makeRepo({ ...options, base: { 'docs/a.md': page() }, head: { write: { 'docs/a.md': page(NL_A) } } });

describe('english-part-tests-retired/AC-1: a new Dutch text is red on a pull request', () => {
  test('english-part-tests-retired/AC-1: the samples are Dutch for the detector (precondition)', async () => {
    const { isDutch } = await loadDetector();
    for (const text of [NL_A, NL_A_EDITED, NL_B, NL_C, NL_D]) expect(isDutch(text, []), text).toBe(true);
  });

  test.each([
    ['docs/a.md', ['# Notes\n\nShort page.\n', `# Notes\n\n${NL_A}\n`], 3],
    ['src/a.ts', ['export const a = 1;\n', `export const a = 1;\n\n// ${NL_A}\nexport const b = 2;\n`], 3],
    ['scripts/a.mjs', ['const a = 1;\n', `const a = 1;\nconsole.log('${NL_A}');\n`], 2],
  ])(
    'english-part-tests-retired/AC-1: %s names file, line, text and counts',
    (file, [before = '', after = ''], line) => {
      const run = check(makeRepo({ base: { [file]: before }, head: { write: { [file]: after } } }));
      expectFindings(run, [finding(file, 1, 0)]);
      expect(listed(run, file)).toEqual([`${String(line)} ${NL_A}`]);
    },
  );

  test('english-part-tests-retired/AC-1: both counts, every new text of a file, and the ask once for two files', () => {
    const repo = makeRepo({
      base: { 'docs/a.md': page(NL_A), 'docs/b.md': page() },
      head: { write: { 'docs/a.md': page(NL_B, NL_C), 'docs/b.md': page(NL_D) } },
    });
    const run = check(repo);
    expectFindings(run, [finding('docs/a.md', 2, 1), finding('docs/b.md', 1, 0)]);
    expect(listed(run, 'docs/a.md')).toEqual([`3 ${NL_B}`, `5 ${NL_C}`]);
    expect(listed(run, 'docs/b.md')).toEqual([`3 ${NL_D}`]);
  });

  test('english-part-tests-retired/AC-1: a second copy of an existing Dutch text is new', () => {
    const repo = makeRepo({ base: { 'docs/a.md': page(NL_A) }, head: { write: { 'docs/a.md': page(NL_A, NL_A) } } });
    expectFindings(check(repo), [finding('docs/a.md', 1, 0)]);
  });

  test('english-part-tests-retired/AC-1: a control character is escaped and a line break stays on one line', () => {
    const repo = makeRepo({
      base: { 'docs/a.md': page(), 'docs/b.md': page() },
      head: { write: { 'docs/a.md': page(`${NL_A} \u001b[31m`), 'docs/b.md': page(`${NL_B}\n${NL_C}`) } },
    });
    const run = check(repo);
    expectFindings(run, [finding('docs/a.md', 1, 0), finding('docs/b.md', 1, 0)]);
    expect(run.output).not.toContain('\u001b');
    expect(listed(run, 'docs/a.md')).toHaveLength(1);
    expect(listed(run, 'docs/a.md')[0]).toMatch(/\\(u001b|u\{1b\}|x1b|e)\[31m/i);
    expect(listed(run, 'docs/b.md')).toHaveLength(1);
    expect(listed(run, 'docs/b.md')[0]).toContain(NL_B);
    expect(listed(run, 'docs/b.md')[0]).toContain(NL_C);
  });

  test('english-part-tests-retired/AC-1: a text of more than 160 characters is cut', () => {
    const long = [NL_A, NL_B, NL_C, NL_D].join(' ');
    const repo = makeRepo({ base: { 'docs/a.md': page() }, head: { write: { 'docs/a.md': page(long) } } });
    const run = check(repo);
    expectFindings(run, [finding('docs/a.md', 1, 0)]);
    const shown = (listed(run, 'docs/a.md')[0] ?? '').replace(/^3 /, '');
    expect(shown.length).toBeLessThanOrEqual(160);
    expect(shown.length).toBeGreaterThanOrEqual(150);
    expect(long.startsWith(shown.slice(0, 150))).toBe(true);
  });
});

describe('english-part-tests-retired/AC-1: a path that git would quote', () => {
  test('english-part-tests-retired/AC-1: a changed file with a non-ASCII name is checked', () => {
    const repo = makeRepo({ base: {}, head: { write: { 'docs/café.md': page(NL_A) } } });
    expectFindings(check(repo), [finding('docs/café.md', 1, 0)]);
  });
});

describe('english-part-tests-retired/AC-2: an edit within a Dutch text stays allowed', () => {
  test('english-part-tests-retired/AC-2: an edited Dutch paragraph that stays Dutch is no finding', () => {
    const repo = makeRepo({ base: { 'docs/a.md': page(NL_A) }, head: { write: { 'docs/a.md': page(NL_A_EDITED) } } });
    expectClean(check(repo), 1);
  });
});

describe('english-part-tests-retired/AC-3: a moved text is no finding', () => {
  test('english-part-tests-retired/AC-3: a text that moves to another changed file, in neither file', () => {
    const repo = makeRepo({
      base: { 'docs/old.md': page(NL_A, NL_B), 'docs/new.md': page() },
      head: { write: { 'docs/old.md': page(NL_B), 'docs/new.md': page(NL_A) } },
    });
    expectClean(check(repo), 2);
  });

  test('english-part-tests-retired/AC-3: a text that moves out of a deleted file', () => {
    const repo = makeRepo({
      base: { 'docs/gone.md': `${NL_A}\n`, 'docs/new.md': page() },
      head: { write: { 'docs/new.md': page(NL_A) }, remove: ['docs/gone.md'] },
    });
    expectClean(check(repo));
  });
});

describe('english-part-tests-retired/AC-4: a departed text pays once', () => {
  test('english-part-tests-retired/AC-4: the old file of a moved text that gets another Dutch text is a finding', () => {
    const repo = makeRepo({
      base: { 'docs/old.md': page(NL_A), 'docs/new.md': page() },
      head: { write: { 'docs/old.md': page(NL_B), 'docs/new.md': page(NL_A) } },
    });
    const run = check(repo);
    expectFindings(run, [finding('docs/old.md', 1, 0)]);
    expect(listed(run, 'docs/old.md')).toEqual([`3 ${NL_B}`]);
  });

  test('english-part-tests-retired/AC-4: one departed text does not pay for two new copies', () => {
    const repo = makeRepo({
      base: { 'docs/old.md': page(NL_A), 'docs/x.md': page(), 'docs/y.md': page() },
      head: { write: { 'docs/old.md': page(), 'docs/x.md': page(NL_A), 'docs/y.md': page(NL_A) } },
    });
    const run = check(repo);
    expect(findingLines(run), run.output).toHaveLength(1);
    expect(findingLines(run)[0]).toMatch(/docs\/[xy]\.md: 1 new Dutch text\(s\), 0 gone$/);
    expect(run.status).toBe(1);
  });

  // Rule 4: the file with the most departed texts over new ones pays, so the one that also got a new text keeps its own.
  test.each([
    ['the first path', 'docs/a.md', 'docs/b.md'],
    ['the second path', 'docs/b.md', 'docs/a.md'],
  ])('english-part-tests-retired/AC-4: the file that can pay does, with the new text in %s', (_name, gets, other) => {
    const repo = makeRepo({
      base: { [gets]: page(NL_A), [other]: page(NL_A), 'docs/c.md': page() },
      head: { write: { [gets]: page(NL_B), [other]: page(), 'docs/c.md': page(NL_A) } },
    });
    expectClean(check(repo), 3);
  });

  test('english-part-tests-retired/AC-4: at a tie the move takes the text from the first path', () => {
    const repo = makeRepo({
      base: { 'docs/a.md': page(NL_A), 'docs/b.md': page(NL_A), 'docs/c.md': page() },
      head: { write: { 'docs/a.md': page(NL_B), 'docs/b.md': page(NL_C), 'docs/c.md': page(NL_A) } },
    });
    expectFindings(check(repo), [finding('docs/a.md', 1, 0)]);
  });

  test('english-part-tests-retired/AC-4: the difference is counted again after each move', () => {
    const repo = makeRepo({
      base: { 'docs/a.md': page(NL_A, NL_B), 'docs/b.md': page(NL_A, NL_B), 'docs/c.md': page() },
      head: { write: { 'docs/a.md': page(NL_C), 'docs/b.md': page(NL_D), 'docs/c.md': page(NL_A, NL_B) } },
    });
    expectClean(check(repo), 3);
  });
});

describe('english-part-tests-retired/AC-5: a rename pairs the old name with the new', () => {
  const rename = [tuple('docs/old.md', 'docs/moved.md')];

  test('english-part-tests-retired/AC-5: a renamed Dutch file is no finding', () => {
    const repo = makeRepo({ base: { 'docs/old.md': page(NL_A, NL_B) }, head: { rename } });
    expectClean(check(repo), 1);
  });

  test('english-part-tests-retired/AC-5: a renamed file with one Dutch text added prints only that text', () => {
    const repo = makeRepo({
      base: { 'docs/old.md': page(NL_A, NL_B) },
      head: { rename, write: { 'docs/moved.md': page(NL_A, NL_B, NL_C) } },
    });
    const run = check(repo);
    expectFindings(run, [finding('docs/moved.md', 1, 0)]);
    expect(listed(run, 'docs/moved.md')).toEqual([`7 ${NL_C}`]);
    expect(run.output).not.toContain(NL_A);
  });
});

describe('english-part-tests-retired/AC-6: a Dutch-kept line in the PR body', () => {
  test.each([
    ['on its own line', 'Summary.\n\nDutch-kept: it quotes the message of an older app\n'],
    ['as a list item with CRLF', 'Summary.\r\n- Dutch-kept: it quotes the message of an older app\r\n'],
  ])('english-part-tests-retired/AC-6: with the reason %s the check is green and still lists', (_name, body) => {
    const run = check(addsDutch(), body);
    expect(findingLines(run), run.output).toHaveLength(1);
    expect(findingLines(run)[0]).toContain('docs/a.md: 1 new Dutch text(s), 0 gone');
    expect(listed(run, 'docs/a.md')).toEqual([`3 ${NL_A}`]);
    expect(outputLines(run)).toContain(DECLARED);
    expect(outputLines(run)).not.toContain(ASK);
    expect(run.status, run.output).toBe(0);
  });
});

describe('english-part-tests-retired/AC-7: a line that declares nothing', () => {
  test.each([
    ['without a reason', 'Dutch-kept:\n'],
    ['with the literal placeholder', 'Dutch-kept: <reason>\n'],
    ['inside an HTML comment', '<!--\nDutch-kept: it quotes an older app\n-->\n'],
  ])('english-part-tests-retired/AC-7: a line %s stays red', (_name, body) => {
    const run = check(addsDutch(), body);
    expectFindings(run, [finding('docs/a.md', 1, 0)]);
    expect(run.output).not.toContain(DECLARED);
  });
});

describe('english-part-tests-retired/AC-8: outside a pull request a finding is a notice', () => {
  test.each([
    ['without an event', {}],
    ['on a push', { GITHUB_EVENT_NAME: 'push' }],
  ])('english-part-tests-retired/AC-8: %s the finding is a notice and the exit code is 0', (_name, env) => {
    const run = cli(addsDutch(), [], env);
    expect(findingLines(run), run.output).toHaveLength(1);
    expect(findingLines(run)[0]).toContain('docs/a.md: 1 new Dutch text(s), 0 gone');
    expect(findingLines(run)[0]).toMatch(/^check:language: notice: /);
    expect(listed(run, 'docs/a.md')).toEqual([`3 ${NL_A}`]);
    expect(run.status, run.output).toBe(0);
  });
});

describe('english-part-tests-retired/AC-8: a green run with a finding is still seen', () => {
  test.each([
    ['a notice', { GITHUB_EVENT_NAME: 'push' }],
    ['a declared finding', { ...PR, PR_BODY: 'Dutch-kept: it quotes an older app' }],
  ])(
    'english-part-tests-retired/AC-8: %s has the line that a green gate shows, and the CI summary lists it',
    (_n, env) => {
      const summary = path.join(tempDir('summary-'), 'summary.md');
      const run = cli(addsDutch(), [], { ...env, GITHUB_STEP_SUMMARY: summary });
      expect(outputLines(run)).toContain(WARNING);
      expect(readFileSync(summary, 'utf8')).toContain(`  docs/a.md:3: ${NL_A}`);
      expect(run.status, run.output).toBe(0);
    },
  );

  test('english-part-tests-retired/AC-8: a red run has no such line, its own output is shown', () => {
    expect(check(addsDutch()).output).not.toContain('⚠');
  });
});

describe('english-part-tests-retired/AC-9: without a merge-base the check is red', () => {
  test.each([
    ['on a pull request', PR],
    ['outside a pull request', {}],
  ])('english-part-tests-retired/AC-9: %s it names the base it needs and exits 1', (_name, env) => {
    const run = cli(addsDutch({ origin: false }), [], env);
    expect(run.output).toMatch(/no base.*origin\/main/);
    expect(run.output).not.toContain('✓');
    expect(run.status, run.output).toBe(1);
  });
});

/** A `git` in front of the real one on PATH: `body` runs first, with `$REAL` the real git. */
function gitShim(body: string): string {
  const bin = tempDir('git-shim-');
  const dirsOnPath = (process.env['PATH'] ?? '/usr/bin:/bin').split(':');
  const real = dirsOnPath.map((dir) => path.join(dir, 'git')).find((file) => existsSync(file)) ?? '/usr/bin/git';
  writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nREAL='${real}'\n${body}\nexec "$REAL" "$@"\n`, { mode: 0o755 });
  return `${bin}:${process.env['PATH'] ?? '/usr/bin:/bin'}`;
}

describe('english-part-tests-retired/AC-10: a failing git diff is red', () => {
  const REFUSED = 'fatal: shim refused the diff';

  test.each([
    ['without a line', {}],
    ['with a valid line', { PR_BODY: 'Dutch-kept: a real reason' }],
    ['outside a pull request', { GITHUB_EVENT_NAME: 'push' }],
  ])('english-part-tests-retired/AC-10: %s it exits 1 with the reason', (_name, env) => {
    const failing = gitShim(`for a in "$@"; do if [ "$a" = diff ]; then echo '${REFUSED}' >&2; exit 128; fi; done`);
    const run = cli(addsDutch(), [], { ...PR, ...env, PATH: failing });
    expect(run.output).toContain(REFUSED);
    expect(run.output).not.toContain('✓');
    expect(run.status, run.output).toBe(1);
  });
});

describe('english-part-tests-retired/AC-11: an unreadable blob is red', () => {
  test.each([
    ['at HEAD', 'HEAD'],
    ['at the base', 'refs/remotes/origin/main'],
  ])('english-part-tests-retired/AC-11: a blob missing %s names the file and exits 1, also with a line', (_n, ref) => {
    const repo = addsDutch();
    const sha = gitOut(repo, 'rev-parse', `${ref}:docs/a.md`);
    rmSync(path.join(repo, '.git/objects', sha.slice(0, 2), sha.slice(2)));
    for (const body of [undefined, 'Dutch-kept: a real reason']) {
      const run = check(repo, body);
      expect(run.output).toContain('docs/a.md');
      expect(run.output).not.toContain('✓');
      expect(run.status, run.output).toBe(1);
    }
  });
});

describe('english-part-tests-retired/AC-12: an app has nothing to check', () => {
  test.each([
    ['an app', { gates: GATES_APP_MIN }],
    ['an app without a base', { gates: GATES_APP_MIN, origin: false }],
    ['a repository without gates.json and without a base', { gates: null, origin: false }],
  ])('english-part-tests-retired/AC-12: %s says so and exits 0', (_name, options) => {
    const run = check(addsDutch(options));
    expect(run.output).toMatch(/check:language: .*nothing to check/);
    expect(findingLines(run)).toEqual([]);
    expect(run.status, run.output).toBe(0);
  });
});

/** A git shim that logs each call and what `cat-file` reads from its input. */
const recordingGit = (): string =>
  gitShim(
    [
      'printf \'%s\\n\' "$*" >> "$GIT_LOG"',
      'for a in "$@"; do if [ "$a" = cat-file ]; then tee -a "$GIT_LOG.stdin" | "$REAL" "$@"; exit $?; fi; done',
    ].join('\n'),
  );

describe('english-part-tests-retired/AC-13: only the blobs of changed files, in one git process', () => {
  test('english-part-tests-retired/AC-13: 25 changed files are read by one cat-file --batch', () => {
    const changed = Array.from({ length: 25 }, (_, i) => `docs/c${String(i)}.md`);
    const untouched = Array.from({ length: 5 }, (_, i) => `docs/u${String(i)}.md`);
    const files = (list: readonly string[], text: string): Record<string, string> =>
      Object.fromEntries(list.map((file) => [file, page(text, `Name of the page: ${file}.`)]));
    const repo = makeRepo({
      base: { ...files(changed, NL_A), ...files(untouched, NL_B) },
      head: { write: files(changed, NL_A_EDITED) },
    });
    const log = path.join(tempDir('git-log-'), 'calls');
    expectClean(cli(repo, [], { ...PR, PATH: recordingGit(), GIT_LOG: log }), 25);
    const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean);
    const blobCalls = calls.filter((call) => /(^| )(cat-file|show)( |$)/.test(call));
    expect(blobCalls, calls.join('\n')).toHaveLength(1);
    expect(blobCalls[0]).toMatch(/(^| )cat-file --batch( |$)/);
    const asked = readFileSync(`${log}.stdin`, 'utf8').split('\n').filter(Boolean);
    const sha = (name: string): string => gitOut(repo, 'rev-parse', name);
    const expected = changed.flatMap((file) => [sha(`HEAD:${file}`), sha(`refs/remotes/origin/main:${file}`)]);
    expect([...new Set(asked.map(sha))].toSorted()).toEqual(expected.toSorted());
  }, 60_000);
});

describe('english-part-tests-retired/AC-14: what the check does not count', () => {
  test('english-part-tests-retired/AC-14: excepted files, a string in a test file and a string of two words', () => {
    const repo = makeRepo({
      base: { 'db/migrations/1.sql': 'select 1;\n' },
      head: {
        write: {
          'db/migrations/1.sql': `-- ${NL_A}\nselect 1;\n`,
          'docs/reviews/r.md': page(NL_B),
          'test/x.test.ts': `export const message = '${NL_C}';\n`,
          'src/short.ts': "export const state = 'niet toegestaan';\n",
        },
      },
    });
    expectClean(check(repo));
  });
});

describe('english-part-tests-retired/AC-16: pnpm check:language --count', () => {
  const base = { 'docs/a.md': page(NL_A), 'src/web/b.ts': `// ${NL_B}\n` };

  test('english-part-tests-retired/AC-16: it prints the directories that rose and exits 1', () => {
    const repo = makeRepo({
      base,
      head: { write: { 'docs/a.md': page(NL_A, NL_C), 'scripts/kit/n.mjs': `// ${NL_D}\n` } },
    });
    const run = cli(repo, ['--count'], PR);
    expect(outputLines(run).filter((line) => line.includes(' -> '))).toEqual([
      'docs: 1 -> 2 (Dutch units)',
      'scripts/kit: 0 -> 1 (Dutch units)',
    ]);
    expect(run.status, run.output).toBe(1);
  });

  test('english-part-tests-retired/AC-16: nothing rose gives the totals and exit 0', () => {
    const repo = makeRepo({ base, head: { write: { 'docs/a.md': page(NL_A_EDITED) } } });
    const run = cli(repo, ['--count'], PR);
    expect(run.output).toContain('2 Dutch units at the base, 2 at HEAD');
    expect(run.status, run.output).toBe(0);
  });

  test('english-part-tests-retired/AC-16: without a base it exits 2', () => {
    const run = cli(makeRepo({ origin: false, base }), ['--count'], {});
    expect(run.output).toContain('check:language: no base, run against origin/main');
    expect(run.status, run.output).toBe(2);
  });
});

describe('english-part-tests-retired/AC-24: an excepted file pays for nothing', () => {
  test.each([
    // docs/z.md is on the base, so git pairs no rename with the deleted file.
    [
      'moved out of a deleted excepted file',
      'docs/z.md',
      { write: { 'docs/z.md': page(NL_A) }, remove: ['docs/reviews/x.md'] },
    ],
    [
      'moved out of an excepted file that stays',
      'docs/a.md',
      { write: { 'docs/a.md': page(NL_A), 'docs/reviews/x.md': page() } },
    ],
    ['renamed out of an excepted path', 'docs/a.md', { rename: [tuple('docs/reviews/x.md', 'docs/a.md')] }],
  ])('english-part-tests-retired/AC-24: a text %s is a finding', (_name, file, head) => {
    const repo = makeRepo({ base: { 'docs/reviews/x.md': page(NL_A), 'docs/z.md': page() }, head });
    expectFindings(check(repo), [finding(file, 1, 0)]);
  });
});

describe('english-part-tests-retired/AC-25: test names in templates and behind any modifier', () => {
  const body = ', () => {});\n';
  test.each([
    ['a template with a hole before the text', `test(\`\${name} ${NL_A}\`${body}`],
    ['a template with a hole after the text', `test(\`${NL_A} \${name}\`${body}`],
    ['test.skipIf(…)(…)', `test.skipIf(true)('${NL_A}'${body}`],
    ['it.runIf(…)(…)', `it.runIf(true)('${NL_A}'${body}`],
    ['test.for(…)(…)', `test.for([1])('${NL_A}'${body}`],
    ['describe.concurrent(…)', `describe.concurrent('${NL_A}'${body}`],
    ['test.fails(…)', `test.fails('${NL_A}'${body}`],
    ['two modifiers and a call', `describe.sequential.skipIf(true)('${NL_A}'${body}`],
  ])('english-part-tests-retired/AC-25: %s is a test name and a finding', async (_name, source) => {
    const file = 'test/a.test.ts';
    const mod = await loadCheckLanguage();
    const names = mod.extractUnits(file, source).filter((unit) => unit.kind === 'testName');
    expect(names.map((unit) => unit.text).join(' '), source).toContain(NL_A);
    const run = check(makeRepo({ base: {}, head: { write: { [file]: source } } }));
    expectFindings(run, [finding(file, 1, 0)]);
    expect(listed(run, file)[0]).toContain(NL_A);
  });
});

// Part A of docs/template/specs/english-conversion-identifiers.md, rule 4: names are judged too. The word lists are
// those of this repository; the temporary repository holds a copy, wherever the check reads them from.
const WORD_LISTS = Object.fromEntries(
  ['.kit/language-words.json', '.kit/parser-dutch-words.json'].map((file) => [
    file,
    readFileSync(path.join(ROOT, file), 'utf8'),
  ]),
);
const source = (...items: string[]): string => `${items.join('\n')}\n`;
const namedRepo = (base: Record<string, string>, write: Record<string, string>): string =>
  makeRepo({ base: { ...WORD_LISTS, ...base }, head: { write } });
const nameFinding = (file: string, added: number, gone: number): string =>
  `check:language: ${file}: ${String(added)} new Dutch name(s), ${String(gone)} gone`;
const nameLines = (run: Run): string[] => outputLines(run).filter((line) => line.includes(' new Dutch name(s), '));

/** Red on a pull request with exactly this one name finding, listed with its line and name. */
function expectName(run: Run, file: string, listedName: string): void {
  expect(nameLines(run), run.output).toEqual([nameFinding(file, 1, 0)]);
  expect(listed(run, file), run.output).toEqual([listedName]);
  expect(run.status, run.output).toBe(1);
}

describe('english-conversion-identifiers/AC-8: a new Dutch name of the file itself is red', () => {
  const FILE = 'src/a.ts';
  test.each<[string, string, string]>([
    ['a variable', 'const naam = 1;', 'naam'],
    ['a camelCase variable', 'const userNaam = 1;', 'userNaam'],
    ['a function', 'function lijst() {}', 'lijst'],
    ['a class', 'class Regel {}', 'Regel'],
    ['a type alias', 'type Regel = string;', 'Regel'],
    ['an interface', 'interface Regel {}', 'Regel'],
    ['an enum', 'enum Regel {}', 'Regel'],
    ['an enum member', 'enum Kind {\n  naam,\n}', 'naam'],
    ['a parameter', 'export const f = (naam: string) => 1;', 'naam'],
    ['a renamed destructuring binding', 'const { user: naam } = load();', 'naam'],
    ['a renamed import', "import { user as naam } from './b.ts';", 'naam'],
    ['a property of a type', 'interface Kind {\n  naam: string;\n}', 'naam'],
    ['a method of a class', 'class Kind {\n  lijst() {}\n}', 'lijst'],
  ])('english-conversion-identifiers/AC-8: %s', (_what, declaration, name) => {
    const repo = namedRepo({ [FILE]: source('// Start.') }, { [FILE]: source('// Start.', declaration) });
    // The declared name stands on line 2, or on line 3 for a member written on its own line.
    const line = declaration.includes('\n') ? 3 : 2;
    expectName(check(repo), FILE, `${String(line)} ${name}`);
  });

  test.each([
    { what: 'a JSDoc typedef', added: '/** @typedef {string} Regel */', name: 'Regel', line: 2 },
    { what: 'a JSDoc callback', added: '/** @callback Regel */', name: 'Regel', line: 2 },
    {
      what: 'a JSDoc property',
      added: '/**\n * @typedef {object} Kind\n * @property {string} naam\n */',
      name: 'naam',
      line: 4,
    },
  ])('english-conversion-identifiers/AC-8: $what in .mjs', ({ added, name, line }) => {
    const file = 'src/a.mjs';
    const repo = namedRepo({ [file]: source('// Start.') }, { [file]: source('// Start.', added) });
    // The comment line itself may also count as a Dutch text, so only the name lines are pinned.
    const run = check(repo);
    expect(nameLines(run), run.output).toEqual([nameFinding(file, 1, 0)]);
    expect(listed(run, file), run.output).toContain(`${String(line)} ${name}`);
    expect(run.status, run.output).toBe(1);
  });

  test.each<[string, string, string]>([
    ['a class property', 'class Kind {\n  naam = 1;\n}', 'naam'],
    ['a getter', 'class Kind {\n  get naam() {\n    return 1;\n  }\n}', 'naam'],
    ['a setter', 'class Kind {\n  set naam(value: number) {}\n}', 'naam'],
    ['an exported alias', 'const first = 1;\nexport { first as naam };', 'naam'],
    ['a default import', "import lijst from './d.ts';", 'lijst'],
    ['a namespace import', "import * as naam from './d.ts';", 'naam'],
    ['a type parameter', 'export type Kind<Regel> = Regel;', 'Regel'],
    ['a rest binding', 'const [first, ...lijst] = load();', 'lijst'],
  ])('english-conversion-identifiers/AC-8: %s', (_what, declaration, name) => {
    const repo = namedRepo({ 'src/a.ts': source('// Start.') }, { 'src/a.ts': source('// Start.', declaration) });
    const written = source('// Start.', declaration).split('\n');
    const at = written.findIndex((line) => line.includes(name)) + 1;
    expectName(check(repo), 'src/a.ts', `${String(at)} ${name}`);
  });

  test('english-conversion-identifiers/AC-8: a name in a .tmpl code file counts', () => {
    const file = 'scripts/kit/templates/x.ts.tmpl';
    expectName(check(namedRepo({}, { [file]: source('export const naam = 1;') })), file, '1 naam');
  });

  test('english-conversion-identifiers/AC-8: --units prints all names of a file', () => {
    const file = 'src/a.ts';
    const repo = namedRepo({}, { [file]: source('export const naam = 1;', 'export const first = naam;') });
    const run = cli(repo, ['--units', file], {});
    expect(outputLines(run), run.output).toContain('1 identifier dutch naam');
    expect(outputLines(run), run.output).toContain('2 identifier - first');
  });

  test('english-conversion-identifiers/AC-8: a name in a test file counts, once for two declarations', () => {
    const file = 'test/a.test.ts';
    const repo = namedRepo({}, { [file]: source('export const a = (naam: string) => 1;', 'const naam = 2;') });
    const run = check(repo);
    expect(nameLines(run), run.output).toEqual([nameFinding(file, 1, 0)]);
    expect(run.status, run.output).toBe(1);
  });

  test('english-conversion-identifiers/AC-8: a word only in the list `names` makes a name red', () => {
    const repo = namedRepo({}, { [FILE]: source('export const antwoord = 1;') });
    expectName(check(repo), FILE, '1 antwoord');
  });

  test('english-conversion-identifiers/AC-8: the list `names` holds the seven missed words and no text is judged by it', () => {
    const words = unsafeCast<{ names?: string[] }>(
      readJson(path.join(ROOT, '.kit/language-words.json')),
      'shape of the word file',
    );
    const SEVEN = ['antwoord', 'zend', 'invoer', 'actie', 'klasse', 'rij', 'afronden'];
    expect(words.names).toEqual(expect.arrayContaining(SEVEN));
    const repo = namedRepo({}, { [FILE]: source(`// ${SEVEN.join(' ')}`) });
    expectClean(check(repo));
  });

  // Each exclusion beside a control in another file, so the check is seen judging names in the same run.
  const CONTROL = { 'src/control.ts': source('export const regel = 1;') };
  test.each<[string, Record<string, string>, Record<string, string>]>([
    [
      'a name that moved from another changed file',
      { 'src/b.ts': source('export const keepThis = 1;', 'export const naam = 2;') },
      { 'src/b.ts': source('export const keepThis = 1;'), 'src/c.ts': source('export const naam = 2;') },
    ],
    // CHANGED (english-conversion-identifiers/AC-8, rule 4): a default import is a name the file chooses and is a finding
    // now; only a named import is another file's choice.
    ['a named import', {}, { 'src/c.ts': source("import { naam, lijst } from './b.ts';") }],
    ['a shorthand', {}, { 'src/c.ts': source("import { naam } from './b.ts';", 'export const o = { naam };') }],
    ['an object key', {}, { 'src/c.ts': source('export const o = { naam: 1, lijst: 2 };') }],
    ['`en` as in `validationTextsEn`', {}, { 'src/c.ts': source('export const validationTextsEn = 1;') }],
    ['`op` as in `opMain`', {}, { 'src/c.ts': source('export const opMain = 1;') }],
  ])('english-conversion-identifiers/AC-8: %s is no finding', (_what, base, write) => {
    const repo = namedRepo(base, { ...write, ...CONTROL });
    expectName(check(repo), 'src/control.ts', '1 regel');
  });

  test('english-conversion-identifiers/AC-8: a Dutch-kept line makes a new name green', () => {
    const repo = namedRepo({}, { [FILE]: source('export const naam = 1;') });
    const run = check(repo, 'Dutch-kept: it follows a database column');
    expect(nameLines(run), run.output).toEqual([nameFinding(FILE, 1, 0)]);
    expect(run.status, run.output).toBe(0);
  });
});

describe('english-conversion-identifiers/AC-34: a removed name never hides a new text', () => {
  test('english-conversion-identifiers/AC-34: three Dutch names gone and one Dutch comment added is red', () => {
    const file = 'src/a.ts';
    const repo = namedRepo(
      { [file]: source('export const naam = 1;', 'export const lijst = 2;', 'export const regel = 3;') },
      {
        [file]: source(`// ${NL_A}`, 'export const first = 1;', 'export const second = 2;', 'export const third = 3;'),
      },
    );
    expectFindings(check(repo), [finding(file, 1, 0)]);
  });
});

describe('english-conversion-identifiers/AC-39: --count counts Dutch names apart from Dutch texts', () => {
  const comment = `// ${NL_B}`;
  const base = {
    'src/web/a.ts': source(comment, 'export const naam = 1;', 'export const regel = 2;'),
    'src/web/b.ts': source('export const naam = 1;'),
  };
  const count = (write: Record<string, string>): Run => cli(namedRepo(base, write), ['--count'], PR);
  const rose = (run: Run): string[] => outputLines(run).filter((line) => line.includes(' -> '));
  const totals = (run: Run, texts: [number, number], names: [number, number]): void => {
    expect(run.output).toContain(`${String(texts[0])} Dutch units at the base, ${String(texts[1])} at HEAD`);
    expect(run.output).toContain(`${String(names[0])} Dutch names at the base, ${String(names[1])} at HEAD`);
  };

  test('english-conversion-identifiers/AC-39: nothing rose prints both totals and exits 0', () => {
    const run = count({ 'src/web/c.ts': source('export const first = 1;') });
    totals(run, [1, 1], [3, 3]);
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-identifiers/AC-39: names that rose exit 1 although the texts fell', () => {
    const run = count({
      'src/web/a.ts': source('export const naam = 1;', 'export const regel = 2;'),
      'scripts/kit/n.mjs': source('export const lijst = 1;'),
    });
    expect(rose(run), run.output).toEqual(['scripts/kit: 0 -> 1 (Dutch names)']);
    totals(run, [1, 0], [3, 4]);
    expect(run.status, run.output).toBe(1);
  });

  test('english-conversion-identifiers/AC-39: a file that git cannot read is an error, not a zero', () => {
    const repo = namedRepo(base, { 'src/web/c.ts': source('export const third = 3;') });
    const id = gitOut(repo, 'rev-parse', 'HEAD:src/web/c.ts');
    rmSync(path.join(repo, '.git/objects', id.slice(0, 2), id.slice(2)));
    const run = cli(repo, ['--count'], PR);
    expect(run.output).toContain('src/web/c.ts');
    expect(run.output).not.toContain('no directory rose');
    expect(run.status, run.output).not.toBe(0);
  });

  test('english-conversion-identifiers/AC-39: texts that rose exit 1 although the names fell', () => {
    const run = count({ 'src/web/b.ts': source(`// ${NL_C}`) });
    expect(rose(run), run.output).toEqual(['src/web: 1 -> 2 (Dutch units)']);
    totals(run, [1, 2], [3, 2]);
    expect(run.status, run.output).toBe(1);
  });
});

// --- english-conversion-contract: the strict check ------------------------------------------------------------------

const OLD_TEXT = 'Deze functie controleert of de gebruiker de rechten heeft om de actie uit te voeren';
const NEW_TEXT = 'Deze functie controleert of de beheerder de rechten heeft om het bestand te verwijderen';
const comment = (text: string): string => `// ${text}\nexport const sample = 1;\n`;
const FILE_A = 'src/web/a.ts';

function contractCli(dir: string, args: readonly string[] = []): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-language-cli.mjs'), ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, ...GIT_ENV, GITHUB_EVENT_NAME: 'pull_request', PR_BODY: '', GITHUB_STEP_SUMMARY: '' },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const edited = (before: string, after: string): string =>
  makeRepo({ base: { [FILE_A]: before }, head: { write: { [FILE_A]: after } } });

describe('english-conversion-contract/AC-9: every changed Dutch text or name is red', () => {
  test.each([
    {
      what: 'a Dutch text edited into another',
      before: comment(OLD_TEXT),
      after: comment(NEW_TEXT),
      printed: NEW_TEXT,
    },
    {
      what: 'one Dutch text swapped for another',
      before: `${comment(OLD_TEXT)}export const other = 2;\n`,
      after: `export const other = 2;\n// Het overzicht toont de naam van de eigenaar en de datum van de wijziging\n`,
      printed: 'Het overzicht toont de naam van de eigenaar',
    },
    {
      what: 'one Dutch name swapped for another',
      before: 'export const gebruikerNaam = 1;\n',
      after: 'export const bestandGrootte = 1;\n',
      printed: 'bestandGrootte',
    },
    {
      what: 'a second copy of a Dutch text',
      before: comment(OLD_TEXT),
      after: `${comment(OLD_TEXT)}// ${OLD_TEXT}\n`,
      printed: OLD_TEXT,
    },
  ])('english-conversion-contract/AC-9: $what is red and printed', ({ before, after, printed }) => {
    const run = contractCli(edited(before, after));
    expect(run.output, `not reported: ${printed}`).toContain(printed);
    expect(run.status, run.output).toBe(1);
  });

  test('english-conversion-contract/AC-9: an unchanged Dutch text in a changed file is no finding (floor)', () => {
    const run = contractCli(edited(comment(OLD_TEXT), `${comment(OLD_TEXT)}export const next = 3;\n`));
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-contract/AC-9: a Dutch text moved to another file is no finding (floor)', () => {
    const repo = makeRepo({
      base: { [FILE_A]: comment(OLD_TEXT), 'src/web/b.ts': 'export const b = 1;\n' },
      head: { write: { [FILE_A]: 'export const sample = 1;\n', 'src/web/b.ts': comment(OLD_TEXT) } },
    });
    const run = contractCli(repo);
    expect(run.status, run.output).toBe(0);
  });
});

describe('english-conversion-contract/AC-10: check:language --all', () => {
  const tree = (files: Record<string, string>): string => makeRepo({ base: files });

  test.each([
    { what: 'text', file: 'src/web/a.ts', content: comment(OLD_TEXT), printed: OLD_TEXT },
    { what: 'name', file: 'src/web/a.ts', content: 'export const gebruikerNaam = 1;\n', printed: 'gebruikerNaam' },
    {
      what: 'path',
      file: 'src/web/gebruiker-bestanden.ts',
      content: 'export const a = 1;\n',
      printed: 'gebruiker-bestanden',
    },
  ])('english-conversion-contract/AC-10: lists one Dutch $what and exits 1', ({ file, content, printed }) => {
    const run = contractCli(tree({ [file]: content }), ['--all']);
    expect(run.output, `not listed: ${printed}`).toContain(printed);
    expect(run.output).toContain(file);
    expect(run.status, run.output).toBe(1);
  });

  test('english-conversion-contract/AC-10: without Dutch it exits 0 (floor)', () => {
    const run = contractCli(tree({ 'src/web/a.ts': 'export const answer = 1;\n' }), ['--all']);
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-contract/AC-10: an unreadable file exits 1 and is named', () => {
    const repo = tree({ 'src/web/c.ts': 'export const third = 3;\n' });
    const id = gitOut(repo, 'rev-parse', 'HEAD:src/web/c.ts');
    rmSync(path.join(repo, '.git/objects', id.slice(0, 2), id.slice(2)));
    rmSync(path.join(repo, 'src/web/c.ts'));
    const run = contractCli(repo, ['--all']);
    expect(run.output, 'unreadable src/web/c.ts not named').toContain('src/web/c.ts');
    expect(run.status, run.output).toBe(1);
  });
});

const NORMS = 'docs/normen-vervallen.md';
const OLD_ROW = '- R-AAA-1 → geschrapt: deze regel is niet meer nodig voor de gebruiker';
const NEW_ROW = '- R-AAA-2 → geschrapt: de eigenaar heeft deze norm uit het boek gehaald';
const norms = (intro: string, ...rows: string[]): string =>
  `# Dropped norms\n\n${intro}\n\n## docs/framework.md\n\n${rows.join('\n')}\n`;
const INTRO = 'Every id that leaves the rulebook is listed here.';
const rowsRepo = (after: string): string =>
  makeRepo({ base: { [NORMS]: norms(INTRO, OLD_ROW) }, head: { write: { [NORMS]: after } } });

describe('english-conversion-contract/AC-11: the rows of docs/normen-vervallen.md', () => {
  test('english-conversion-contract/AC-11: a row on the merge-base is no finding, in the change and with --all', () => {
    const repo = rowsRepo(norms(INTRO, OLD_ROW, '- R-AAA-3 → R-BBB-1'));
    expect(contractCli(repo).status, 'row on the base').toBe(0);
    const all = contractCli(repo, ['--all']);
    expect(all.status, all.output).toBe(0);
  });

  test.each([
    ['a new Dutch row', norms(INTRO, OLD_ROW, NEW_ROW), 'de eigenaar heeft deze norm'],
    ['Dutch prose above the rows', norms(`${INTRO}\n\n${NEW_TEXT}.`, OLD_ROW), 'de beheerder de rechten'],
  ])('english-conversion-contract/AC-11: %s is a finding', (_case, after, printed) => {
    const repo = rowsRepo(after);
    for (const args of [[], ['--all']]) {
      const run = contractCli(repo, args);
      expect(run.output, `not reported ${args.join('')}: ${printed}`).toContain(printed);
      expect(run.status, run.output).toBe(1);
    }
  });
});

const NL_FILES = [
  'src/core/api/mail/texts.nl.ts',
  'src/core/shared/account/mail-texts.nl.ts',
  'src/core/shared/account/validation-texts.nl.ts',
  'src/core/web/copy/account.nl.ts',
  'src/core/web/copy/errors.nl.ts',
  'src/core/web/copy/ui.nl.ts',
  'src/web/copy/errors.nl.ts',
  'src/web/copy/ui.nl.ts',
  'src/web/dev/texts.nl.ts',
  'scripts/kit/templates/copy.nl.ts.tmpl',
  'db/schema.snapshot.sql',
  'test/rails/fixtures/kit-names/schema-61bd5668f.sql',
];
// The closed list of the spec; `docs/normen-vervallen.md` is excepted per row (AC-11).
const CLOSED: readonly { path: string; presentOnBase: boolean }[] = [
  ...[
    'docs/reviews/',
    'docs/glossary.md',
    '.kit/language-words.json',
    'test/scripts/fixtures/language/',
    'test/scripts/fixtures/ci-cause/',
    'test/rails/fixtures/path-table/',
    ...NL_FILES,
  ].map((entry) => ({ path: entry, presentOnBase: false })),
  { path: 'db/migrations/', presentOnBase: true },
  { path: 'docs/template-changelog.d/', presentOnBase: true },
];

/** A Dutch file inside an entry, one just outside it and, for `presentOnBase`, one added inside. */
function around(entry: { path: string; presentOnBase: boolean }) {
  const isDir = entry.path.endsWith('/');
  const inside = isDir ? `${entry.path}sample.md` : entry.path;
  const dot = entry.path.lastIndexOf('.');
  const outside = isDir
    ? `${entry.path.slice(0, -1)}-other/sample.md`
    : `${entry.path.slice(0, dot)}-copy${entry.path.slice(dot)}`;
  const added = entry.presentOnBase ? [`${entry.path}new-sample.md`] : [];
  return { inside, outside, added };
}

const sampleFor = (file: string): string => {
  if (file.endsWith('.sql')) return samples.sql;
  if (file.endsWith('.json')) return samples.json;
  return file.endsWith('.md') ? samples.md : samples.ts;
};
const filled = (files: readonly string[]): Record<string, string> =>
  Object.fromEntries(files.map((file) => [file, sampleFor(file)]));

describe('english-conversion-contract/AC-12: the closed exception list', () => {
  test('english-conversion-contract/AC-12: the exception list equals the frozen list', async () => {
    const { EXCEPTIONS } = await loadCheckLanguage();
    const listed = EXCEPTIONS.filter((entry) => entry.path !== NORMS)
      .map((entry) => `${entry.path} ${String(entry.presentOnBase)}`)
      .toSorted();
    expect(listed).toStrictEqual(CLOSED.map((e) => `${e.path} ${String(e.presentOnBase)}`).toSorted());
  });

  test.each(CLOSED)('english-conversion-contract/AC-12: only the Dutch file outside $path counts', async (entry) => {
    const { inside, outside, added } = around(entry);
    const onBase = entry.presentOnBase ? [inside] : [];
    const written = [outside, ...added, ...(entry.presentOnBase ? [] : [inside])];
    const repo = makeRepo({ base: filled(onBase), head: { write: filled(written) } });

    const findings = await found(repo);

    expect(findings.map((line) => line.split(':')[0]).toSorted(), entry.path).toStrictEqual(
      [outside, ...added].toSorted(),
    );
  });
});
