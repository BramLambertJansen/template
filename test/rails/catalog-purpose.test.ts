import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';

// The `@purpose` line in `check:catalog` (docs/template/specs/component-search.md), through the command itself on a
// small source tree, so that the components of this repo cannot change the outcome. This file does not ship to an app.
vi.setConfig({ testTimeout: 30_000 });
const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/catalog.mjs');
const GOOD = 'Groups related content in a box.';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Part {
  /** The exported name; `Name.Part` entries in `shown` come on top. */
  readonly name: string;
  readonly file: string;
  readonly source: string;
}

const tagged = (name: string, line: string) =>
  `/** @purpose ${line} */\nexport function ${name}() {\n  return <div />;\n}\n`;
const lineless = (name: string) => `export function ${name}() {\n  return <div />;\n}\n`;

const specifier = (file: string) =>
  file.startsWith('src/core/') ? `#core/${file.slice('src/core/'.length)}` : `./${path.basename(file)}`;
const exportLine = ({ name, file }: Part) => `export { ${name} } from '${specifier(file)}';\n`;
const importLine = (names: readonly string[], from: string) =>
  names.length === 0 ? '' : `import { ${names.join(', ')} } from '${from}';\n`;

interface Tree {
  readonly framework?: readonly Part[];
  readonly own?: readonly Part[];
  /** What the page shows beside the framework components, such as `Card.Part`. */
  readonly shown?: readonly string[];
  readonly files?: Readonly<Record<string, string>>;
}

/** An app in which every component has an example, so that only the lines decide the outcome. */
function check({ framework = [], own = [], shown = [], files = {} }: Tree) {
  const root = mkdtempSync(path.join(tmpdir(), 'catalog-purpose-'));
  dirs.push(root);
  const jsx = [...framework.map(({ name }) => name), ...shown].map((name) => `<${name} />`).join('');
  const all: Record<string, string> = {
    'src/web/ui/kit.ts': framework.map(exportLine).join('') || 'export {};\n',
    'src/web/ui/index.ts': `export * from './kit.ts';\n${own.map(exportLine).join('')}`,
    'src/web/features/app-examples/examples.tsx': [
      importLine(
        own.map(({ name }) => name),
        '../../ui/index.ts',
      ),
      `export const appExamples = [${own.map(({ name }) => `{ content: <${name} /> }`).join(', ')}];\n`,
    ].join(''),
    'src/web/features/design-system/design-system-page.tsx': [
      importLine(
        framework.map(({ name }) => name),
        '../../ui/kit.ts',
      ),
      "import { appExamples } from '../app-examples/examples.tsx';\n",
      `export function DesignSystemPage() { return <div>${jsx}{appExamples.map((example) => example.content)}</div>; }\n`,
    ].join(''),
    ...files,
  };
  // Several components may share a file.
  for (const part of [...framework, ...own]) all[part.file] = `${all[part.file] ?? ''}${part.source}`;
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: 'utf8' });
}

const core = (name: string, source: string): Part => ({
  name,
  file: `src/core/web/ui/${name.toLowerCase()}.tsx`,
  source,
});
const web = (name: string, source: string): Part => ({ name, file: `src/web/ui/${name.toLowerCase()}.tsx`, source });

const missing = ({ name, file }: Part) => `${name}: no @purpose line above it (${file})`;
const wrong = ({ name, file }: Part) =>
  `${name}: the @purpose line needs one line of at most 160 characters with three words that are not in the name (${file})`;
/** A line of the given length with enough words of its own. */
const ofLength = (length: number) => `${'Groups related content in a box'.padEnd(length - 1, ' and more')}.`;

const FAULTS = [
  ['no line', (name: string) => lineless(name), missing],
  ['an empty line', (name: string) => tagged(name, ''), wrong],
  ['a line of 161 characters', (name: string) => tagged(name, ofLength(161)), wrong],
  [
    'a line over two lines',
    (name: string) => `/**\n * @purpose Groups related content\n * in a bordered box.\n */\n${lineless(name)}`,
    wrong,
  ],
  // TypeScript would end the line at ` @` without a word: what is left would pass.
  ['a line with an @ word', (name: string) => tagged(name, 'Groups related content @mention in a box.'), wrong],
  ['a line that only repeats the name', (name: string) => tagged(name, `The ${name} component`), wrong],
] as const;

