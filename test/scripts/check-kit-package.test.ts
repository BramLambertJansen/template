import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit-shared, "package.json": what an app may do and what is the kit's. Each red case stands next to a green
// twin that differs only in the thing that makes it red. The rules are asked in this process; one red and one green case
// at the end go through check-kit.mjs.

vi.setConfig({ testTimeout: 60_000 });
afterAll(fx.removeApps);

type Pkg = Record<string, unknown>;
type Section = 'scripts' | 'dependencies' | 'devDependencies';

const RECORD = z.record(z.string(), z.unknown());
const kit = (): Pkg => RECORD.parse(structuredClone(fx.KIT_PACKAGE));
const section = (name: Section): Pkg => RECORD.parse(kit()[name]);
/** The kit's package.json with these keys; a key with `undefined` is gone. */
const withKeys = (changes: Pkg): Pkg => ({ ...kit(), ...changes });
/** The kit's package.json with these entries in a section; an entry with `undefined` is gone. */
const withIn = (name: Section, entries: Pkg): Pkg => withKeys({ [name]: { ...section(name), ...entries } });

/** The lines for an app of 0.6.0 with this text as package.json; none is green. */
const judge = (text: string) => fx.mergedOn({ 'package.json': text });
const pkg = (value: Pkg) => judge(fx.plain(value));
const red = (...lines: string[]) => lines.map((line) => `package.json: ${line}`);

const closed = (key: string) =>
  `${key} is not as the kit has it. An app changes only its name, version, description, author, contributors, license, homepage, repository, bugs, keywords, funding, scripts and packages.`;
const SECOND_MANAGER =
  '"packageManager" stands there more than once. mise takes the version of pnpm after the last one, so nothing else may have that name.';
const NOT_PLAIN =
  'not in its plain form (two spaces, every key once, no \\u, one newline at the end). A key that stands twice counts too.';
const tied = (name: string) =>
  `script ${name} is not as the kit has it, and a check, a hook or the landing runs it. Give your own command another name.`;
const byItself = (name: string) =>
  `script ${name} runs by itself, around a script of the kit or at every install. Give it another name and call it yourself.`;
const older = (name: string, version: string) => `${name} is older than ${version} of the kit`;
const notPlainVersion = (name: string, version: string) => `${name} must be a plain version, ${version} or higher`;
const tiedVersion = (name: string, version: string) =>
  `${name} must be ${version}, the version in a file of the kit. A newer one comes with a kit release.`;
const toolName = (name: string) =>
  `${name} is the name of a tool that starts the checks, and pnpm would take the one of the app. The versions of node and pnpm come with a kit release.`;

describe('the free keys', () => {
  test.each([
    ['name', 'my-app'],
    ['version', '1.2.3'],
    ['description', 'An app of my own'],
    ['author', { name: 'Own Author' }],
    ['contributors', ['someone']],
    ['license', 'MIT'],
    ['homepage', 'https://example.test'],
    ['repository', { type: 'git', url: 'https://example.test/app.git' }],
    ['bugs', 'https://example.test/issues'],
    ['keywords', ['own']],
    ['funding', 'https://example.test/fund'],
  ])('check-kit-shared/AC-1: %s of the app, changed or added, is green', (key, value) => {
    expect(pkg(withKeys({ [key]: value }))).toEqual([]);
  });

  test('check-kit-shared/AC-1: every key and every package in another order is green', () => {
    const reversed = (value: Pkg): Pkg => Object.fromEntries(Object.entries(value).reverse());
    const other = reversed(
      withKeys({
        scripts: reversed(section('scripts')),
        dependencies: reversed(section('dependencies')),
        devDependencies: reversed(section('devDependencies')),
      }),
    );
    expect(Object.keys(other)[0]).toBe('devDependencies');

    expect(pkg(other)).toEqual([]);
  });
});

