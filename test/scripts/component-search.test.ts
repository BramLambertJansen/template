import { execFile, execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { GIT_ENV } from '../support/git-env.ts';

// The component search (docs/template/specs/component-search.md): `code-map.mjs --components` in a small app in a
// temporary git repo; it reads no component of the repo that it runs in.
vi.setConfig({ testTimeout: 60_000 });
const SCRIPTS = path.join(import.meta.dirname, '../../scripts/kit');
const SCRIPT = path.join(SCRIPTS, 'code-map.mjs');
const ENV = { ...process.env, ...GIT_ENV };
const MAX_BYTES = 6144;
// CHANGED (spec design-skill): moving a component out of a screen is no longer proposed first.
const NOT_SHARED = 'Not shared yet. If it fits, move it to src/web/ui (skill new-component); do not copy it.';
const ONLY_SCREEN = 'Nothing shared matches by purpose; try other words, or leave them out for all names';
const GROUP = /^(own|framework|in a screen) \((\d+) of (\d+)\)$/;

type Files = Record<string, string>;
type Run = { status: number; stdout: string; stderr: string };
type Group = { found: number; total: number; hits: string[]; more: number };

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function temp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'component-search-'));
  dirs.push(dir);
  return dir;
}

function write(dir: string, files: Files): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
}

// Fixture sources are built from a specifier, so that the manifest test reads no import of this file in them.
const importOf = (spec: string, clause: string) => `import ${clause} from '${spec}';\n`;
const exportOf = (clause: string, spec: string) => `export ${clause} from '${spec}';\n`;
const kitExport = (names: string, file: string) => exportOf(`{ ${names} }`, `#core/web/ui/${file}.tsx`);

/** A component with its line above it; without a line when `line` is empty. */
function component(name: string, line = '', props = ''): string {
  const tag = line === '' ? '' : `/** @purpose ${line} */\n`;
  return `${tag}export function ${name}(${props}) {\n  return <div />;\n}\n`;
}

/** An app with a kit barrel and an app barrel; `kit` is the body of `kit.ts`. */
function app(files: Files, kit = ''): string {
  const dir = temp();
  execFileSync('git', ['init', '-q'], { cwd: dir, env: ENV });
  write(dir, {
    'src/web/ui/kit.ts': kit === '' ? 'export {};\n' : kit,
    'src/web/ui/index.ts': exportOf('*', './kit.ts'),
    ...files,
  });
  return dir;
}

function node(script: string, args: readonly string[], cwd: string): Promise<Run> {
  const options = { cwd, env: ENV, encoding: 'utf8' as const, maxBuffer: 16 * 1024 * 1024 };
  return new Promise((resolve) => {
    execFile(process.execPath, [script, ...args], options, (error, stdout, stderr) => {
      const status = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
      resolve({ status, stdout, stderr });
    });
  });
}

const search = (dir: string, ...words: string[]) => node(SCRIPT, ['--components', ...words], dir);

/** The groups of a text answer, by name. */
function groups(stdout: string): Map<string, Group> {
  const found = new Map<string, Group>();
  let current: Group | undefined;
  for (const line of stdout.split('\n')) {
    const header = GROUP.exec(line);
    if (header !== null) {
      current = { found: Number(header[2]), total: Number(header[3]), hits: [], more: 0 };
      found.set(header[1] ?? '', current);
    } else if (line.startsWith('- ')) current?.hits.push(line);
    else {
      const more = /^… (\d+) more in .*: --all$/.exec(line);
      if (more !== null && current !== undefined) current.more = Number(more[1]);
    }
  }
  return found;
}

/** The first name of a hit line. */
const nameOf = (hit: string) => hit.slice(2).split(' · ')[0] ?? '';
const names = (answer: Run, group: string) => groups(answer.stdout).get(group)?.hits.map(nameOf) ?? [];
const lines = (answer: Run) => answer.stdout.trimEnd().split('\n');
const note = (answer: Run) => lines(answer).filter((line) => line === NOT_SHARED);

async function answered(dir: string, ...words: string[]): Promise<Run> {
  const answer = await search(dir, ...words);
  expect(answer.status, `${answer.stderr}${answer.stdout}`).toBe(0);
  return answer;
}

describe('component search: the three groups', () => {
  let dir = '';
  beforeAll(() => {
    dir = app(
      {
        'src/core/web/ui/confirm-delete.tsx': component(
          'ConfirmDelete',
          'Asks a question before you delete a record, with a warning.',
        ),
        'src/web/ui/archive-button.tsx': component('ArchiveButton', 'Moves an old record out of the list.'),
        'src/web/features/notes/notes-page.tsx': component('DeleteNoteRow'),
      },
      kitExport('ConfirmDelete', 'confirm-delete'),
    );
  });

  test('component-search/AC-1: own, framework and in a screen in that order, each with its component', async () => {
    const answer = await answered(dir, 'delete', 'record', 'warning');
    expect(lines(answer).filter((line) => GROUP.test(line))).toStrictEqual([
      'own (1 of 1)',
      'framework (1 of 1)',
      'in a screen (1 of 1)',
    ]);
    expect(names(answer, 'own')).toStrictEqual(['ArchiveButton']);
    expect(names(answer, 'framework')).toStrictEqual(['ConfirmDelete']);
    expect(names(answer, 'in a screen')).toStrictEqual(['DeleteNoteRow']);
  });

  test('component-search/AC-1: from a subfolder the answer is that of the root', async () => {
    const root = await answered(dir, 'delete', 'record');
    const below = await search(path.join(dir, 'src/web/features/notes'), 'delete', 'record');
    expect(below).toStrictEqual(root);
  });
});

