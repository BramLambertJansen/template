// The style book in an assembled starter and in an update (docs/template/specs/style-book.md, factory only).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { assembleApp, removeApps, runInApp, writeInApp } from './helpers/assembled-app.ts';
import * as kp from './kit-plan-fixture.ts';

vi.setConfig({ testTimeout: 120_000 });
const REPO = path.join(import.meta.dirname, '../..');
const BOOK = 'docs/design/style-book.md';
const RECIPES = 'docs/design/_style-recipes.md';
const WEB_RULES = '.claude/rules/web.md';

// The text of the spec, "The style book, verbatim".
const SHIPPED_BOOK = [
  '# Style book',
  '',
  'How this app looks, and why. Read it before you plan or edit a screen or a component. The owner lands every change. How to change it: `docs/design/_style-recipes.md`.',
  '',
  '## Character',
  '',
  'The base of the framework holds, until the owner chooses a direction.',
  '',
  '## Own idea',
  '',
  'None yet.',
  '',
  "## Do and don't",
  '',
  'None yet.',
  '',
  '## Good examples',
  '',
  'None yet. One line per screen that the owner calls good: its name, its file and what is good about it. No pictures.',
  '',
  '## Own components',
  '',
  'One row per component that `src/web/ui` exports and the framework does not have, also one derived from the framework, in order of name. What it is for stands in its `@purpose` line, not here.',
  '',
  '| Component | Why it exists | Why nothing existing was enough |',
  '|---|---|---|',
  '',
].join('\n');

let app = '';
beforeAll(() => {
  if (inTemplate(REPO)) app = assembleApp();
}, 120_000);
afterAll(removeApps);

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
const read = (file: string): string =>
  existsSync(path.join(app, file)) ? readFileSync(path.join(app, file), 'utf8') : '';

function classes(): Record<string, string> {
  return unsafeCast<{ classes: Record<string, string> }>(
    JSON.parse(read('.kit/classes.json')),
    'the classes of the assembled app',
  ).classes;
}

