// Tests for deel B of docs/template/specs/english-conversion-tools.md: the span lexer, the unit extractor, the closed
// exception list, the per-directory count, the shadow runner `check-language` and its CLI (AC-6, AC-7, AC-8, AC-24,
// AC-25). The API is pinned in the header of check-language-kit.ts. Dutch test data lives only in the fixtures under
// test/scripts/fixtures/english-conversion/language/ (spec "Rules for every part").
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  FIXTURES,
  GATES_APP_MIN,
  cleanup,
  corpusLines,
  gitOut,
  readJson,
  languageJson,
  loadCheckLanguage,
  loadDetector,
  loadLexer,
  makeRepo,
  recordingReader,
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

  // CommonMark fences as in scripts/kit/markdown.mjs (HEK, sluitHek, zichtbareRegels).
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

  test('english-conversion-tools/AC-39: the shadow runner applies the same rules to a range', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      base: {},
      head: {
        write: {
          'test/scripts/new.test.ts': samples.tsInline,
          'src/web/short.ts': samples.shortEnglishWord,
          [`src/web/${samples.dutchFileName}.ts`]: samples.english,
          'src/web/copy/errors.ts': samples.tsInline,
          'src/api/note.ts': samples.ts,
        },
      },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: ['src/api: +1 (Dutch units in changed files)'] });
  });
});

describe('english-conversion-tools/AC-8: shadow runner check-language', () => {
  const hit = (dir: string, n: number): string => `${dir}: +${String(n)} (Dutch units in changed files)`;

  test('english-conversion-tools/AC-8: a head that adds one Dutch line in src/web gives exactly one hit', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ base: {}, head: { write: { 'src/web/note.ts': samples.ts } } });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [hit('src/web', 1)] });
  });

  test('english-conversion-tools/AC-8: hits are per directory, sorted by directory name, and a root file counts under a dot', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      base: {},
      head: {
        write: {
          'src/web/c.ts': samples.ts,
          'src/api/b.ts': dutchComments(2),
          'scripts/kit/a.ts': samples.ts,
          'README.md': samples.md,
        },
      },
    });
    expect(await mod.checkLanguage(repo)).toEqual({
      treffers: [hit('.', 1), hit('scripts/kit', 1), hit('src/api', 2), hit('src/web', 1)],
    });
  });

  test('english-conversion-tools/AC-8: a renamed file carries its count, inside a directory and across directories', async () => {
    const mod = await loadCheckLanguage();
    const within = makeRepo({
      base: { 'src/web/old-name.ts': samples.ts },
      head: { rename: [['src/web/old-name.ts', 'src/web/new-name.ts']] },
    });
    expect(await mod.checkLanguage(within)).toEqual({ treffers: [] });
    const across = makeRepo({
      base: { 'src/web/moved.ts': samples.ts },
      head: { rename: [['src/web/moved.ts', 'src/api/moved.ts']] },
    });
    expect(await mod.checkLanguage(across)).toEqual({ treffers: [] });
  });

  test('english-conversion-tools/AC-8: a renamed file that gains a Dutch line is a hit of the difference only', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      base: { 'src/web/moved.ts': samples.ts },
      head: { rename: [['src/web/moved.ts', 'src/api/moved.ts']], write: { 'src/api/moved.ts': dutchComments(2) } },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [hit('src/api', 1)] });
  });

  test('english-conversion-tools/AC-8: a drop or a deleted file gives no hit, and a drop does not hide a rise elsewhere', async () => {
    const mod = await loadCheckLanguage();
    const dropped = makeRepo({
      base: { 'src/web/note.ts': samples.ts, 'src/api/gone.ts': samples.ts },
      head: { write: { 'src/web/note.ts': samples.english }, remove: ['src/api/gone.ts'] },
    });
    expect(await mod.checkLanguage(dropped)).toEqual({ treffers: [] });
    const mixed = makeRepo({
      base: { 'src/web/note.ts': samples.ts },
      head: { write: { 'src/web/note.ts': samples.english, 'scripts/kit/new.ts': samples.ts } },
    });
    expect(await mod.checkLanguage(mixed)).toEqual({ treffers: [hit('scripts/kit', 1)] });
  });

  test('english-conversion-tools/AC-8: a rename from an exception entry into a counted directory is a hit of the full count', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      base: { 'docs/reviews/x.md': samples.md },
      head: { rename: [['docs/reviews/x.md', 'docs/operations/x.md']] },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [hit('docs/operations', 1)] });
  });

  test('english-conversion-tools/AC-8: a rename from a counted directory into an exception entry gives no hit', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      base: { 'docs/operations/x.md': samples.md },
      head: { rename: [['docs/operations/x.md', 'docs/reviews/x.md']] },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [] });
  });

  test('english-conversion-tools/AC-8: a changed file with a non-ASCII name is counted', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ base: {}, head: { write: { 'src/web/café.ts': samples.ts } } });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [hit('src/web', 1)] });
  });

  test('english-conversion-tools/AC-8: without a merge-base it returns a hit, never a skip and never an exception', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ origin: false, base: {}, head: { write: { 'src/web/note.ts': samples.ts } } });
    const result = await mod.checkLanguage(repo);
    expect(result).toEqual({ treffers: ['check-language: no merge-base'] });
    expect(Object.keys(result)).toEqual(['treffers']);
  });
});

