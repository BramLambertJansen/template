import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// An agent in an app follows the paths it reads. A text that ships therefore names no file that stays behind in this repo,
// unless the same paragraph or comment says that the file is "in the template". Read over the assembled starter: what the
// manifest copies, with the files of starter/ on top. Migrations are left out (a committed one never changes), and so are
// test files outside src/, which are not guidance.
const REPO = path.join(import.meta.dirname, '../..');
const TEXTS = ['docs/', 'scripts/kit/templates/', 'src/'];

// Path with at least one folder and an extension; greedy, so a longer path or a URL counts as a whole.
const FILE_PATH = /(?:[\w.-]+\/)+[\w.-]*\.\w+/g;
// The target of a markdown link, without its anchor; it counts from the page, not from the root.
const LINK = /\]\(([^)#\s:]+)/g;
// A list item or a table row starts a block of its own.
const ITEM = /^\s*(?:[-*]|\d+\.)\s|^\s*\|/;
const COMMENT = /^\s*(?:\/\/|\/?\*|--|#|\{\/\*)/;
const LEADER = /^\s*(?:\/\/+|\/?\*+|--|#+)?\s*/;
const IN_TEMPLATE = /\bin the template\b/i;

// Known and accepted, each with its reason.
const EXCEPTIONS = new Set([
  // A comment in a file of the sign-in code, which a change of text does not justify touching.
  'src/core/api/auth/testing.ts: test/rails/test-password-hashing.test.ts',
]);

interface Shipped {
  /** The path in the app. */
  readonly to: string;
  /** The file in this repo that becomes it. */
  readonly from: string;
}

function shippedFiles(): Shipped[] {
  const { copy, overlay } = plan(REPO);
  const files = new Map(copy.map((file) => [file, file]));
  for (const { from, to } of overlay) files.set(to, from);
  return [...files].map(([to, from]) => ({ to, from }));
}

/** The paragraph, list item or table row around a line; in code the lines of the same comment. */
function blockAround(lines: readonly string[], at: number, code: boolean): string {
  const belongs = (index: number) => {
    const line = lines[index];
    if (line === undefined || line.replace(LEADER, '') === '') return false;
    return !code || COMMENT.test(line);
  };
  let first = at;
  let last = at;
  if (belongs(at)) {
    const starts = (index: number) => !code && ITEM.test(lines[index] ?? '');
    while (!starts(first) && belongs(first - 1)) first -= 1;
    while (!starts(last + 1) && belongs(last + 1)) last += 1;
  }
  return lines
    .slice(first, last + 1)
    .map((line) => line.replace(LEADER, ''))
    .join(' ');
}

/** The paths that a line names: from the root as written and, for a link, from the folder of the page. */
function pathsIn(file: string, line: string): string[] {
  const written = [...line.matchAll(FILE_PATH)].map(([target]) => target);
  const linked = [...line.matchAll(LINK)].map(([, target = '']) => path.posix.join(path.posix.dirname(file), target));
  return [...new Set([...written, ...linked])];
}

/** The paths in a text that `lost` calls missing in the app, without those whose block says "in the template". */
function lostPaths(file: string, text: string, lost: (target: string) => boolean): string[] {
  const code = !file.endsWith('.md') && !file.endsWith('.md.tmpl');
  const lines = text.split('\n');
  return lines.flatMap((line, at) =>
    pathsIn(file, line).filter((target) => lost(target) && !IN_TEMPLATE.test(blockAround(lines, at, code))),
  );
}

const isFile = (target: string) => statSync(path.join(REPO, target), { throwIfNoEntry: false })?.isFile() === true;

/** Whether a path exists here and not in the app. */
function staysBehind(shipped: readonly Shipped[]): (target: string) => boolean {
  const inApp = new Set(shipped.map(({ to }) => to));
  return (target) => !inApp.has(target) && isFile(target);
}

describe('paths in texts that ship', () => {
  test('a text that ships names no file the app lacks', () => {
    if (!inTemplate(REPO)) return;
    const shipped = shippedFiles();
    const lost = staysBehind(shipped);
    const read = shipped.filter(({ to }) => TEXTS.some((folder) => to.startsWith(folder)));
    for (const folder of TEXTS)
      expect(read.filter(({ to }) => to.startsWith(folder)).length, folder).toBeGreaterThan(5);
    const found = read.flatMap(({ to, from }) =>
      lostPaths(to, readFileSync(path.join(REPO, from), 'utf8'), lost).map((target) => `${to}: ${target}`),
    );

    expect(found.filter((line) => !EXCEPTIONS.has(line))).toStrictEqual([]);
    // An exception that no longer applies goes.
    expect(found.filter((line) => EXCEPTIONS.has(line))).toStrictEqual([...EXCEPTIONS]);
  });

  test('the assembled starter is read, with an overlay in place of the file it replaces', () => {
    if (!inTemplate(REPO)) return;
    const shipped = shippedFiles();
    const page = shipped.find(({ to }) => to === 'docs/golden-path.md');

    expect(page?.from).toBe('starter/docs/golden-path.md');
    expect(shipped.filter(({ to }) => to.startsWith('src/')).length).toBeGreaterThan(100);
    expect(staysBehind(shipped)('docs/framework.md')).toBe(true);
  });
});

describe('the reader of paths', () => {
  const lost = (target: string) => target.startsWith('gone/');

  test.each([
    ['docs/a.md', 'Read `gone/page.md` first.'],
    ['docs/a.md', 'Read [the page](gone/page.md) first.'],
    ['src/a.ts', '// Order as in gone/page.md.'],
    ['src/a.ts', "const page = 'gone/page.md';"],
    ['src/a.tsx', '{/* See (gone/page.md) */}'],
    ['scripts/kit/templates/a.sql.tmpl', '-- Rule (gone/page.md §10).'],
    ['scripts/kit/templates/a.md.tmpl', 'Shape: gone/page.md'],
  ])('the reader finds a missing path in markdown, in a code comment and in a template: %s, %s', (file, text) => {
    expect(lostPaths(file, text, lost)).toStrictEqual(['gone/page.md']);
  });

  test.each([
    ['docs/a.md', 'In the template the plan\nis in `gone/page.md`.'],
    ['docs/a.md', 'The plan is in `gone/page.md`, in the\ntemplate.'],
    ['src/a.ts', '// The list is in gone/page.md, in the\n// template.'],
    ['src/a.ts', '/**\n * In the template:\n * gone/page.md\n */'],
  ])('a reference that says it is in the template is allowed: %s, %j', (file, text) => {
    expect(lostPaths(file, text, lost)).toStrictEqual([]);
  });

  test.each([
    ['another paragraph', 'docs/a.md', 'This is in the template.\n\nRead `gone/page.md`.'],
    ['another comment', 'src/a.ts', '// This is in the template.\nconst a = 1;\n// Read gone/page.md.'],
    ['another list item', 'docs/a.md', '- This is in the template.\n- Read `gone/page.md`.'],
    ['another step', 'docs/a.md', '1. Read `gone/page.md`.\n2. This is in the template.'],
    ['another table row', 'docs/a.md', '| In the template |\n| `gone/page.md` |'],
    ['the code under it', 'src/a.ts', "// This is in the template.\nconst page = 'gone/page.md';"],
  ])('the words in %s do not excuse a reference', (_where, file, text) => {
    expect(lostPaths(file, text, lost)).toStrictEqual(['gone/page.md']);
  });

  test.each([
    ['gone/a.md', 'See [the page](page.md#part).'],
    ['docs/a.md', 'See [the page](../gone/page.md).'],
    ['gone/sub/a.md', 'See [the page](../page.md).'],
  ])('a link counts from the folder of its page: %s, %s', (file, text) => {
    expect(lostPaths(file, text, (target) => target === 'gone/page.md')).toStrictEqual(['gone/page.md']);
  });

  test.each([
    'gone/<name>.md',
    'gone/__name__.md',
    'https://example.test/gone/page.md',
    './gone/page.md',
    'x/gone/page.md',
  ])('a placeholder, a URL or a longer path is not a missing file: %s', (text) => {
    expect(lostPaths('docs/a.md', text, (target) => target === 'gone/page.md')).toStrictEqual([]);
  });
});
