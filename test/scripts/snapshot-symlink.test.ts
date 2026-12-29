import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { writeSnapshot } from '../../scripts/kit/snapshot-van-ci.mjs';

// pr:snapshot writes without a prompt, outside the sandbox: a symlink in place of a target or one of its parent
// directories must never lead to a write outside the working tree.
const DIRS: string[] = [];
const SQL = 'db/schema.snapshot.sql';
const TS = 'src/api/db/schema.ts';
const CORE = 'src/core/api/db/schema.ts';
const CONTENT = { [SQL]: 'select 1;\n', [TS]: 'export {};\n', [CORE]: 'export const core = 1;\n' };

afterEach(() => {
  for (const dir of DIRS.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function worktree() {
  const base = mkdtempSync(path.join(tmpdir(), 'snap-link-'));
  DIRS.push(base);
  const root = path.join(base, 'root');
  const outside = path.join(base, 'buiten');
  mkdirSync(root);
  mkdirSync(outside);
  return { root, outside };
}

describe('schrijfSnapshot refuses symlinks', () => {
  test('a symlinked target file: refused, the file behind it stays untouched', () => {
    const { root, outside } = worktree();
    mkdirSync(path.join(root, 'db'));
    writeFileSync(path.join(outside, 'geheim'), 'keep');
    symlinkSync(path.join(outside, 'geheim'), path.join(root, SQL));
    expect(() => {
      writeSnapshot(root, CONTENT);
    }).toThrow(/symlink/);
    expect(readFileSync(path.join(outside, 'geheim'), 'utf8')).toBe('keep');
  });

  test.each(['db', 'src', 'src/api', 'src/api/db', 'src/core', 'src/core/api', 'src/core/api/db'])(
    'a symlinked directory %s: refused, nothing written outside',
    (map) => {
      const { root, outside } = worktree();
      const parent = path.dirname(map);
      if (parent !== '.') mkdirSync(path.join(root, parent), { recursive: true });
      symlinkSync(outside, path.join(root, map));
      expect(() => {
        writeSnapshot(root, CONTENT);
      }).toThrow(/symlink/);
      expect(readdirSync(outside)).toStrictEqual([]);
    },
  );

  test('a dangling symlink as target file: refused', () => {
    const { root, outside } = worktree();
    mkdirSync(path.join(root, 'db'));
    symlinkSync(path.join(outside, 'nieuw'), path.join(root, SQL));
    expect(() => {
      writeSnapshot(root, CONTENT);
    }).toThrow(/symlink/);
    expect(readdirSync(outside)).toStrictEqual([]);
  });

  test('regular layout, existing or missing files: both files are written', () => {
    const { root } = worktree();
    mkdirSync(path.join(root, 'db'));
    writeFileSync(path.join(root, SQL), 'old');
    writeSnapshot(root, CONTENT);
    expect(readFileSync(path.join(root, SQL), 'utf8')).toBe(CONTENT[SQL]);
    expect(readFileSync(path.join(root, TS), 'utf8')).toBe(CONTENT[TS]);
    expect(readFileSync(path.join(root, CORE), 'utf8')).toBe(CONTENT[CORE]);
  });
});
