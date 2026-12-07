// Tests for scripts/kit/format-check.mjs (lesson #1219): `pnpm format:check` must not fail on untracked sandbox
// overlays (.bashrc, .mcp.json, .claude/commands, ...) that git lists but the sandbox denies reading, while a
// tracked file stays checked even when it is unreadable.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';

interface Targets {
  files: string[];
  skipped: string[];
}
interface FormatCheckModule {
  formatTargets(input: {
    tracked: readonly string[];
    untracked: readonly string[];
    readable: (file: string) => boolean;
  }): Targets;
  chunks(files: readonly string[], size: number): string[][];
}

const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/format-check.mjs');
let mod: FormatCheckModule;

beforeAll(async () => {
  mod = unsafeCast<FormatCheckModule>(await import(SCRIPT), 'dynamic import of an untyped .mjs module');
});

const hidden =
  (...names: string[]) =>
  (file: string) =>
    !names.includes(file);

interface TargetCase {
  name: string;
  tracked: string[];
  untracked: string[];
  unreadable: string[];
  files: string[];
  skipped: string[];
}

const TARGET_CASES: TargetCase[] = [
  {
    name: 'a readable untracked path is kept',
    tracked: ['a.ts'],
    untracked: ['new.ts'],
    unreadable: [],
    files: ['a.ts', 'new.ts'],
    skipped: [],
  },
  {
    name: 'an unreadable untracked path is skipped and named',
    tracked: ['a.ts'],
    untracked: ['.bashrc', 'new.ts'],
    unreadable: ['.bashrc'],
    files: ['a.ts', 'new.ts'],
    skipped: ['.bashrc'],
  },
  {
    name: 'an unreadable TRACKED path stays in files (never filtered)',
    tracked: ['a.ts', 'hidden.ts'],
    untracked: [],
    unreadable: ['hidden.ts'],
    files: ['a.ts', 'hidden.ts'],
    skipped: [],
  },
  {
    name: 'a path in both lists counts as tracked, once',
    tracked: ['a.ts', 'b.ts'],
    untracked: ['b.ts', 'c.ts'],
    unreadable: ['b.ts'],
    files: ['a.ts', 'b.ts', 'c.ts'],
    skipped: [],
  },
  {
    name: 'duplicates inside one list appear once, order kept',
    tracked: ['b.ts', 'a.ts', 'b.ts'],
    untracked: ['z.ts', 'y.ts', 'z.ts', '.mcp.json', '.mcp.json'],
    unreadable: ['.mcp.json'],
    files: ['b.ts', 'a.ts', 'z.ts', 'y.ts'],
    skipped: ['.mcp.json'],
  },
  {
    name: 'tracked paths come first, then readable untracked, input order; skipped in input order',
    tracked: ['t2.ts', 't1.ts'],
    untracked: ['.claude/commands', 'u2.ts', '.bashrc', 'u1.ts'],
    unreadable: ['.claude/commands', '.bashrc'],
    files: ['t2.ts', 't1.ts', 'u2.ts', 'u1.ts'],
    skipped: ['.claude/commands', '.bashrc'],
  },
  {
    name: 'empty input gives empty output',
    tracked: [],
    untracked: [],
    unreadable: [],
    files: [],
    skipped: [],
  },
];

describe('formatTargets', () => {
  test.each(TARGET_CASES)('$name', ({ tracked, untracked, unreadable, files, skipped }) => {
    const result = mod.formatTargets({ tracked, untracked, readable: hidden(...unreadable) });
    expect(result.files).toEqual(files);
    expect(result.skipped).toEqual(skipped);
  });

  test('asks readable() about untracked paths only, so a hidden tracked file cannot be dropped', () => {
    const asked: string[] = [];
    const result = mod.formatTargets({
      tracked: ['t.ts'],
      untracked: ['u.ts'],
      readable: (file) => {
        asked.push(file);
        return false;
      },
    });
    expect(result.files).toEqual(['t.ts']);
    expect(result.skipped).toEqual(['u.ts']);
    expect(asked).not.toContain('t.ts');
  });
});

describe('chunks', () => {
  const list = (n: number): string[] => Array.from({ length: n }, (_, i) => `f${String(i)}.ts`);
  const CASES: { name: string; n: number; size: number; lengths: number[] }[] = [
    { name: '0 files give no chunks', n: 0, size: 3, lengths: [] },
    { name: 'exact multiple', n: 6, size: 3, lengths: [3, 3] },
    { name: 'remainder in the last chunk', n: 7, size: 3, lengths: [3, 3, 1] },
    { name: 'fewer files than size', n: 2, size: 5, lengths: [2] },
    { name: 'size 1', n: 3, size: 1, lengths: [1, 1, 1] },
  ];

  test.each(CASES)('$name', ({ n, size, lengths }) => {
    const input = list(n);
    const result = mod.chunks(input, size);
    expect(result.map((chunk) => chunk.length)).toEqual(lengths);
    expect(result.flat()).toEqual(input);
  });
});

describe('format-check CLI', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  const run = (cmd: string, args: string[]) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8' });

  const makeRepo = (json: string): void => {
    dir = mkdtempSync(path.join(tmpdir(), 'format-check-'));
    expect(run('git', ['init', '--quiet']).status).toBe(0);
    writeFileSync(path.join(dir, 'a.json'), json);
    expect(run('git', ['add', 'a.json']).status).toBe(0);
  };

  test('exits 0 when every tracked file is formatted', () => {
    makeRepo('{ "a": 1 }\n');
    const result = run(process.execPath, [SCRIPT]);
    expectAbsent(result.stderr, /format:check: skipped/, {
      recognizes: ['format:check: skipped 2 unreadable untracked path(s): a, b'],
    });
    expect(result.status).toBe(0);
  });

  test('exits non-zero when a tracked file is badly formatted', () => {
    makeRepo('{"a":1}');
    const result = run(process.execPath, [SCRIPT]);
    expect(result.status).not.toBe(0);
    expect(result.status).not.toBeNull();
  });
});