const FAMILIES = [
  ['delete', 'deletes', 'deleted', 'deleting', 'deletion'],
  ['close', 'closes', 'closed', 'closing'],
  ['choose', 'choosing'],
  ['filter', 'filters', 'filtered', 'filtering'],
  ['collapse', 'collapsed'],
  ['confirm', 'confirmation'],
  ['navigate', 'navigation'],
  ['copy', 'copied'],
  ['drag', 'dragged'],
  ['cancel', 'cancelled'],
];
const APART = [
  ['date', 'data'],
  ['form', 'format'],
  ['mode', 'model'],
  ['close', 'closet'],
  ['file', 'fill'],
] as const;

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** A name that shares no word with a question: `Qab`, `Qac`. */
const neutral = (index: number) => `Q${LETTERS[Math.floor(index / 26)] ?? ''}${LETTERS[index % 26] ?? ''}`;

describe('component search: word forms', () => {
  // One component per word, so that one search for a word shows every member of its family that it finds.
  const words = [...new Set([...FAMILIES.flat(), ...APART.flat(), 'header', 'heading'])];
  const nameFor = new Map(words.map((word, index) => [word, neutral(index)]));
  const named = (list: readonly string[]) => list.map((word) => nameFor.get(word) ?? '').sort();
  let dir = '';
  beforeAll(() => {
    const own = words.map((word) => component(nameFor.get(word) ?? '', `Handles the thing called ${word} here.`));
    dir = app(
      {
        'src/web/ui/words.tsx': own.join('\n'),
        'src/core/web/ui/pane.tsx': component(
          'Pane',
          'Holds content in a layer above the page.',
          "props: { readonly variant?: 'modal' | 'sheet' }",
        ),
      },
      kitExport('Pane', 'pane'),
    );
  });

  const questions = FAMILIES.flatMap((family) =>
    family.flatMap((word, index) => [
      { word, typed: word, family },
      ...(index === 1 ? [{ word, typed: word.toUpperCase(), family }] : []),
    ]),
  );
  test.concurrent.for(questions)(
    'component-search/AC-2: $typed finds every word of its family',
    async ({ typed, family }, context) => {
      const answer = await search(dir, typed);
      context.expect(answer.status, answer.stderr).toBe(0);
      context.expect(names(answer, 'own').sort()).toStrictEqual(named(family));
    },
  );

  const pairs = APART.flatMap(([a, b]) => [
    { asked: a, other: b },
    { asked: b, other: a },
  ]);
  test.concurrent.for(pairs)(
    'component-search/AC-2: $asked does not find $other',
    async ({ asked, other }, context) => {
      const answer = await search(dir, asked);
      context.expect(answer.status, answer.stderr).toBe(0);
      context.expect(names(answer, 'own')).toContain(nameFor.get(asked));
      context.expect(names(answer, 'own')).not.toContain(nameFor.get(other));
    },
  );

  test('component-search/AC-2: header finds heading, after the component with header itself', async () => {
    const answer = await answered(dir, 'header');
    expect(names(answer, 'own')).toStrictEqual([nameFor.get('header'), nameFor.get('heading')]);
  });

  test('component-search/AC-2: the value of a variant finds its component', async () => {
    expect(names(await answered(dir, 'sheet'), 'framework')).toStrictEqual(['Pane']);
  });
});

describe('component search: filler words', () => {
  let dir = '';
  beforeAll(() => {
    dir = app({
      'src/web/ui/all.tsx': [
        component('Alfa', 'Opens choices: menu, button.'),
        component('Bravo', 'Something for a thing, for example.'),
        component('Charlie', 'a an and any are for from in into is it of on or that the this to when with'),
      ].join('\n'),
    });
  });

  test('component-search/AC-3: in a button for the menu only button and menu count', async () => {
    const answer = await answered(dir, 'a button for the menu');
    expect(names(answer, 'own')).toStrictEqual(['Alfa']);
  });

  test('component-search/AC-3: a question of filler words alone finds nothing', async () => {
    const question = 'a an and any are for from in into is it of on or that the this to when with';
    const answer = await search(dir, question);
    expect(answer.status, answer.stderr).toBe(1);
    expect(answer.stderr).toContain(`No component matches "a an and any are for`);
    expect(answer.stdout).toBe((await search(dir)).stdout);
  });
});

