import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// Repo split, decision S4 (docs/plans/backlog/split-inventory.md): `.kit/starter.json` lists the files that go to the
// starter while they still live in this repo. This test fails when a listed file imports factory code, so the list stays
// true until the files move. Factory code is a repo file under rails/, scripts/kit/, .claude/ or the factory test
// folders that is not itself on the list. An exception names the file, the import and the reason.
const REPO = path.join(import.meta.dirname, '../..');
const FABRIEK = [/^rails\//, /^scripts\/kit\//, /^\.claude\//, /^test\/(hooks|docs|rails|scripts)\//];

type Uitzondering = { file: string; import: string; reason: string };
type Manifest = { files: string[]; exceptions: Uitzondering[] };

function leesManifest(): Manifest {
  return unsafeCast<Manifest>(
    JSON.parse(readFileSync(path.join(REPO, '.kit/starter.json'), 'utf8')),
    '.kit/starter.json has files and exceptions',
  );
}

/** The module specifiers of a source: static `from '…'`, side-effect `import '…'` and dynamic `import('…')`. */
export function specifiers(bron: string): string[] {
  return [...bron.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)'([^']+)'/g)].map((m) => m[1] ?? '');
}

/** The imports of `file` that reach factory code, repo-relative; package and `node:` imports never do. */
export function fabrieksImports(file: string, bron: string, manifest: Manifest): string[] {
  return specifiers(bron)
    .filter((spec) => spec.startsWith('.'))
    .map((spec) => path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)))
    .filter((doel) => FABRIEK.some((patroon) => patroon.test(doel)) && !manifest.files.includes(doel))
    .filter((doel) => !manifest.exceptions.some((u) => u.file === file && u.import === doel));
}

describe('starter manifest (repo split, S4)', () => {
  const manifest = leesManifest();

  test('every listed file exists and is listed once', () => {
    for (const file of manifest.files) expect(existsSync(path.join(REPO, file)), file).toBe(true);
    expect(new Set(manifest.files).size).toBe(manifest.files.length);
  });

  test('every exception names a listed file, an import it really has, and a reason', () => {
    for (const u of manifest.exceptions) {
      expect(manifest.files, u.file).toContain(u.file);
      const doelen = specifiers(readFileSync(path.join(REPO, u.file), 'utf8')).map((spec) =>
        path.posix.normalize(path.posix.join(path.posix.dirname(u.file), spec)),
      );
      expect(doelen, `${u.file} imports ${u.import}`).toContain(u.import);
      expect(u.reason.trim(), `${u.file}: reason`).not.toBe('');
    }
  });

  test.each(leesManifest().files)('%s imports no factory code', (file) => {
    expect(fabrieksImports(file, readFileSync(path.join(REPO, file), 'utf8'), manifest)).toStrictEqual([]);
  });

  test('the check sees a static, a side-effect and a dynamic import of factory code', () => {
    const leeg: Manifest = { files: ['scripts/a.mjs'], exceptions: [] };
    const bron = [
      "import { x } from './kit/feiten.mjs';",
      "import '../rails/hooks/rolhek.mjs';",
      "const m = await import('./kit/leerpunt.mjs');",
      "import pg from 'pg';",
      "import path from 'node:path';",
      "import { y } from './poorten.mjs';",
    ].join('\n');
    expect(fabrieksImports('scripts/a.mjs', bron, leeg)).toStrictEqual([
      'scripts/kit/feiten.mjs',
      'rails/hooks/rolhek.mjs',
      'scripts/kit/leerpunt.mjs',
    ]);
  });

  test('a factory file on the list, or a named exception, does not count', () => {
    const bron = "import { a } from './kit/kooi.mjs';\nconst b = await import('../rails/hooks/lib/bilingual.mjs');";
    const manifest2: Manifest = {
      files: ['scripts/a.mjs', 'scripts/kit/kooi.mjs'],
      exceptions: [{ file: 'scripts/a.mjs', import: 'rails/hooks/lib/bilingual.mjs', reason: 'example' }],
    };
    expect(fabrieksImports('scripts/a.mjs', bron, manifest2)).toStrictEqual([]);
  });
});
