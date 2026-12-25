import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as prettier from 'prettier';
import { afterAll, describe, expect, test } from 'vitest';
import {
  assemble,
  classRules,
  globToRegExp,
  manifestRules,
  matchesManifest,
  plan,
} from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as fx from './kit-card-fixture.ts';

// Spec app-knows-its-kit: the card and the classes of the assembly of this repository. An app has files of its own, so
// every test returns at once there (starter-release/AC-25).

const ROOT = path.join(import.meta.dirname, '../..');
const { CARD, CLASSES_FILE } = fx;
const CORE_SCHEMA = 'src/core/api/db/schema.ts';

afterAll(fx.cleanup);

let assembled: string | undefined;

/** The assembly of this repository, made once for the file by the first test that asks. */
function realTarget(): string {
  if (assembled === undefined) {
    const target = path.join(fx.tmp(), 'out');
    assemble(target, { repo: ROOT, trial: true });
    assembled = target;
  }
  return assembled;
}

describe('the card and the classes of the real assembly', () => {
  test('app-knows-its-kit/AC-14: the classes name every file, and the card holds exactly the kit and seed files', () => {
    if (!inTemplate(ROOT)) return;
    const target = realTarget();

    const classes = [...plan(ROOT).classes];
    const of = (name: string): string[] => classes.flatMap(([rel, cls]) => (cls === name ? [rel] : []));
    const kit = Object.keys(fx.mapOf(target, CARD, 'kitFiles'));
    const seed = Object.keys(fx.mapOf(target, CARD, 'seedFiles'));
    expect(fx.listFiles(target).filter((rel) => rel !== CARD)).toEqual(
      Object.keys(fx.mapOf(target, CLASSES_FILE, 'classes')).sort(),
    );
    expect(fx.mapOf(target, CLASSES_FILE, 'classes')).toEqual(Object.fromEntries(classes));
    expect(kit).toEqual([...new Set([...of('kit'), CORE_SCHEMA])].sort());
    expect(seed).toEqual(of('seed').sort());

    expect(kit).toEqual(expect.arrayContaining([CORE_SCHEMA, CLASSES_FILE]));
    expect(fx.mapOf(target, CARD, 'kitFiles')['scripts/runner.sh']).toEqual(
      expect.stringMatching(/^sha256:[0-9a-f]{64}\+x$/),
    );
    expect(statSync(path.join(target, 'scripts/runner.sh')).mode & 0o100).not.toBe(0);
    expect(seed).toContain('src/shared/roles.ts');
    const neither = ['package.json', 'pnpm-lock.yaml', CARD];
    expect([...kit, ...seed].filter((rel) => neither.includes(rel))).toEqual([]);
    expect(Object.keys(fx.mapOf(target, CLASSES_FILE, 'classes'))).not.toContain(CARD);
  });

  test('app-knows-its-kit/AC-15: Prettier of the assembly does not ignore the two files and changes nothing', async () => {
    if (!inTemplate(ROOT)) return;
    const target = realTarget();

    // The ignore file is read: a path that it names is ignored.
    const ignorePath = path.join(target, '.prettierignore');
    expect((await prettier.getFileInfo(path.join(target, 'pnpm-lock.yaml'), { ignorePath })).ignored).toBe(true);
    for (const rel of [CARD, CLASSES_FILE]) {
      const file = path.join(target, rel);
      expect(existsSync(file), rel).toBe(true);
      const info = await prettier.getFileInfo(file, { ignorePath });
      expect(info.ignored, rel).toBe(false);
      const options = await prettier.resolveConfig(file, { config: path.join(target, '.prettierrc.json') });
      expect(await prettier.check(readFileSync(file, 'utf8'), { ...options, filepath: file }), rel).toBe(true);
    }
  });

  test('app-knows-its-kit/AC-16: no line of the card or the classes looks like a generic API key', () => {
    if (!inTemplate(ROOT)) return;
    const target = realTarget();
    // Frozen copy of the regex of the rule `generic-api-key` of betterleaks 1.10.1; its `(?i)` is the flag.
    const rule = new RegExp(
      String.raw`(?:access|auth|(?-i:[Aa]pi|API)|credential|creds|key|secret|token)(?:[ \t\w.-]{0,20})[\s'"]{0,3}` +
        String.raw`(?:=|>|:{1,3}=|\|\||:|=>|\?=|,)[\x60'"\s=]{0,5}` +
        String.raw`([\w.=-]{10,150}|[a-z0-9][a-z0-9+/]{11,}={0,3})(?:\\?['"\x60]|[\s;]|\\[nr]|$)`,
      'i',
    );
    const bare = '0123456789abcdef'.repeat(4);
    const sample = ['    "db/tests/', 'auth', '.sql": "', bare, '",'].join('');

    expect(rule.test(sample)).toBe(true);
    for (const rel of [CARD, CLASSES_FILE]) {
      const lines = fx.read(target, rel)?.split('\n') ?? [];
      expect(lines.length, rel).toBeGreaterThan(10);
      expect(
        lines.filter((line) => rule.test(line)),
        rel,
      ).toEqual([]);
    }
  });

  test('app-knows-its-kit/AC-17: the kit holds neither file and no pattern of its manifest matches the card', () => {
    if (!inTemplate(ROOT)) return;
    const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, '.kit/starter.json'), 'utf8'));
    const { patterns } = classRules(manifest);
    const matching = (rel: string): string[] =>
      patterns.filter(({ glob }) => globToRegExp(glob).test(rel)).map(({ glob }) => glob);

    expect([CARD, CLASSES_FILE].filter((rel) => existsSync(path.join(ROOT, rel)))).toEqual([]);
    expect(matching('.kit/release-notes.md')).toEqual(['.kit/release-notes.md']);
    expect(matching(CARD)).toEqual([]);
    expect(matchesManifest(manifestRules(manifest), CARD)).toBe(false);
  });
});