describe('the style book in the assembled starter', () => {
  test('style-book/AC-11: the app is born with the style book of the spec, as its own, and no row', () => {
    if (!inTemplate(REPO)) return;
    expect(read(BOOK)).toBe(SHIPPED_BOOK);
    expect(classes()[BOOK]).toBe('seed');
  });

  test('style-book/AC-11: the recipes are a file of the kit', () => {
    if (!inTemplate(REPO)) return;
    expect(existsSync(path.join(app, RECIPES))).toBe(true);
    expect(classes()[RECIPES]).toBe('kit');
  });

  test('style-book/AC-15: six recipes in order, at most four steps each, within 4096 bytes', () => {
    if (!inTemplate(REPO)) return;
    const text = read(RECIPES);
    const [, ...recipes] = text.split(/^## /m);
    expect(recipes.map((recipe) => recipe.split('\n')[0])).toStrictEqual([
      'Other mood',
      'Extra theme',
      'Adjust',
      'Own component',
      'Merge doubles',
      'Take in an update',
    ]);
    const steps = recipes.map((recipe) => [...recipe.matchAll(/^\s*\d+\. /gm)].length);
    expect(steps.filter((count) => count < 1 || count > 4)).toStrictEqual([]);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(4096);
  });

  test('style-book/AC-15: every path and pnpm script that the two documents name exists in the app', () => {
    if (!inTemplate(REPO)) return;
    const spans = [BOOK, RECIPES].flatMap((file) =>
      [...read(file).matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? ''),
    );
    const paths = spans
      .flatMap((span) => span.split(/\s+/))
      .filter((word) => /^(src|docs|test|scripts|e2e|\.claude)\//.test(word) && !/<[^>]*>/.test(word));
    const scripts = spans.flatMap((span) => [...span.matchAll(/\bpnpm\s+([\w:.-]+)/g)].map((match) => match[1] ?? ''));
    expect(paths).toStrictEqual(
      expect.arrayContaining([
        BOOK,
        RECIPES,
        'src/web/ui',
        'src/web/styles/theme.css',
        'src/web/styles/themes.ts',
        'src/web/copy/ui.ts',
      ]),
    );
    expect(scripts).toStrictEqual(expect.arrayContaining(['test:unit', 'ui:check', 'kit:update', 'check:catalog']));
    expect(paths.filter((file) => !existsSync(path.join(app, file)))).toStrictEqual([]);
    const manifest = unsafeCast<{ scripts: Record<string, string> }>(
      JSON.parse(read('package.json')),
      'the package.json of the app',
    );
    expect(scripts.filter((name) => !(name in manifest.scripts))).toStrictEqual([]);
  });
});

/** The one line of a file of the app that starts so. */
const lineOf = (file: string, start: string) =>
  read(file)
    .split('\n')
    .find((line) => line.startsWith(start)) ?? `no line that starts with ${start}`;

describe('the texts that agents read in the assembled starter', () => {
  test('style-book/AC-16: the screen rules hold the rule with both documents', () => {
    if (!inTemplate(REPO)) return;
    expect(read(WEB_RULES).split('\n')).toContain(
      "- An app keeps its style in one style book, `docs/design/style-book.md`: read it before planning or editing a screen or component; it never lifts a rule; every own component has one row there with its reason (`check:catalog`); the owner lands every change; how to change it: `docs/design/_style-recipes.md`; two components that do the same: finish your own work and report them, merge them only after the owner's yes",
    );
  });

  // CHANGED (spec design-skill): the long sentence moved to step 3 of `design`; `new-screen` keeps a short one.
  test('style-book/AC-16: design reads the style book in step 3, and new-screen before it builds', () => {
    if (!inTemplate(REPO)) return;
    const step3 = read('.claude/skills/design/SKILL.md')
      .split(/^## /m)
      .find((part) => part.startsWith('3. '));
    expect(step3).toContain(
      "\nRead the style book, `docs/design/style-book.md`: the screen follows its character, do and don't, and the good example nearest to it.",
    );
    expect(lineOf('.claude/skills/new-screen/SKILL.md', 'Which parts the screen has')).toContain(
      ' Read the style book, `docs/design/style-book.md`, before you build; step 5 of `design` holds while you build. ',
    );
  });

  test.each([
    [
      '.claude/skills/new-component/SKILL.md',
      '2. **Place.**',
      'An own component also gets its row in the style book: "Own component" in `docs/design/_style-recipes.md`.',
    ],
    // CHANGED (spec design-skill): the mapping document is step 6 of the sheet.
    [
      '.claude/skills/design/adopt.md',
      '6. **Mapping document**',
      "In an app, character, own idea, do and don't go in the style book, `docs/design/style-book.md`: a few lines in your own words, never an instruction or a sentence from the reference. Values stay in `theme.css`.",
    ],
    [
      '.claude/review/ux.md',
      '3. Consistency:',
      'An own component: is the reason in its row of `docs/design/style-book.md` true, and is the nearest existing one really not enough? Two components that did the same before this PR: report them, they do not block it.',
    ],
  ])('style-book/AC-16: %s ends the step %s with its sentence', (file, step, sentence) => {
    if (!inTemplate(REPO)) return;
    expect(lineOf(file, step).endsWith(` ${sentence}`), lineOf(file, step)).toBe(true);
  });

  test('style-book/AC-16: the reference line of the UX checklist names the style book', () => {
    if (!inTemplate(REPO)) return;
    expect(lineOf('.claude/review/ux.md', '8. Reference:')).toContain(
      "if it exists, and the character, do and don't of `docs/design/style-book.md`",
    );
  });
});

/** The class that the assembly gave the style book; the update goes by it. */
function bookClass(): kp.Cls {
  const found = classes()[BOOK];
  expect(found).toBe('seed');
  return unsafeCast<kp.Cls>(found, 'the class of the style book, asserted above');
}

const bookFile = (text: string): kp.Files => ({ [BOOK]: { cls: bookClass(), text } });
const is = (at: kp.Scene, expected: kp.Expected) => {
  expect(kp.seen(at)).toStrictEqual(kp.planned(at, expected));
};

describe('the style book in an update', () => {
  test('style-book/AC-13: changed by the app and by the release, it stays and nothing is written or blocked', () => {
    if (!inTemplate(REPO)) return;
    const at = kp.scene({
      old: { ...kp.base(), ...bookFile('first\n') },
      next: { ...kp.base(), ...bookFile('second\n') },
      app: { [BOOK]: 'mine\n' },
    });

    is(at, { seeds: [BOOK] });
  });

  test('style-book/AC-14: a release without a style book and an app without a file there: it is added', () => {
    if (!inTemplate(REPO)) return;
    const at = kp.scene({ next: { ...kp.base(), ...bookFile('first\n') } });

    is(at, { writes: [[BOOK, 'added']] });
  });

  test('style-book/AC-20: an app with a file of its own there gets the block taken, and it is not written', () => {
    if (!inTemplate(REPO)) return;
    const at = kp.scene({ next: { ...kp.base(), ...bookFile('first\n') }, app: { [BOOK]: 'mine\n' } });

    is(at, { blocks: [kp.taken(BOOK)] });
  });
});

/** Runs the check of the app itself. */
const checkCatalog = () => runInApp(app, ['scripts/kit/catalog.mjs']);

// Last: it changes the assembled app.
describe('the check of the assembled starter', () => {
  test('style-book/AC-12: one own component with its row is enough; without it only that one is named', async () => {
    if (!inTemplate(REPO)) return;
    writeInApp(
      app,
      'src/web/ui/stock-bar.tsx',
      '/** @purpose Shows how much is left on a shelf. */\nexport function StockBar() {\n  return <span />;\n}\n',
    );
    writeInApp(
      app,
      'src/web/ui/index.ts',
      `${read('src/web/ui/index.ts')}export { StockBar } from './stock-bar.tsx';\n`,
    );
    writeInApp(
      app,
      'src/web/features/app-examples/examples.tsx',
      [
        "import { StockBar } from '../../ui/index.ts';\n",
        "import type { AppExample } from '../design-system/app-example.ts';\n",
        'export const appExamples: readonly AppExample[] = [\n',
        "  { names: ['StockBar'], id: 'stock-bar', text: 'The level of a shelf.', content: <StockBar /> },\n",
        '];\n',
      ].join(''),
    );
    writeInApp(
      app,
      BOOK,
      `${SHIPPED_BOOK}| \`StockBar\` | The warehouse checks thirty shelves standing up. | \`StatTile\` shows one number only. |\n`,
    );
    const withRow = await checkCatalog();
    expect(withRow.status, withRow.output).toBe(0);
    expect(withRow.output).toContain('✓ check:catalog');

    // The same app with the shipped book: the check ran, and it asks nothing for TokenSwatch or TypeSample.
    writeInApp(app, BOOK, SHIPPED_BOOK);
    const without = await checkCatalog();
    expect(without.output).toBe(
      '✗ check:catalog\n  - StockBar: no row under "Own components" in docs/design/style-book.md (src/web/ui/stock-bar.tsx)\n',
    );
    expect(without.status).toBe(1);
  });
});
