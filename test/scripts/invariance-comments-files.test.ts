// Tests for part A of docs/template/specs/english-conversion-comments.md: A4 for `.sql` (AC-1), the `#` files of
// "Check rules" rule 2 (AC-2) and `.css`/`.html` (AC-29, the invariance half). The API of
// scripts/kit/invariance-files.mjs and the CLI lines are pinned in the header of test/scripts/invariance-kit.ts. Dutch
// samples live in test/scripts/fixtures/english-conversion/invariance/comments-files.json.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  CHECKS_MODULE,
  FILE_CHECK_NAMES,
  cleanUp,
  commit,
  fixture,
  loadFileChecks,
  makeRepo,
  rangeFromBase,
  runCli,
  text,
  type CommentFileType,
} from './invariance-kit.ts';

interface RedVariant {
  name: string;
  prefix: string;
  exact?: string;
  from: string;
  to: string;
}
interface Sample {
  ac: string;
  file: string;
  old: string[];
  new: string[];
  red: RedVariant[];
}
interface FailClosed {
  ac: string;
  name: string;
  file: string;
  old: string[];
  new: string[];
}
interface Pin extends FailClosed {
  green?: boolean;
  prefix?: string;
}
interface Fixture {
  samples: Sample[];
  failClosed: FailClosed[];
  pins: Pin[];
}
const f = unsafeCast<Fixture>(fixture('comments-files.json'), 'fixture file shape is fixed');
const TRAILER = 'Invariance: comments: translate the comments';

afterEach(cleanUp);

const samplesOf = (ac: string): Sample[] => f.samples.filter((sample) => sample.ac === ac);
const redOf = (ac: string) =>
  samplesOf(ac).flatMap((sample) => sample.red.map((red) => ({ sample, red, title: `${sample.file}: ${red.name}` })));
const failClosedOf = (ac: string): FailClosed[] => f.failClosed.filter((item) => item.ac === ac);

function sampleFor(file: string): Sample {
  const found = f.samples.find((sample) => sample.file === file);
  expect(found, `fixture sample ${file} exists`).toBeDefined();
  return found ?? { ac: '', file, old: [], new: [], red: [] };
}

/** The translated text with one red change applied (the change must occur in it). */
function variant(sample: Sample, name: string): string {
  const red = sample.red.find((item) => item.name === name);
  expect(red, `fixture variant "${name}" of ${sample.file} exists`).toBeDefined();
  const translated = text(sample.new);
  const from = red?.from ?? '';
  expect(translated.includes(from), `fixture: "${from}" occurs in the translated ${sample.file}`).toBe(true);
  return translated.replace(from, () => red?.to ?? '');
}

/** Registers the green, red and fail-closed cases of the fixture for one AC. */
function compareCases(ac: string): void {
  test.each(samplesOf(ac))(
    `english-conversion-comments/${ac}: $file with only its comments translated is green`,
    async (sample) => {
      const mod = await loadFileChecks();
      expect(mod.fileCommentCompare(text(sample.old), text(sample.new), { file: sample.file })).toEqual([]);
    },
  );

  test.each(redOf(ac))(`english-conversion-comments/${ac}: $title is red`, async ({ sample, red }) => {
    const mod = await loadFileChecks();
    const differences = mod.fileCommentCompare(text(sample.old), variant(sample, red.name), { file: sample.file });
    expect(differences, 'a file type with a check never gives null').not.toBeNull();
    const shown = JSON.stringify(differences);
    expect(
      differences?.some((line) => line.startsWith(red.prefix)),
      `differences: ${shown}`,
    ).toBe(true);
    if (red.exact !== undefined) expect(differences).toContain(red.exact);
  });

  test.each(failClosedOf(ac))(`english-conversion-comments/${ac}: $name (fail closed)`, async (item) => {
    const mod = await loadFileChecks();
    const differences = mod.fileCommentCompare(text(item.old), text(item.new), { file: item.file });
    const shown = JSON.stringify(differences);
    expect(
      differences?.some((line) => line.startsWith('tokens: ')),
      `differences: ${shown}`,
    ).toBe(true);
  });

  // Pinning cases for false greens the review found (M1 to M7).
  test.each(f.pins.filter((pin) => pin.ac === ac))(`english-conversion-comments/${ac}: $name (pin)`, async (pin) => {
    const mod = await loadFileChecks();
    const differences = mod.fileCommentCompare(text(pin.old), text(pin.new), { file: pin.file });
    if (pin.green === true) {
      expect(differences).toEqual([]);
      return;
    }
    const shown = JSON.stringify(differences);
    expect(differences?.length ?? 0, `differences: ${shown}`).toBeGreaterThan(0);
    if (pin.prefix !== undefined)
      expect(
        differences?.some((line) => line.startsWith(pin.prefix ?? '')),
        `differences: ${shown}`,
      ).toBe(true);
  });
}

