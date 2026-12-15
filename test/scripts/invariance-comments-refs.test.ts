// Tests for part A of docs/template/specs/english-conversion-comments.md, AC-4 ("Check rules" rule 4): the references a
// comment names (AC ids, R-ids, ADR numbers, paths, URLs, code spans, numbers) and the JSDoc tags stay when a comment is
// translated. The API (`tokenCompare` with `references: true`, `fileCommentCompare`, the CLI line) is pinned in the
// header of test/scripts/invariance-kit.ts. Dutch samples live in
// test/scripts/fixtures/english-conversion/invariance/comments-refs.json.
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  cleanUp,
  commit,
  fixture,
  loadChecks,
  loadFileChecks,
  makeRepo,
  rangeFromBase,
  runCli,
  text,
  type RenameEntry,
} from './invariance-kit.ts';

interface Source {
  file: string;
  old: string[];
  new: string[];
}
interface Variant {
  name: string;
  from: string;
  to: string;
  line?: string;
  contains?: string[];
}
interface Fixture {
  code: Source;
  references: Variant[];
  jsdoc: Variant[];
  sql: Source;
  sqlReferences: Variant[];
  prefix: RenameEntry;
  jsdocProse: { file: string; green: ProsePair[]; red: ProsePair[] };
}
interface ProsePair {
  name: string;
  old: string[];
  new: string[];
}
const f = unsafeCast<Fixture>(fixture('comments-refs.json'), 'fixture file shape is fixed');
const TRAILER = 'Invariance: comments: translate the comments';

test('comment translations keep the spec namespace and part', async () => {
  const checks = await loadChecks();
  const compare = (next: string) =>
    checks.tokenCompare('// See spec app-thema, deel C.', next, { file: f.code.file, references: true });
  expect(compare('// See spec app-thema, part C.')).toEqual([]);
  expect(compare('// See part C.')).toContain('comment references: specs: -spec app-thema');
  expect(compare('// See spec app-thema, part D.')).toContain('comment references: specs: -part C +part D');
});

afterEach(cleanUp);

/** The translated text with one change applied (the change must occur in it). */
function variant(source: Source, change: Variant): string {
  const translated = text(source.new);
  expect(translated.includes(change.from), `fixture: "${change.from}" occurs in ${source.file}`).toBe(true);
  return translated.replace(change.from, () => change.to);
}

/** The same source with every `R-WERK-` written as `R-WORK-`. */
const renamedRid = (lines: readonly string[]): string => text(lines).replaceAll('R-WERK-', 'R-WORK-');

async function codeCompare(newText: string, extra: { prefixes?: RenameEntry[]; references?: boolean } = {}) {
  const checks = await loadChecks();
  return checks.tokenCompare(text(f.code.old), newText, { file: f.code.file, references: true, ...extra });
}

describe('english-conversion-comments/AC-4: comment references in code files', () => {
  test('english-conversion-comments/AC-4: the comments translated with every reference and tag kept are green', async () => {
    expect(await codeCompare(text(f.code.new))).toEqual([]);
  });

  test.each(f.references)(
    'english-conversion-comments/AC-4: $name is reported as `comment references`',
    async (change) => {
      const differences = await codeCompare(variant(f.code, change));
      expect(differences).toContain(change.line);
    },
  );

  test.each(f.jsdoc)('english-conversion-comments/AC-4: $name is reported as `JSDoc tag changed`', async (change) => {
    const differences = await codeCompare(variant(f.code, change));
    const tags = differences.filter((line) => line.startsWith('JSDoc tag changed: '));
    expect(tags.length, `differences: ${JSON.stringify(differences)}`).toBeGreaterThan(0);
    for (const part of change.contains ?? [])
      expect(
        tags.some((line) => line.includes(part)),
        `a JSDoc line names ${part}`,
      ).toBe(true);
  });

  test('english-conversion-comments/AC-4: a JSDoc tag difference has the shape `JSDoc tag changed: "<old>" -> "<new>"`', async () => {
    const change = f.jsdoc.find((item) => item.name === 'a changed @param type');
    expect(change).toBeDefined();
    const differences = await codeCompare(variant(f.code, change ?? { name: '', from: '', to: '' }));
    expect(differences.some((line) => /^JSDoc tag changed: ".+" -> ".+"$/.test(line))).toBe(true);
  });

  test('english-conversion-comments/AC-4: an R-id under its Dutch name on the base and its new name on the head is green once its prefix is `both`', async () => {
    const head = renamedRid(f.code.new);
    expect(await codeCompare(head, { prefixes: [f.prefix] })).toEqual([]);
    expect(await codeCompare(head)).toContain('comment references: r-ids: -R-WERK-07 +R-WORK-07');
  });

  test('english-conversion-comments/AC-4: without `references` neither difference appears', async () => {
    const dropped = f.references.find((item) => item.name === 'a dropped AC id');
    const retyped = f.jsdoc.find((item) => item.name === 'a changed @param type');
    const checks = await loadChecks();
    for (const change of [dropped, retyped]) {
      expect(change).toBeDefined();
      const next = variant(f.code, change ?? { name: '', from: '', to: '' });
      // A JSDoc type in a .ts file is parsed by TypeScript, so a `tokens: ` line may appear; the new lines may not.
      const differences = checks.tokenCompare(text(f.code.old), next, { file: f.code.file });
      const added = differences.filter((line) => /^(?:comment references|JSDoc tag changed): /.test(line));
      expect(added).toEqual([]);
    }
  });
});