describe('own packages', () => {
  const forms = [
    ['an exact version', '1.2.3'],
    ['a ^ range', '^1.2.3'],
    ['an alias', 'npm:left-pad@1.3.0'],
    ['a git URL', 'git+https://example.test/own.git'],
  ] as const;

  test.each(
    (['dependencies', 'devDependencies'] as const).flatMap((where) =>
      forms.map(([form, value]) => [where, form, value] as const),
    ),
  )('check-kit-shared/AC-2: an own package in %s as %s is green', (where, _form, value) => {
    expect(pkg(withIn(where, { '@own/thing': value }))).toEqual([]);
  });
});

describe('a newer package of the kit', () => {
  test.each([
    ['a higher patch', 'dependencies', { zod: '4.6.8' }],
    ['a higher minor', 'dependencies', { zod: '4.7.0' }],
    ['a higher major', 'dependencies', { zod: '5.0.0' }],
    ['0.9.0 to 0.10.0', 'dependencies', { uqr: '0.10.0' }],
    ['~x.y.z raised in that form', 'devDependencies', { typescript: '~6.1.0' }],
  ] as const)('check-kit-shared/AC-3: %s is green', (_name, where, raised) => {
    expect(pkg(withIn(where, raised))).toEqual([]);
  });
});

describe('scripts that are not tied', () => {
  test.each([
    ['an own script', { 'own:job': 'node own.mjs' }],
    ['a changed dev, which a comment of a workflow names', { dev: 'node own-dev.mjs' }],
    ['a removed preview', { preview: undefined }],
    ['a changed check, only the start of the name check:flow', { check: 'echo own' }],
    ['predev', { predev: 'node own.mjs' }],
    ['dependencies, which no install runs', { dependencies: 'node own.mjs' }],
  ])('check-kit-shared/AC-4: %s is green', (_name, entries) => {
    expect(pkg(withIn('scripts', entries))).toEqual([]);
  });
});

describe('a key that is the kit’s', () => {
  test.each([
    ['packageManager', 'pnpm@12.30.2'],
    ['engines', { node: '>=20' }],
    ['type', 'commonjs'],
    ['imports', { '#shared/*': './src/other/*' }],
    ['sideEffects', false],
    ['browserslist', ['chrome >= 1']],
  ])('check-kit-shared/AC-5: a changed %s is red with the key', (key, value) => {
    expect(pkg(kit())).toEqual([]);

    expect(pkg(withKeys({ [key]: value }))).toEqual(red(closed(key)));
  });

  test('check-kit-shared/AC-5: a removed private is red with the key', () => {
    expect(pkg(kit())).toEqual([]);

    expect(pkg(withKeys({ private: undefined }))).toEqual(red(closed('private')));
  });

  test.each([
    // Without a key "packageManager" in it: that word alone would add the line for mise (AC-6).
    ['devEngines', { runtime: { name: 'node' } }],
    ['prettier', { semi: false }],
    ['exports', { '.': './x.js' }],
    ['overrides', { zod: '1.0.0' }],
    ['optionalDependencies', { 'own-extra': '1.0.0' }],
    ['pnpm', { overrides: {} }],
  ])('check-kit-shared/AC-5: an added %s is red with the key', (key, value) => {
    // The same value under a free key is green.
    expect(pkg(withKeys({ funding: value }))).toEqual([]);

    expect(pkg(withKeys({ [key]: value }))).toEqual(red(closed(key)));
  });
});

describe('a second "packageManager"', () => {
  test.each([
    ['a script', withIn('scripts', { packageManager: 'echo' }), withIn('scripts', { packageManagers: 'echo' })],
    [
      'an own package',
      withIn('devDependencies', { packageManager: '1.0.0' }),
      withIn('devDependencies', { packageManagers: '1.0.0' }),
    ],
    ['a keyword', withKeys({ keywords: ['packageManager'] }), withKeys({ keywords: ['packageManagers'] })],
    [
      'the description',
      withKeys({ description: 'packageManager' }),
      withKeys({ description: 'sets the packageManager of the app' }),
    ],
  ])('check-kit-shared/AC-6: %s that is exactly that word is red with the line for mise', (_name, bad, good) => {
    expect(pkg(good)).toEqual([]);

    expect(pkg(bad)).toEqual(red(SECOND_MANAGER));
  });
});

