import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { keysOf } from '../../scripts/kit/code-map.mjs';
import { styleBookErrors } from '../../scripts/kit/style-book.mjs';

// The style book in `check:catalog` (docs/template/specs/style-book.md): the pure function on texts, and the command on
// a small source tree, so that the components of this repo cannot change the outcome. This file does not ship to an app.
vi.setConfig({ testTimeout: 30_000 });
const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/catalog.mjs');
const BOOK = 'docs/design/style-book.md';
const HEADER = '| Component | Why it exists | Why nothing existing was enough |';
const DASHES = '|---|---|---|';

const missingRow = (name: string, file: string) =>
  `${name}: no row under "Own components" in docs/design/style-book.md (${file})`;
const unknownRow = (line: number, name: string) =>
  `docs/design/style-book.md:${String(line)}: ${name} is no own component of src/web/ui; remove the row, or use the name that screens import`;
const secondRow = (line: number, name: string) =>
  `docs/design/style-book.md:${String(line)}: a second row for ${name}; keep one`;
const noReason = (line: number, column: string, name: string) =>
  `docs/design/style-book.md:${String(line)}: "${column}" of ${name} needs at least three words that are not in the name`;
const noCells = (line: number) =>
  `docs/design/style-book.md:${String(line)}: a row has three cells, the first with the name of the component`;
const WRONG_FORM =
  'docs/design/style-book.md: needs one heading "## Own components" with one table: | Component | Why it exists | Why nothing existing was enough |';
const OPEN_COMMENT = 'docs/design/style-book.md: a comment (<!--) never closes; close it with -->';
const NO_BOOK =
  'docs/design/style-book.md is missing, and src/web/ui has own components: make it with the heading "## Own components" and the table | Component | Why it exists | Why nothing existing was enough |';

/** A style book whose first row stands on line 7. */
const book = (...rows: string[]) =>
  ['# Style book', '', '## Own components', '', HEADER, DASHES, ...rows, ''].join('\n');
const WHY = 'Warehouse staff read shelf levels standing.';
const NEAREST = 'StatTile shows one number only.';
const row = (name: string, why = WHY, nearest = NEAREST) => `| ${name} | ${why} | ${nearest} |`;

const BAR = { name: 'StockBar', file: 'src/web/ui/stock-bar.tsx' };
const STEPPER = { name: 'PalletStepper', file: 'src/web/ui/pallet-stepper.tsx' };
const TABLE = { name: 'Table', file: 'src/web/ui/table.tsx' };
const NO_STEPPER = missingRow('PalletStepper', 'src/web/ui/pallet-stepper.tsx');
const NO_BAR = missingRow('StockBar', 'src/web/ui/stock-bar.tsx');

const judge = (own: readonly { name: string; file: string }[], text: string | null) =>
  styleBookErrors(own, text, keysOf);
/** The order of several messages is not part of the spec. */
const sorted = (messages: readonly string[]) => [...messages].sort();

describe('a row per own component', () => {
  test('style-book/AC-1: an own component without a row is the only message, with its name and file', () => {
    expect(judge([BAR, STEPPER], book(row('StockBar')))).toStrictEqual([NO_STEPPER]);
  });

  test('style-book/AC-1: with a row for both, one in backticks, there is none', () => {
    expect(judge([BAR, STEPPER], book(row('`PalletStepper`'), row('StockBar')))).toStrictEqual([]);
  });

  test.each([
    { what: 'a name that does not exist', own: BAR, written: 'Ghost', named: 'Ghost' },
    { what: 'a component of the framework', own: BAR, written: 'Button', named: 'Button' },
    { what: 'the own name in other capitals', own: BAR, written: '`stockBar`', named: 'stockBar' },
    { what: 'the part of a component', own: TABLE, written: 'Table.Row', named: 'Table.Row' },
  ])('style-book/AC-2: a row for $what is refused with its line', ({ own, written, named }) => {
    expect(judge([own], book(row(own.name), row(written)))).toStrictEqual([unknownRow(8, named)]);
  });

  test('style-book/AC-2: a row in other capitals does not stand for the own component', () => {
    expect(sorted(judge([BAR], book(row('stockBar'))))).toStrictEqual(sorted([NO_BAR, unknownRow(7, 'stockBar')]));
  });

  test.each([
    ['written the same', 'StockBar', 'StockBar'],
    ['only the first in backticks', '`StockBar`', 'StockBar'],
    ['only the second in backticks', 'StockBar', '`StockBar`'],
  ])('style-book/AC-3: two rows %s: the message names the line of the second', (_what, first, second) => {
    expect(judge([BAR, STEPPER], book(row(first), row('PalletStepper'), row(second)))).toStrictEqual([
      secondRow(9, 'StockBar'),
    ]);
  });
});

