// Spec starter-release/AC-27: the steps of a release are written down, and the pages that name the command link to them.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (file: string): string => readFileSync(file, 'utf8');
const PAGE = 'docs/operations/kit-release.md';

test('starter-release/AC-27: the page holds the steps, the two tags, the checks, the fallback and the worktree set-up', () => {
  const page = read(PAGE).replace(/\s+/g, ' ');
  for (const text of [
    'pnpm starter:release --trial <40-character SHA>',
    'pnpm starter:release template-v<x.y.z>',
    'git tag template-v<x.y.z>',
    'releases/new',
    'equal to the assembly',
    'is released: the tag in the starter',
    'git -C app-starter-tag push origin refs/tags/<tag>',
    'node scripts/kit/worktree-install.mjs',
    'mise.toml',
  ])
    expect(page, text).toContain(text);
});

test('starter-release/AC-27: the card has a row per form', () => {
  const rows = read('docs/operations/recepten.md')
    .split('\n')
    .filter((line) => line.startsWith('|') && line.includes('pnpm starter:release'));
  expect(rows.filter((row) => /`pnpm starter:release template-v\d+\.\d+\.\d+`/.test(row))).toHaveLength(1);
  expect(rows.filter((row) => /`pnpm starter:release --trial [0-9a-f]{40}`/.test(row))).toHaveLength(1);
});

test.each([
  ['docs/how-it-works.md', '](operations/kit-release.md)'],
  ['docs/nieuwe-app.md', '](operations/kit-release.md)'],
])('starter-release/AC-27: %s names the command and links to the page', (file, link) => {
  const text = read(file);
  expect(text).toContain('pnpm starter:release');
  expect(text).toContain(link);
});

test('starter-release/AC-27: the kit tag by link with git as fallback, and the diff read before it', () => {
  const page = read(PAGE).replace(/\s+/g, ' ');
  const link = 'https://github.com/BramLambertJansen/template/releases/new?tag=<tag>&target=<sha>&title=<tag>';
  for (const text of [link, 'git push origin template-v<x.y.z>', 'public', 'not trusted code'])
    expect(page, text).toContain(text);
  expect(page.indexOf('Read `release.diff`')).toBeGreaterThan(-1);
  expect(page.indexOf('Read `release.diff`')).toBeLessThan(page.indexOf(link));
});

test.each(['docs/how-it-works.md', 'docs/operations/gedragsbaseline.md'])(
  'app-knows-its-kit/AC-20: %s gives the command of the assembler with --trial',
  (file) => {
    const commands = [...read(file).matchAll(/`node scripts\/kit\/starter-assemble\.mjs[^`]*`/g)].map(([found]) => found);
    expect(commands.length).toBeGreaterThan(0);
    expect(commands.filter((command) => !command.includes(' --trial'))).toStrictEqual([]);
  },
);

test('app-knows-its-kit/AC-20: the page says that the card of a trial has no tag and that no app starts from it', () => {
  const page = read(PAGE).replace(/\s+/g, ' ');
  expect(page).toContain('`.kit/owned.json` of a trial has no tag: an app never starts from it');
});
