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
const FABRIEK = [/^rails\//, /^scripts\/kit\//, /^\.claude\//, /^\.kit\//, /^test\/(hooks|docs|rails|scripts)\//];
const S4 = ['scripts/kit/check-policies.mjs', 'scripts/kit/check-secdef.mjs', 'scripts/kit/kooi.mjs'];

type Uitzondering = { file: string; import: string; reason: string };
// `alle` is every file of the manifest: `files`, `rootFiles` and the expanded `trees` (absent in the check's own fixtures).
type Manifest = { files: string[]; exceptions: Uitzondering[]; alle?: string[] };
type Lezer = (file: string) => string | null;

function leesManifest(): Manifest {
  const manifest = unsafeCast<Manifest>(
    JSON.parse(readFileSync(path.join(REPO, MANIFEST), 'utf8')),
    '.kit/starter.json has files and exceptions',
  );
  return { ...manifest, alle: manifestFiles(REPO) };
}

// One read, no exists check first: a missing file or a directory (ENOENT, EISDIR) reads as null.
const lees: Lezer = (file) => {
  try {
    return readFileSync(path.join(REPO, file), 'utf8');
  } catch {
    return null;
  }
};

/** The module specifiers of a source: `from`, `import '…'`, `import(…)` and `require(…)` with a literal path. */
function specifiers(bron: string): string[] {
  return [...bron.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"`])([^'"`]+)\1/g)].map(
    (m) => m[2] ?? '',
  );
}

/** The repo-relative targets of the relative imports of `file`. */
function doelen(file: string, bron: string): string[] {
  return specifiers(bron)
    .filter((spec) => spec.startsWith('.'))
    .map((spec) => path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)));
}

// The manifest itself goes to the starter with the files it lists, so reading it is no factory import.
function isFabriek(doel: string, manifest: Manifest): boolean {
  return (
    doel !== MANIFEST &&
    FABRIEK.some((patroon) => patroon.test(doel)) &&
    !(manifest.alle ?? manifest.files).includes(doel)
  );
}

/**
 * The factory imports `file` reaches, as `importer → target`. Relative imports outside src/ are followed; a target
 * that cannot be read as written (no extension, a directory, missing) is not followed. An exception only covers a
 * listed file, so a factory import inside an unlisted helper always counts.
 */
function fabrieksImports(file: string, manifest: Manifest, lezer: Lezer = lees): string[] {
  const gevonden: string[] = [];
  const gezien = new Set([file]);
  const rij = [file];
  for (let huidig = rij.shift(); huidig !== undefined; huidig = rij.shift()) {
    for (const doel of doelen(huidig, lezer(huidig) ?? '')) {
      const uitgezonderd = manifest.exceptions.some((u) => u.file === huidig && u.import === doel);
      if (isFabriek(doel, manifest)) {
        gevonden.push(...(uitgezonderd ? [] : [`${huidig} → ${doel}`]));
      } else if (!doel.startsWith('src/') && !gezien.has(doel) && lezer(doel) !== null) {
        gezien.add(doel);
        rij.push(doel);
      }
    }
  }
  return gevonden;
}

describe('starter manifest (repo split, S4)', () => {
  const manifest = leesManifest();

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
      expect(doelen(u.file, lees(u.file) ?? ''), `${u.file} imports ${u.import}`).toContain(u.import);
      expect(u.reason.trim(), `${u.file}: reason`).not.toBe('');
    }
  });

  test.each(leesManifest().files)('%s reaches no factory code', (file) => {
    expect(fabrieksImports(file, manifest)).toStrictEqual([]);
  });

  test('the files of trees and rootFiles are all scanned for factory code', () => {
    const alle = manifest.alle ?? [];
    expect(alle.length).toBeGreaterThan(manifest.files.length);
    for (const file of manifest.files) expect(alle, file).toContain(file);
    const gevonden = alle
      .filter((file) => /\.(ts|tsx|mjs|js|cjs|mts)$/.test(file))
      .flatMap((file) => fabrieksImports(file, manifest));
    expect(gevonden).toStrictEqual([]);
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
  const manifest = leesManifest();
  const code = starterCode();
  const metOverlays: Manifest = { ...manifest, alle: [...(manifest.alle ?? []), ...code.keys()] };
  // Relative imports of an overlay resolve from the path it gets in the assembled starter.
  const lezer: Lezer = (file) => lees(code.get(file) ?? file);

  test('the overlay code files are found', () => {
    expect([...code.keys()]).toStrictEqual(expect.arrayContaining(['eslint.config.js', 'scripts/kit/kooi.mjs']));
  });

  test.each([...code.keys()])('%s', (file) => {
    expect(fabrieksImports(file, metOverlays, lezer)).toStrictEqual([]);
  });
});

test('kit-names/AC-37: the module and the list of reserved names are in the assembled starter with class kit', () => {
  // An app has files of its own without a class in the manifest.
  if (!inTemplate(REPO)) return;
  const { classes } = plan(REPO);
  const files = ['scripts/kit/kit-names.json', 'scripts/kit/kit-names.mjs'];

  expect(files.map((file) => [file, classes.get(file)])).toStrictEqual(files.map((file) => [file, 'kit']));
});

describe('starter manifest: the check itself', () => {
  const leeg: Manifest = { files: ['scripts/a.mjs'], exceptions: [] };
  const bronnen =
    (map: Record<string, string>): Lezer =>
    (file) =>
      map[file] ?? null;

  test('it sees every import form with a literal path, in any quote', () => {
    const bron = [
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
      "import { z } from './poorten.mjs';",
    ].join('\n');
    expect(fabrieksImports('scripts/a.mjs', leeg, bronnen({ 'scripts/a.mjs': bron }))).toStrictEqual([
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
    const lezer = bronnen({
      'test/x/a.test.ts': "import { h } from '../support/helper.ts';",
      'test/support/helper.ts': "import { k } from '../../scripts/kit/feiten.mjs';",
    });
    expect(fabrieksImports('test/x/a.test.ts', leeg, lezer)).toStrictEqual([
      'test/support/helper.ts → scripts/kit/feiten.mjs',
    ]);
  });

  test('it does not follow src/, and a listed factory file or a named exception does not count', () => {
    const manifest: Manifest = {
      files: ['scripts/a.mjs', 'scripts/kit/kooi.mjs'],
      exceptions: [{ file: 'scripts/a.mjs', import: 'rails/hooks/lib/bilingual.mjs', reason: 'example' }],
    };
    const lezer = bronnen({
      'scripts/a.mjs': [
        "import { a } from './kit/kooi.mjs';",
        "const b = await import('../rails/hooks/lib/bilingual.mjs');",
        "import { c } from '../src/x.ts';",
      ].join('\n'),
      'src/x.ts': "import { d } from '../scripts/kit/feiten.mjs';",
      'scripts/kit/kooi.mjs': '',
    });
    expect(fabrieksImports('scripts/a.mjs', manifest, lezer)).toStrictEqual([]);
  });
});