describe('component search: order', () => {
  let dir = '';
  beforeAll(() => {
    const own = [
      component('Three', 'Shows apples, pears and plums.'),
      component('Two', 'Shows apples and pears only.'),
      component('One', 'Shows apples and nothing else.'),
      // step 1: the word as it is comes before the word after a cut, also before a name earlier in the alphabet.
      component('Alfa', 'Holds the heading of a block.'),
      component('Zulu', 'Holds the header of a block.'),
      // name: a word in the name comes before more users.
      component('Bravo', 'Reads a gauge out loud.'),
      component('YankeeGauge', 'Reads a gauge out loud.'),
      // users before the name.
      component('Charlie', 'Ties a ribbon around things.'),
      component('Xray', 'Ties a ribbon around things.'),
      // the name last.
      component('Echo', 'Lights a lantern at night.'),
      component('Delta', 'Lights a lantern at night.'),
    ];
    dir = app({
      'src/web/ui/all.tsx': own.join('\n'),
      'src/web/features/x/x-page.tsx': [
        importOf('../../ui/all.tsx', '{ Alfa, Bravo, Xray }'),
        component('XPage').replace('<div />', '<div><Alfa /><Bravo /><Xray /></div>'),
      ].join(''),
    });
  });

  test('component-search/AC-4: three and two words are shown in that order, one word is not', async () => {
    const answer = await answered(dir, 'apples', 'pears', 'plums');
    expect(names(answer, 'own')).toStrictEqual(['Three', 'Two']);
  });

  test.each([
    ['header', ['Zulu', 'Alfa'], 'the word that matches without a cut'],
    ['gauge', ['YankeeGauge', 'Bravo'], 'the word in the name'],
    ['ribbon', ['Xray', 'Charlie'], 'more users'],
    ['lantern', ['Delta', 'Echo'], 'the name'],
  ])('component-search/AC-4: for %s the order is %j, by %s', async (word, order) => {
    expect(names(await answered(dir, word), 'own')).toStrictEqual(order);
  });
});

describe('component search: a hit and its parts', () => {
  const PARTS = ['Head', 'Body', 'Row', 'Cell', 'Foot', 'Caption', 'Column'];
  let dir = '';
  beforeAll(() => {
    const table = [
      component('Table', 'Shows records in a grid of columns.'),
      ...PARTS.map((part) => `Table.${part} = function ${part}() {\n  return <div />;\n};\n`),
    ].join('\n');
    const use = (name: string, from = '../../ui/kit.ts') =>
      importOf(from, '{ AppShell }') + component(name).replace('<div />', '<AppShell />');
    dir = app(
      {
        'src/core/web/ui/sidebar-shell.tsx': component(
          'SidebarShell',
          'Frames every screen with links on the side.',
          "props: { readonly tone?: 'dark' | 'light' }",
        ),
        'src/core/web/ui/table.tsx': table,
        'src/web/features/alfa/alfa-page.tsx': use('AlfaPage'),
        'src/web/features/bravo/bravo-page.tsx': use('BravoPage'),
        // By the alphabet this user comes first; screens are named before it.
        'src/core/web/account/charlie.tsx': use('Charlie', '../../../web/ui/kit.ts'),
      },
      kitExport('SidebarShell, SidebarShell as AppShell', 'sidebar-shell') + kitExport('Table', 'table'),
    );
  });

  test('component-search/AC-5: import names, purpose, file and line, variant and users in one line', async () => {
    const answer = await answered(dir, 'frames', 'links', 'side');
    const [hit = '', ...rest] = groups(answer.stdout).get('framework')?.hits ?? [];
    expect(rest).toStrictEqual([]);
    const [start, users = ''] = hit.split(' · used by ');
    expect(start).toBe(
      '- SidebarShell, AppShell · Frames every screen with links on the side. · src/core/web/ui/sidebar-shell.tsx:2 · tone=dark|light',
    );
    const [, first = '', second = ''] = /^3 \(([^,]+), ([^,]+), \+1\)$/.exec(users) ?? [];
    // Features are named first; the third user, in src/core/web, is the one that is left out.
    expect([first, second].sort()).toStrictEqual([
      'src/web/features/alfa/alfa-page.tsx',
      'src/web/features/bravo/bravo-page.tsx',
    ]);
  });

  test('component-search/AC-5: a shared line of seven parts gives only the parent', async () => {
    expect(names(await answered(dir, 'grid'), 'framework')).toStrictEqual(['Table']);
  });

  test('component-search/AC-5: with the name of a part in the question the part is a hit too', async () => {
    const answer = await answered(dir, 'grid', 'row');
    expect(names(answer, 'framework')).toStrictEqual(['Table.Row', 'Table']);
    expect(groups(answer.stdout).get('framework')?.hits[0]).toContain(' · Shows records in a grid of columns. · ');
  });
});