describe('english-conversion-tools/AC-24: the shadow runner reads only the changed paths', () => {
  const base = {
    'src/web/a.ts': 'export const a = 1;\n',
    'src/api/old-b.ts': samples.ts,
    'src/web/untouched.ts': samples.ts,
    'docs/untouched.md': samples.md,
  };
  const head = {
    write: { 'src/web/a.ts': `${samples.ts}export const a = 1;\n`, 'docs/c.md': samples.md },
    rename: [tuple('src/api/old-b.ts', 'src/api/new-b.ts')],
  };

  test('english-conversion-tools/AC-24: with 3 changed files it reads exactly those paths on the sides that exist', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ base, head });
    const baseSha = gitOut(repo, 'merge-base', 'refs/remotes/origin/main', 'HEAD');
    const headSha = gitOut(repo, 'rev-parse', 'HEAD');
    const { readBlob, calls } = recordingReader(repo);
    const result = await mod.checkLanguage(repo, { readBlob });
    // a.ts gained one Dutch line, docs/c.md is a new Dutch paragraph, the rename carries its count.
    expect(result).toEqual({
      treffers: ['docs: +1 (Dutch units in changed files)', 'src/web: +1 (Dutch units in changed files)'],
    });
    const side = (ref: string): string =>
      ref === baseSha ? 'base' : ref === 'HEAD' || ref === headSha ? 'head' : `other(${ref})`;
    const reads = new Set(calls.map((call) => `${side(call.ref)}:${call.file}`));
    const required = [
      'base:src/web/a.ts',
      'head:src/web/a.ts',
      'base:src/api/old-b.ts',
      'head:src/api/new-b.ts',
      'head:docs/c.md',
    ];
    const optional = ['base:docs/c.md'];
    for (const read of required)
      expect(reads.has(read), `${read} was not read; reads: ${[...reads].join(', ')}`).toBe(true);
    const unexpected = [...reads].filter((read) => !required.includes(read) && !optional.includes(read));
    expect(unexpected, 'files read that are not changed paths (or a wrong side)').toEqual([]);
  });

  test('english-conversion-tools/AC-24: the CLI still counts every tracked file, changed or not', () => {
    const repo = makeRepo({
      base: { 'src/web/old1.ts': samples.ts, 'src/web/old2.ts': samples.ts },
      head: { write: { 'src/web/new.ts': samples.ts } },
    });
    const run = runCli(repo);
    expect(run.output).toContain('src/web: 2 -> 3 (Dutch units)');
    expect(run.status).toBe(1);
  });

  test('english-conversion-tools/AC-24: the CLI exits 0 when no directory rose', () => {
    const repo = makeRepo({
      base: { 'src/web/old1.ts': samples.ts },
      head: { write: { 'src/web/other.ts': samples.english } },
    });
    const run = runCli(repo);
    expect(run.output).not.toContain(' -> ');
    expect(run.status).toBe(0);
  });

  test('english-conversion-tools/AC-24: the CLI without a merge-base names the base it needs and does not exit 0', () => {
    const repo = makeRepo({ origin: false, base: {}, head: { write: { 'src/web/note.ts': samples.ts } } });
    const run = runCli(repo);
    expect(run.output).toContain('check:language: no base, run against origin/main');
    expect(run.status).not.toBe(0);
  });
});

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
const hitOf = (dir: string, n: number): string => `${dir}: +${String(n)} (Dutch units in changed files)`;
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

  test('english-conversion-comments/AC-5: a branch that changes no comment reports no directory', async () => {
    const mod = await loadCheckLanguage();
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
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [] });
  });

  test('english-conversion-comments/AC-5: a changed .yml file that gains a Dutch comment raises its directory by 1', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      base: { '.github/workflows/ci.yml': workflow(commentSamples.englishHash) },
      head: {
        write: { '.github/workflows/ci.yml': `${commentSamples.dutchHash}\n${workflow(commentSamples.englishHash)}` },
      },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [hitOf('.github/workflows', 1)] });
  });

  test('english-conversion-comments/AC-5: a changed .sql file that gains a Dutch comment raises its directory by 1', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      base: { 'db/tests/a.sql': pgtap(commentSamples.englishSql) },
      head: { write: { 'db/tests/a.sql': `${commentSamples.dutchSql}\n${pgtap(commentSamples.englishSql)}` } },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [hitOf('db/tests', 1)] });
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
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [] });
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

  test('english-conversion-comments/AC-29: a Dutch comment added to a .css file raises its directory', async () => {
    const mod = await loadCheckLanguage();
    const rule = ':root { --accent: #0a7; }';
    const repo = makeRepo({
      base: { 'src/web/styles/theme.css': lines(commentSamples.englishCss, rule) },
      head: { write: { 'src/web/styles/theme.css': lines(commentSamples.englishCss, commentSamples.dutchCss, rule) } },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [hitOf('src/web', 1)] });
  });

  test('english-conversion-comments/AC-29: a Dutch comment added to an .html file raises its directory', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      base: { 'src/web/index.html': lines(commentSamples.englishHtml, '<p>x</p>') },
      head: {
        write: { 'src/web/index.html': lines(commentSamples.englishHtml, commentSamples.dutchHtml, '<p>x</p>') },
      },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [hitOf('src/web', 1)] });
  });
});

