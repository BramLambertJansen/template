// Tests for part A of docs/template/specs/english-conversion-strings.md, check rule 5 (lesson #1183): a merge commit
// whose tree equals the tree of `git merge-tree --write-tree` of its two parents changes nothing beyond its parents,
// also when `git diff-tree --cc` prints a combined hunk for adjacent lines; any other merge tree stays red with
// `merge commit changes files beyond its parents` (AC-5). Needs git 2.38 or later for `merge-tree --write-tree`.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { git } from '../rails/schaduw-kit.ts';
import { cleanUp, commit, makeRepo, rev, runCli, text } from './invariance-kit.ts';

const FILE = 'src/list.ts';
const LINES = Array.from({ length: 12 }, (_, i) => `export const item${String(i + 1)} = ${String(i + 1)};`);
const edit = (index: number, value: string): string => text(LINES.map((l, i) => (i === index ? value : l)));
const both = (first: [number, string], second: [number, string]): string =>
  text(LINES.map((l, i) => (i === first[0] ? first[1] : i === second[0] ? second[1] : l)));

afterEach(cleanUp);

function out(dir: string, ...args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd: dir,
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout };
}

interface Setup {
  dir: string;
  base: string;
}

/** A base with FILE; branch `upstream` writes `upstream`, branch `feature` (checked out) writes `feature`. */
function diverged(upstream: string, feature: string): Setup {
  const dir = makeRepo({ [FILE]: text(LINES) });
  const base = rev(dir);
  git(dir, undefined, 'switch', '-q', '-c', 'upstream');
  commit(dir, { write: { [FILE]: upstream } }, 'Invariance: none: upstream change');
  git(dir, undefined, 'switch', '-q', '--detach', base);
  git(dir, undefined, 'switch', '-q', '-c', 'feature');
  commit(dir, { write: { [FILE]: feature } }, 'Invariance: none: feature change');
  return { dir, base };
}

/** The tree `git merge-tree --write-tree` computes for the two parents of HEAD, and the tree of HEAD. */
function trees(dir: string): { computed: string; actual: string } {
  const merged = out(dir, 'merge-tree', '--write-tree', 'HEAD^1', 'HEAD^2');
  return { computed: merged.stdout.split('\n')[0] ?? '', actual: rev(dir, 'HEAD^{tree}') };
}

const ccHunk = (dir: string): string => out(dir, 'diff-tree', '--cc', '-r', '--no-commit-id', '-p', 'HEAD').stdout;

// Lines 5 and 7 change on the two sides with one unchanged line between them: git merges them cleanly, but their
// context overlaps, so `git diff-tree --cc` prints one combined hunk for the merge.
const adjacent = (): Setup => diverged(edit(4, 'export const item5 = 50;'), edit(6, 'export const item7 = 70;'));

describe('english-conversion-strings/AC-5: clean merges and merges with their own changes', () => {
  test('english-conversion-strings/AC-5: git 2.38 or later is available for merge-tree --write-tree (precondition)', () => {
    const version = out(process.cwd(), '--version').stdout;
    const [major, minor] = (/(\d+)\.(\d+)/.exec(version) ?? ['', '0', '0']).slice(1).map(Number);
    expect((major ?? 0) * 1000 + (minor ?? 0), version).toBeGreaterThanOrEqual(2038);
  });

  test('english-conversion-strings/AC-5: a clean merge of adjacent lines that --cc prints as a combined hunk exits 0', () => {
    const { dir, base } = adjacent();
    const merge = out(dir, 'merge', '-q', '--no-edit', '--no-ff', 'upstream');
    expect(merge.status, 'git merges the adjacent lines cleanly (precondition)').toBe(0);
    expect(ccHunk(dir), 'git diff-tree --cc prints a combined hunk (precondition, lesson #1183)').toContain('@@@');
    const { computed, actual } = trees(dir);
    expect(actual, 'the merge tree equals merge-tree --write-tree (precondition)').toBe(computed);
    const run = runCli(dir, `${base}..${rev(dir)}`, '--require-trailer');
    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('merge commit changes files beyond its parents');
  });

  test('english-conversion-strings/AC-5: a merge that also changes a line neither parent changed exits 1', () => {
    const { dir, base } = adjacent();
    git(dir, undefined, 'merge', '-q', '--no-commit', '--no-ff', 'upstream');
    writeFileSync(
      path.join(dir, FILE),
      both([4, 'export const item5 = 50;'], [6, 'export const item7 = 70;']).replace('item6 = 6', 'item6 = 60'),
    );
    git(dir, undefined, 'add', '-A');
    git(dir, undefined, 'commit', '-q', '-m', 'merge upstream');
    const { computed, actual } = trees(dir);
    expect(actual, 'the merge tree differs from merge-tree --write-tree (precondition)').not.toBe(computed);
    const run = runCli(dir, `${base}..${rev(dir)}`, '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${rev(dir).slice(0, 7)}: merge commit changes files beyond its parents`);
  });

  test('english-conversion-strings/AC-5: a merge that adds a file neither parent holds exits 1', () => {
    const { dir, base } = adjacent();
    git(dir, undefined, 'merge', '-q', '--no-commit', '--no-ff', 'upstream');
    writeFileSync(path.join(dir, 'src/evil.ts'), 'export const evil = 1;\n');
    git(dir, undefined, 'add', '-A');
    git(dir, undefined, 'commit', '-q', '-m', 'merge upstream');
    const run = runCli(dir, `${base}..${rev(dir)}`, '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${rev(dir).slice(0, 7)}: merge commit changes files beyond its parents`);
  });

  test('english-conversion-strings/AC-5: a merge that resolves a conflict on one line exits 1', () => {
    const { dir, base } = diverged(edit(5, 'export const item6 = 60;'), edit(5, 'export const item6 = 61;'));
    expect(out(dir, 'merge', '-q', '--no-edit', '--no-ff', 'upstream').status, 'the merge conflicts').not.toBe(0);
    writeFileSync(path.join(dir, FILE), edit(5, 'export const item6 = 62;'));
    git(dir, undefined, 'add', '-A');
    git(dir, undefined, 'commit', '-q', '--no-edit');
    const run = runCli(dir, `${base}..${rev(dir)}`, '--require-trailer');
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain(`${rev(dir).slice(0, 7)}: merge commit changes files beyond its parents`);
  });
});