describe('component search: used by', () => {
  const COUNTED = [
    'src/web/features/stock/stock-page.tsx',
    'src/web/features/draft/draft-page.tsx',
    'src/web/features/report/report-page.tsx',
    'src/web/features/cells/cells-page.tsx',
    'src/web/ui/report-card.tsx',
    'src/core/web/account/account-panel.tsx',
  ];
  let dir = '';
  beforeAll(() => {
    const barrel = '../../ui/index.ts';
    const uses = (name: string, jsx = '<Table />', from: readonly [string, string] = [barrel, '{ Table }']) =>
      importOf(...from) + component(name).replace('<div />', jsx);
    dir = app({
      'src/core/web/ui/table.tsx': [
        '/** @purpose Shows records in a grid of columns. */',
        'export function Table() {',
        '  return <Table.Row />;',
        '}',
        'Table.Row = function Row() {',
        '  return <tr />;',
        '};',
        'export const again = () => <Table />;',
        '',
      ].join('\n'),
      'src/web/ui/kit.ts': `${kitExport('Table', 'table')}${importOf('#core/web/ui/table.tsx', '{ Table }')}void Table;\n`,
      'src/web/ui/index.ts': `${exportOf('*', './kit.ts')}${importOf('./kit.ts', '{ Table }')}void Table;\n`,
      // The imports of the test and the generated file put them into the program, so that the filter has to drop them.
      'src/web/routes/stock.tsx': [
        importOf('../features/stock/stock-page.tsx', '{ StockPage }'),
        "import '../features/stock/stock.test.tsx';\n",
        "import '../routeTree.gen.ts';\n",
        'export const Route = { component: StockPage };\n',
      ].join(''),
      // Only imports and re-exports: no use.
      'src/web/features/stock/pass-on.ts': [
        importOf(barrel, '{ Table }'),
        exportOf('{ Table as Again }', barrel),
        'export { Table };\n',
        'export default Table;\n',
      ].join(''),
      [COUNTED[0] ?? '']: uses('StockPage'),
      [COUNTED[1] ?? '']: uses('DraftPage'),
      [COUNTED[2] ?? '']: uses('ReportPage', '<Grid />', [barrel, '{ Table as Grid }']),
      [COUNTED[3] ?? '']: uses('CellsPage', '<Table.Row />'),
      [COUNTED[4] ?? '']: uses('ReportCard', '<Table />', ['./kit.ts', '{ Table }']),
      [COUNTED[5] ?? '']: uses('AccountPanel', '<Table />', ['../ui/table.tsx', '{ Table }']),
      'src/web/features/stock/stock.test.tsx': uses('InTest'),
      'src/web/features/stock/stock.test-helper.tsx': uses('InHelper'),
      'src/core/web/ui/testing.tsx': uses('InTesting', '<Table />', ['./table.tsx', '{ Table }']),
      'src/web/features/app-examples/examples.tsx': uses('InExample'),
      'src/web/features/design-system/design-system-page.tsx': uses('InCatalogue'),
      'src/web/dev/panel.tsx': uses('InDev', '<Table />', ['../ui/index.ts', '{ Table }']),
      'src/web/routeTree.gen.ts': `${importOf('./ui/index.ts', '{ Table }')}export const tree = Table;\n`,
    });
  });

  test('component-search/AC-6: exactly the screens, the renamed use, the dotted use and the other components count', async () => {
    const answer = await answered(dir, 'grid', '--all');
    const [hit = ''] = groups(answer.stdout).get('framework')?.hits ?? [];
    const [, count, list = ''] = / · used by (\d+) \((.*)\)$/.exec(hit) ?? [];
    expect(count, hit).toBe('6');
    expect(list.split(', ').sort()).toStrictEqual([...COUNTED].sort());
    // Files in features and routes are named first, also before a path earlier in the alphabet.
    expect(list.split(', ').slice(4).sort()).toStrictEqual([COUNTED[5], COUNTED[4]]);
  });

  test('component-search/AC-6: a dotted use also counts for the part itself', async () => {
    const answer = await answered(dir, 'grid', 'row');
    const part = groups(answer.stdout)
      .get('framework')
      ?.hits.find((hit) => nameOf(hit) === 'Table.Row');
    expect(part).toMatch(/ · used by 1 \(src\/web\/features\/cells\/cells-page\.tsx\)$/);
  });
});

describe('component search: used nowhere and the line', () => {
  let dir = '';
  beforeAll(() => {
    const imported = importOf('../../ui/gauge.tsx', '{ Gauge }');
    const bare = importOf('../../ui/bare.tsx', '{ Bare }');
    dir = app({
      'src/web/ui/gauge.tsx': component('Gauge', 'Shows how full a tank is.'),
      'src/web/ui/bare.tsx': component('Bare'),
      'src/web/features/design-system/design-system-page.tsx': [
        "import '../x/x.test.tsx';\n",
        imported,
        component('Page').replace('<div />', '<Gauge />'),
      ].join(''),
      'src/web/features/x/x.test.tsx': imported + bare + component('InTest').replace('<div />', '<Gauge />'),
    });
  });

  test('component-search/AC-7: a component that only its test and the catalogue use says used nowhere', async () => {
    const answer = await answered(dir, 'tank');
    expect(groups(answer.stdout).get('own')?.hits).toStrictEqual([
      '- Gauge · Shows how full a tank is. · src/web/ui/gauge.tsx:2 · used nowhere',
    ]);
  });

  test('component-search/AC-11: an own component without a line is found by its name and says so', async () => {
    const answer = await answered(dir, 'bare');
    expect(groups(answer.stdout).get('own')?.hits).toStrictEqual([
      '- Bare · no @purpose line · src/web/ui/bare.tsx:1 · used nowhere',
    ]);
  });
});

