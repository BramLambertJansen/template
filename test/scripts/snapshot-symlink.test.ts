import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { schrijfSnapshot } from '../../scripts/kit/snapshot-van-ci.mjs';

// pr:snapshot writes without a prompt, outside the sandbox: a symlink in place of a target or one of its parent
// directories must never lead to a write outside the working tree.
const DIRS: string[] = [];
const SQL = 'db/schema.snapshot.sql';
const TS = 'src/api/db/schema.ts';
const CORE = 'src/core/api/db/schema.ts';
const INHOUD = { [SQL]: 'select 1;\n', [TS]: 'export {};\n', [CORE]: 'export const core = 1;\n' };

afterEach(() => {
  for (const dir of DIRS.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function werkmap() {
  const basis = mkdtempSync(path.join(tmpdir(), 'snap-link-'));
  DIRS.push(basis);
  const root = path.join(basis, 'root');
  const buiten = path.join(basis, 'buiten');
  mkdirSync(root);
  mkdirSync(buiten);
  return { root, buiten };
}

describe('schrijfSnapshot refuses symlinks', () => {
  test('a symlinked target file: refused, the file behind it stays untouched', () => {
    const { root, buiten } = werkmap();
    mkdirSync(path.join(root, 'db'));
    writeFileSync(path.join(buiten, 'geheim'), 'keep');
    symlinkSync(path.join(buiten, 'geheim'), path.join(root, SQL));
    expect(() => {
      schrijfSnapshot(root, INHOUD);
    }).toThrow(/symlink/);
    expect(readFileSync(path.join(buiten, 'geheim'), 'utf8')).toBe('keep');
  });

  test.each(['db', 'src', 'src/api', 'src/api/db', 'src/core', 'src/core/api', 'src/core/api/db'])(
    'a symlinked directory %s: refused, nothing written outside',
    (map) => {
      const { root, buiten } = werkmap();
      const ouder = path.dirname(map);
      if (ouder !== '.') mkdirSync(path.join(root, ouder), { recursive: true });
      symlinkSync(buiten, path.join(root, map));
      expect(() => {
        schrijfSnapshot(root, INHOUD);
      }).toThrow(/symlink/);
      expect(readdirSync(buiten)).toStrictEqual([]);
    },
  );

  test('a dangling symlink as target file: refused', () => {
    const { root, buiten } = werkmap();
    mkdirSync(path.join(root, 'db'));
    symlinkSync(path.join(buiten, 'nieuw'), path.join(root, SQL));
    expect(() => {
      schrijfSnapshot(root, INHOUD);
    }).toThrow(/symlink/);
    expect(readdirSync(buiten)).toStrictEqual([]);
  });

  test('regular layout, existing or missing files: both files are written', () => {
    const { root } = werkmap();
    mkdirSync(path.join(root, 'db'));
    writeFileSync(path.join(root, SQL), 'old');
    schrijfSnapshot(root, INHOUD);
    expect(readFileSync(path.join(root, SQL), 'utf8')).toBe(INHOUD[SQL]);
    expect(readFileSync(path.join(root, TS), 'utf8')).toBe(INHOUD[TS]);
    expect(readFileSync(path.join(root, CORE), 'utf8')).toBe(INHOUD[CORE]);
  });
});