describe('a package.json that is not in its plain form', () => {
  const text = fx.plain(fx.KIT_PACKAGE);
  const twice = text.replace('  "name": "app",\n', '  "name": "app",\n  "name": "app",\n');
  const escaped = text.replace('"name"', '"n\\u0061me"');

  test.each([
    ['a key twice', twice],
    ['\\u0061 in a key', escaped],
    ['four spaces', `${JSON.stringify(fx.KIT_PACKAGE, null, 4)}\n`],
    ['CRLF', text.replaceAll('\n', '\r\n')],
    ['a BOM', `\u{feff}${text}`],
    ['no newline at the end', text.slice(0, -1)],
  ])('check-kit-shared/AC-7: %s is red as not in its plain form, and nothing else', (_name, bad) => {
    expect(bad).not.toBe(text);
    expect(judge(text)).toEqual([]);

    expect(judge(bad)).toEqual(red(NOT_PLAIN));
  });
});

/** One name per way in which a script of the kit is tied, and the two ways of calling it. */
const TIED = [
  ['only by the ruleset', 'lint'],
  ['only by a workflow', 'check:flow'],
  ['only by lefthook.yml', 'check:hook'],
  ['only by a file in scripts/kit/', 'new:resource'],
  ['only by pnpm in a tied script', 'check:called'],
  ['only by pnpm run in a tied script', 'check:run'],
] as const;

describe('a tied script', () => {
  test.each(TIED)('check-kit-shared/AC-9: tied %s, a changed %s is red with its name', (_why, name) => {
    expect(pkg(withIn('scripts', { dev: 'echo own' }))).toEqual([]);

    expect(pkg(withIn('scripts', { [name]: 'echo own' }))).toEqual(red(tied(name)));
  });

  test.each(TIED)('check-kit-shared/AC-9: tied %s, a removed %s is red with its name', (_why, name) => {
    expect(pkg(withIn('scripts', { dev: undefined }))).toEqual([]);

    expect(pkg(withIn('scripts', { [name]: undefined }))).toEqual(red(tied(name)));
  });
});

describe('a workflow of the app', () => {
  const changed = () => fx.plain(withIn('scripts', { dev: 'node own-dev.mjs' }));
  const lines = (cls: 'kit' | 'seed') =>
    fx.mergedOn({ 'package.json': changed() }, fx.releaseWithWorkflow(cls, 'pnpm dev'));

  test('check-kit-shared/AC-9: a workflow of class seed that calls a script does not tie it', () => {
    // The same workflow of class kit does, so the file is read.
    expect(lines('kit')).toEqual(red(tied('dev')));

    expect(lines('seed')).toEqual([]);
  });
});

describe('pre and post of a tied script', () => {
  test.each(TIED.flatMap(([, name]) => [`pre${name}`, `post${name}`]))(
    'check-kit-shared/AC-10: an added %s is red with its name',
    (name) => {
      const untied = name.startsWith('pre') ? 'predev' : 'postdev';
      expect(pkg(withIn('scripts', { [untied]: 'echo own' }))).toEqual([]);

      expect(pkg(withIn('scripts', { [name]: 'echo own' }))).toEqual(red(byItself(name)));
    },
  );
});

