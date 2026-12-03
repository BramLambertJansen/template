// Tests for deel B of docs/template/specs/english-conversion-tools.md: the span lexer, the unit extractor, the closed
// exception list, the per-directory count, the shadow runner `check-language` and its CLI (AC-6, AC-7, AC-8, AC-24,
// AC-25). The API is pinned in the header of check-language-kit.ts. Dutch test data lives only in the fixtures under
// test/scripts/fixtures/english-conversion/language/ (spec "Rules for every part").
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  GATES_APP_MIN,
  cleanup,
  gitOut,
  languageJson,
  loadCheckLanguage,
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
}
interface ExceptionCase extends ExceptionEntry {
  ext: 'md' | 'json' | 'sql';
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

  test('english-conversion-tools/AC-7: a Dutch string inline in a test/scripts test file is counted', async () => {
    const mod = await loadCheckLanguage();
    const repo = makeRepo({ gates: null, base: { 'test/scripts/inline.test.ts': samples.tsInline } });
    expect(mod.perDirectory(repo)['test/scripts']).toBe(1);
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