const index3 = (index: number) => String(index).padStart(3, '0');
/** A name of 40 characters; the digits make its own words. */
const long = (prefix: string, index: number) => `${prefix}${index3(index)}`.padEnd(40, 'a');
/** A path of 160 characters below `folder`. */
const longPath = (folder: string, index: number) => {
  const end = `/file-${index3(index)}.tsx`;
  return `${folder}${'d'.repeat(160 - folder.length - end.length)}${end}`;
};
const LINE = 'Shows the gizmo level of one shelf'.padEnd(159, ' here') + '.';

/** `count` components over files of ten, each file with a path of 160 characters. */
function many(folder: string, count: number, make: (index: number) => string): Files {
  return Object.fromEntries(
    Array.from({ length: Math.ceil(count / 10) }, (_, file) => [
      longPath(folder, file),
      Array.from({ length: 10 }, (_, i) => make(file * 10 + i)).join('\n'),
    ]),
  );
}

const screens = many('src/web/features/', 300, (index) => component(long('Gizmo', index)));
const frames = [0, 1, 2].map((index) => long('Frame', index));
const framed: Files = {
  'src/core/web/ui/frames.tsx': frames.map((name) => component(name, 'Draws a border around content.')).join('\n'),
};
const framedKit = kitExport(frames.join(', '), 'frames');

describe('component search: limits of an answer', () => {
  let dir = '';
  beforeAll(() => {
    const own = many('src/web/ui/', 300, (index) => component(long('Own', index), LINE));
    // Ten framework components with lines and paths as long, so that 8 + 8 + 4 lines do not fit.
    const kitFile = longPath('src/core/web/ui/', 0);
    const kit = Array.from({ length: 10 }, (_, index) => long('Frame', index));
    dir = app(
      { ...own, ...screens, [kitFile]: kit.map((name) => component(name, LINE)).join('\n') },
      exportOf(`{ ${kit.join(', ')} }`, `#core/${kitFile.slice('src/core/'.length)}`),
    );
  });

  test('component-search/AC-8: at most 6144 bytes, at most 8, 8 and 4, and the rest is counted', async () => {
    const answer = await answered(dir, 'gizmo');
    expect(Buffer.byteLength(answer.stdout)).toBeLessThanOrEqual(MAX_BYTES);
    let lineCount = 0;
    for (const [group, limit, total] of [
      ['own', 8, 300],
      ['framework', 8, 10],
      ['in a screen', 4, 300],
    ] as const) {
      const shown = groups(answer.stdout).get(group);
      lineCount += shown?.hits.length ?? 0;
      expect(shown?.found, group).toBe(total);
      expect(shown?.hits.length, group).toBeGreaterThan(0);
      expect(shown?.hits.length, group).toBeLessThanOrEqual(limit);
      expect((shown?.hits.length ?? 0) + (shown?.more ?? 0), group).toBe(total);
      // A name and a path are never cut.
      for (const hit of shown?.hits ?? []) {
        expect(nameOf(hit)).toHaveLength(40);
        expect(hit).toMatch(/ · (?=src\/)\S{160}:\d+/);
      }
    }
    // The byte limit binds: fewer lines than the numbers alone allow.
    expect(lineCount).toBeLessThan(20);
  });

  test('component-search/AC-8: --all shows all 600', async () => {
    const answer = await answered(dir, 'gizmo', '--all');
    expect(groups(answer.stdout).get('own')?.hits).toHaveLength(300);
    expect(groups(answer.stdout).get('in a screen')?.hits).toHaveLength(300);
    expect(answer.stdout).not.toContain('more in');
  });
});