describe('a script that an install runs', () => {
  test.each(fx.INSTALL_SCRIPTS)('check-kit-shared/AC-11: an added %s is red with its name', (name) => {
    expect(pkg(withIn('scripts', { [`${name}:own`]: 'echo own' }))).toEqual([]);

    expect(pkg(withIn('scripts', { [name]: 'echo own' }))).toEqual(red(byItself(name)));
  });

  test.each(fx.INSTALL_SCRIPTS)(
    'check-kit-shared/AC-11: %s of a release that has it is green, and with another command red',
    (name) => {
      const on = (value: unknown) => fx.mergedOn({ 'package.json': fx.plain(value) }, 'installs');
      const installs = fx.KIT_PACKAGE_WITH_INSTALLS;
      expect(on(installs)).toEqual([]);

      const changed = { ...installs, scripts: { ...installs.scripts, [name]: 'echo own' } };
      expect(on(changed)).toEqual(red(byItself(name)));
    },
  );
});

/** A package of the kit in each section, with the other section and its version. */
const OF_THE_KIT = [
  ['zod', 'dependencies', { other: 'devDependencies', version: '4.6.7' }],
  ['vite', 'devDependencies', { other: 'dependencies', version: '8.4.4' }],
] as const;

describe('a package of the kit that is not where the kit has it', () => {
  test.each(OF_THE_KIT)('check-kit-shared/AC-12: %s gone from %s is red', (name, where) => {
    expect(pkg(kit())).toEqual([]);

    expect(pkg(withIn(where, { [name]: undefined }))).toEqual(
      red(`${name} is missing from ${where}, and the kit needs it`),
    );
  });

  test.each(OF_THE_KIT)('check-kit-shared/AC-12: %s moved out of %s is red', (name, where, { other, version }) => {
    const moved = withKeys({
      [where]: { ...section(where), [name]: undefined },
      [other]: { ...section(other), [name]: version },
    });
    expect(pkg(withIn(other, { [`${name}-own`]: version }))).toEqual([]);

    expect(pkg(moved)).toEqual(
      red(`${name} stands in ${other}, and the kit has it in ${where}. pnpm would take the wrong one.`),
    );
  });

  test.each(OF_THE_KIT)(
    'check-kit-shared/AC-12: %s of %s in the other too is red',
    (name, where, { other, version }) => {
      expect(pkg(withIn(other, { [`${name}-own`]: version }))).toEqual([]);

      expect(pkg(withIn(other, { [name]: version }))).toEqual(
        red(`${name} stands in ${other}, and the kit has it in ${where}. pnpm would take the wrong one.`),
      );
    },
  );
});

describe('an older package of the kit', () => {
  test.each([
    ['a lower patch', { where: 'dependencies', name: 'zod', lower: '4.6.6', higher: '4.6.8', kits: '4.6.7' }],
    ['a lower minor', { where: 'dependencies', name: 'zod', lower: '4.5.9', higher: '4.7.0', kits: '4.6.7' }],
    ['a lower major', { where: 'dependencies', name: 'zod', lower: '3.9.9', higher: '5.0.0', kits: '4.6.7' }],
    ['0.10.0 to 0.9.0', { where: 'dependencies', name: 'kit-ten', lower: '0.9.0', higher: '0.11.0', kits: '0.10.0' }],
    [
      'a lower ~x.y.z',
      { where: 'devDependencies', name: 'typescript', lower: '~6.0.2', higher: '~6.0.4', kits: '~6.0.3' },
    ],
  ] as const)('check-kit-shared/AC-13: %s is red as older', (_name, { where, name, lower, higher, kits }) => {
    expect(pkg(withIn(where, { [name]: higher }))).toEqual([]);

    expect(pkg(withIn(where, { [name]: lower }))).toEqual(red(older(name, kits)));
  });
});

