// Spec kit-and-app-parts, AC-42, AC-90 and AC-91: the e2e specs that ship as kit name nothing an app can replace.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { errorTexts } from '../../src/web/copy/errors.ts';
import { copy } from '../../src/web/copy/ui.ts';
import {
  appContent,
  smokeImports,
  textValues,
  writesKitTexts,
  writtenTexts,
  type AppTexts,
} from './helpers/e2e-app-content.ts';

const REPO = path.join(import.meta.dirname, '../..');

interface KitSources {
  readonly e2e: readonly (readonly [file: string, text: string])[];
  readonly texts: AppTexts;
}

/** The kit files of e2e/ and the texts in force, by the place of every file in the assembled app. */
function readKitSources(): KitSources {
  const { copy: files, overlay, classes } = plan(REPO);
  const sources = new Map([
    ...files.map((rel) => [rel, rel] as const),
    ...overlay.map(({ from, to }) => [to, from] as const),
  ]);
  const kit = [...sources]
    .filter(([rel]) => classes.get(rel) === 'kit')
    .map(([rel, from]) => [rel, from] as const)
    .sort();
  const read = (from: string): string => readFileSync(path.join(REPO, from), 'utf8');
  const written = kit.filter(([rel]) => writesKitTexts(rel)).flatMap(([rel, from]) => writtenTexts(rel, read(from)));
  return {
    e2e: kit.filter(([rel]) => /^e2e\/.*\.ts$/.test(rel)).map(([rel, from]) => [rel, read(from)] as const),
    texts: {
      copy: new Set(textValues(copy)),
      errors: new Set(textValues(errorTexts)),
      nav: new Set(textValues(copy.nav)),
      kitWritten: new Set(written),
    },
  };
}

let known: KitSources | undefined;

/** Read once: it plans the starter and parses all kit code in src/. */
function kitSources(): KitSources {
  known ??= readKitSources();
  return known;
}

describe('the kit specs in e2e/', () => {
  test('kit-app-parts/AC-42: they name no app content', () => {
    if (!inTemplate(REPO)) return;
    const { e2e, texts } = kitSources();
    expect(e2e.map(([file]) => file)).toEqual(
      expect.arrayContaining(['e2e/design-system.spec.ts', 'e2e/support/eigen-account.ts']),
    );

    expect(e2e.flatMap(([file, text]) => appContent(file, text, texts))).toStrictEqual([]);
  });

  test.each([
    [
      'an h1 locator',
      "page.getByRole('heading', { level: 1, name: 'Dashboard' });",
      "heading locator with the app text 'Dashboard'",
    ],
    [
      'a heading locator without a level',
      "page.getByRole('heading', { name: 'Dashboard' });",
      "heading locator with the app text 'Dashboard'",
    ],
    ['a text of the app', "page.getByText('Dit bestaat al.');", "literal that only the app writes: 'Dit bestaat al.'"],
    ['a link locator', "nav.getByRole('link', { name: 'Dashboard' });", "link locator with the menu text 'Dashboard'"],
    [
      'a heading locator with a regular expression',
      "page.getByRole('heading', { level: 1, name: /^Dashboard/ });",
      "heading locator with the app text 'Dashboard'",
    ],
    [
      'a link locator with a regular expression',
      "nav.getByRole('link', { name: /^Dashboard/ });",
      "link locator with the menu text 'Dashboard'",
    ],
    [
      'a text of the app as a regular expression',
      'page.getByText(/^Dit bestaat al\\.$/);',
      "literal that only the app writes: 'Dit bestaat al.'",
    ],
  ])('kit-app-parts/AC-90: the scan names file and line of %s', (_what, line, message) => {
    if (!inTemplate(REPO)) return;
    const source = `// a spec\n${line}\n`;

    expect(appContent('e2e/x.spec.ts', source, kitSources().texts)).toStrictEqual([`e2e/x.spec.ts:2: ${message}`]);
  });

  test.each([
    ['the title from copy', "page.getByRole('heading', { level: 1, name: copy.designSystem.title });"],
    ['a fixed text of core', "page.getByRole('button', { name: 'Profielmenu' });"],
    // Also a text of the app, so only core's ui.ts lets it pass.
    ['a fixed text that the app also has', "page.getByRole('button', { name: 'Wachtwoord tonen' });"],
    ['a heading of an example in a section', "section.getByRole('heading', { name: 'Accounts' });"],
    ['a heading of another level', "page.getByRole('heading', { level: 2, name: 'Accounts' });"],
    ['a heading without a level and no app text', "page.getByRole('heading', { name: 'Kaarttitel' });"],
    ['a heading regular expression of no app text', "page.getByRole('heading', { name: /^Kaarttitel/ });"],
    ['a link regular expression outside the menu', "nav.getByRole('link', { name: /^Accounts/ });"],
    ['a regular expression of a fixed text', 'page.getByText(/^Profielmenu/);'],
  ])('kit-app-parts/AC-90: the scan passes %s', (_what, line) => {
    if (!inTemplate(REPO)) return;
    const { texts } = kitSources();
    // The counter-examples lean on these two: a text of the app that kit code also writes.
    expect(['Accounts', 'Wachtwoord tonen'].every((text) => texts.copy.has(text) && texts.kitWritten.has(text))).toBe(
      true,
    );

    expect(appContent('e2e/x.spec.ts', `${line}\n`, texts)).toStrictEqual([]);
  });
});

describe('the smoke specs', () => {
  test('kit-app-parts/AC-91: none imports from src/ or e2e/support/', () => {
    const smoke = readdirSync(path.join(REPO, 'e2e'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.smoke.spec.ts'))
      .map((file) => `e2e/${file}`);
    expect(smoke).toContain('e2e/prod-spa.smoke.spec.ts');

    expect(smoke.flatMap((file) => smokeImports(file, readFileSync(path.join(REPO, file), 'utf8')))).toStrictEqual([]);
  });

  test('kit-app-parts/AC-91: a smoke spec that does is named, one that does not passes', () => {
    const bad = [
      "import { scanAxe } from './support/axe.ts';",
      "import { copy } from '../src/web/copy/ui.ts';",
      "import { format } from '#core/web/lib/format.ts';",
    ].join('\n');
    const good = "import { test } from '@playwright/test';\nimport data from './fixtures/a.json';\n";

    expect(smokeImports('e2e/x.smoke.spec.ts', bad)).toStrictEqual([
      'e2e/x.smoke.spec.ts: imports ./support/axe.ts',
      'e2e/x.smoke.spec.ts: imports ../src/web/copy/ui.ts',
      'e2e/x.smoke.spec.ts: imports #core/web/lib/format.ts',
    ]);
    expect(smokeImports('e2e/x.smoke.spec.ts', good)).toStrictEqual([]);
  });
});