describe('english-conversion-comments/AC-4: JSDoc prose is free text, not a token', () => {
  const prose = f.jsdocProse;
  const compare = async (pair: ProsePair, references: boolean) => {
    const checks = await loadChecks();
    return checks.tokenCompare(text(pair.old), text(pair.new), { file: prose.file, references });
  };

  test.each(prose.green)('english-conversion-comments/AC-4: $name translated is green', async (pair) => {
    expect(await compare(pair, true)).toEqual([]);
  });

  test.each(prose.red)('english-conversion-comments/AC-4: $name is red', async (pair) => {
    const differences = await compare(pair, true);
    expect(differences.length, 'a changed link target is a change, not a translation').toBeGreaterThan(0);
  });

  test('english-conversion-comments/AC-4: a translated tag-less JSDoc block is green without `references` too', async () => {
    const pair = prose.green.find((item) => item.name === 'a tag-less JSDoc block above a declaration');
    expect(pair).toBeDefined();
    const checks = await loadChecks();
    const old = text(pair?.old ?? []);
    const next = text(pair?.new ?? []);
    expect(checks.tokenCompare(old, next, { file: prose.file })).toEqual([]);
    expect(checks.tokenCompare(old, next, { file: prose.file, testNames: true })).toEqual([]);
  });
});

describe('english-conversion-comments/AC-4: comment references in .sql files', () => {
  test('english-conversion-comments/AC-4: a translated .sql comment that keeps its references is green', async () => {
    const mod = await loadFileChecks();
    expect(mod.fileCommentCompare(text(f.sql.old), text(f.sql.new), { file: f.sql.file })).toEqual([]);
  });

  test.each(f.sqlReferences)(
    'english-conversion-comments/AC-4: $name in a .sql comment is reported',
    async (change) => {
      const mod = await loadFileChecks();
      const differences = mod.fileCommentCompare(text(f.sql.old), variant(f.sql, change), { file: f.sql.file });
      expect(differences).toContain(change.line);
    },
  );

  test('english-conversion-comments/AC-4: an R-id renamed in a .sql comment is green with its prefix `both`', async () => {
    const mod = await loadFileChecks();
    const head = renamedRid(f.sql.new);
    expect(mod.fileCommentCompare(text(f.sql.old), head, { file: f.sql.file, prefixes: [f.prefix] })).toEqual([]);
    expect(mod.fileCommentCompare(text(f.sql.old), head, { file: f.sql.file })).toContain(
      'comment references: r-ids: -R-WERK-07 +R-WORK-07',
    );
  });
});

describe('english-conversion-comments/AC-4: the CLI checks comment references under `comments`', () => {
  test('english-conversion-comments/AC-4: a dropped AC id in a code comment is an A4 line', () => {
    const change = f.references.find((item) => item.name === 'a dropped AC id');
    expect(change).toBeDefined();
    const dir = makeRepo({ [f.code.file]: text(f.code.old) });
    const sha = commit(
      dir,
      { write: { [f.code.file]: variant(f.code, change ?? { name: '', from: '', to: '' }) } },
      TRAILER,
    );
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.output).toContain(`${sha} ${f.code.file} A4: comment references: ids: -spec-x/AC-3`);
    expect(run.status).toBe(1);
  });

  test('english-conversion-comments/AC-4: an R-id rename in a comment follows the state of its prefix in the rename map', () => {
    const files = { [f.code.file]: text(f.code.old), [f.sql.file]: text(f.sql.old) };
    const head = { [f.code.file]: renamedRid(f.code.new), [f.sql.file]: renamedRid(f.sql.new) };
    const both = makeRepo(files, [f.prefix]);
    commit(both, { write: head }, TRAILER);
    const green = runCli(both, rangeFromBase(both));
    expect(green.output).not.toContain(' A4: ');
    expect(green.status).toBe(0);
    const planned = makeRepo(files, [{ ...f.prefix, state: 'planned' }]);
    const sha = commit(planned, { write: head }, TRAILER);
    const red = runCli(planned, rangeFromBase(planned));
    expect(red.output).toContain(`${sha} ${f.code.file} A4: comment references: r-ids: -R-WERK-07 +R-WORK-07`);
    expect(red.output).toContain(`${sha} ${f.sql.file} A4: comment references: r-ids: -R-WERK-07 +R-WORK-07`);
  });
});