describe('a package of the kit in another form', () => {
  test.each([
    ['a ^ range', '^4.6.8'],
    ['a >= range', '>=4.6.8'],
    ['a star', '*'],
    ['a tag', 'latest'],
    ['1.2', '4.7'],
    ['a pre-release', '4.7.0-beta.1'],
    ['an alias', 'npm:other@1.2.3'],
    ['file:', 'file:../zod'],
    ['link:', 'link:../zod'],
    ['a git URL', 'git+https://example.test/zod.git'],
    ['~ where the kit has none', '~4.6.8'],
    ['a number that is no text', 5],
  ])('check-kit-shared/AC-14: %s is red as no plain version', (_name, version) => {
    expect(pkg(withIn('dependencies', { zod: '4.6.8' }))).toEqual([]);

    expect(pkg(withIn('dependencies', { zod: version }))).toEqual(red(notPlainVersion('zod', '4.6.7')));
  });

  test('check-kit-shared/AC-14: an exact version where the kit has ~ is red as no plain version', () => {
    expect(pkg(withIn('devDependencies', { typescript: '~6.0.4' }))).toEqual([]);

    expect(pkg(withIn('devDependencies', { typescript: '6.0.4' }))).toEqual(
      red(notPlainVersion('typescript', '~6.0.3')),
    );
  });
});

describe('a tied package', () => {
  test.each([
    ['@playwright/test', { where: 'devDependencies', higher: '1.66.2', kits: '1.66.1' }],
    ['better-auth', { where: 'dependencies', higher: '1.7.31', kits: '1.7.30' }],
  ] as const)('check-kit-shared/AC-15: a higher %s is red as tied', (name, { where, higher, kits }) => {
    // The same raise of a package that is not tied is green.
    expect(pkg(withIn('dependencies', { zod: '4.6.8' }))).toEqual([]);

    expect(pkg(withIn(where, { [name]: higher }))).toEqual(red(tiedVersion(name, kits)));
  });

  // "A tied package with any other version gets its own line, also when it is lower" (Edge cases).
  test.each([
    ['a lower @playwright/test', '@playwright/test', { where: 'devDependencies', other: '1.66.0', kits: '1.66.1' }],
    ['a lower better-auth', 'better-auth', { where: 'dependencies', other: '1.7.29', kits: '1.7.30' }],
    ['@playwright/test as ^', '@playwright/test', { where: 'devDependencies', other: '^1.66.1', kits: '1.66.1' }],
  ] as const)('check-kit-shared/AC-15: %s is red as tied', (_case, name, { where, other, kits }) => {
    expect(pkg(withIn(where, { [name]: kits }))).toEqual([]);

    expect(pkg(withIn(where, { [name]: other }))).toEqual(red(tiedVersion(name, kits)));
  });
});

describe('an own package with the name of a tool', () => {
  const tools = [
    ['node', 'runtime:26.15.0'],
    ['node', '26.15.0'],
    ['npm', '11.0.0'],
    ['npx', '11.0.0'],
    ['pnpm', '12.30.1'],
    ['corepack', '0.34.0'],
  ] as const;

  test.each(
    (['dependencies', 'devDependencies'] as const).flatMap((where) =>
      tools.map(([name, version]) => [name, version, where] as const),
    ),
  )('check-kit-shared/AC-16: %s as %s in %s is red with the line for a tool', (name, version, where) => {
    expect(pkg(withIn(where, { [`${name}-own`]: version }))).toEqual([]);

    expect(pkg(withIn(where, { [name]: version }))).toEqual(red(toolName(name)));
  });

  test('check-kit-shared/AC-16: node-pg is green', () => {
    expect(pkg(withIn('dependencies', { 'node-pg': '8.0.0' }))).toEqual([]);
  });
});

describe('package.json through check-kit.mjs', () => {
  const check = (entries: Pkg) => fx.judged({ ...fx.birth(), 'package.json': fx.plain(withIn('scripts', entries)) });

  test('check-kit-shared/AC-9: a changed tied script is red in the whole check', () => {
    expect(check({ lint: 'echo own' })).toEqual(fx.red([`package.json: ${tied('lint')}`]));
  });

  test('check-kit-shared/AC-4: an own script is green in the whole check', () => {
    expect(check({ 'own:job': 'node own.mjs' })).toEqual(fx.green());
  });
});