const EMPTY_REASONS = [
  ['blank', ''],
  ['spaces', '    '],
  ['a hyphen', '-'],
  ['a dash', '\u2014'],
  ['n/a', 'n/a'],
  ['TODO', 'TODO'],
  ['dots', '...'],
  ['mostly the name', 'The StockBar component'],
  ['one word three times', 'too too too'],
  ['only a comment', '<!-- warehouse staff read shelf levels -->'],
] as const;

describe('the two reasons of a row', () => {
  describe.each([
    ['Why it exists', (bad: string) => row('StockBar', bad, NEAREST)],
    ['Why nothing existing was enough', (bad: string) => row('StockBar', WHY, bad)],
  ])('in "%s"', (column, withBad) => {
    test.each(EMPTY_REASONS)('style-book/AC-4: %s is refused', (_what, bad) => {
      expect(judge([BAR], book(withBad(bad)))).toStrictEqual([noReason(7, column, 'StockBar')]);
    });

    test.each([['Shelf levels matter'], ['The StockBar component now']])(
      'style-book/AC-4: "%s" has three words and passes',
      (good) => {
        expect(judge([BAR], book(withBad(good)))).toStrictEqual([]);
      },
    );
  });

  test('style-book/AC-4: both cells wrong give two messages', () => {
    expect(sorted(judge([BAR, STEPPER], book(row('PalletStepper'), row('`StockBar`', '-', 'TODO'))))).toStrictEqual(
      sorted([noReason(8, 'Why it exists', 'StockBar'), noReason(8, 'Why nothing existing was enough', 'StockBar')]),
    );
  });
});

describe('the cells of a row', () => {
  test.each([
    ['two cells', `| StockBar | ${WHY} |`],
    ['four cells', `| StockBar | ${WHY} | ${NEAREST} | ${NEAREST} |`],
    ['an unescaped bar inside a cell', `| StockBar | Shelf | levels matter | ${NEAREST} |`],
    ['no name', `|  | ${WHY} | ${NEAREST} |`],
  ])('style-book/AC-5: a row with %s gets the message on the cells with its line', (_what, bad) => {
    expect(judge([BAR], book(row('StockBar'), bad))).toStrictEqual([noCells(8)]);
  });

  test('style-book/AC-5: a wrong row that is the only one of its component gives only the message on the cells', () => {
    expect(judge([BAR], book(`| StockBar | ${WHY} |`))).toStrictEqual([noCells(7)]);
  });

  test('style-book/AC-5: an escaped bar inside a cell splits nothing', () => {
    expect(judge([BAR], book(row('StockBar', 'Shelf \\| levels matter')))).toStrictEqual([]);
  });

  test.each([
    ['with spaces before it', (name: string) => `  ${row(name)}`],
    ['without its first bar', (name: string) => row(name).slice(2)],
    ['without its last bar', (name: string) => row(name).slice(0, -2)],
  ])('style-book/AC-25: a row %s is read like any other', (_what, written) => {
    expect(judge([BAR], book(written('StockBar'), written('Ghost')))).toStrictEqual([unknownRow(8, 'Ghost')]);
  });
});

/** A row that would get messages of its own if it were judged. */
const BAD_ROW = '| Ghost | - | - |';
const rows = [row('StockBar'), BAD_ROW];
const section = (heading: string, ...table: string[]) => ['# Style book', '', heading, '', ...table, ''].join('\n');
const WRONG_FORMS = [
  ['without the heading', section('## Components', HEADER, DASHES, ...rows)],
  [
    'with the heading twice',
    `${section('## Own components', HEADER, DASHES, ...rows)}\n## Own components\n\n${HEADER}\n${DASHES}\n`,
  ],
  ['without a table', section('## Own components', 'None yet.')],
  [
    'with another column name',
    section('## Own components', '| Component | Why | Why nothing existing was enough |', DASHES, ...rows),
  ],
  [
    'with the columns in another order',
    section('## Own components', '| Component | Why nothing existing was enough | Why it exists |', DASHES, ...rows),
  ],
  ['without the line of dashes', section('## Own components', HEADER, ...rows)],
  ['with other text in the line of dashes', section('## Own components', HEADER, '|---|-x-|---|', ...rows)],
] as const;