describe('component search: limits where the bytes do not bind', () => {
  const TOO_LONG = `Counts the widgets ${'abcdefghi '.repeat(20)}end.`;
  let dir = '';
  beforeAll(() => {
    const nine = (prefix: string, line = '') =>
      Array.from({ length: 9 }, (_, index) => component(`${prefix}${LETTERS.charAt(index).toUpperCase()}`, line)).join(
        '\n',
      );
    const kit = Array.from({ length: 9 }, (_, index) => `Kit${LETTERS.charAt(index).toUpperCase()}`);
    dir = app(
      {
        'src/web/ui/all.tsx': nine('Widget', 'Shows a small thing.'),
        'src/core/web/ui/kit-all.tsx': nine('Kit', 'Shows one widget here.'),
        'src/web/features/a/a-page.tsx': nine('ScreenWidget'),
        'src/web/ui/counter.tsx': component('Counter', TOO_LONG),
      },
      kitExport(kit.join(', '), 'kit-all'),
    );
  });

  test('component-search/AC-8: exactly 8 own, 8 framework and 4 in a screen, and the rest is counted', async () => {
    const answer = await answered(dir, 'widget');
    expect(Buffer.byteLength(answer.stdout)).toBeLessThan(MAX_BYTES);
    for (const [group, limit] of [
      ['own', 8],
      ['framework', 8],
      ['in a screen', 4],
    ] as const) {
      const shown = groups(answer.stdout).get(group);
      expect(shown?.hits, group).toHaveLength(limit);
      expect(shown?.more, group).toBeGreaterThan(0);
      expect(limit + (shown?.more ?? 0), group).toBe(shown?.found);
    }
  });

  test('component-search/AC-8: a purpose over 160 characters is cut at 160', async () => {
    const [hit = ''] = groups((await answered(dir, 'counter')).stdout).get('own')?.hits ?? [];
    expect(TOO_LONG.length).toBeGreaterThan(160);
    expect(hit.split(' · ')[1]).toBe(TOO_LONG.slice(0, 160));
  });
});

const HEADINGS = {
  own: 'Own components',
  framework: 'Framework components',
  screen: 'In a screen',
  unused: 'Own, used nowhere',
  lineless: 'Own, no good @purpose line',
};
// The order in which names go when the overview does not fit.
const CUT_ORDER = [HEADINGS.screen, HEADINGS.framework, HEADINGS.lineless, HEADINGS.unused, HEADINGS.own];

/** The lists of an overview: the count in the heading, the names shown and the count left out. */
function overviewLists(stdout: string) {
  const headings = Object.values(HEADINGS);
  const lists = new Map<string, { count: number; shown: number; left: number }>();
  let current = '';
  for (const line of stdout.split('\n')) {
    if (line.startsWith('Usage: ')) break;
    const heading = headings.find((title) => line.startsWith(`${title} (`));
    if (heading !== undefined) {
      current = heading;
      lists.set(current, { count: Number(/\((\d+)\):/.exec(line)?.[1]), shown: 0, left: 0 });
    }
    const list = lists.get(current);
    if (list === undefined) continue;
    list.shown += line.match(/(?:Own|Gizmo|Frame)\d{3}a+/g)?.length ?? 0;
    list.left += Number(/… (\d+) more: --all/.exec(line)?.[1] ?? 0);
  }
  return lists;
}

describe('component search: limits of the overview', () => {
  let dir = '';
  beforeAll(() => {
    const own = many('src/web/ui/', 300, (index) => component(long('Own', index)));
    dir = app({ ...own, ...screens, ...framed }, framedKit);
  });
  const counts = [
    [HEADINGS.own, 300],
    [HEADINGS.framework, 3],
    [HEADINGS.screen, 300],
    [HEADINGS.unused, 300],
    [HEADINGS.lineless, 300],
  ] as const;

  test('component-search/AC-8: the overview fits, keeps every heading with its count and cuts in order', async () => {
    const answer = await answered(dir);
    expect(Buffer.byteLength(answer.stdout)).toBeLessThanOrEqual(MAX_BYTES);
    const lists = overviewLists(answer.stdout);
    for (const [title, count] of counts) {
      const list = lists.get(title);
      expect(list?.count, title).toBe(count);
      expect((list?.shown ?? 0) + (list?.left ?? 0), title).toBe(count);
    }
    CUT_ORDER.forEach((title, at) => {
      if ((lists.get(title)?.left ?? 0) === 0) return;
      for (const before of CUT_ORDER.slice(0, at))
        expect(lists.get(before)?.shown, `${before} before ${title}`).toBe(0);
    });
    // 300 names of 40 characters do not fit, so the last list is cut too.
    expect(lists.get(HEADINGS.own)?.left).toBeGreaterThan(0);
  });

  test('component-search/AC-8: --all cuts nothing in the overview', async () => {
    const answer = await answered(dir, '--all');
    const lists = overviewLists(answer.stdout);
    for (const [title, count] of counts)
      expect(lists.get(title), title).toStrictEqual({ count, shown: count, left: 0 });
  });
});

/** How many components each list of an overview has; every name has 40 characters. */
interface Sizes {
  readonly screen: number;
  readonly framework: number;
  readonly own: number;
  readonly lineless: number;
  readonly unused: number;
}

function sized({ screen, framework, own, lineless, unused }: Sizes): string {
  const list = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => long(prefix, index));
  const owned = list('Own', own);
  const frame = list('Frame', framework);
  const used = owned.slice(unused).join(', ');
  return app(
    {
      'src/core/web/ui/frames.tsx': frame.map((name) => component(name, 'Draws a border around content.')).join('\n'),
      'src/web/ui/all.tsx': owned
        .map((name, index) => component(name, index < lineless ? '' : 'Shows a level of one shelf.'))
        .join('\n'),
      'src/web/features/a/a-page.tsx': list('Gizmo', screen)
        .map((name) => component(name))
        .join('\n'),
      // The ones that are not unused are used by a route file.
      'src/web/routes/uses.ts': `${importOf('../ui/all.tsx', `{ ${owned.join(', ')} }`)}export const used = [${used}];\n`,
    },
    kitExport(frame.join(', '), 'frames'),
  );
}

