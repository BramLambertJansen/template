// Spec kit-and-app-parts, AC-41 and AC-89: the kit tests on the theme read the theme in force, so an app with its own
// theme, or none, keeps them green, and a theme that breaks a contrast pair turns them red.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { assembleApp, removeApps, runAppTests, writeInApp, type AppRun } from './helpers/assembled-app.ts';

const REPO = path.join(import.meta.dirname, '../..');
const THEME_TEST = /^(?:contrast|componenttokens|semantische-tokens|tokens-catalogus|themas).*\.test\.ts$/;
const TIMEOUT = { timeout: 120_000 };

afterEach(removeApps);

const VALUES = [
  '  --primary: oklch(0.42 0.17 310);',
  '  --radius: 0.25rem;',
  '  --density-control: 3rem;',
  '  --density-space: 0.275rem;',
  '  --font-family-sans: Georgia, serif;',
];

const DARK = '  --primary: oklch(0.82 0.1 310);';
const block = (selector: string, lines: readonly string[]): string => [`${selector} {`, ...lines, '}', ''].join('\n');

// Dark comes after light, or the light colour would also count in the dark theme.
const OWN_THEME = [
  block(':root', VALUES),
  block("[data-theme='dark']", [DARK]),
  block("[data-app-theme='oceaan']", VALUES),
  block("[data-app-theme='oceaan'][data-theme='dark'],\n[data-theme='dark'] [data-app-theme='oceaan']", [DARK]),
].join('\n');

const registry = (entries: string): string =>
  [
    "import { defineThemes } from '#core/web/lib/theme-register.ts';",
    '',
    `export const themes = defineThemes({${entries}});`,
    '',
  ].join('\n');

/** An assembled app with this theme.css and themes.ts, and the run of its theme tests. */
async function themeRun(css: string, themes: string): Promise<{ files: number; run: AppRun }> {
  const app = assembleApp();
  writeInApp(app, 'src/web/styles/theme.css', css);
  writeInApp(app, 'src/web/styles/themes.ts', registry(themes));
  const files = readdirSync(path.join(app, 'test/ui')).filter((file) => THEME_TEST.test(file));
  const run = await runAppTests(
    app,
    files.map((file) => `test/ui/${file}`),
  );
  return { files: files.length, run };
}

function expectAllGreen({ files, run }: { files: number; run: AppRun }): void {
  expect(files).toBe(10);
  expect(run.status, run.output).toBe(0);
  expect(run.output).toMatch(/Test Files\s+10 passed \(10\)/);
}

describe('the kit tests on the theme in an assembled app', () => {
  test('kit-app-parts/AC-41: they are green with an own theme', TIMEOUT, async () => {
    if (!inTemplate(REPO)) return;

    expectAllGreen(await themeRun(OWN_THEME, " oceaan: { label: 'Oceaan' } "));
  });

  test('kit-app-parts/AC-41: they are green without any theme', TIMEOUT, async () => {
    if (!inTemplate(REPO)) return;

    expectAllGreen(await themeRun(':root {\n}\n', ''));
  });

  test(
    'kit-app-parts/AC-89: a theme that breaks a contrast pair is red with the name of the pair',
    TIMEOUT,
    async () => {
      if (!inTemplate(REPO)) return;
      const weak =
        ':root,\n[data-app-theme] {\n  --control-fg: var(--p-zinc-300);\n  --control-bg: var(--p-white);\n}\n';

      const { run } = await themeRun(`${OWN_THEME}\n${weak}`, " oceaan: { label: 'Oceaan' } ");

      expect(run.status, run.output).not.toBe(0);
      expect(run.output).toContain('licht: --control-fg on --control-bg < 4,5:1');
      expect(run.output).toContain('theme oceaan (licht): --control-fg on --control-bg < 4,5:1');
    },
  );
});
