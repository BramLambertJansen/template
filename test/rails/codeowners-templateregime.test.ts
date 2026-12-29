import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { pathLevel } from '../../rails/hooks/lib/padtabel.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { firstApprover } from '../../scripts/kit/codeowners.mjs';

// templateregime/AC-3 (docs/specs/templateregime.md, ADR 0089 point 2): `.github/CODEOWNERS` is derived from the path
// table in `.claude/gates.json`: first `* @<eigenaar>`, then every glob with decision `agent` without an owner, then
// every glob with another decision with the owner; GitHub lets the last matching pattern win.
//
// Assumed entry point (scripts/kit/codeowners.mjs does not exist yet; loaded dynamically, so this file itself loads):
//   codeownersTekst(gatesJson: object, eigenaar: string): string   gatesJson = the PARSED gates.json, eigenaar = handle without `@`
//   eigenaarVan(codeownersTekst: string, pad: string): string | null   the owner (with or without `@`) or null
const ROOT = path.join(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/codeowners.mjs');

type Codeowners = {
  codeownersText: (gatesJson: unknown, owner: string) => string;
  ownerOf: (text: string, path: string) => string | null;
};

// A missing or unreadable module is `null`; every test turns that into an assertion error.
async function load(): Promise<Codeowners | null> {
  try {
    const module: unknown = await import(pathToFileURL(MODULE).href);
    if (typeof module !== 'object' || module === null) return null;
    const textFn: unknown = Reflect.get(module, 'codeownersTekst');
    const ownerFn: unknown = Reflect.get(module, 'eigenaarVan');
    if (typeof textFn !== 'function' || typeof ownerFn !== 'function') return null;
    return {
      codeownersText: (gatesJson, owner) => String(Reflect.apply(textFn, undefined, [gatesJson, owner])),
      ownerOf: (text, path) => {
        const outcome: unknown = Reflect.apply(ownerFn, undefined, [text, path]);
        return typeof outcome === 'string' ? outcome : null;
      },
    };
  } catch {
    return null;
  }
}

async function demand(): Promise<Codeowners> {
  const found = await load();
  expect(found, 'scripts/kit/codeowners.mjs with codeownersTekst and eigenaarVan').not.toBeNull();
  if (found === null) throw new Error('scripts/kit/codeowners.mjs is missing');
  return found;
}

// The handle with or without `@` counts the same.
const clean = (owner: string | null): string | null => (owner === null ? null : owner.replace(/^@/, ''));

const gatesText = readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8');
const realGates: unknown = JSON.parse(gatesText);
// CHANGED (templateregime, ADR 0089 point 3): the owner is the first handle from `goedkeurders` of the real gates.json,
// not a constant: in an app that list holds the handle of the app.
const OWNER = firstApprover(realGates) ?? '';

function tracked(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
}

// What the path table says: decision `agent` is not an owner, everything else is.
function expectedOwner(path: string): string | null {
  return pathLevel(path, realGates).besluit === 'agent' ? null : OWNER;
}

describe('templateregime/AC-3 the real CODEOWNERS follows the path table', () => {
  test('templateregime/AC-3 for every tracked path "last matching pattern wins" gives the owner from the path table', async () => {
    const { codeownersText, ownerOf } = await demand();
    const text = codeownersText(realGates, OWNER);
    const paden = tracked();

    expect(paden.length).toBeGreaterThan(100);
    const deviating = paden
      .map((path) => ({ path, got: clean(ownerOf(text, path)), belongs: expectedOwner(path) }))
      .filter(({ got, belongs }) => got !== belongs);
    expect(deviating).toStrictEqual([]);
  });

  test('templateregime/AC-3 the sample paths: protected gets the handle, ordinary work nobody', async () => {
    const { codeownersText, ownerOf } = await demand();
    const text = codeownersText(realGates, OWNER);
    const isProtected = [
      'db/migrations/x.sql',
      'docs/template/adr/x.md',
      'src/x/CLAUDE.md',
      'src/x/.envrc',
      'docs/x/package.json',
      'src/web/vite.config.ts',
    ];
    const free = ['src/web/features/x/page.tsx', 'docs/gebruik.md', 'CHANGELOG.md'];

    expect(isProtected.map((path) => [path, clean(ownerOf(text, path))])).toStrictEqual(
      isProtected.map((path) => [path, OWNER]),
    );
    expect(free.map((path) => [path, clean(ownerOf(text, path))])).toStrictEqual(free.map((path) => [path, null]));
    // The same paths according to the path table itself: the rows of AC-3 are in it.
    expect(isProtected.map((path) => pathLevel(path, realGates).besluit)).not.toContain('agent');
    expect(free.map((path) => pathLevel(path, realGates).besluit)).toStrictEqual(['agent', 'agent', 'agent']);
  });

  test('templateregime/AC-3 the path table has the rows with decision owner for the self-loading and configuration paths', () => {
    const paden: unknown =
      typeof realGates === 'object' && realGates !== null ? Reflect.get(realGates, 'paden') : undefined;
    const row = (glob: string): unknown =>
      typeof paden === 'object' && paden !== null ? Reflect.get(paden, glob) : undefined;

    for (const glob of [
      'docs/template/**',
      '**/CLAUDE*.md',
      '**/AGENTS*.md',
      '**/.*',
      '**/.*/**',
      '**/*.config.*',
      '**/package.json',
      '**/tsconfig*.json',
    ]) {
      expect([glob, row(glob)]).toMatchObject([glob, { besluit: 'eigenaar' }]);
    }
  });

  test('templateregime/AC-3 the file .github/CODEOWNERS equals the derivation for the handle from the approvers list', async () => {
    const { codeownersText } = await demand();
    const goedkeurders: unknown =
      typeof realGates === 'object' && realGates !== null ? Reflect.get(realGates, 'goedkeurders') : undefined;
    const handle = Array.isArray(goedkeurders) ? String(goedkeurders[0]) : '';

    expect(handle).toBe(OWNER);
    expect(readFileSync(path.join(ROOT, '.github/CODEOWNERS'), 'utf8')).toBe(codeownersText(realGates, handle));
  });
});

describe('templateregime/AC-3 codeownersTekst', () => {
  const GATES = {
    paden: {
      'src/**': { besluit: 'agent' },
      'docs/**': { besluit: 'agent' },
      'CHANGELOG.md': { besluit: 'agent' },
      'scripts/**': { schrijven: 'voorReview' },
      '**/*.test.*': { schrijven: 'gate' },
      'package.json': { schrijven: 'altijdVragen', besluit: 'besluit-pr' },
      'compose*.yaml': { schrijven: 'voorReview' },
      'docs/template/**': { besluit: 'eigenaar' },
      '**/.*': { besluit: 'eigenaar' },
      '**/.*/**': { besluit: 'eigenaar' },
    },
  };

  // The lines without comments and blank lines, as [patroon, ...eigenaars] (spaces and alignment do not matter).
  const lines = (text: string): string[][] =>
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'))
      .map((line) => line.split(/\s+/).map((part) => part.replace(/^@/, '')));

  test('templateregime/AC-3 first a comment header, then * with the owner, then the agent globs without owner, then the rest with the owner', async () => {
    const { codeownersText } = await demand();
    const text = codeownersText(GATES, 'eig');

    expect(text.startsWith('#')).toBe(true);
    expect(lines(text)).toStrictEqual([
      ['*', 'eig'],
      ['/src/'],
      ['/docs/'],
      ['/CHANGELOG.md'],
      ['/scripts/', 'eig'],
      ['**/*.test.*', 'eig'],
      ['/package.json', 'eig'],
      ['/compose*.yaml', 'eig'],
      ['/docs/template/', 'eig'],
      ['**/.*', 'eig'],
      ['**/.*/**', 'eig'],
    ]);
  });

  test('templateregime/AC-3 the derived text gives the same owner as the path table, also for a row with only a write level', async () => {
    const { codeownersText, ownerOf } = await demand();
    const text = codeownersText(GATES, 'eig');
    const paden = [
      'src/a.ts',
      'docs/gids.md',
      'docs/template/adr/0001.md',
      'CHANGELOG.md',
      'scripts/x.sh',
      'src/a/b.test.ts',
      'package.json',
      'sub/package.json',
      'compose.dev.yaml',
      'src/.hidden/x.ts',
      'README.md',
    ];

    for (const path of paden) {
      const belongs = pathLevel(path, GATES).besluit === 'agent' ? null : 'eig';
      expect([path, clean(ownerOf(text, path))]).toStrictEqual([path, belongs]);
    }
  });
});

describe('templateregime/AC-3 eigenaarVan computes with the match rules of CODEOWNERS', () => {
  async function owner(text: string, path: string): Promise<string | null> {
    const { ownerOf } = await demand();
    return clean(ownerOf(text, path));
  }

  test('templateregime/AC-3 * applies to every path, also in subdirectories', async () => {
    expect(await owner('* @eig\n', 'README.md')).toBe('eig');
    expect(await owner('* @eig\n', 'src/a/b/c.ts')).toBe('eig');
  });

  test('templateregime/AC-3 no matching pattern at all gives null', async () => {
    expect(await owner('/src/ @eig\n', 'README.md')).toBeNull();
    expect(await owner('', 'README.md')).toBeNull();
  });

  test('templateregime/AC-3 /map/ covers everything below it, only from the root, and no directory with the same initial letters', async () => {
    const text = '/map/ @eig\n';
    expect(await owner(text, 'map/a.txt')).toBe('eig');
    expect(await owner(text, 'map/sub/b.txt')).toBe('eig');
    expect(await owner(text, 'x/map/a.txt')).toBeNull();
    expect(await owner(text, 'mapx/a.txt')).toBeNull();
  });

  test('templateregime/AC-3 **/name covers that name at every depth, but no longer name', async () => {
    const text = '**/name @eig\n';
    expect(await owner(text, 'name')).toBe('eig');
    expect(await owner(text, 'a/name')).toBe('eig');
    expect(await owner(text, 'a/b/name')).toBe('eig');
    expect(await owner(text, 'a/namex')).toBeNull();
    expect(await owner(text, 'a/xname')).toBeNull();
  });

  test('templateregime/AC-3 **/*.test.* covers a file name with a part in between at every depth', async () => {
    const text = '**/*.test.* @eig\n';
    expect(await owner(text, 'a.test.ts')).toBe('eig');
    expect(await owner(text, 'src/web/a.test.tsx')).toBe('eig');
    expect(await owner(text, 'src/web/a.ts')).toBeNull();
  });

  test('templateregime/AC-3 /path/file covers only that file from the root', async () => {
    const text = '/path/file @eig\n';
    expect(await owner(text, 'path/file')).toBe('eig');
    expect(await owner(text, 'x/path/file')).toBeNull();
    expect(await owner(text, 'path/other')).toBeNull();
  });

  test('templateregime/AC-3 /compose*.yaml covers only files in the root', async () => {
    const text = '/compose*.yaml @eig\n';
    expect(await owner(text, 'compose.yaml')).toBe('eig');
    expect(await owner(text, 'compose.dev.yaml')).toBe('eig');
    expect(await owner(text, 'sub/compose.yaml')).toBeNull();
    expect(await owner(text, 'compose.yml')).toBeNull();
  });

  test('templateregime/AC-3 a * in a pattern with a directory does not cross a directory', async () => {
    const text = '/src/*.ts @eig\n';
    expect(await owner(text, 'src/a.ts')).toBe('eig');
    expect(await owner(text, 'src/a/b.ts')).toBeNull();
  });

  test('templateregime/AC-3 the last matching pattern wins, also when the more specific pattern comes earlier', async () => {
    const text = '/src/core/ @a\n/src/ @b\n';
    expect(await owner(text, 'src/core/x.ts')).toBe('b');
    expect(await owner(text, 'src/web/x.ts')).toBe('b');
  });

  test('templateregime/AC-3 a later pattern without owner cancels an earlier pattern', async () => {
    const text = '* @eig\n/src/\n';
    expect(await owner(text, 'src/web/x.ts')).toBeNull();
    expect(await owner(text, 'README.md')).toBe('eig');
  });

  test("templateregime/AC-3 a pattern with owner after a pattern without owner makes the path the owner's again", async () => {
    const text = '* @eig\n/src/\n/src/core/ @eig\n';
    expect(await owner(text, 'src/web/x.ts')).toBeNull();
    expect(await owner(text, 'src/core/x.ts')).toBe('eig');
  });

  test('templateregime/AC-3 comments and blank lines do not count', async () => {
    const text = '# /src/ @wrong\n\n* @eig\n   \n# /docs/\n';
    expect(await owner(text, 'src/a.ts')).toBe('eig');
    expect(await owner(text, 'docs/a.md')).toBe('eig');
  });
});

describe('templateregime/AC-3 check-docs requires CODEOWNERS to equal the derivation', () => {
  // A git repo with the real gates.json and settings.json, and the given CODEOWNERS.
  function repo(codeowners: string): string {
    const root = mkdtempSync(path.join(tmpdir(), 'check-docs-codeowners-'));
    const files: Record<string, string> = {
      'package.json': JSON.stringify({ scripts: {} }),
      '.github/CODEOWNERS': codeowners,
      '.claude/settings.json': readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'),
      '.claude/gates.json': gatesText,
    };
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), content);
    }
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });
    return root;
  }

  async function codeownersMessages(codeowners: string): Promise<string[]> {
    const list = await docsViolations(repo(codeowners));
    return list
      .filter((v) => /codeowners/i.test(v.key) || /codeowners/i.test(v.message))
      .map((v) => `${v.key} | ${v.message}`);
  }

  test('templateregime/AC-3 the derived text gives no report at all about CODEOWNERS', async () => {
    const { codeownersText } = await demand();

    expect(await codeownersMessages(codeownersText(realGates, OWNER))).toStrictEqual([]);
  });

  test('templateregime/AC-3 a line too few, a line too many and another handle each give a report', async () => {
    const { codeownersText } = await demand();
    const good = codeownersText(realGates, OWNER);
    const withoutEntry = good.replace(/^\/scripts\/.*\n/m, '');
    const extraLine = `${good}/extra/ @${OWNER}\n`;
    const otherHandle = good.replaceAll(`@${OWNER}`, '@someone-else');

    expect(withoutEntry).not.toBe(good);
    for (const deviation of [withoutEntry, extraLine, otherHandle]) {
      expect((await codeownersMessages(deviation)).length).toBeGreaterThan(0);
    }
  });
});

