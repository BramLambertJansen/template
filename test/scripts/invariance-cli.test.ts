// Tests for the range CLI `node scripts/kit/invariance.mjs <base>..<head> [--require-trailer] [--one-kind]` of
// docs/template/specs/english-conversion-tools.md, deel C: AC-14, AC-21, AC-22, AC-29, AC-30. Each test builds a
// temporary git repo and spawns the CLI in it. The API and the exact output lines are pinned in
// test/scripts/invariance-kit.ts (header). A missing CLI fails on the assertion in `runCli`.
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  cleanUp,
  commit,
  fixture,
  makeRepo,
  rangeFromBase,
  rev,
  runCli,
  text,
  type CliResult,
  type RenameEntry,
} from './invariance-kit.ts';

interface Scenario {
  path: string;
  old: string[];
  new: string[];
}
interface CliFixture {
  map: RenameEntry[];
  scenarios: Record<string, Scenario>;
}
const f = unsafeCast<CliFixture>(fixture('cli.json'), 'fixture file shape is fixed');

afterEach(cleanUp);

function scenario(name: string): Scenario {
  const found = f.scenarios[name];
  expect(found, `fixture scenario ${name} exists`).toBeDefined();
  return found ?? { path: '', old: [], new: [] };
}

interface Run extends CliResult {
  sha: string;
}

/** A repo whose base commit holds the old file of the scenario and one commit that writes the new file. */
function single(name: string, trailer: string | undefined, ...flags: string[]): Run {
  const s = scenario(name);
  const dir = makeRepo({ [s.path]: text(s.old) }, f.map);
  const sha = commit(dir, { write: { [s.path]: text(s.new) } }, trailer);
  return { ...runCli(dir, rangeFromBase(dir), ...flags), sha };
}

/** A repo with the old file of the scenario at `from`; the commit moves it to `to` and writes `content`. */
function moved(name: string, move: [string, string], content: 'same' | 'new'): Run {
  const s = scenario(name);
  const [from, to] = move;
  const dir = makeRepo({ [from]: text(s.old) }, f.map);
  const change = { move: [move], ...(content === 'new' ? { write: { [to]: text(s.new) } } : {}) };
  const sha = commit(dir, change, 'Invariance: paths: rename');
  return { ...runCli(dir, rangeFromBase(dir)), sha };
}

const line = (sha: string, file: string, check: string) => `${sha} ${file} ${check}: `;

describe('english-conversion-tools/AC-14: trailers and exit codes', () => {
  test('english-conversion-tools/AC-14: a pure comment translation with `Invariance: comments` exits 0', () => {
    const run = single('commentPure', 'Invariance: comments: translate comments', '--require-trailer');
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain(run.sha);
  });

  test('english-conversion-tools/AC-14: an unknown kind exits 2 and names it', () => {
    const run = single('commentPure', 'Invariance: gadget: nothing', '--require-trailer');
    expect(run.status, run.output).toBe(2);
    expect(run.output).toContain(`${run.sha}: unknown invariance kind "gadget"`);
  });

  test('english-conversion-tools/AC-14: no trailer with --require-trailer exits 1 and names the commit', () => {
    const run = single('commentPure', undefined, '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${run.sha}: missing Invariance trailer`);
  });

  test('english-conversion-tools/AC-14: no trailer without --require-trailer exits 0', () => {
    const run = single('commentPure', undefined);
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('missing Invariance trailer');
  });

  test('english-conversion-tools/AC-14: `Invariance: none` with --require-trailer exits 0 for any change', () => {
    const run = single('plain', 'Invariance: none: not a conversion commit', '--require-trailer');
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-tools/AC-14: a missing range is a usage error (exit 2)', () => {
    const s = scenario('commentPure');
    const dir = makeRepo({ [s.path]: text(s.old) }, f.map);
    expect(runCli(dir, '').status).toBe(2);
  });

  test('english-conversion-tools/AC-14: A2 runs on a test file under `Invariance: none`', () => {
    const run = single('testRemoved', 'Invariance: none: reason');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'test/a.test.ts', 'A2'));
    expect(run.output).toContain('tests: 2 -> 1');
  });

  test('english-conversion-tools/AC-14: A2 runs on a test file without a trailer and without --require-trailer', () => {
    const run = single('testRemoved', undefined);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'test/a.test.ts', 'A2'));
  });

  test('english-conversion-tools/AC-14: A2 runs on a test file under `Invariance: comments`', () => {
    const run = single('testRemoved', 'Invariance: comments: translate comments');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'test/a.test.ts', 'A2'));
  });

  test('english-conversion-tools/AC-14: a comment translation in a test file under `comments` passes A2 and A4', () => {
    const run = single('testCommentPure', 'Invariance: comments: translate comments');
    expect(run.status, run.output).toBe(0);
  });
});

