import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { conflictMarkerViolations, markerLines } from '../../scripts/kit/conflictmarkers.mjs';
import { checks, strict } from '../../scripts/kit/ratchet.mjs';

// Lesson #495: conflict markers in Markdown, YAML or JSON were caught by no check. The markers are built up here, so
// this file itself holds none in column 1.
const BEGIN = '<'.repeat(7);
const MIDDLE = '='.repeat(7);
const BASE = '|'.repeat(7);
const END = '>'.repeat(7);
const conflict = (...lines: string[]) => `${lines.join('\n')}\n`;

describe('conflictmarkers: markerRegels', () => {
  test('a full conflict with labels: begin, middle and end', () => {
    const text = conflict('# Heading', `${BEGIN} HEAD`, 'ours', MIDDLE, 'theirs', `${END} origin/main`, 'rest');

    expect(markerLines(text)).toStrictEqual([2, 4, 6]);
  });

  test('markers without label, with diff3 base and with CRLF', () => {
    const text = [BEGIN, 'ours', `${BASE} merged common ancestors`, 'base', MIDDLE, 'theirs', END, ''].join('\r\n');

    expect(markerLines(text)).toStrictEqual([1, 3, 5, 7]);
  });

  test('a BOM before the first marker does not hide it', () => {
    expect(markerLines(`\uFEFF${BEGIN} HEAD\nours\n`)).toStrictEqual([1]);
  });

  test('a half conflict counts too: only begin or only end', () => {
    expect(markerLines(conflict(`${BEGIN} HEAD`, 'ours'))).toStrictEqual([1]);
    expect(markerLines(conflict('theirs', `${END} origin/main`))).toStrictEqual([2]);
  });

  test('no marker: setext heading, indented, longer run, in the middle of the line', () => {
    const text = conflict(
      'Title',
      MIDDLE,
      `    ${BEGIN} HEAD`,
      `> ${END} origin/main`,
      `${BEGIN}< HEAD`,
      `${END}>`,
      `text ${BEGIN} HEAD`,
      `${MIDDLE}=`,
      BASE,
    );

    expect(markerLines(text)).toStrictEqual([]);
  });
});

describe('conflictmarkers: tracked files', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const map of dirs.splice(0)) rmSync(map, { recursive: true, force: true });
  });

  function repo(files: Record<string, string | Buffer>): string {
    const root = mkdtempSync(path.join(tmpdir(), 'conflictmarkers-'));
    dirs.push(root);
    expect(spawnSync('git', ['init', '-q'], { cwd: root }).status).toBe(0);
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      writeFileSync(path.join(root, name), content);
    }
    expect(spawnSync('git', ['add', '-A'], { cwd: root }).status).toBe(0);
    return root;
  }

  test('reports path and line in Markdown, YAML and JSON; not in an untracked file', () => {
    const marker = conflict('a', `${BEGIN} HEAD`, 'b', MIDDLE, 'c', `${END} x`);
    const root = repo({ 'CHANGELOG.md': marker, 'docs/a.yml': marker, 'b.json': 'ok\n' });
    writeFileSync(path.join(root, 'loose.md'), marker);

    expect(conflictMarkerViolations(root).map(({ key }) => key)).toStrictEqual([
      'CHANGELOG.md:2',
      'CHANGELOG.md:4',
      'CHANGELOG.md:6',
      'docs/a.yml:2',
      'docs/a.yml:4',
      'docs/a.yml:6',
    ]);
  });

  test('skips a binary file (NUL at the start)', () => {
    const root = repo({ 'image.png': Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(`\n${BEGIN} HEAD\n`)]) });

    expect(conflictMarkerViolations(root)).toStrictEqual([]);
  });

  test('missing input: tracked but removed from the worktree counts as empty, not as an error', () => {
    const root = repo({ 'gone.md': 'text\n', 'stays.md': conflict(`${BEGIN} HEAD`) });
    rmSync(path.join(root, 'gone.md'));

    expect(conflictMarkerViolations(root).map(({ key }) => key)).toStrictEqual(['stays.md:1']);
  });

  test('missing input: no git repository aborts the check instead of reporting nothing', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'conflictmarkers-'));
    dirs.push(root);

    expect(() => conflictMarkerViolations(root)).toThrow();
  });

  test('the current repository has no conflict markers', () => {
    expect(conflictMarkerViolations(process.cwd())).toStrictEqual([]);
  });
});

describe('conflictmarkers: strict channel of pnpm ratchet', () => {
  test('is in strict, not in the baseline checks', () => {
    expect(Object.keys(strict)).toContain('conflictmarkers');
    expect(Object.keys(checks)).not.toContain('conflictmarkers');
  });
});
