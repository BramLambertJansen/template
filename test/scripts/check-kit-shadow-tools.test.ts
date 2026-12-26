import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import * as prettier from 'prettier';
import { loadConfigFromFile } from 'vite';
import { afterAll, describe, expect, test, vi } from 'vitest';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit-shared/AC-36: the installed tools themselves say which config they take, in a folder with the config of
// the kit. The names are those of the docs of each tool, typed here and not read from the table of the check.

vi.setConfig({ testTimeout: 60_000 });
afterAll(fx.removeApps);

type Place = 'the root' | 'sub';
const fileAt = (place: Place, name: string): string => (place === 'the root' ? name : `sub/${name}`);

/** A folder with the configs of the kit, and one own file in it. */
function folderWith(file?: string, text = ''): string {
  const dir = fx.temporary();
  mkdirSync(path.join(dir, 'sub'));
  const write = (name: string, content: string) => {
    writeFileSync(path.join(dir, name), content);
  };
  write('package.json', '{ "type": "module" }\n');
  write('eslint.config.js', 'export default [];\n');
  write('.prettierrc.json', '{ "semi": true }\n');
  write('.editorconfig', 'root = true\n\n[*]\nindent_style = space\nindent_size = 2\n');
  write('vite.config.ts', 'export default {};\n');
  write('sub/a.js', 'export const a = 1;\n');
  if (file !== undefined) write(file, text);
  return dir;
}

async function eslintTakesAnother(file: string): Promise<boolean> {
  const dir = folderWith(file, 'export default [];\n');
  const found = await new ESLint({ cwd: dir }).findConfigFile(path.join(dir, 'sub/a.js'));
  return found !== path.join(dir, 'eslint.config.js');
}

const PRETTIER: Readonly<Record<string, string>> = {
  'package.json': '{ "type": "module", "prettier": { "semi": false } }\n',
  'package.yaml': 'prettier:\n  semi: false\n',
  '.prettierrc': '{ "semi": false }\n',
  '.prettierrc.json': '{ "semi": false }\n',
  '.prettierrc.yml': 'semi: false\n',
  '.prettierrc.yaml': 'semi: false\n',
  '.prettierrc.json5': '{ semi: false }\n',
  '.prettierrc.js': 'export default { semi: false };\n',
  'prettier.config.js': 'export default { semi: false };\n',
  '.prettierrc.ts': 'export default { semi: false };\n',
  'prettier.config.ts': 'export default { semi: false };\n',
  '.prettierrc.mjs': 'export default { semi: false };\n',
  'prettier.config.mjs': 'export default { semi: false };\n',
  '.prettierrc.mts': 'export default { semi: false };\n',
  'prettier.config.mts': 'export default { semi: false };\n',
  '.prettierrc.cjs': 'module.exports = { semi: false };\n',
  'prettier.config.cjs': 'module.exports = { semi: false };\n',
  '.prettierrc.cts': 'module.exports = { semi: false };\n',
  'prettier.config.cts': 'module.exports = { semi: false };\n',
  '.prettierrc.toml': 'semi = false\n',
  '.editorconfig': '[*]\nindent_style = tab\nindent_size = 8\n',
};

/** For `.editorconfig` the settings it gives; for every other name the config file that Prettier finds. */
async function prettierTakesAnother(file: string): Promise<boolean> {
  const name = path.posix.basename(file);
  const dir = folderWith(file, PRETTIER[name] ?? '');
  const source = path.join(dir, 'sub/a.js');
  await prettier.clearConfigCache();
  if (name === '.editorconfig') {
    const own = await prettier.resolveConfig(source, { editorconfig: true, useCache: false });
    const kit = await prettier.resolveConfig(path.join(folderWith(), 'sub/a.js'), {
      editorconfig: true,
      useCache: false,
    });
    return JSON.stringify(own) !== JSON.stringify(kit);
  }
  return (await prettier.resolveConfigFile(source)) !== path.join(dir, '.prettierrc.json');
}

async function viteTakesAnother(file: string): Promise<boolean> {
  const text = file.endsWith('.cjs') || file.endsWith('.cts') ? 'module.exports = {};\n' : 'export default {};\n';
  const dir = folderWith(file, text);
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, undefined, dir, 'silent');
  return loaded?.path !== path.join(dir, 'vite.config.ts');
}

const VITE = ['js', 'mjs', 'ts', 'cjs', 'mts', 'cts'].map((ext) => `vite.config.${ext}`);
const ESLINT = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((ext) => `eslint.config.${ext}`);
/** In the root these are the config of the kit itself, not another file beside it. */
const KITS_OWN = new Set(['eslint.config.js', '.prettierrc.json', '.editorconfig', 'vite.config.ts']);

const cases = (names: readonly string[]) =>
  names.flatMap((name) =>
    (['the root', 'sub'] as const)
      .filter((place) => place === 'sub' || !KITS_OWN.has(name))
      .map((place) => [name, place] as const),
  );

/** The verdict on an app with this own file; in the root `package.json` is the shared file with the key added. */
function checkOn(file: string, tool: string) {
  if (file === 'package.json') {
    const text = fx.plain({ ...fx.KIT_PACKAGE, prettier: { semi: false } });
    return {
      verdict: fx.judged({ ...fx.birth(), [file]: text }),
      red: fx.red([
        'package.json: prettier is not as the kit has it. An app changes only its name, version, description, author, contributors, license, homepage, repository, bugs, keywords, funding, scripts and packages.',
      ]),
    };
  }
  // A nested package.json is read by Node too.
  const named = file.endsWith('/package.json') ? 'Prettier and Node' : tool;
  return { verdict: fx.judged({ ...fx.birth(), [file]: '{}\n' }), red: fx.red([fx.hides(file, named)]) };
}

// Where each installed tool takes the own file instead of the config of the kit, typed by hand. So a tool that changes
// its order, or a question that no longer reaches it, fails here.
const TOOLS = [
  ['ESLint', eslintTakesAnother, { names: ESLINT, inRoot: [], inSub: ESLINT }],
  [
    'Prettier',
    prettierTakesAnother,
    {
      names: Object.keys(PRETTIER),
      inRoot: ['package.json', 'package.yaml', '.prettierrc'],
      inSub: Object.keys(PRETTIER),
    },
  ],
  ['Vite', viteTakesAnother, { names: VITE, inRoot: ['vite.config.js', 'vite.config.mjs'], inSub: [] }],
] as const;

describe.each(TOOLS)('%s', (tool, takesAnother, { names, inRoot, inSub }) => {
  test.each(cases(names))(
    `check-kit-shared/AC-36: %s in %s is red wherever ${tool} itself takes another config than the kit’s`,
    async (name, place) => {
      const file = fileAt(place, name);
      const shadows = (place === 'sub' ? [...inSub] : [...inRoot]).some((one) => one === name);
      expect({ takesAnother: await takesAnother(file) }).toEqual({ takesAnother: shadows });

      // Where the tool keeps the config of the kit, the spec asks nothing of the check.
      const judged = shadows ? checkOn(file, tool) : undefined;
      expect(judged?.verdict).toEqual(judged?.red);
    },
  );
});