describe('component search: which list of the overview loses its names first', () => {
  // Per case one list is cut in part; the lists before it in the order are empty, those after it whole.
  const CASES: readonly (readonly [string, Sizes])[] = [
    [HEADINGS.screen, { screen: 100, framework: 3, own: 40, lineless: 10, unused: 10 }],
    [HEADINGS.framework, { screen: 20, framework: 100, own: 40, lineless: 20, unused: 20 }],
    [HEADINGS.lineless, { screen: 20, framework: 20, own: 70, lineless: 70, unused: 30 }],
    [HEADINGS.unused, { screen: 20, framework: 20, own: 100, lineless: 10, unused: 100 }],
  ];

  test.each(CASES)('component-search/AC-8: %s is cut in part, the lists after it not at all', async (cut, sizes) => {
    const answer = await answered(sized(sizes));
    expect(Buffer.byteLength(answer.stdout)).toBeLessThanOrEqual(MAX_BYTES);
    const lists = overviewLists(answer.stdout);
    const at = CUT_ORDER.indexOf(cut);
    for (const [index, title] of CUT_ORDER.entries()) {
      const { count = 0, shown = 0, left = 0 } = lists.get(title) ?? {};
      expect(shown + left, title).toBe(count);
      if (index < at) expect(shown, title).toBe(0);
      if (index > at) expect(left, title).toBe(0);
      if (index === at) {
        expect(shown, title).toBeGreaterThan(0);
        expect(left, title).toBeGreaterThan(0);
      }
    }
  });
});

describe('component search: the overview', () => {
  const OVERVIEW = [
    'Own components (3): Gauge, StockBar, Vague',
    'Framework components (1): Card',
    'In a screen (1): DeleteDialog',
    'Own, used nowhere (1): Gauge',
    'Own, no good @purpose line (2): Gauge, Vague',
    'Usage: node scripts/kit/code-map.mjs --components <word...> [--all]',
    '',
  ].join('\n');
  let dir = '';
  beforeAll(() => {
    const page = [
      importOf('../../ui/stock-bar.tsx', '{ StockBar }'),
      importOf('../../ui/vague.tsx', '{ Vague }'),
      'function DeleteDialog() {\n  return <div />;\n}\n',
      component('StockPage').replace('<div />', '<div><StockBar /><Vague /><DeleteDialog /></div>'),
    ].join('');
    dir = app(
      {
        'src/core/web/ui/card.tsx': component('Card', 'Groups related content in a box.'),
        'src/web/ui/gauge.tsx': component('Gauge'),
        'src/web/ui/stock-bar.tsx': component('StockBar', 'Shows how full a stock is.'),
        'src/web/ui/vague.tsx': component('Vague', 'TODO'),
        'src/web/features/stock/stock-page.tsx': page,
        'src/web/routes/stock.tsx': `${importOf('../features/stock/stock-page.tsx', '{ StockPage }')}export const Route = { component: StockPage };\n`,
      },
      kitExport('Card', 'card'),
    );
  });

  test('component-search/AC-10: without a word every component in its group, and only own ones as unused', async () => {
    const answer = await answered(dir);
    expect(answer.stdout).toBe(OVERVIEW);
  });

  test('component-search/AC-9: words that match nothing give the message, the overview and exit 1', async () => {
    const answer = await search(dir, 'zzqy', 'vvxk');
    expect(answer).toStrictEqual({
      status: 1,
      stderr: 'No component matches "zzqy vvxk"; try other English words for what it must do, or pick a name below\n',
      stdout: OVERVIEW,
    });
  });
});

describe('component search: what counts as in a screen', () => {
  let dir = '';
  beforeAll(() => {
    const page = [
      component('Visible'),
      'function Hidden() {\n  return <div />;\n}\n',
      'export function useOrders() {\n  return 1;\n}\n',
      'export const Limits = { rows: 5 };\n',
      'export const MaxRows = 5;\n',
      'export function OrderPage() {\n  function Inner() {\n    return <div />;\n  }\n  return <div><Visible /><Hidden /><Inner /></div>;\n}\n',
    ].join('');
    dir = app({
      'src/web/features/orders/order-page.tsx': page,
      // Exported apart from its declaration: one component, under its own name.
      'src/web/features/orders/row-card.tsx':
        'const RowCard = () => <div />;\nexport default RowCard;\nexport { RowCard };\n',
      'src/web/features/orders/order-page.test.tsx': component('InTest'),
      // No root pattern drops a test helper, and the route imports the test: only the filter keeps them out.
      'src/web/features/orders/orders.test-helper.tsx': component('InHelper'),
      'src/web/features/design-system/design-system-page.tsx': component('InCatalogue'),
      'src/web/features/app-examples/examples.tsx': component('InExamples'),
      'src/web/routes/orders.tsx': [
        "import '../features/orders/order-page.test.tsx';\n",
        importOf('../features/orders/order-page.tsx', '{ OrderPage }'),
        'function InRoute() {\n  return <OrderPage />;\n}\n',
        'export const Route = { component: InRoute };\n',
      ].join(''),
    });
  });

  test('component-search/AC-21: exactly the exported and the not exported components, each once', async () => {
    const answer = await answered(dir);
    expect(lines(answer)).toContain('In a screen (3): Hidden, RowCard, Visible');
  });
});