describe('english-conversion-tools/AC-21: the kind selects the check, one commit at a time', () => {
  test('english-conversion-tools/AC-21: `comments` plus a changed token exits 1 naming A4', () => {
    const run = single('commentToken', 'Invariance: comments: translate comments');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'src/a.ts', 'A4'));
  });

  test('english-conversion-tools/AC-21: `docs` that drops an R-id exits 1 naming B1', () => {
    const run = single('docsDropRid', 'Invariance: docs: translate');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'docs/x.md', 'B1'));
    expect(run.output).toContain('r-ids: -R-WERK-07');
  });

  test('english-conversion-tools/AC-21: `docs` with a faithful translation exits 0', () => {
    const run = single('docsPure', 'Invariance: docs: translate');
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-tools/AC-21: `rename` plus a changed number literal exits 1 naming A5', () => {
    const run = single('renameNumber', 'Invariance: rename: aantal to count');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'src/a.ts', 'A5'));
  });

  test('english-conversion-tools/AC-21: a mapped `rename` exits 0', () => {
    const run = single('renamePure', 'Invariance: rename: aantal to count');
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-tools/AC-21: a trailer naming two kinds exits 2 with `one invariance kind per commit`', () => {
    const run = single('commentPure', 'Invariance: comments, rename: both');
    expect(run.status, run.output).toBe(2);
    expect(run.output).toContain(`${run.sha}: one invariance kind per commit`);
  });
});

describe('english-conversion-tools/AC-22: fail closed on a file type without a check', () => {
  const cases = [
    { name: 'a .yml file', scenario: 'ymlComment', kind: 'comments' },
    { name: 'a .sh file', scenario: 'shComment', kind: 'comments' },
    { name: 'a .sql file', scenario: 'sqlComment', kind: 'comments' },
    { name: 'a .md file', scenario: 'mdUnderComments', kind: 'comments' },
    { name: 'a .ts file under docs', scenario: 'tsUnderDocs', kind: 'docs' },
  ];

  test.each(cases)('english-conversion-tools/AC-22: `$kind` on $name exits 1, never 0', (item) => {
    const run = single(item.scenario, `Invariance: ${item.kind}: reason`);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(
      `${line(run.sha, scenario(item.scenario).path, item.kind)}no check for this file type`,
    );
  });

  test('english-conversion-tools/AC-22: `none` accepts every extension', () => {
    const run = single('ymlComment', 'Invariance: none: reason');
    expect(run.status, run.output).toBe(0);
  });
});

describe('english-conversion-tools/AC-29: paths and test-names', () => {
  test('english-conversion-tools/AC-29: a rename below 100 % similarity exits 1', () => {
    const run = moved('pathsChanged', ['scripts/oud.yml', 'scripts/new.yml'], 'new');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${line(run.sha, 'scripts/new.yml', 'paths')}not a pure mapped rename`);
  });

  test('english-conversion-tools/AC-29: a pure rename that is not a `file` entry of the map exits 1', () => {
    const run = moved('pathsPure', ['scripts/other.yml', 'scripts/another.yml'], 'same');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${line(run.sha, 'scripts/another.yml', 'paths')}not a pure mapped rename`);
  });

  test('english-conversion-tools/AC-29: a pure rename of a mapped file to another name than the map says exits 1', () => {
    const run = moved('pathsPure', ['scripts/oud.yml', 'scripts/elsewhere.yml'], 'same');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${line(run.sha, 'scripts/elsewhere.yml', 'paths')}not a pure mapped rename`);
  });

  test('english-conversion-tools/AC-29: a content change without a rename under `paths` exits 1', () => {
    const run = single('plain', 'Invariance: paths: rename');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${line(run.sha, 'src/plain.ts', 'paths')}not a pure mapped rename`);
  });

  test('english-conversion-tools/AC-29: a pure rename of a mapped .yml file exits 0', () => {
    const run = moved('pathsPure', ['scripts/oud.yml', 'scripts/new.yml'], 'same');
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-tools/AC-29: `test-names` plus a token changed outside the first argument exits 1 naming A4', () => {
    const run = single('testNamesToken', 'Invariance: test-names: translate test names');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'test/a.test.ts', 'A4'));
  });

  test('english-conversion-tools/AC-29: `test-names` that only translates test names exits 0', () => {
    const run = single('testNamesPure', 'Invariance: test-names: translate test names');
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-tools/AC-29: `comments` does not allow translated test names', () => {
    const run = single('testNamesPure', 'Invariance: comments: translate comments');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'test/a.test.ts', 'A4'));
  });
});

describe('english-conversion-tools/AC-30: --one-kind', () => {
  /** A base with a source file and a doc; commit one translates the comment, commit two follows with `second`. */
  function mixed(second: 'docs' | 'none', ...flags: string[]): CliResult {
    const comment = scenario('commentPure');
    const docs = scenario('docsPure');
    const plain = scenario('plain');
    const dir = makeRepo(
      { [comment.path]: text(comment.old), [docs.path]: text(docs.old), [plain.path]: text(plain.old) },
      f.map,
    );
    commit(dir, { write: { [comment.path]: text(comment.new) } }, 'Invariance: comments: translate comments');
    if (second === 'docs') commit(dir, { write: { [docs.path]: text(docs.new) } }, 'Invariance: docs: translate');
    else commit(dir, { write: { [plain.path]: text(plain.new) } }, 'Invariance: none: not a conversion');
    expect(rev(dir)).not.toBe('');
    return runCli(dir, rangeFromBase(dir), ...flags);
  }

  test('english-conversion-tools/AC-30: two different kinds exit 1 with `one invariance kind per PR: <kind>, <kind>`', () => {
    const run = mixed('docs', '--one-kind');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('one invariance kind per PR: comments, docs');
  });

  test('english-conversion-tools/AC-30: one kind plus a `none` commit exits 0', () => {
    const run = mixed('none', '--one-kind');
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('one invariance kind per PR');
  });

  test('english-conversion-tools/AC-30: without --one-kind the same mixed range exits 0', () => {
    const run = mixed('docs');
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('one invariance kind per PR');
  });
});
