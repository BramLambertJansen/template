import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit-shared, "Own configs that hide one of the kit". All places that hide go in one PR and all that do not in
// another, so each run holds one line per place or none. The twin of a red place holds the same bytes under another name.

vi.setConfig({ testTimeout: 60_000 });
afterAll(fx.removeApps);

/** The same place under a name that no tool reads. */
const twin = (file: string): string =>
  file.includes('node_modules')
    ? file.replace('node_modules', 'x-node_modules')
    : path.posix.join(path.posix.dirname(file), `x-${path.posix.basename(file)}`);

// `<tool>` is the second column of the table before the first comma (Edge cases).
const PLACES: readonly (readonly [string, string])[] = [
  ...['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((ext) => [`src/api/eslint.config.${ext}`, 'ESLint'] as const),
  ['eslint.config.js', 'ESLint'],
  ['eslint.config.mjs', 'ESLint'],
  ['src/api/.prettierrc', 'Prettier'],
  ['src/api/.prettierrc.toml', 'Prettier'],
  ['src/api/prettier.config.ts', 'Prettier'],
  ['src/api/package.yaml', 'Prettier'],
  ['src/api/.editorconfig', 'Prettier'],
  ['.prettierrc', 'Prettier'],
  ['package.yaml', 'Prettier'],
  ['src/api/package.json', 'Prettier and Node'],
  ['src/web/tsconfig.json', 'the lint rules that need types'],
  ['src/api/jsconfig.json', 'the lint rules that need types'],
  ['vite.config.js', 'Vite'],
  ['vite.config.mjs', 'Vite'],
  ['src/web/tsr.config.json', 'the router plugin of Vite'],
  ['tsr.config.json', 'the router plugin of Vite'],
  ['lefthook-local.yml', 'Lefthook'],
  ['lefthook-local.toml', 'Lefthook'],
  ['.lefthook-local.yml', 'Lefthook'],
  ['.config/lefthook-local.yml', 'Lefthook'],
  ['.pnpmfile.cjs', 'pnpm'],
  ['.pnpmfile.mjs', 'pnpm'],
  ['.gitleaksignore', 'Betterleaks'],
  ['.betterleaksignore', 'Betterleaks'],
  ['Dockerfile.dockerignore', 'the build of the image'],
  ['src/api/node_modules/zod/index.js', 'every import'],
  ['node_modules', 'every import'],
  ['.claude/settings.local.json', 'Claude Code'],
];

/** An entry in a folder of the kit keeps the line of that folder. */
const IN_KIT_FOLDER = [
  ['src/core/eslint.config.js', 'src/core/'],
  ['scripts/kit/package.json', 'scripts/kit/'],
] as const;

const HIDE_NOTHING = [
  'vitest.config.mts',
  'vitest.workspace.ts',
  'playwright.config.mjs',
  '.lefthook.yml',
  'lefthook.toml',
  '.npmrc',
  'docs/.prettierignore',
  '.gitattributes',
  'docs/.gitattributes',
  'docs/.gitleaksignore',
  '.gitleaks.toml',
  'compose.override.yaml',
  'renovate.json5',
  'postcss.config.mjs',
  'docs/vite.config.js',
  'docs/tsr.config.json',
  'src/web/tsconfig.app.json',
  'test/node_modules.test.ts',
];

/** `node_modules` in the root is a symlink; every other place is a file. */
const entry = (file: string): fx.Entry => (file.endsWith('node_modules') ? { link: '../elsewhere' } : '{}\n');
const withFiles = (files: readonly string[]) =>
  fx.judged({ ...fx.birth(), ...Object.fromEntries(files.map((file) => [file, entry(file)])) });

/** The PR with a file at every place that hides something. */
const hidden = () => withFiles([...PLACES, ...IN_KIT_FOLDER].map(([file]) => file));
/** The PR with every twin and every file that hides nothing. */
const harmless = () => withFiles([...PLACES.map(([file]) => twin(file)), ...HIDE_NOTHING]);

/** The lines of a run that name exactly this path. */
const about = (verdict: fx.Outcome, file: string): string[] =>
  verdict.log.filter((line) => line.startsWith(`- ${file}: `));

const inFolder = (file: string, folder: string) => `${file}: is not from the kit, and ${folder} holds only kit files`;

describe('an own config that hides one of the kit', () => {
  test('check-kit-shared/AC-34: all places in one PR are red with exactly one line each', () => {
    const lines = new Map<string, string>([
      ...PLACES.map(([file, tool]) => [file, fx.hides(file, tool)] as const),
      ...IN_KIT_FOLDER.map(([file, folder]) => [file, inFolder(file, folder)] as const),
    ]);

    expect(hidden()).toEqual(fx.red([...lines.keys()].sort().map((file) => lines.get(file) ?? '')));
  });

  test.each(PLACES)('check-kit-shared/AC-34: %s is red with its path and the tool', (file, tool) => {
    expect(about(harmless(), twin(file))).toEqual([]);

    expect(about(hidden(), file)).toEqual([`- ${fx.hides(file, tool)}`]);
  });

  test.each(IN_KIT_FOLDER)(
    'check-kit-shared/AC-34: %s, in a folder of the kit, keeps the one line of that folder',
    (file, folder) => {
      expect(about(hidden(), file)).toEqual([`- ${inFolder(file, folder)}`]);
    },
  );
});

describe('a file that hides nothing', () => {
  test('check-kit-shared/AC-35: all of them in one PR, with every twin, are green', () => {
    expect(harmless()).toEqual(fx.green());
  });

  test.each(HIDE_NOTHING)('check-kit-shared/AC-35: %s gets no line', (file) => {
    const verdict = harmless();
    // A run that judged: green or red, never "could not finish".
    expect(verdict.log.at(-1)).toBe(fx.notCompared());

    expect(about(verdict, file)).toEqual([]);
  });
});