describe('the form of the style book', () => {
  test.each(WRONG_FORMS)('style-book/AC-6: %s the only message is the one on the form', (_what, text) => {
    expect(judge([BAR, STEPPER], text)).toStrictEqual([WRONG_FORM]);
    expect(judge([], text)).toStrictEqual([WRONG_FORM]);
  });

  test.each([
    ['below the table', `${book(...rows)}<!-- later\n`],
    ['above the heading', `<!-- later\n${book(...rows)}`],
  ])('style-book/AC-6: a comment %s that never closes is the only message', (_what, text) => {
    expect(judge([BAR, STEPPER], text)).toStrictEqual([OPEN_COMMENT]);
    expect(judge([], text)).toStrictEqual([OPEN_COMMENT]);
  });

  test('style-book/AC-6: a right form without rows and without own components gives no message', () => {
    expect(judge([], book())).toStrictEqual([]);
  });

  test('style-book/AC-6: a line of dashes that aligns, and a space behind the heading, are a right form', () => {
    const text = section('## Own components ', HEADER, '|:---|:---:|---:|', row('StockBar'));
    expect(judge([BAR], text)).toStrictEqual([]);
  });

  test('style-book/AC-7: no style book and no own component gives no message', () => {
    expect(judge([], null)).toStrictEqual([]);
  });

  test('style-book/AC-7: no style book with own components gives only the message on the missing file', () => {
    expect(judge([BAR, STEPPER], null)).toStrictEqual([NO_BOOK]);
  });
});

const barTable = [HEADER, DASHES, row('StockBar')];

describe('what counts as a row', () => {
  test.each([
    ['on one line', book(`<!-- ${row('StockBar')} -->`)],
    ['over several lines', book('<!--', row('StockBar'), '-->')],
  ])('style-book/AC-8: a row inside an HTML comment %s does not count', (_what, text) => {
    expect(judge([BAR], text)).toStrictEqual([NO_BAR]);
  });

  test('style-book/AC-8: the lines of a comment still count for the line number', () => {
    const text = book('<!--', row('Phantom'), '-->', row('Ghost'), row('StockBar'));
    expect(judge([BAR], text)).toStrictEqual([unknownRow(10, 'Ghost')]);
  });

  test.each([
    [
      'before it',
      ['# Style book', '', '## Good examples', '', ...barTable, '', '## Own components', '', HEADER, DASHES, ''],
    ],
    ['after it, under a level 2 heading', [book(), '## Later', '', ...barTable, '']],
    ['after it, under a level 1 heading', [book(), '# Later', '', ...barTable, '']],
  ])('style-book/AC-8: a table with the same columns under another heading %s does not count', (_what, lines) => {
    expect(judge([BAR], lines.join('\n'))).toStrictEqual([NO_BAR]);
  });

  test.each([
    ['a level 3 heading', '### Later'],
    ['a line that starts with a hash', '#later'],
  ])('style-book/AC-8: %s does not end the part', (_what, line) => {
    expect(judge([BAR], book(line, '', row('StockBar')))).toStrictEqual([]);
  });

  const aligned = (name: string) =>
    [
      '# Style book',
      '',
      '## Own components',
      '',
      '| Component  | Why it exists                               | Why nothing existing was enough |',
      '| ---------- | ------------------------------------------- | ------------------------------- |',
      '| `StockBar` | Warehouse staff read shelf levels standing. | StatTile shows one number only. |',
      `| ${name.padEnd(10)} | Warehouse staff read shelf levels standing. | StatTile shows one number only. |`,
      '',
    ].join('\r\n');

  test('style-book/AC-8: rows of an aligned table with Windows line endings are read', () => {
    expect(judge([BAR, STEPPER], aligned('PalletStepper'))).toStrictEqual([]);
  });

  test('style-book/AC-8: with Windows line endings the line numbers are right', () => {
    expect(sorted(judge([BAR, STEPPER], aligned('`Ghost`')))).toStrictEqual(
      sorted([NO_STEPPER, unknownRow(8, 'Ghost')]),
    );
  });

  test('style-book/AC-24: a row inside a code block under the heading counts', () => {
    expect(judge([BAR], book('```text', row('StockBar'), '```'))).toStrictEqual([]);
  });

  test('style-book/AC-24: a row inside a code block is judged like any other', () => {
    expect(judge([BAR], book(row('StockBar'), '```text', row('Ghost'), '```'))).toStrictEqual([unknownRow(9, 'Ghost')]);
  });
});

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Tree {
  /** Files of src/web/ui by name. */
  readonly ui: Readonly<Record<string, string>>;
  /** The export lines of kit.ts and those that index.ts adds. */
  readonly kit?: string;
  readonly own?: string;
  /** What the page shows: of the framework from kit.ts, of the app from index.ts. */
  readonly shownKit?: readonly string[];
  readonly shownOwn?: readonly string[];
  /** The rows of the style book; null: there is none. */
  readonly rows: readonly string[] | null;
}