describe('english-conversion-tools/AC-25: not the template', () => {
  test('english-conversion-tools/AC-25: in an app a head that adds Dutch lines gives no hit and no error', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      gates: GATES_APP_MIN,
      keywords: false,
      base: {},
      head: { write: { 'src/web/note.ts': dutchComments(3) } },
    });
    await expect(mod.checkLanguage(repo)).resolves.toEqual({ treffers: [] });
  });

  test('english-conversion-tools/AC-25: a repository without .claude/gates.json counts as an app', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      gates: null,
      keywords: false,
      base: {},
      head: { write: { 'src/web/note.ts': samples.ts } },
    });
    await expect(mod.checkLanguage(repo)).resolves.toEqual({ treffers: [] });
  });

  test('english-conversion-tools/AC-25: in an app without a merge-base the runner still returns no hit', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({
      gates: GATES_APP_MIN,
      keywords: false,
      origin: false,
      base: {},
      head: { write: { 'src/web/note.ts': samples.ts } },
    });
    await expect(mod.checkLanguage(repo)).resolves.toEqual({ treffers: [] });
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

  test('english-conversion-strings/AC-6: a Dutch value added to a changed .sh file raises its directory in checkLanguage', async () => {
    const mod = await loadCheckLanguage();
    const base = lines('#!/usr/bin/env bash', 'echo "Building the app"');
    const repo = makeRepo({
      base: { 'scripts/kit/build.sh': base },
      head: { write: { 'scripts/kit/build.sh': `${base}MESSAGE="${nlValue}"\n` } },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [hitOf('scripts/kit', 1)] });
  });

  test('english-conversion-strings/AC-6: a changed .sh file whose Dutch echo was already there raises nothing (both sides counted alike)', async () => {
    const mod = await loadCheckLanguage();
    const base = lines('#!/usr/bin/env bash', `echo "${nlEcho}"`, 'exit 0');
    const repo = makeRepo({
      base: { 'scripts/kit/build.sh': base },
      head: { write: { 'scripts/kit/build.sh': base.replace('exit 0', 'exit 1') } },
    });
    expect(await mod.checkLanguage(repo)).toEqual({ treffers: [] });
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