/** `fileComments` as `line: text` with the text trimmed and inner whitespace collapsed. */
async function comments(file: string, source: string): Promise<string[] | null> {
  const mod = await loadFileChecks();
  const found = mod.fileComments(file, source);
  return found === null ? null : found.map((item) => `${String(item.line)}: ${item.text.replace(/\s+/g, ' ').trim()}`);
}

describe('english-conversion-comments/AC-1: A4 for .sql files', () => {
  test('english-conversion-comments/AC-1: invariance-checks.mjs re-exports the functions of invariance-files.mjs', async () => {
    const files = await loadFileChecks();
    const checks = unsafeCast<Record<string, unknown>>(
      await import(pathToFileURL(CHECKS_MODULE).href),
      'dynamic import',
    );
    for (const name of FILE_CHECK_NAMES)
      expect(checks[name], `invariance-checks.mjs does not re-export ${name}`).toBe(files[name]);
  });

  compareCases('AC-1');

  test('english-conversion-comments/AC-1: fileComments gives one entry per block, no directive and no string', async () => {
    const source = [
      '-- first note',
      '-- continues here',
      "select '-- not a comment'; /* third */",
      '',
      '-- migrate:down',
      'drop table t;',
      '',
    ].join('\n');
    expect(await comments('db/tests/a.sql', source)).toEqual(['1: first note continues here', '3: third']);
  });

  test('english-conversion-comments/AC-1: the CLI is green for a translated .sql file and red for a changed token', () => {
    const sample = sampleFor('db/tests/notes.sql');
    const dir = makeRepo({ [sample.file]: text(sample.old) });
    commit(dir, { write: { [sample.file]: text(sample.new) } }, TRAILER);
    const green = runCli(dir, rangeFromBase(dir));
    expect(green.output, 'no line for the translated file').not.toContain(sample.file);
    expect(green.status).toBe(0);
    const sha = commit(dir, { write: { [sample.file]: variant(sample, 'a changed token') } }, TRAILER);
    const red = runCli(dir, rangeFromBase(dir));
    expect(red.output).toContain(`${sha} ${sample.file} A4: tokens: `);
    expect(red.status).toBe(1);
  });
});

const TYPES: [string, CommentFileType | null][] = [
  ['db/tests/a.sql', 'sql'],
  ['scripts/a.sh', 'shell'],
  ['.github/workflows/ci.yml', 'yaml'],
  ['compose.yaml', 'yaml'],
  ['mise.toml', 'toml'],
  ['db/docker/Dockerfile', 'dockerfile'],
  ['db/docker/postgresql.conf', 'line'],
  ['.gitignore', 'line'],
  ['e2e/.gitignore', 'line'],
  ['.gitattributes', 'line'],
  ['.dockerignore', 'line'],
  ['.prettierignore', 'line'],
  ['.editorconfig', 'line'],
  ['.env.example', 'line'],
  ['.git-blame-ignore-revs', 'line'],
  ['src/web/styles/theme.css', 'css'],
  ['src/web/index.html', 'html'],
  ['package.json', null],
  ['docs/notes.txt', null],
  ['src/a.ts', null],
  ['scripts/a.mjs', null],
];

