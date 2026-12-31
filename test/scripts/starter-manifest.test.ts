import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { manifestFiles, overlayTarget, plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Repo split, decision S4 (docs/plans/backlog/split-inventory.md): `.kit/starter.json` lists the files that go to the
// starter while they still live in this repo. This test fails when a listed file reaches factory code: a repo file under
// rails/, scripts/kit/, .claude/, .kit/ or the factory test folders that is not itself on the list. Relative imports
// outside src/ are followed, so a house helper in between does not hide one. It reads static, re-export, side-effect and
// dynamic imports and require() with a literal path in any quote; a computed path or an absolute URL is not seen.
// An exception names the file, the import and the reason.
const REPO = path.join(import.meta.dirname, '../..');
const MANIFEST = '.kit/starter.json';
const FACTORY = [/^rails\//, /^scripts\/kit\//, /^\.claude\//, /^\.kit\//, /^test\/(hooks|docs|rails|scripts)\//];
const S4 = ['scripts/kit/check-policies.mjs', 'scripts/kit/check-secdef.mjs', 'scripts/kit/cage.mjs'];

type Exception = { file: string; import: string; reason: string };
// `all` is every file of the manifest: `files`, `rootFiles` and the expanded `trees` (absent in the check's own fixtures).
type Manifest = { files: string[]; exceptions: Exception[]; all?: string[] };
type Reader = (file: string) => string | null;

function readManifest(): Manifest {
  const manifest = unsafeCast<Manifest>(
    JSON.parse(readFileSync(path.join(REPO, MANIFEST), 'utf8')),
    '.kit/starter.json has files and exceptions',
  );
  return { ...manifest, all: manifestFiles(REPO) };
}

// One read, no exists check first: a missing file or a directory (ENOENT, EISDIR) reads as null.
const read: Reader = (file) => {
  try {
    return readFileSync(path.join(REPO, file), 'utf8');
  } catch {
    return null;
  }
};

/** The module specifiers of a source: `from`, `import '…'`, `import(…)` and `require(…)` with a literal path. */
function specifiers(source: string): string[] {
  return [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"`])([^'"`]+)\1/g)].map(
    (m) => m[2] ?? '',
  );
}

/** The repo-relative targets of the relative imports of `file`. */
function targets(file: string, source: string): string[] {
  return specifiers(source)
    .filter((spec) => spec.startsWith('.'))
    .map((spec) => path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)));
}

// The manifest itself goes to the starter with the files it lists, so reading it is no factory import.
function isFactory(target: string, manifest: Manifest): boolean {
  return (
    target !== MANIFEST &&
    FACTORY.some((pattern) => pattern.test(target)) &&
    !(manifest.all ?? manifest.files).includes(target)
  );
}

/**
 * The factory imports `file` reaches, as `importer → target`. Relative imports outside src/ are followed; a target
 * that cannot be read as written (no extension, a directory, missing) is not followed. An exception only covers a
 * listed file, so a factory import inside an unlisted helper always counts.
 */
function factoryImports(file: string, manifest: Manifest, reader: Reader = read): string[] {
  const found: string[] = [];
  const seen = new Set([file]);
  const row = [file];
  for (let current = row.shift(); current !== undefined; current = row.shift()) {
    for (const target of targets(current, reader(current) ?? '')) {
      const excepted = manifest.exceptions.some((u) => u.file === current && u.import === target);
      if (isFactory(target, manifest)) {
        found.push(...(excepted ? [] : [`${current} → ${target}`]));
      } else if (!target.startsWith('src/') && !seen.has(target) && reader(target) !== null) {
        seen.add(target);
        row.push(target);
      }
    }
  }
  return found;
}

describe('starter manifest (repo split, S4)', () => {
  const manifest = readManifest();

  test('the list is not empty and holds the three files of S4', () => {
    expect(manifest.files).toStrictEqual(expect.arrayContaining(S4));
  });

  test('every listed file exists and is listed once', () => {
    for (const file of manifest.files) expect(existsSync(path.join(REPO, file)), file).toBe(true);
    expect(new Set(manifest.files).size).toBe(manifest.files.length);
  });

  test('every exception names a listed file, an import it really has, and a reason', () => {
    for (const u of manifest.exceptions) {
      expect(manifest.files, u.file).toContain(u.file);
      expect(targets(u.file, read(u.file) ?? ''), `${u.file} imports ${u.import}`).toContain(u.import);
      expect(u.reason.trim(), `${u.file}: reason`).not.toBe('');
    }
  });

  test.each(readManifest().files)('%s reaches no factory code', (file) => {
    expect(factoryImports(file, manifest)).toStrictEqual([]);
  });

  test('the files of trees and rootFiles are all scanned for factory code', () => {
    const all = manifest.all ?? [];
    expect(all.length).toBeGreaterThan(manifest.files.length);
    for (const file of manifest.files) expect(all, file).toContain(file);
    const found = all
      .filter((file) => /\.(ts|tsx|mjs|js|cjs|mts)$/.test(file))
      .flatMap((file) => factoryImports(file, manifest));
    expect(found).toStrictEqual([]);
  });
});

// The code files of starter/ by the path they get in the assembled starter (`x.overlay` lands as `x`), with their source.
function starterCode(): Map<string, string> {
  const root = path.join(REPO, 'starter');
  const map = new Map<string, string>();
  for (const rel of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    const posix = rel.split(path.sep).join('/');
    if (/\.(ts|tsx|mjs|js|cjs|mts)(\.overlay)?$/.test(posix)) map.set(overlayTarget(posix), `starter/${posix}`);
  }
  return map;
}

describe('starter overlays reach no factory code', () => {
  const manifest = readManifest();
  const code = starterCode();
  const withOverlays: Manifest = { ...manifest, all: [...(manifest.all ?? []), ...code.keys()] };
  // Relative imports of an overlay resolve from the path it gets in the assembled starter.
  const reader: Reader = (file) => read(code.get(file) ?? file);

  test('the overlay code files are found', () => {
    expect([...code.keys()]).toStrictEqual(expect.arrayContaining(['eslint.config.js', 'scripts/kit/cage.mjs']));
  });

  test.each([...code.keys()])('%s', (file) => {
    expect(factoryImports(file, withOverlays, reader)).toStrictEqual([]);
  });
});

test('kit-names/AC-37: the module and the list of reserved names are in the assembled starter with class kit', () => {
  // An app has files of its own without a class in the manifest.
  if (!inTemplate(REPO)) return;
  const { classes } = plan(REPO);
  const files = ['scripts/kit/kit-names.json', 'scripts/kit/kit-names.mjs'];

  expect(files.map((file) => [file, classes.get(file)])).toStrictEqual(files.map((file) => [file, 'kit']));
});

test("the assembled starter holds the kit's typeface, both files and the licence, with class kit", () => {
  if (!inTemplate(REPO)) return;
  const { classes } = plan(REPO);
  const files = ['OFL-figtree.txt', 'figtree-latin-ext-wght-normal.woff2', 'figtree-latin-wght-normal.woff2'].map(
    (file) => `src/core/web/styles/fonts/${file}`,
  );

  expect(files.map((file) => [file, classes.get(file)])).toStrictEqual(files.map((file) => [file, 'kit']));
});

describe('starter manifest: the check itself', () => {
  const empty: Manifest = { files: ['scripts/a.mjs'], exceptions: [] };
  const sources =
    (map: Record<string, string>): Reader =>
    (file) =>
      map[file] ?? null;

  test('it sees every import form with a literal path, in any quote', () => {
    const source = [
      "import { x } from './kit/a.mjs';",
      "export { y } from './kit/b.mjs';",
      "export * from './kit/c.mjs';",
      "import '../rails/d.mjs';",
      "const e = await import('./kit/e.mjs');",
      'import f from "./kit/f.mjs";',
      'const g = await import(`./kit/g.mjs`);',
      "const h = require('../.kit/h.json');",
      "import pg from 'pg';",
      "import path from 'node:path';",
      "import { z } from './ports.mjs';",
    ].join('\n');
    expect(factoryImports('scripts/a.mjs', empty, sources({ 'scripts/a.mjs': source }))).toStrictEqual([
      'scripts/a.mjs → scripts/kit/a.mjs',
      'scripts/a.mjs → scripts/kit/b.mjs',
      'scripts/a.mjs → scripts/kit/c.mjs',
      'scripts/a.mjs → rails/d.mjs',
      'scripts/a.mjs → scripts/kit/e.mjs',
      'scripts/a.mjs → scripts/kit/f.mjs',
      'scripts/a.mjs → scripts/kit/g.mjs',
      'scripts/a.mjs → .kit/h.json',
    ]);
  });

  test('it follows a house helper outside src/ to a factory import behind it', () => {
    const reader = sources({
      'test/x/a.test.ts': "import { h } from '../support/helper.ts';",
      'test/support/helper.ts': "import { k } from '../../scripts/kit/facts.mjs';",
    });
    expect(factoryImports('test/x/a.test.ts', empty, reader)).toStrictEqual([
      'test/support/helper.ts → scripts/kit/facts.mjs',
    ]);
  });

  test('it does not follow src/, and a listed factory file or a named exception does not count', () => {
    const manifest: Manifest = {
      files: ['scripts/a.mjs', 'scripts/kit/cage.mjs'],
      exceptions: [{ file: 'scripts/a.mjs', import: 'rails/hooks/lib/parsed-words.mjs', reason: 'example' }],
    };
    const reader = sources({
      'scripts/a.mjs': [
        "import { a } from './kit/cage.mjs';",
        "const b = await import('../rails/hooks/lib/parsed-words.mjs');",
        "import { c } from '../src/x.ts';",
      ].join('\n'),
      'src/x.ts': "import { d } from '../scripts/kit/facts.mjs';",
      'scripts/kit/cage.mjs': '',
    });
    expect(factoryImports('scripts/a.mjs', manifest, reader)).toStrictEqual([]);
  });
});