const imported = (names: readonly string[], from: string) => {
  const roots = [...new Set(names.map((name) => name.split('.')[0]))];
  return roots.length === 0 ? '' : `import { ${roots.join(', ')} } from '${from}';\n`;
};

/** Runs check:catalog on a small app in which every component has its line and example, so that only rows decide. */
function check({ ui, kit = 'export {};\n', own = '', shownKit = [], shownOwn = [], rows }: Tree) {
  const root = mkdtempSync(path.join(tmpdir(), 'style-book-'));
  dirs.push(root);
  const jsx = [...shownKit, ...shownOwn].map((name) => `<${name} />`).join('');
  const all: Record<string, string> = {
    ...Object.fromEntries(Object.entries(ui).map(([name, source]) => [`src/web/ui/${name}`, source])),
    'src/web/ui/kit.ts': kit,
    'src/web/ui/index.ts': `export * from './kit.ts';\n${own}`,
    'src/web/features/design-system/design-system-page.tsx': [
      imported(shownKit, '../../ui/kit.ts'),
      imported(shownOwn, '../../ui/index.ts'),
      `export function DesignSystemPage() { return <div>${jsx}</div>; }\n`,
    ].join(''),
    ...(rows === null ? {} : { [BOOK]: book(...rows) }),
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: 'utf8' });
}

type Run = ReturnType<typeof check>;

function refused(result: Run, ...messages: string[]): void {
  expect(result.stderr).toBe(`✗ check:catalog\n${messages.map((message) => `  - ${message}\n`).join('')}`);
  expect(result.status).toBe(1);
}

function accepted(result: Run): void {
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('✓ check:catalog');
}

const component = (name: string, line = 'Groups related content in a box.') =>
  `/** @purpose ${line} */\nexport function ${name}() {\n  return <div />;\n}\n`;

const gauge = {
  ui: { 'gauge.tsx': component('Gauge') },
  own: "export { Gauge } from './gauge.tsx';\n",
  shownOwn: ['Gauge'],
};