// New (templateregime/AC-3, ADR 0089 point 3): a missing .github/CODEOWNERS is itself a deviation from the derivation.
// Assumed: the key is `docs:spiegel:codeowners` (or starts with it); leaving out the file gives that report, the
// generated file does not. Now check-docs skips the mirror when CODEOWNERS is not in the repo.
describe('templateregime/AC-3 check-docs reports a missing CODEOWNERS', () => {
  function repoWith(codeowners: string | null): string {
    const root = mkdtempSync(path.join(tmpdir(), 'check-docs-codeowners-gone-'));
    const files: Record<string, string> = {
      'package.json': JSON.stringify({ scripts: {} }),
      '.claude/settings.json': readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'),
      '.claude/gates.json': gatesText,
    };
    if (codeowners !== null) files['.github/CODEOWNERS'] = codeowners;
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), content);
    }
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });
    return root;
  }

  const mirrorKeys = async (codeowners: string | null): Promise<string[]> =>
    (await docsViolations(repoWith(codeowners)))
      .map((v) => v.key)
      .filter((key) => key.startsWith('docs:spiegel:codeowners'));

  test('templateregime/AC-3 without .github/CODEOWNERS docsViolations gives a report docs:spiegel:codeowners', async () => {
    expect(await mirrorKeys(null)).toStrictEqual(['docs:spiegel:codeowners']);
  });

  test('templateregime/AC-3 the same repo with the generated CODEOWNERS does not give that report', async () => {
    const { codeownersText } = await demand();

    expect(await mirrorKeys(codeownersText(realGates, OWNER))).toStrictEqual([]);
  });
});