describe('check:catalog and the line of a framework component', () => {
  test('component-search/AC-13: an internal core component and a dotted part need no line of their own', () => {
    const card = [
      'function Frame() {\n  return <div />;\n}\n',
      '// Kept comment above the line.\n',
      `/** @purpose ${GOOD} Also: panel, tile. */\n`,
      'export function Card() {\n  return <Frame />;\n}\n',
      'Card.Part = function Part() {\n  return <div />;\n};\n',
    ].join('');
    const result = check({
      framework: [core('Card', card), web('Swatch', tagged('Swatch', ofLength(160)))],
      shown: ['Card.Part'],
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).not.toContain('note:');
  });

  describe.each([
    ['src/core/web/ui', core],
    ['src/web/ui', web],
  ])('declared in %s', (_folder, place) => {
    test.each(FAULTS)('component-search/AC-13: %s is an error with exit 1', (_what, source, message) => {
      const panel = place('Panel', source('Panel'));
      const result = check({ framework: [panel] });
      expect(result.stderr).toBe(`✗ check:catalog\n  - ${message(panel)}\n`);
      expect(result.status).toBe(1);
    });
  });
});

const note = (count: number, list: string) =>
  `note: ${String(count)} own components without a good @purpose line: ${list}`;
const noteLine = (stdout: string) => stdout.split('\n').find((line) => line.startsWith('note: ')) ?? '';
/** `count` own components without a line, all in one file. */
const bare = (count: number): Part[] =>
  Array.from({ length: count }, (_, index) => {
    const name = `Own${'abcdefghijklmnop'.charAt(index).toUpperCase()}`;
    return { name, file: 'src/web/ui/own.tsx', source: lineless(name) };
  });

describe('check:catalog and the line of an own component', () => {
  test.each(FAULTS)('component-search/AC-14: %s stays green and is named with its file', (_what, source) => {
    const result = check({
      framework: [core('Card', tagged('Card', GOOD))],
      own: [web('Gauge', source('Gauge'))],
    });
    expect(result.status, result.stderr).toBe(0);
    expect(noteLine(result.stdout)).toBe(note(1, 'Gauge (src/web/ui/gauge.tsx)'));
  });

  test('component-search/AC-14: ten are all named', () => {
    const result = check({ own: bare(10) });
    expect(result.status, result.stderr).toBe(0);
    expect(noteLine(result.stdout)).toContain(note(10, ''));
    expect(noteLine(result.stdout).match(/Own[A-Z] \(src\/web\/ui\/own\.tsx\)/g)).toHaveLength(10);
    expect(result.stdout).not.toContain('more');
  });

  test('component-search/AC-14: of twelve it names ten and ends in the count of the rest', () => {
    const result = check({ own: bare(12) });
    expect(result.status, result.stderr).toBe(0);
    const [, list = ''] =
      /^note: 12 own components without a good @purpose line: (.*), … 2 more$/.exec(noteLine(result.stdout)) ?? [];
    expect(list.split(', '), result.stdout).toHaveLength(10);
    expect(list.split(', ').every((entry) => /^Own[A-Z] \(src\/web\/ui\/own\.tsx\)$/.test(entry))).toBe(true);
  });
});

describe('check:catalog and a component in a screen', () => {
  test('component-search/AC-24: without a line it ends with exit 0 and is not named', () => {
    const result = check({
      framework: [core('Card', tagged('Card', GOOD))],
      files: {
        'src/web/features/files/files-page.tsx': lineless('DeleteDialog'),
        // Through main.tsx the check reads the screen too.
        'src/web/main.tsx': `${importLine(['DeleteDialog'], './features/files/files-page.tsx')}export const screen = <DeleteDialog />;\n`,
      },
    });
    expect(result.status, result.stderr).toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain('DeleteDialog');
  });
});