describe('check:catalog and the style book', () => {
  test('style-book/AC-9: an own component without a row ends it with exit 1 and the message', () => {
    refused(check({ ...gauge, rows: [] }), missingRow('Gauge', 'src/web/ui/gauge.tsx'));
  });

  test('style-book/AC-9: with the row it ends with exit 0', () => {
    accepted(check({ ...gauge, rows: [row('Gauge')] }));
  });

  const swatch = {
    ui: { 'token-swatch.tsx': component('TokenSwatch') },
    kit: "export { TokenSwatch } from './token-swatch.tsx';\n",
    shownKit: ['TokenSwatch'],
  };

  test('style-book/AC-10: a framework component in src/web/ui needs no row, while an own one beside it does', () => {
    const alone = check({ ...swatch, rows: null });
    accepted(alone);
    expect(alone.stdout).not.toContain('style-book');
    const ui = { ...swatch.ui, ...gauge.ui };
    const beside = check({ ...swatch, ui, own: gauge.own, shownOwn: gauge.shownOwn, rows: [] });
    refused(beside, missingRow('Gauge', 'src/web/ui/gauge.tsx'));
  });

  const WITH_PART = [
    '/** @purpose Groups related content in a box. */\n',
    'export function Panel() {\n  return <div />;\n}\n',
    'Panel.Row = function Row() {\n  return <div />;\n};\n',
  ].join('');
  // Panel is no component itself. Its parts are framework components here: a part that is a function local to the file
  // of Panel can get no example, so check:catalog would refuse the tree for that.
  const PARTS_ONLY = [
    "import { Root, Row } from './kit.ts';\n",
    '/** @purpose Groups related content in a box. */\n',
    'export const Panel = { Root, Row };\n',
  ].join('');
  const PARTS = "export { Root } from './root.tsx';\nexport { Row } from './row.tsx';\n";
  const panel = (source: string, exported: string, shown: readonly string[]) => ({
    ui: { 'panel.tsx': source },
    own: `export { ${exported} } from './panel.tsx';\n`,
    shownOwn: shown,
  });
  const partsPanel = (exported: string, shown: readonly string[]) => ({
    ...panel(PARTS_ONLY, exported, shown),
    ui: { 'panel.tsx': PARTS_ONLY, 'root.tsx': component('Root'), 'row.tsx': component('Row') },
    kit: PARTS,
    shownKit: ['Root', 'Row'],
  });
  const AS_OWN = 'Panel as OwnPanel';
  const PANEL_FILE = 'src/web/ui/panel.tsx';

  test('style-book/AC-19: a function with a part, exported as OwnPanel, asks one row OwnPanel', () => {
    const app = panel(WITH_PART, AS_OWN, ['OwnPanel', 'OwnPanel.Row']);
    refused(check({ ...app, rows: [] }), missingRow('OwnPanel', PANEL_FILE));
    accepted(check({ ...app, rows: [row('OwnPanel')] }));
  });

  test('style-book/AC-22: an object of parts exported as OwnPanel asks one row OwnPanel', () => {
    const app = partsPanel(AS_OWN, ['OwnPanel.Root', 'OwnPanel.Row']);
    refused(check({ ...app, rows: [] }), missingRow('OwnPanel', PANEL_FILE));
    accepted(check({ ...app, rows: [row('OwnPanel')] }));
  });

  test('style-book/AC-21: an object of parts asks one row under the name of the object', () => {
    const app = partsPanel('Panel', ['Panel.Root', 'Panel.Row']);
    refused(check({ ...app, rows: [] }), missingRow('Panel', PANEL_FILE));
    accepted(check({ ...app, rows: [row('Panel')] }));
  });

  test('style-book/AC-22: a row under the declared name is refused', () => {
    const app = partsPanel(AS_OWN, ['OwnPanel.Root', 'OwnPanel.Row']);
    refused(check({ ...app, rows: [row('OwnPanel'), row('Panel')] }), unknownRow(8, 'Panel'));
  });

  test('style-book/AC-26: a file with two components exported under one name asks one row, in one message', () => {
    const app = {
      ui: { 'charts.tsx': `${component('BarChart')}${component('LineChart')}` },
      own: "export * as Charts from './charts.tsx';\n",
      shownOwn: ['Charts.BarChart', 'Charts.LineChart'],
    };
    refused(check({ ...app, rows: [] }), missingRow('Charts', 'src/web/ui/charts.tsx'));
    accepted(check({ ...app, rows: [row('Charts')] }));
  });

  const brand = {
    ui: {
      'button.tsx': [
        '/** @purpose Starts an action of the reader. */\n',
        'export function Button(props: { readonly label?: string }) {\n  return <div>{props.label}</div>;\n}\n',
      ].join(''),
      'brand-button.tsx': [
        "import { Button } from './kit.ts';\n",
        '/** @purpose Starts the main action in house style. */\n',
        'export function BrandButton() {\n  return <Button label="Go" />;\n}\n',
      ].join(''),
    },
    kit: "export { Button } from './button.tsx';\n",
    own: "export { BrandButton } from './brand-button.tsx';\n",
    shownKit: ['Button'],
    shownOwn: ['BrandButton'],
  };

  test('style-book/AC-23: an own component around a framework one asks a row for itself only', () => {
    refused(check({ ...brand, rows: [] }), missingRow('BrandButton', 'src/web/ui/brand-button.tsx'));
    accepted(check({ ...brand, rows: [row('BrandButton')] }));
  });
});
