import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit-shared, "Own configs that hide one of the kit". The twin of each red case holds the same bytes under
// another name, so the name alone is the reason.

vi.setConfig({ testTimeout: 60_000 });
afterAll(fx.removeApps);

const judge = (file: string, entry: fx.Entry = '{}\n') => fx.judged({ ...fx.birth(), [file]: entry });

/** The same place under a name that no tool reads. */
const twin = (file: string): string =>
  file.includes('node_modules')
    ? file.replace('node_modules', 'x-node_modules')
    : path.posix.join(path.posix.dirname(file), `x-${path.posix.basename(file)}`);

const PLACES: readonly (readonly [string, RegExp])[] = [
  ...['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((ext) => [`src/api/eslint.config.${ext}`, /ESLint/] as const),
  ['eslint.config.js', /ESLint/],
  ['eslint.config.mjs', /ESLint/],
  ['src/api/.prettierrc', /Prettier/],
  ['src/api/.prettierrc.toml', /Prettier/],
  ['src/api/prettier.config.ts', /Prettier/],
  ['src/api/package.yaml', /Prettier/],
  ['src/api/.editorconfig', /Prettier/],
  ['.prettierrc', /Prettier/],
  ['package.yaml', /Prettier/],
  ['src/api/package.json', /Prettier|Node/],
  ['src/web/tsconfig.json', /types/],
  ['src/api/jsconfig.json', /types/],
  ['vite.config.js', /Vite/],
  ['vite.config.mjs', /Vite/],
  ['src/web/tsr.config.json', /router/],
  ['tsr.config.json', /router/],
  ['lefthook-local.yml', /hook/],
  ['lefthook-local.toml', /hook/],
  ['.lefthook-local.yml', /hook/],
  ['.config/lefthook-local.yml', /hook/],
  ['.pnpmfile.cjs', /pnpm/],
  ['.pnpmfile.mjs', /pnpm/],
  ['.gitleaksignore', /Betterleaks/],
  ['.betterleaksignore', /Betterleaks/],
  ['Dockerfile.dockerignore', /image/],
  ['src/api/node_modules/zod/index.js', /import/],
  ['.claude/settings.local.json', /Claude Code/],
];

describe('an own config that hides one of the kit', () => {
  test.each(PLACES)('check-kit-shared/AC-34: %s is red with its path and the tool', (file, tool) => {
    expect(judge(twin(file))).toEqual(fx.green());

    expect(fx.byTool(judge(file), tool)).toEqual(fx.red([fx.hides(file, 'the tool')]));
  });

  test('check-kit-shared/AC-34: node_modules as a symlink in the root is red', () => {
    const link = { link: '../elsewhere' };
    expect(judge('x-node_modules', link)).toEqual(fx.green());

    expect(fx.byTool(judge('node_modules', link), /import/)).toEqual(fx.red([fx.hides('node_modules', 'the tool')]));
  });

  test.each([
    ['src/core/eslint.config.js', 'src/core/'],
    ['scripts/kit/package.json', 'scripts/kit/'],
  ])('check-kit-shared/AC-34: %s, in a folder of the kit, keeps the one line of that folder', (file, folder) => {
    expect(judge(file)).toEqual(fx.red([`${file}: is not from the kit, and ${folder} holds only kit files`]));
  });
});

describe('a file that hides nothing', () => {
  test.each([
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
  ])('check-kit-shared/AC-35: %s is green', (file) => {
    expect(judge(file)).toEqual(fx.green());
  });
});