describe('component search: a hit in a screen', () => {
  let dir = '';
  beforeAll(() => {
    const marble = component('Marble', 'Shows a falcon in the sky.', "props: { readonly tone?: 'walrus' | 'seal' }");
    dir = app({
      'src/web/ui/banner.tsx': component('Banner', 'Announces news at the top.'),
      'src/web/features/quartz/quartz-page.tsx': marble,
      'src/web/features/other/other-page.tsx': marble,
      // Read first, so that the program holds quartz before other: only the order by path turns them.
      'src/web/features/aaa.ts': importOf('./quartz/quartz-page.tsx', '{ Marble }'),
    });
  });

  test('component-search/AC-22: its line, variant value and file name do not find it', async () => {
    const answer = await search(dir, 'falcon', 'walrus', 'quartz');
    expect(answer.status, answer.stderr).toBe(1);
    expect(answer.stderr).toContain('No component matches "falcon walrus quartz"');
  });

  test('component-search/AC-22: its name does, with name and place only and the note once', async () => {
    const answer = await answered(dir, 'marble');
    expect(groups(answer.stdout).get('in a screen')?.hits).toStrictEqual([
      '- Marble · src/web/features/other/other-page.tsx:2',
      '- Marble · src/web/features/quartz/quartz-page.tsx:2',
    ]);
    expect(note(answer)).toHaveLength(1);
    expect(lines(answer).indexOf(NOT_SHARED)).toBeGreaterThan(
      lines(answer).findLastIndex((line) => line.startsWith('- Marble')),
    );
  });

  test('component-search/AC-22: without a hit in the group the note is absent', async () => {
    const answer = await answered(dir, 'announces');
    expect(names(answer, 'own')).toStrictEqual(['Banner']);
    expect(note(answer)).toStrictEqual([]);
  });

  test('component-search/AC-23: with only a hit in a screen the answer says that nothing shared matches', async () => {
    const answer = await answered(dir, 'marble');
    expect(answer.stderr).toBe('');
    expect(lines(answer)).toStrictEqual(expect.arrayContaining(['own (0 of 1)', 'framework (0 of 0)']));
    expect(names(answer, 'in a screen')).toStrictEqual(['Marble', 'Marble']);
    expect(lines(answer).at(-1)).toBe(ONLY_SCREEN);
  });

  test('component-search/AC-23: with a shared hit the last line is absent', async () => {
    const answer = await answered(dir, 'marble', 'banner');
    expect(names(answer, 'own')).toStrictEqual(['Banner']);
    expect(names(answer, 'in a screen')).toStrictEqual(['Marble', 'Marble']);
    expect(lines(answer)).not.toContain(ONLY_SCREEN);
  });
});

describe('component search: what cannot run', () => {
  test.each([[['stock']], [[]]])(
    'component-search/AC-12: without src/web/ui/kit.ts the search %j says so, exit 1',
    async (words) => {
      const dir = app({ 'src/web/ui/stock.tsx': component('Stock', 'Shows how full a stock is.') });
      rmSync(path.join(dir, 'src/web/ui/kit.ts'));
      expect(await search(dir, ...words)).toStrictEqual({
        status: 1,
        stdout: '',
        stderr: '✗ src/web/ui/kit.ts is missing: the components of the framework cannot be found\n',
      });
    },
  );

  test.each([[['stock']], [[]]])(
    'component-search/AC-12: without node_modules the search %j says that typescript is missing',
    async (words) => {
      const copy = temp();
      mkdirSync(path.join(copy, 'scripts/kit'), { recursive: true });
      for (const file of ['code-map.mjs', 'postgres-tokens.mjs', 'component-search.mjs', 'catalog-source.ts']) {
        const from = path.join(SCRIPTS, file);
        if (existsSync(from)) copyFileSync(from, path.join(copy, 'scripts/kit', file));
      }
      execFileSync('git', ['init', '-q'], { cwd: copy, env: ENV });
      const answer = await node(path.join(copy, 'scripts/kit/code-map.mjs'), ['--components', ...words], copy);
      expect(answer).toStrictEqual({
        status: 1,
        stdout: '',
        stderr: '✗ typescript is missing: run scripts/bootstrap.sh\n',
      });
    },
  );

  test('component-search/AC-12: an unknown option beside --components gives the usage line', async () => {
    const answer = await search(app({}), 'stock', '--nope');
    expect(answer.status).toBe(2);
    expect(answer.stdout).toBe('');
    expect(answer.stderr).toMatch(/^Usage: node scripts\/kit\/code-map\.mjs .*--components.*\n$/);
  });
});