describe('english-conversion-comments/AC-2: A4 for the `#` files of rule 2', () => {
  test.each(TYPES)('english-conversion-comments/AC-2: commentFileType(%s) is %s', async (file, type) => {
    const mod = await loadFileChecks();
    expect(mod.commentFileType(file)).toBe(type);
  });

  test('english-conversion-comments/AC-2: fileCommentCompare and fileComments give null for a .json file', async () => {
    const mod = await loadFileChecks();
    expect(mod.fileCommentCompare('{ "a": 1 }\n', '{ "a": 2 }\n', { file: 'package.json' })).toBeNull();
    expect(mod.fileComments('package.json', '{ "a": 1 }\n')).toBeNull();
  });

  compareCases('AC-2');

  test('english-conversion-comments/AC-2: shell fileComments skips the shebang, `# shellcheck`, quotes and here-documents', async () => {
    const source = [
      '#!/bin/sh',
      '# shellcheck disable=SC2086',
      '',
      '# one',
      '# two',
      'echo "# not" # three',
      'cat <<EOF',
      '# body',
      'EOF',
      '',
    ].join('\n');
    expect(await comments('scripts/a.sh', source)).toEqual(['4: one two', '6: three']);
  });

  test('english-conversion-comments/AC-2: YAML fileComments scans a `run:` body as shell and skips other block scalars', async () => {
    const source = [
      '# one',
      'steps:',
      '  - run: |',
      '      # two',
      '      echo hi',
      '  - with:',
      '      body: |',
      '        # not a comment',
      '',
    ].join('\n');
    expect(await comments('.github/workflows/ci.yml', source)).toEqual(['1: one', '4: two']);
  });

  test('english-conversion-comments/AC-2: Dockerfile and .editorconfig fileComments', async () => {
    expect(await comments('db/docker/Dockerfile', '# syntax=docker/dockerfile:1\n\n# one\nFROM x\n')).toEqual([
      '3: one',
    ]);
    expect(await comments('.editorconfig', '; one\nroot = true\n# two\n')).toEqual(['1: one', '3: two']);
  });

  test('english-conversion-comments/AC-2: the CLI is green for every type translated, a .json file stays without a check', () => {
    const types = samplesOf('AC-2');
    const dir = makeRepo(Object.fromEntries(types.map((sample) => [sample.file, text(sample.old)])));
    commit(dir, { write: Object.fromEntries(types.map((sample) => [sample.file, text(sample.new)])) }, TRAILER);
    const green = runCli(dir, rangeFromBase(dir));
    expect(green.output).not.toContain('no check for this file type');
    expect(green.output).not.toContain(' A4: ');
    expect(green.status).toBe(0);
    const workflow = sampleFor('.github/workflows/check.yml');
    const script = sampleFor('scripts/clean.sh');
    const write = {
      [workflow.file]: variant(workflow, 'a changed comment-like line in a `run:` body that is shell code'),
      [script.file]: variant(script, 'a changed shebang'),
      'config.json': '{ "a": 1 }\n',
      'docs/notes.txt': '# a line that only looks like a comment\n',
    };
    const sha = commit(dir, { write }, TRAILER);
    const red = runCli(dir, rangeFromBase(dir));
    expect(red.output).toContain(`${sha} ${workflow.file} A4: tokens: `);
    expect(red.output).toContain(`${sha} ${script.file} A4: directive changed: `);
    expect(red.output).toContain(`${sha} config.json comments: no check for this file type`);
    expect(red.output).toContain(`${sha} docs/notes.txt comments: no check for this file type`);
    expect(red.status).toBe(1);
  });
});

describe('english-conversion-comments/AC-29: A4 for .css and .html files', () => {
  compareCases('AC-29');

  test('english-conversion-comments/AC-29: CSS fileComments gives one entry per comment, not inside a string', async () => {
    const source = ['/* one */', 'a { content: "/* not */"; }', '/* two', '   lines */', ''].join('\n');
    expect(await comments('src/web/styles/a.css', source)).toEqual(['1: one', '3: two lines']);
  });

  test('english-conversion-comments/AC-29: HTML fileComments reads `<!-- -->`, and JS and CSS comments in their bodies', async () => {
    const source = [
      '<!-- one -->',
      '<script>',
      '  // two',
      '  const s = "<!-- not -->";',
      '</script>',
      '<style>/* three */</style>',
      '',
    ].join('\n');
    expect(await comments('src/web/index.html', source)).toEqual(['1: one', '3: two', '6: three']);
  });

  test('english-conversion-comments/AC-29: the CLI is green for translated .css and .html files and red for a changed script string', () => {
    const css = sampleFor('src/web/styles/theme.css');
    const html = sampleFor('src/web/index.html');
    const dir = makeRepo({ [css.file]: text(css.old), [html.file]: text(html.old) });
    commit(dir, { write: { [css.file]: text(css.new), [html.file]: text(html.new) } }, TRAILER);
    const green = runCli(dir, rangeFromBase(dir));
    expect(green.output).not.toContain(path.basename(css.file));
    expect(green.output).not.toContain(path.basename(html.file));
    expect(green.status).toBe(0);
    const sha = commit(
      dir,
      { write: { [html.file]: variant(html, 'a changed `<!--` inside a `<script>` string') } },
      TRAILER,
    );
    const red = runCli(dir, rangeFromBase(dir));
    expect(red.output).toContain(`${sha} ${html.file} A4: tokens: `);
    expect(red.status).toBe(1);
  });
});