// New (templateregime/AC-3, ADR 0089 point 3): GitHub reads some globs differently from the path table (`**` in the
// middle of a segment, `[`/`]`, a space, a leading `#`); codeownersTekst refuses those with an error that names the
// glob, instead of writing a CODEOWNERS that GitHub interprets differently.
describe('templateregime/AC-3 codeownersTekst refuses a glob that GitHub reads differently', () => {
  const row = { besluit: 'eigenaar' };

  test.each(['src/**.ts', 'src/a**/b.ts', 'src/a[1].ts', 'src/a]b.ts', 'src/a file.ts', '#secret.md'])(
    'templateregime/AC-3 the glob %s gives an error that names the glob',
    async (glob) => {
      const { codeownersText } = await demand();

      expect(() => codeownersText({ paden: { [glob]: row } }, OWNER)).toThrow(glob);
    },
  );

  // CHANGED (old-app-route-removed, ADR 0133): moved here from the tests of app:init, the only other caller that showed
  // this refusal.
  test('templateregime/AC-3 a gates.json without a path table is refused, no CODEOWNERS out of nothing', async () => {
    const { codeownersText } = await demand();

    expect(() => codeownersText({ goedkeurders: [OWNER] }, OWNER)).toThrow(
      '.claude/gates.json: old form without paden',
    );
  });

  test('templateregime/AC-3 every glob from the real .claude/gates.json works, also the whole table at once', async () => {
    const { codeownersText } = await demand();
    const paden: unknown = typeof realGates === 'object' && realGates !== null ? Reflect.get(realGates, 'paden') : {};
    const globs = typeof paden === 'object' && paden !== null ? Object.keys(paden) : [];

    expect(globs.length).toBeGreaterThan(20);
    for (const glob of globs) {
      expect(() => codeownersText({ paden: { [glob]: row } }, OWNER), glob).not.toThrow();
    }
    expect(() => codeownersText(realGates, OWNER)).not.toThrow();
  });
});
