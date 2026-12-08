// Tests for the range CLI `node scripts/kit/invariance.mjs <base>..<head> [--require-trailer] [--one-kind]` of
// docs/template/specs/english-conversion-tools.md, deel C: AC-14, AC-21, AC-22, AC-29, AC-30, AC-31, AC-32, AC-34, AC-35. Each test builds a
// temporary git repo and spawns the CLI in it. The API and the exact output lines are pinned in
// test/scripts/invariance-kit.ts (header). A missing CLI fails on the assertion in `runCli`.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { git } from '../rails/schaduw-kit.ts';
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

  /** A base with `test/a.test.ts`; the commit renames it (content unchanged) to `to`. */
  function renamedTest(to: string, trailer: string): Run {
    const dir = makeRepo({ 'test/a.test.ts': "test('x', () => {});\n" }, f.map);
    const sha = commit(dir, { move: [['test/a.test.ts', to]] }, trailer);
    return { ...runCli(dir, rangeFromBase(dir)), sha };
  }

  test('english-conversion-tools/AC-14: renaming a test file to a non-test name under `comments` exits 1 naming A2', () => {
    const run = renamedTest('test/a.ts', 'Invariance: comments: translate comments');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'test/a.ts', 'A2'));
  });

  test('english-conversion-tools/AC-14: renaming a test file to a non-test name under `none` exits 1 naming A2', () => {
    const run = renamedTest('test/a.ts', 'Invariance: none: reason');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(run.sha, 'test/a.ts', 'A2'));
  });

  test('english-conversion-tools/AC-14: renaming a test file to another test name under `none` exits 0', () => {
    const run = renamedTest('test/b.test.ts', 'Invariance: none: reason');
    expect(run.status, run.output).toBe(0);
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
    // CHANGED (english-conversion-tools/AC-22, english-conversion-comments/AC-2): .yml, .sh and .sql now have an A4
    // check under `comments` (spec english-conversion-comments, Check rules 1 and 2); they moved to the test below,
    // and .json and .txt, which still have no check, take their place here.
    { name: 'a .json file', scenario: 'jsonUnderComments', kind: 'comments' },
    { name: 'a .txt file', scenario: 'txtUnderComments', kind: 'comments' },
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

  // CHANGED (english-conversion-tools/AC-22, english-conversion-comments/AC-2): the .yml, .sh and .sql cases of the
  // test above; a comment-only change of these types is now checked by A4 and green.
  test.each([
    { name: 'a .yml file', scenario: 'ymlComment' },
    { name: 'a .sh file', scenario: 'shComment' },
    { name: 'a .sql file', scenario: 'sqlComment' },
  ])('english-conversion-comments/AC-2: `comments` on $name with only a translated comment exits 0', (item) => {
    const run = single(item.scenario, 'Invariance: comments: reason');
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('no check for this file type');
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

describe('english-conversion-tools/AC-31: merge commits and the first-parent line', () => {
  /**
   * A base with a source file and a test file. Branch `feature` gets a `comments` commit, branch `upstream` gets a commit
   * that removes an `it` from the test file and adds a .yml file, then `feature` merges `upstream` (no conflict). With
   * `evil`, the merge result also writes a file that neither parent holds. Returns the range from the fork point.
   */
  function merged(evil: boolean, message = 'merge upstream'): { dir: string; range: string; mergeSha: string } {
    const comment = scenario('commentPure');
    const tests = scenario('testRemoved');
    const dir = makeRepo({ [comment.path]: text(comment.old), [tests.path]: text(tests.old) }, f.map);
    const base = rev(dir);
    git(dir, undefined, 'switch', '-q', '-c', 'upstream');
    commit(
      dir,
      { write: { [tests.path]: text(tests.new), 'scripts/upstream.yml': 'a: 1\n' } },
      'Invariance: none: upstream change',
    );
    git(dir, undefined, 'switch', '-q', '--detach', base);
    git(dir, undefined, 'switch', '-q', '-c', 'feature');
    commit(dir, { write: { [comment.path]: text(comment.new) } }, 'Invariance: comments: translate comments');
    git(dir, undefined, 'merge', '-q', '--no-commit', '--no-ff', 'upstream');
    if (evil) writeFileSync(path.join(dir, 'src/evil.ts'), 'export const evil = 1;\n');
    git(dir, undefined, 'add', '-A');
    git(dir, undefined, 'commit', '-q', '-m', message);
    const head = rev(dir);
    return { dir, range: `${base}..${head}`, mergeSha: head.slice(0, 7) };
  }

  test('english-conversion-tools/AC-31: a clean merge of a file both sides changed in different hunks exits 0', () => {
    const file = 'docs/x.md';
    const lines = Array.from({ length: 20 }, (_, i) => `line ${String(i + 1)}`);
    const edit = (index: number, value: string) => text(lines.map((l, i) => (i === index ? value : l)));
    const dir = makeRepo({ [file]: text(lines) }, f.map);
    const base = rev(dir);
    git(dir, undefined, 'switch', '-q', '-c', 'upstream');
    commit(dir, { write: { [file]: edit(18, 'upstream bottom edit') } }, 'Invariance: none: upstream change');
    git(dir, undefined, 'switch', '-q', '--detach', base);
    git(dir, undefined, 'switch', '-q', '-c', 'feature');
    commit(dir, { write: { [file]: edit(1, 'feature top edit') } }, 'Invariance: none: feature change');
    git(dir, undefined, 'merge', '-q', '--no-edit', '--no-ff', 'upstream');
    const run = runCli(dir, `${base}..${rev(dir)}`, '--require-trailer');
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('merge commit changes files beyond its parents');
  });

  test('english-conversion-tools/AC-31: a merge commit carrying a trailer is still checked only as a merge', () => {
    const { dir, range } = merged(false, 'merge upstream\n\nInvariance: comments');
    const run = runCli(dir, range, '--require-trailer');
    expect(run.status, run.output).toBe(0);
  });

  test('english-conversion-tools/AC-31: a clean merge of the base is not checked, also with --require-trailer', () => {
    const { dir, range } = merged(false);
    const run = runCli(dir, range, '--require-trailer');
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('A2');
    expect(run.output).not.toContain('no check for this file type');
    expect(run.output).not.toContain('missing Invariance trailer');
  });

  test('english-conversion-tools/AC-31: a merge whose result changes a file beyond its parents exits 1', () => {
    const { dir, range, mergeSha } = merged(true);
    const run = runCli(dir, range, '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${mergeSha}: merge commit changes files beyond its parents`);
  });
});

describe('english-conversion-tools/AC-31: merge commits judged against git merge-tree', () => {
  const file = 'docs/x.md';
  const lines = Array.from({ length: 20 }, (_, i) => `line ${String(i + 1)}`);
  const edit = (edits: Record<number, string>) => text(lines.map((l, i) => edits[i] ?? l));

  function gitRaw(dir: string, ...args: string[]) {
    return spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
  }

  /** Branches `upstream` and `feature` fork from the base, each with one edit commit; HEAD is `feature`. */
  function forked(upstream: Record<number, string>, feature: Record<number, string>) {
    const dir = makeRepo({ [file]: text(lines) }, f.map);
    const base = rev(dir);
    git(dir, undefined, 'switch', '-q', '-c', 'upstream');
    commit(dir, { write: { [file]: edit(upstream) } }, 'Invariance: none: upstream change');
    git(dir, undefined, 'switch', '-q', '--detach', base);
    git(dir, undefined, 'switch', '-q', '-c', 'feature');
    commit(dir, { write: { [file]: edit(feature) } }, 'Invariance: none: feature change');
    return { dir, base };
  }

  function finish(dir: string, base: string): { run: CliResult; mergeSha: string } {
    git(dir, undefined, 'add', '-A');
    git(dir, undefined, 'commit', '-q', '-m', 'merge upstream');
    return { run: runCli(dir, `${base}..${rev(dir)}`, '--require-trailer'), mergeSha: rev(dir).slice(0, 7) };
  }

  test('english-conversion-tools/AC-31: a clean merge of edits to lines with one line between them exits 0', () => {
    const { dir, base } = forked({ 4: 'upstream edit' }, { 6: 'feature edit' });
    const merge = gitRaw(dir, 'merge', '--no-commit', '--no-ff', 'upstream');
    expect(merge.status, merge.stdout).toBe(0);
    const { run } = finish(dir, base);
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('merge commit changes files beyond its parents');
  });

  test('english-conversion-tools/AC-31: a conflict resolved by taking our side whole exits 1 as a merge beyond its parents', () => {
    const { dir, base } = forked({ 5: 'upstream edit' }, { 5: 'feature edit' });
    const merge = gitRaw(dir, 'merge', '--no-commit', '--no-ff', 'upstream');
    expect(merge.status, 'the merge must conflict').toBe(1);
    git(dir, undefined, 'checkout', '--ours', file);
    const { run, mergeSha } = finish(dir, base);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${mergeSha}: merge commit changes files beyond its parents`);
    expect(run.output).not.toContain('cannot read the merge');
  });

  test('english-conversion-tools/AC-31: a conflict resolved by taking their side whole exits 1 as a merge beyond its parents', () => {
    const { dir, base } = forked({ 5: 'upstream edit' }, { 5: 'feature edit' });
    const merge = gitRaw(dir, 'merge', '--no-commit', '--no-ff', 'upstream');
    expect(merge.status, 'the merge must conflict').toBe(1);
    git(dir, undefined, 'checkout', '--theirs', file);
    const { run, mergeSha } = finish(dir, base);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${mergeSha}: merge commit changes files beyond its parents`);
  });

  test('english-conversion-tools/AC-31: a real conflict resolution exits 1 as a merge beyond its parents', () => {
    const { dir, base } = forked({ 5: 'upstream edit' }, { 5: 'feature edit' });
    const merge = gitRaw(dir, 'merge', '--no-commit', '--no-ff', 'upstream');
    expect(merge.status, 'the merge must conflict').toBe(1);
    writeFileSync(path.join(dir, file), edit({ 5: 'both edits resolved by hand' }));
    const { run, mergeSha } = finish(dir, base);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${mergeSha}: merge commit changes files beyond its parents`);
    expect(run.output).not.toContain('cannot read the merge');
  });

  test('english-conversion-tools/AC-31: a clean merge that drops one side of a file (tree differs from merge-tree) exits 1', () => {
    const { dir, base } = forked({ 18: 'upstream bottom edit' }, { 1: 'feature top edit' });
    const merge = gitRaw(dir, 'merge', '--no-commit', '--no-ff', 'upstream');
    expect(merge.status, merge.stdout).toBe(0);
    git(dir, undefined, 'checkout', 'upstream', '--', file);
    const { run, mergeSha } = finish(dir, base);
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${mergeSha}: merge commit changes files beyond its parents`);
  });

  test('english-conversion-tools/AC-31: an octopus merge exits 2 with `check:invariance: cannot read the merge <sha>`', () => {
    const dir = makeRepo({ [file]: text(lines) }, f.map);
    const base = rev(dir);
    for (const name of ['one', 'two']) {
      git(dir, undefined, 'switch', '-q', '--detach', base);
      git(dir, undefined, 'switch', '-q', '-c', name);
      commit(dir, { write: { [`docs/${name}.md`]: `${name}\n` } }, 'Invariance: none: side branch');
    }
    git(dir, undefined, 'switch', '-q', '--detach', base);
    git(dir, undefined, 'switch', '-q', '-c', 'feature');
    commit(dir, { write: { 'docs/feature.md': 'feature\n' } }, 'Invariance: none: feature change');
    git(dir, undefined, 'merge', '-q', '--no-edit', 'one', 'two');
    const parents = spawnSync('git', ['rev-list', '--parents', '-n', '1', 'HEAD'], { cwd: dir, encoding: 'utf8' });
    expect(parents.stdout.trim().split(/\s+/), 'the merge has three parents').toHaveLength(4);
    const run = runCli(dir, `${base}..${rev(dir)}`);
    expect(run.status, run.output).toBe(2);
    expect(run.output).toContain(`check:invariance: cannot read the merge ${rev(dir).slice(0, 7)}`);
  });
});

describe('english-conversion-tools/AC-35: fix forward', () => {
  type Kind = 'comments' | 'docs';
  const KIND_SETUP = {
    comments: {
      file: 'src/fwd.ts',
      check: 'A4',
      render: (a: number, b: number, more: { tail?: string[]; extra?: string[] } = {}) =>
        text([
          `// At most ${String(a)} percent of the capacity.`,
          `// Wait ${String(b)} seconds.`,
          ...(more.extra ?? []),
          'export const limit = 1;',
          ...(more.tail ?? []),
        ]),
    },
    docs: {
      file: 'docs/fwd.md',
      check: 'B1',
      render: (a: number, b: number, more: { tail?: string[]; extra?: string[] } = {}) =>
        text([
          '# Title',
          '',
          `At most ${String(a)} percent of the capacity.`,
          '',
          `Wait ${String(b)} seconds.`,
          ...(more.extra ?? []),
          ...(more.tail ?? []),
        ]),
    },
  } as const;
  const trailer = (kind: string) => `Invariance: ${kind}: fix forward test`;

  function setup(kind: Kind) {
    const k = KIND_SETUP[kind];
    const dir = makeRepo({ [k.file]: k.render(90, 30) }, f.map);
    const write = (content: string) => ({ write: { [k.file]: content } });
    return { dir, k, write };
  }

  const pairs: { kind: Kind; label: string; flags: string[] }[] = [
    { kind: 'comments', label: 'no flags', flags: [] },
    { kind: 'comments', label: '--one-kind', flags: ['--one-kind'] },
    { kind: 'docs', label: 'no flags', flags: [] },
    { kind: 'docs', label: '--one-kind', flags: ['--one-kind'] },
  ];
  test.each(pairs)(
    'english-conversion-tools/AC-35: an exact inverse pair of $kind is green with a fixed forward note ($label)',
    ({ kind, flags }) => {
      const { dir, k, write } = setup(kind);
      const x = commit(dir, write(k.render(80, 20)), trailer(kind));
      const y = commit(dir, write(k.render(90, 30)), trailer(kind));
      const run = runCli(dir, rangeFromBase(dir), '--require-trailer', ...flags);
      expect(run.status, run.output).toBe(0);
      expect(run.output).toContain(`${x} ${k.file} ${kind}: fixed forward by ${y}`);
      expect(run.output).not.toContain(`${x} ${k.file} ${k.check}:`);
      expect(run.output).not.toContain(`${y} ${k.file} ${k.check}:`);
    },
  );

  const redCases: { name: string; kind: Kind; build: (dir: string, k: (typeof KIND_SETUP)[Kind]) => string[] }[] = [];
  for (const kind of ['comments', 'docs'] as const) {
    redCases.push(
      {
        name: `a partial revert of ${kind} stays red`,
        kind,
        build: (dir, k) => [
          commit(dir, { write: { [k.file]: k.render(80, 20) } }, trailer(kind)),
          commit(dir, { write: { [k.file]: k.render(90, 20) } }, trailer(kind)),
        ],
      },
      {
        name: `a revert of ${kind} with an item of its own stays red`,
        kind,
        build: (dir, k) => [
          commit(dir, { write: { [k.file]: k.render(80, 20) } }, trailer(kind)),
          commit(
            dir,
            {
              write: {
                [k.file]: k.render(90, 30, { extra: [kind === 'docs' ? '\nRetry 5 times.' : '// Retry 5 times.'] }),
              },
            },
            trailer(kind),
          ),
        ],
      },
      {
        name: `a fix of ${kind} spread over two commits stays red`,
        kind,
        build: (dir, k) => [
          commit(dir, { write: { [k.file]: k.render(80, 20) } }, trailer(kind)),
          commit(dir, { write: { [k.file]: k.render(90, 20) } }, trailer(kind)),
          commit(dir, { write: { [k.file]: k.render(90, 30) } }, trailer(kind)),
        ],
      },
      {
        name: `a ${kind} revert with another commit between them that changes the file stays red`,
        kind,
        build: (dir, k) => [
          commit(dir, { write: { [k.file]: k.render(80, 20) } }, trailer(kind)),
          commit(dir, { write: { [k.file]: k.render(80, 20, { tail: ['// extra tail'] }) } }, 'Invariance: none: tail'),
          commit(dir, { write: { [k.file]: k.render(90, 30, { tail: ['// extra tail'] }) } }, trailer(kind)),
        ],
      },
      {
        name: `a ${kind} revert committed as a none commit stays red`,
        kind,
        build: (dir, k) => [
          commit(dir, { write: { [k.file]: k.render(80, 20) } }, trailer(kind)),
          commit(dir, { write: { [k.file]: k.render(90, 30) } }, 'Invariance: none: revert'),
        ],
      },
      {
        name: `a ${kind} revert of another kind stays red`,
        kind,
        build: (dir, k) => [
          commit(dir, { write: { [k.file]: k.render(80, 20) } }, trailer(kind)),
          commit(dir, { write: { [k.file]: k.render(90, 30) } }, trailer('rename')),
        ],
      },
    );
  }
  test.each(redCases)('english-conversion-tools/AC-35: $name', (rc) => {
    const { dir, k } = setup(rc.kind);
    const shas = rc.build(dir, k);
    const run = runCli(dir, rangeFromBase(dir), '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${shas[0] ?? ''} ${k.file} ${k.check}: `);
    expect(run.output).not.toContain('fixed forward by');
  });

  test('english-conversion-tools/AC-35: a merge that changes the file between X and Y keeps both red', () => {
    const { dir, k, write } = setup('comments');
    const base = rev(dir);
    git(dir, undefined, 'switch', '-q', '-c', 'upstream');
    commit(dir, write(k.render(90, 30, { tail: ['// upstream tail'] })), 'Invariance: none: upstream change');
    git(dir, undefined, 'switch', '-q', '--detach', base);
    git(dir, undefined, 'switch', '-q', '-c', 'feature');
    const x = commit(dir, write(k.render(80, 20)), trailer('comments'));
    git(dir, undefined, 'merge', '-q', '--no-edit', '--no-ff', 'upstream');
    commit(dir, write(k.render(90, 30, { tail: ['// upstream tail'] })), trailer('comments'));
    const run = runCli(dir, `${base}..${rev(dir)}`, '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${x} ${k.file} A4: `);
    expect(run.output).not.toContain('fixed forward by');
  });

  test('english-conversion-tools/AC-35: X with a token hit (not a multiset hit) stays red although Y reverts it', () => {
    const { dir, k, write } = setup('comments');
    const withToken = (text: string, value: number) => text.replace('limit = 1', `limit = ${String(value)}`);
    const x = commit(dir, write(withToken(k.render(80, 20), 2)), trailer('comments'));
    commit(dir, write(k.render(90, 30)), trailer('comments'));
    const run = runCli(dir, rangeFromBase(dir), '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${x} ${k.file} A4: tokens: `);
    expect(run.output).not.toContain('fixed forward by');
  });

  test('english-conversion-tools/AC-35: Y with a token hit of its own stays red', () => {
    const { dir, k, write } = setup('comments');
    const x = commit(dir, write(k.render(80, 20)), trailer('comments'));
    const y = commit(dir, write(k.render(90, 30).replace('limit = 1', 'limit = 3')), trailer('comments'));
    const run = runCli(dir, rangeFromBase(dir), '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${y} ${k.file} A4: tokens: `);
    expect(run.output).not.toContain(`${x} ${k.file} comments: fixed forward`);
  });

  test('english-conversion-tools/AC-35: a docs X with a structure hit (B2) stays red although Y reverts it', () => {
    const { dir, k, write } = setup('docs');
    const x = commit(dir, write(k.render(80, 20).replace('# Title', '## Title')), trailer('docs'));
    commit(dir, write(k.render(90, 30)), trailer('docs'));
    const run = runCli(dir, rangeFromBase(dir), '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${x} ${k.file} B2: structure: `);
    expect(run.output).not.toContain('fixed forward by');
  });

  test('english-conversion-tools/AC-35: pairs are made earliest unmatched X first, and the odd commit stays red', () => {
    const { dir, k, write } = setup('comments');
    const c1 = commit(dir, write(k.render(80, 30)), trailer('comments'));
    const c2 = commit(dir, write(k.render(90, 30)), trailer('comments'));
    const c3 = commit(dir, write(k.render(80, 30)), trailer('comments'));
    const run = runCli(dir, rangeFromBase(dir), '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${c1} ${k.file} comments: fixed forward by ${c2}`);
    expect(run.output).toContain(`${c3} ${k.file} A4: comment references: numbers: -90 +80`);
    expect(run.output).not.toContain(`${c2} ${k.file} A4:`);
    expect(run.output).not.toContain(`${c1} ${k.file} A4:`);
    expect(run.output).not.toContain(`${c3} ${k.file} comments: fixed forward`);
  });
});

describe('english-conversion-tools/AC-32: non-ASCII paths and usage errors', () => {
  test('english-conversion-tools/AC-32: a test file at a non-ASCII path that loses an `it` exits 1 naming A2', () => {
    const s = scenario('testRemoved');
    const file = 'test/één.test.ts';
    const dir = makeRepo({ [file]: text(s.old) }, f.map);
    const sha = commit(dir, { write: { [file]: text(s.new) } }, 'Invariance: none: reason');
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(line(sha, file, 'A2'));
  });

  test('english-conversion-tools/AC-32: an unknown option exits 2 with `check:invariance: unknown option <option>`', () => {
    const s = scenario('commentPure');
    const dir = makeRepo({ [s.path]: text(s.old) }, f.map);
    commit(dir, { write: { [s.path]: text(s.new) } }, 'Invariance: comments: translate comments');
    const run = runCli(dir, rangeFromBase(dir), '--require-trailers');
    expect(run.status, run.output).toBe(2);
    expect(run.output).toContain('check:invariance: unknown option --require-trailers');
  });

  test('english-conversion-tools/AC-32: a second positional word exits 2', () => {
    const s = scenario('commentPure');
    const dir = makeRepo({ [s.path]: text(s.old) }, f.map);
    commit(dir, { write: { [s.path]: text(s.new) } }, 'Invariance: comments: translate comments');
    const run = runCli(dir, rangeFromBase(dir), 'extra');
    expect(run.status, run.output).toBe(2);
  });

  // The base is an unrelated root, so the range holds the root commit of the other line, whose parent does not exist.
  test('english-conversion-tools/AC-32: a commit in the range whose parent cannot be read exits 2', () => {
    const s = scenario('commentPure');
    const dir = makeRepo({ [s.path]: text(s.old) }, f.map);
    const root = rev(dir);
    commit(dir, { write: { [s.path]: text(s.new) } }, 'Invariance: comments: translate comments');
    const head = rev(dir);
    git(dir, undefined, 'switch', '-q', '--orphan', 'other');
    git(dir, undefined, 'commit', '-q', '--allow-empty', '-m', 'unrelated root');
    const unrelated = rev(dir);
    const run = runCli(dir, `${unrelated}..${head}`);
    expect(run.status, run.output).toBe(2);
    expect(run.output).toContain(`check:invariance: cannot read the parent of ${root.slice(0, 7)}`);
    expect(spawnSync('git', ['rev-parse', `${root}^`], { cwd: dir }).status).not.toBe(0);
  });
});

describe('english-conversion-tools/AC-34: A2 growth is a note, a loss is red', () => {
  const two = "test('a', () => {});\ntest('b', () => {});\n";
  const one = "test('a', () => {});\n";

  test('english-conversion-tools/AC-34: a commit that only adds an it exits 0 and prints an A2 note', () => {
    const dir = makeRepo({ 'test/a.test.ts': one }, f.map);
    const sha = commit(dir, { write: { 'test/a.test.ts': two } });
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain(`${sha} test/a.test.ts A2 note: tests: 1 -> 2`);
    expect(run.output).not.toContain(line(sha, 'test/a.test.ts', 'A2'));
  });

  test('english-conversion-tools/AC-34: added describe and expect each print a note and exit 0', () => {
    const dir = makeRepo({ 'test/a.test.ts': "it('a', () => {\n  expect(1).toBe(1);\n});\n" }, f.map);
    const next =
      "describe('s', () => {\n  it('a', () => {\n    expect(1).toBe(1);\n    expect(2).toBe(2);\n  });\n});\n";
    const sha = commit(dir, { write: { 'test/a.test.ts': next } }, 'Invariance: none: reason');
    const run = runCli(dir, rangeFromBase(dir), '--require-trailer');
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain(`${sha} test/a.test.ts A2 note: describes: 0 -> 1`);
    expect(run.output).toContain(`${sha} test/a.test.ts A2 note: expects: 1 -> 2`);
  });

  test('english-conversion-tools/AC-34: an it added to one file and removed from another exits 1 naming A2 for the second', () => {
    const dir = makeRepo({ 'test/a.test.ts': one, 'test/b.test.ts': two }, f.map);
    const sha = commit(dir, { write: { 'test/a.test.ts': two, 'test/b.test.ts': one } });
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${line(sha, 'test/b.test.ts', 'A2')}tests: 2 -> 1`);
    expect(run.output).toContain(`${sha} test/a.test.ts A2 note: tests: 1 -> 2`);
    expect(run.output).not.toContain(line(sha, 'test/a.test.ts', 'A2'));
  });

  test('english-conversion-tools/AC-34: an it added and an expect removed in one file is red for the expect and notes the it', () => {
    const dir = makeRepo(
      { 'test/a.test.ts': "it('a', () => {\n  expect(1).toBe(1);\n  expect(2).toBe(2);\n});\n" },
      f.map,
    );
    const next = "it('a', () => {\n  expect(1).toBe(1);\n});\nit('b', () => {});\n";
    const sha = commit(dir, { write: { 'test/a.test.ts': next } });
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${line(sha, 'test/a.test.ts', 'A2')}expects: 2 -> 1`);
    expect(run.output).toContain(`${sha} test/a.test.ts A2 note: tests: 1 -> 2`);
  });

  test('english-conversion-tools/AC-34: a test file renamed out of test discovery still exits 1', () => {
    const dir = makeRepo({ 'test/a.test.ts': one }, f.map);
    const sha = commit(dir, { move: [['test/a.test.ts', 'test/a.ts']] }, 'Invariance: none: reason');
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${line(sha, 'test/a.ts', 'A2')}renamed out of test discovery`);
  });

  test('english-conversion-tools/AC-34: deleting a skipped test exits 1 naming A2', () => {
    const dir = makeRepo({ 'test/a.test.ts': "it.skip('a', () => {});\nit('b', () => {});\n" }, f.map);
    const sha = commit(dir, { write: { 'test/a.test.ts': "it('b', () => {});\n" } });
    const run = runCli(dir, rangeFromBase(dir));
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${line(sha, 'test/a.test.ts', 'A2')}skips: 1 -> 0`);
  });
});
