// Spec kit-update, "The shared files": mergeShared() and the last step of planUpdate(), on trees in memory. The expected
// texts are written out: the text of the new release with the own entries of the app at their place.
import { check } from 'prettier';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import { base, kit, shared } from './kit-plan-fixture.ts';

const PKG = 'package.json';
const WORKSPACE = 'pnpm-workspace.yaml';
const OSV = 'osv-scanner.toml';
const RULESET = '.github/ruleset.json';
const P = kp.PACKAGE;

type Package = Record<string, unknown>;
const text = (value: Package): string => fx.plain(value);
/** The base release with this text in one shared file. */
const with_ = (file: string, content: string): kp.Files => ({ ...base(), [file]: shared(content) });

/** mergeShared() for package.json: the old and new release and the app differ only in that file. */
const packages = (old: Package, next: Package, app: Package) =>
  kp.merged(PKG, { old: with_(PKG, text(old)), next: with_(PKG, text(next)), app: { [PKG]: text(app) } });

const result = (value: Package | null, notes: readonly string[] = []) => ({
  text: value === null ? null : text(value),
  notes: kp.grouped(notes.map((line) => kp.note(PKG, line))),
  blocks: [],
});

const higher = (name: string, version: string, [had, kits]: readonly [string, string]) =>
  `${name} becomes ${version}, the higher one. You had ${had}, the kit has ${kits}.`;
const tied = (name: string, version: string, had: string) => `${name} becomes ${version} of the kit. You had ${had}.`;
const both = (name: string, version: string) =>
  `${name} ${version} in devDependencies goes: it stood in both sections.`;
const dropped = (name: string, version: string) =>
  `${name} ${version} goes: the kit no longer has it. Add it again when your own code uses it.`;

const moves = (name: string) =>
  `${name} moves to devDependencies, as the kit has it. The production image does not install it.`;
const scriptGoes = (name: string) => `the script ${name} goes: the kit no longer has it.`;

const deps = (over: Record<string, string>) => ({ ...P.dependencies, ...over });
/** The keys in the order of `.sort()`, as both sections of packages are written. */
const sorted = (record: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(record).sort(([one], [other]) => (one < other ? -1 : 1)));

const ownBlock = (id: string, reason = 'Own reason.', until = '2027-01-31T00:00:00Z'): string =>
  `[[IgnoredVulns]]\nid = "${id}"\nignoreUntil = ${until}\nreason = "${reason}"\n`;
const ID = 'GHSA-dddd-eeee-ffff';
const OWN_ROW = kp.checkRow('own:check');

/** `from` with `by` in the place of `part`, which it must hold exactly once. */
function swapped(from: string, part: string, by: string): string {
  if (from.split(part).length !== 2) throw new Error(`not exactly once: ${part}`);
  return from.replace(part, () => by);
}

const aged = (workspace: string): string => swapped(workspace, '10080', '20160');

describe('shared files that the kit did not change', () => {
  const own = {
    [PKG]: text({
      scripts: { 'own:job': 'node own.mjs', ...P.scripts },
      devDependencies: { ...P.devDependencies, own: '^1.0.0' },
      dependencies: P.dependencies,
      sideEffects: P.sideEffects,
      engines: P.engines,
      description: P.description,
      private: P.private,
      name: P.name,
    }),
    [WORKSPACE]: swapped(kp.WORKSPACE, 'allowBuilds:\n', 'allowBuilds:\n  # ours\n  esbuild: false\n'),
    [OSV]: `${kp.OSV}\n# ours\n${ownBlock(ID)}`,
    [RULESET]: kp.ruleset([OWN_ROW, ...kp.KIT_ROWS]),
  };

  test.each(Object.keys(own))('kit-update/AC-29: %s with own additions is left as the app has it', (file) => {
    expect(kp.merged(file, { old: base(), next: base(), app: own })).toStrictEqual({
      text: null,
      notes: [],
      blocks: [],
    });
  });

  test('kit-update/AC-29: the plan has no action but the card', () => {
    const at = kp.scene({ app: own });

    expect(kp.seen(at)).toStrictEqual(kp.planned(at, {}));
  });
});

describe('a closed key or tied script that the app left alone', () => {
  const mine = (from: Package) => ({
    ...from,
    scripts: { ...z.record(z.string(), z.string()).parse(from['scripts']), 'own:job': 'node own.mjs' },
    dependencies: sorted(deps({ 'own-pkg': '1.0.0' })),
  });
  const noSideEffects = fx.without<unknown>(P, 'sideEffects');
  const cases = [
    ['a closed key that the kit changed', { ...P, engines: { node: '>=28' } }],
    ['a closed key that the kit added', { ...P, browserslist: ['chrome >= 111'] }],
    ['a closed key that the kit dropped', noSideEffects],
    ['a tied script that the kit changed', { ...P, scripts: { ...P.scripts, lint: 'eslint . --cache' } }],
    ['a tied script that the kit added', { ...P, scripts: { ...P.scripts, 'check:new': 'node scripts/kit/new.mjs' } }],
    ['a tied script that the kit dropped', { ...P, scripts: fx.without<string>(P.scripts, 'check:hook') }],
  ] as const;
  const told: Record<string, string> = { 'a tied script that the kit dropped': scriptGoes('check:hook') };

  test.each(cases)('kit-update/AC-30: %s has the value of the new release', (name, next) => {
    const notes = told[name] === undefined ? [] : [told[name]];

    expect(packages(P, next, mine(P))).toStrictEqual(result(mine(next), notes));
  });
});

describe('a closed key or tied script that the app changed', () => {
  const flow = kp.workflow('pnpm check:flow');
  const keyLine =
    'engines is not as the kit has it. An app changes only its name, version, description, author, contributors, license, homepage, repository, bugs, keywords, funding, scripts and packages.';
  const scriptLine = (name: string) =>
    `script ${name} is not as the kit has it, and a check, a hook or the landing runs it. Give your own command another name.`;
  const script = (name: string, command: string) => ({ ...P, scripts: { ...P.scripts, [name]: command } });
  const engines = (node: string) => ({ ...P, engines: { node } });
  const newlyTied = kp.workflow('pnpm check:flow', 'pnpm dev');
  const cases = [
    ['a closed key', engines('>=1'), P, flow, keyLine],
    ['a closed key that the kit changed too', engines('>=1'), engines('>=28'), flow, keyLine],
    ['a tied script', script('lint', 'true'), P, flow, scriptLine('lint')],
    [
      'a tied script that the kit changed too',
      script('lint', 'true'),
      script('lint', 'eslint src'),
      flow,
      scriptLine('lint'),
    ],
    ['a script that only the new release ties', script('dev', 'node mine.mjs'), P, newlyTied, scriptLine('dev')],
    [
      'a script that the new release ties and changes',
      script('dev', 'node mine.mjs'),
      script('dev', 'node two.mjs'),
      newlyTied,
      scriptLine('dev'),
    ],
  ] as const;

  test.each(kp.titled(cases))('kit-update/AC-31: %s is a block with the line of check:kit', (_name, row) => {
    const [, app, next, runs, line] = row;
    const file = '.github/workflows/kit.yml';
    const at = kp.scene({
      next: { ...with_(PKG, text(next)), [file]: kit(runs) },
      app: { [PKG]: text(app) },
    });
    const writes = runs === flow ? [] : [[file, 'replaced'] as const];

    expect(kp.seen(at)).toStrictEqual(kp.planned(at, { writes, blocks: [kp.checkKit(PKG, line)] }));
  });
});

type Value = string | undefined;
/** package.json with this value of the free key `description` or of the untied script `dev`; without a value it is gone. */
function having(target: 'description' | 'dev', value: Value, from: Package = P): Package {
  if (target === 'description') return value === undefined ? fx.without(from, target) : { ...from, description: value };
  const scripts = z.record(z.string(), z.string()).parse(from['scripts']);
  return { ...from, scripts: value === undefined ? fx.without(scripts, target) : { ...scripts, dev: value } };
}
const TARGETS = [
  ['the free key description', 'description', 'The app.', 'description'],
  ['the untied script dev', 'dev', 'node scripts/dev.mjs', 'script dev'],
] as const;

describe('a free key or untied script that one side changed', () => {
  // The kit also raises zod, so that each case has a merged text that must hold the outcome.
  const raised = { ...P, dependencies: deps({ zod: '4.7.0' }) };
  const sides = [
    ['the kit changed', 'new', 'old', 'new'],
    ['the app changed', 'old', 'mine', 'mine'],
    ['the kit removed', undefined, 'old', undefined],
    ['the app removed', 'old', undefined, undefined],
    ['both changed alike', 'new', 'new', 'new'],
    ['both removed', undefined, undefined, undefined],
  ] as const;

  test.each(TARGETS.flatMap((target) => sides.map((side) => [target[0], side[0], [target, side]] as const)))(
    'kit-update/AC-32: %s that %s has that change',
    (_what, _who, [[, target, was], [, next, app, out]]) => {
      const value = (word: Value): Value => (word === 'old' ? was : word);

      // A script of the kit that goes from the app is named; one that the app had taken out itself does not go.
      const gone = target === 'dev' && next === undefined && app !== undefined;

      expect(packages(P, having(target, value(next), raised), having(target, value(app)))).toStrictEqual(
        result(having(target, value(out), raised), gone ? [scriptGoes('dev')] : []),
      );
    },
  );
});

describe('a free key or untied script that both changed', () => {
  const sides = [
    ['both changed to something else', 'new', 'mine'],
    ['the kit changed and the app removed', 'new', undefined],
    ['the kit removed and the app changed', undefined, 'mine'],
  ] as const;

  test.each(TARGETS.flatMap((target) => sides.map((side) => [target[0], side[0], [target, side]] as const)))(
    'kit-update/AC-33: %s that %s is a block both',
    (_what, _who, [[, target, , named], [, next, app]]) => {
      expect(packages(P, having(target, next), having(target, app))).toStrictEqual({
        text: null,
        notes: [],
        blocks: [kp.both(named)],
      });
    },
  );

  test('kit-update/AC-33: a script that both added is a block both', () => {
    const added = (command: string) => ({ ...P, scripts: { ...P.scripts, report: command } });

    expect(packages(P, added('node kit.mjs'), added('node mine.mjs'))).toStrictEqual({
      text: null,
      notes: [],
      blocks: [kp.both('script report')],
    });
  });
});

describe('a block both and a line of check:kit in one file', () => {
  test('kit-update/AC-33: the line stands beside the block both', () => {
    const app = { ...P, description: 'Mine.', scripts: { ...P.scripts, lint: 'true' } };
    const next = { ...P, description: 'The kit.' };
    const at = kp.scene({ next: with_(PKG, text(next)), app: { [PKG]: text(app) } });
    const line =
      'script lint is not as the kit has it, and a check, a hook or the landing runs it. Give your own command another name.';

    expect(kp.seen(at)).toStrictEqual(kp.planned(at, { blocks: [kp.both('description'), kp.checkKit(PKG, line)] }));
  });
});

describe('own scripts and packages', () => {
  test('kit-update/AC-34: they stay as they are, in any form', () => {
    const own = {
      'own-caret': '^1.0.0',
      'own-exact': '1.2.3',
      'own-git': 'git+https://example.test/own.git',
      'own-npm': 'npm:other@1.0.0',
    };
    const app = (from: typeof P) => ({
      ...from,
      scripts: { ...from.scripts, 'own:job': 'node own.mjs' },
      dependencies: sorted({ ...from.dependencies, ...own }),
      devDependencies: sorted({ ...from.devDependencies, 'own-dev': '^2.0.0' }),
    });
    const next = { ...P, dependencies: deps({ zod: '4.7.0' }) };

    expect(packages(P, next, app(P))).toStrictEqual(result(app(next)));
  });
});

/** The package with one package at this version, in its section of the kit. */
function at_(name: string, version: string): Package {
  const where = name === 'typescript' ? 'devDependencies' : 'dependencies';
  return { ...P, [where]: { ...P[where], [name]: version } };
}

describe('a package of the kit that both raised', () => {
  const pairs = [
    ['a patch', 'zod', '4.6.8', '4.6.9'],
    ['a major', 'zod', '9.0.0', '10.0.0'],
    ['a minor 9 against 10', 'kit-ten', '0.9.0', '0.10.0'],
    ['~ on both sides', 'typescript', '~6.0.9', '~6.0.10'],
  ] as const;

  test.each(kp.titled2(pairs))('kit-update/AC-35: %s of %s, with that of the app higher', (_name, pkg, row) => {
    const [, , low, high] = row;
    expect(packages(P, at_(pkg, low), at_(pkg, high))).toStrictEqual(result(null, [higher(pkg, high, [high, low])]));
  });

  test.each(kp.titled2(pairs))('kit-update/AC-35: %s of %s, with that of the kit higher', (_name, pkg, row) => {
    const [, , low, high] = row;
    expect(packages(P, at_(pkg, high), at_(pkg, low))).toStrictEqual(
      result(at_(pkg, high), [higher(pkg, high, [low, high])]),
    );
  });
});

describe('a package that both changed, in a form that is not compared', () => {
  const forms = [
    '^4.10.0',
    '>=4.10.0',
    '*',
    '1.2',
    'latest',
    '4.10.0-rc.1',
    '4.10.0+build.1',
    'npm:zod@4.10.0',
    'file:../zod',
    'link:../zod',
    'workspace:*',
    'catalog:',
    'https://example.test/zod.tgz',
    '~4.10.0',
  ];
  const cases = [...forms.map((form) => ['zod', form, '4.9.0'] as const), ['typescript', '6.1.0', '~6.0.4'] as const];

  test.each(cases)('kit-update/AC-36: %s as %s in the app is a block with the line of check:kit', (pkg, app, kits) => {
    const at = kp.scene({ next: with_(PKG, text(at_(pkg, kits))), app: { [PKG]: text(at_(pkg, app)) } });
    const block = kp.checkKit(PKG, `${pkg} must be a plain version, ${kits} or higher`);

    expect(kp.seen(at)).toStrictEqual(kp.planned(at, { blocks: [block] }));
  });
});

describe('an own package that the new release brings too', () => {
  const app = (version: string) => ({ ...P, devDependencies: { ...P.devDependencies, own: version } });
  const brought = (version: string) => ({ ...P, dependencies: sorted(deps({ own: version })) });

  test.each(
    kp.titled([
      ['the app', '2.1.0', '2.0.0', '2.1.0'],
      ['the kit', '1.9.0', '2.0.0', '2.0.0'],
    ]),
  )(
    'kit-update/AC-37: with the version of %s higher, it stands in the section of the kit',
    (_n, [, had, kits, out]) => {
      // Both sections are written sorted: `own` leaves devDependencies.
      expect(packages(P, brought(kits), app(had))).toStrictEqual(
        result(brought(out), [higher('own', out, [had, kits])]),
      );
    },
  );

  test('kit-update/AC-37: with ^ in the app it is a block, in the section of the kit', () => {
    const at = kp.scene({ next: with_(PKG, text(brought('2.0.0'))), app: { [PKG]: text(app('^2.0.0')) } });

    expect(kp.seen(at)).toStrictEqual(
      kp.planned(at, {
        texts: [[PKG, text(brought('^2.0.0'))]],
        blocks: [kp.checkKit(PKG, 'own must be a plain version, 2.0.0 or higher')],
      }),
    );
  });
});

describe('a tied package', () => {
  const auth = (version: string) => ({ ...P, dependencies: deps({ 'better-auth': version }) });
  const browser = (version: string) => ({
    ...P,
    devDependencies: { ...P.devDependencies, '@playwright/test': version },
  });

  test('kit-update/AC-38: left alone by the app, it has the version of the new release', () => {
    expect(packages(P, auth('1.7.31'), P)).toStrictEqual(result(auth('1.7.31')));
  });

  test.each(
    kp.titled([
      ['better-auth', auth, '1.7.31', '1.7.35'],
      ['@playwright/test', browser, '1.66.2', '1.99.0'],
    ]),
  )('kit-update/AC-38: %s that the app raised has the version of the kit, with the note', (name, [, of, kits, had]) => {
    expect(packages(P, of(kits), of(had))).toStrictEqual(result(of(kits), [tied(name, kits, had)]));
  });

  test('kit-update/AC-38: raised by the app and not changed by the kit, it goes back, with the note', () => {
    expect(packages(P, P, auth('1.7.35'))).toStrictEqual(result(P, [tied('better-auth', '1.7.30', '1.7.35')]));
  });

  test('kit-update/AC-38: taken out by the app, it comes back', () => {
    const without = { ...P, dependencies: fx.without<string>(P.dependencies, 'better-auth') };

    expect(packages(P, P, without)).toStrictEqual(result(P));
  });
});

describe('a package of the kit that moves to the other section', () => {
  const moved = (version: string) => ({
    ...P,
    dependencies: fx.without<string>(P.dependencies, 'zod'),
    devDependencies: sorted({ ...P.devDependencies, zod: version }),
  });
  const app = (version: string) => ({ ...P, dependencies: deps({ zod: version }) });

  test.each(
    kp.titled([
      ['left alone by the app', '4.6.7', '4.6.7', '4.6.7', [moves('zod')]],
      ['raised by the app only', '4.6.7', '4.9.0', '4.9.0', [moves('zod')]],
      [
        'raised by both, the app higher',
        '4.7.0',
        '4.9.0',
        '4.9.0',
        [higher('zod', '4.9.0', ['4.9.0', '4.7.0']), moves('zod')],
      ],
    ]),
  )('kit-update/AC-39: %s, it stands only there', (_name, [, kits, had, out, notes]) => {
    expect(packages(P, moved(kits), app(had))).toStrictEqual(result(moved(out), notes));
  });
});

describe('what an update takes from where the app runs it', () => {
  const inDev = (from: typeof P, name: string, version: string) => ({
    ...from,
    dependencies: fx.without<string>(from.dependencies, name),
    devDependencies: sorted({ ...from.devDependencies, [name]: version }),
  });

  test.each(
    kp.titled([
      ['a package of the kit', 'zod', '4.6.7'],
      ['a tied package', 'better-auth', '1.7.30'],
    ]),
  )('kit-update/AC-85: %s that goes to devDependencies is named', (_name, [, pkg, version]) => {
    const next = inDev(P, pkg, version);

    expect(packages(P, next, P)).toStrictEqual(result(next, [moves(pkg)]));
  });

  test('kit-update/AC-85: an own package that the kit starts to bring in devDependencies is named', () => {
    const app = { ...P, dependencies: sorted(deps({ own: '2.0.0' })) };
    const next = { ...P, devDependencies: sorted({ ...P.devDependencies, own: '2.0.0' }) };

    expect(packages(P, next, app)).toStrictEqual(result(next, [moves('own')]));
  });

  test.each(['check:hook', 'dev'])('kit-update/AC-85: the script %s that the new release drops is named', (name) => {
    const next = { ...P, scripts: fx.without<string>(P.scripts, name) };

    expect(packages(P, next, P)).toStrictEqual(result(next, [scriptGoes(name)]));
  });

  test('kit-update/AC-85: what the app had already moved or taken out is not named', () => {
    const next = { ...inDev(P, 'zod', '4.6.7'), scripts: fx.without<string>(P.scripts, 'dev', 'check:hook') };
    const app = { ...inDev(P, 'zod', '4.6.7'), scripts: fx.without<string>(P.scripts, 'dev') };

    expect(packages(P, next, app)).toStrictEqual(result(next, [scriptGoes('check:hook')]));
  });
});

describe('a list of pnpm-workspace.yaml that the new release drops', () => {
  const W = kp.WORKSPACE;
  const comment = '# Exceptions per exact version.\n';
  const gone = swapped(aged(W), `${comment}trustPolicyExclude:\n  - semver@6.3.1\n`, '');
  const app = swapped(W, '  - semver@6.3.1\n', '  - semver@6.3.1\n  - own@1.0.0\n');
  const kept = 'trustPolicyExclude:\n  - own@1.0.0\n';
  const young = 'minimumReleaseAgeExclude:\n  - young@1.0.0\n';
  const listLast = swapped(gone, 'enableGlobalVirtualStore: false\n', '');
  const cases = [
    ['another list as the last one of the file', listLast, app, `${listLast}${kept}`],
    ['an own list above it', gone, swapped(app, comment, `${young}${comment}`), `${gone}${young}${kept}`],
    ['a setting as the last line', gone, app, `${gone}${kept}`],
  ] as const;

  test.each(kp.titled(cases))(
    'kit-update/AC-84: with %s, the own entry stands at the end under its header',
    (_name, [, next, mine, out]) => {
      const at = kp.scene({ next: with_(WORKSPACE, next), app: { [WORKSPACE]: mine } });

      expect(kp.seen(at)).toStrictEqual(kp.planned(at, { texts: [[WORKSPACE, out]] }));
    },
  );
});

describe('a package that the kit no longer has', () => {
  const next = { ...P, dependencies: fx.without<string>(P.dependencies, 'kit-ten') };

  test.each([
    ['unchanged', '0.1.0'],
    ['raised', '0.5.0'],
  ])('kit-update/AC-40: %s in the app, it goes and is named', (_name, version) => {
    const app = { ...P, dependencies: deps({ 'kit-ten': version }) };

    expect(packages(P, next, app)).toStrictEqual(result(next, [dropped('kit-ten', version)]));
  });

  test('kit-update/AC-40: an untied package that only the app took out is a block', () => {
    const app = { ...P, dependencies: fx.without<string>(P.dependencies, 'zod') };
    const at = kp.scene({ app: { [PKG]: text(app) } });
    const block = kp.checkKit(PKG, 'zod is missing from dependencies, and the kit needs it');

    expect(kp.seen(at)).toStrictEqual(kp.planned(at, { blocks: [block] }));
  });
});

describe('a shared file that cannot be merged', () => {
  const next: Record<string, string> = {
    [PKG]: text({ ...P, dependencies: deps({ zod: '4.7.0' }) }),
    [WORKSPACE]: aged(kp.WORKSPACE),
    [OSV]: swapped(kp.OSV, 'A reason of the kit.', 'A second reason.'),
    [RULESET]: kp.ruleset([...kp.KIT_ROWS, kp.checkRow('check:new')]),
  };
  const notPlain =
    'not in its plain form (two spaces, every key once, no \\u, one newline at the end). A key that stands twice counts too.';
  const twice = swapped(text(P), '  "private": true,\n', '  "private": true,\n  "private": true,\n');
  const cases: [string, string, kp.AppEntry | undefined, string][] = [
    ...[PKG, WORKSPACE, OSV, RULESET].flatMap((file): [string, string, kp.AppEntry | undefined, string][] => [
      [file, 'gone', undefined, 'missing'],
      [file, 'a symlink', { link: 'elsewhere' }, 'is a symlink'],
    ]),
    [PKG, 'no JSON object', '[]\n', 'is no JSON object'],
    [RULESET, 'no JSON object', '[]\n', 'is no JSON object'],
    [PKG, 'a text with a key twice', twice, notPlain],
  ];

  test.each(kp.titled2(cases))(
    'kit-update/AC-41: %s as %s is a block with the line of check:kit',
    (file, _form, row) => {
      const [, , entry, line] = row;
      const at = kp.scene({ next: with_(file, next[file] ?? ''), app: { [file]: entry } });

      expect(kp.seen(at)).toStrictEqual(kp.planned(at, { blocks: [kp.checkKit(file, line)] }));
    },
  );
});

describe('a shared file with another executable bit', () => {
  const next: Record<string, string> = {
    [PKG]: text({ ...P, dependencies: deps({ zod: '4.7.0' }) }),
    [RULESET]: kp.ruleset([...kp.KIT_ROWS, kp.checkRow('check:new')]),
  };
  const now: Record<string, string> = { [PKG]: text(P), [RULESET]: kp.RULESET };
  const line = 'the executable bit changed';

  test.each([PKG, RULESET])('kit-update/AC-41: %s that the kit left alone is a block with its line', (file) => {
    const at = kp.scene({ app: { [file]: { text: now[file] ?? '', exec: true } } });

    expect(kp.seen(at)).toStrictEqual(kp.planned(at, { blocks: [kp.checkKit(file, line)] }));
  });

  test.each([PKG, RULESET])('kit-update/AC-41: %s that the kit changed is merged and is a block too', (file) => {
    const to = next[file] ?? '';
    const at = kp.scene({ next: with_(file, to), app: { [file]: { text: now[file] ?? '', exec: true } } });

    expect(kp.seen(at)).toStrictEqual(kp.planned(at, { texts: [[file, to]], blocks: [kp.checkKit(file, line)] }));
  });
});

const workspace = (old: string, next: string, app: string) =>
  kp.merged(WORKSPACE, { old: with_(WORKSPACE, old), next: with_(WORKSPACE, next), app: { [WORKSPACE]: app } });

describe('own entries in pnpm-workspace.yaml', () => {
  const W = kp.WORKSPACE;
  const own = '  # ours\n  - own@1.0.0\n';
  const trust = (from: string) => swapped(from, '  - semver@6.3.1\n', '  - semver@6.3.1\n  - semver@5.7.2\n');
  const young = swapped(W, 'strictDepBuilds', 'minimumReleaseAgeExclude:\n  - young@1.0.0\nstrictDepBuilds');
  const youngNext = swapped(aged(young), '  - young@1.0.0\n', '  - young@1.0.0\n  - young@2.0.0\n');
  const built = swapped(aged(W), '  lefthook: false\n', '  lefthook: false\n  kitnew: true\n');
  const cases = [
    [
      'trustPolicyExclude',
      W,
      trust(aged(W)),
      swapped(W, 'trustPolicyExclude:\n', `trustPolicyExclude:\n${own}`),
      swapped(trust(aged(W)), '  - semver@5.7.2\n', `  - semver@5.7.2\n${own}`),
    ],
    [
      'allowBuilds',
      W,
      built,
      swapped(W, 'allowBuilds:\n', 'allowBuilds:\n  # ours\n  esbuild: false\n'),
      swapped(built, '  kitnew: true\n', '  kitnew: true\n  # ours\n  esbuild: false\n'),
    ],
    [
      'minimumReleaseAgeExclude',
      young,
      youngNext,
      swapped(young, 'minimumReleaseAgeExclude:\n', `minimumReleaseAgeExclude:\n${own}`),
      swapped(youngNext, '  - young@2.0.0\n', `  - young@2.0.0\n${own}`),
    ],
    [
      'a list that the kit does not have',
      W,
      trust(aged(W)),
      `${W}minimumReleaseAgeExclude:\n${own}`,
      `${trust(aged(W))}minimumReleaseAgeExclude:\n${own}`,
    ],
  ] as const;

  test.each(kp.titled(cases))(
    'kit-update/AC-42: %s: after the last entry of the kit',
    (_list, [, old, next, app, out]) => {
      expect(workspace(old, next, app)).toStrictEqual({ text: out, notes: [], blocks: [] });
    },
  );

  const note = '  # lefthook installs itself.\n';
  const commented = swapped(W, '  lefthook: false\n', `${note}  lefthook: false\n`);

  test('kit-update/AC-81: a comment of the kit below which the app put its entry stands once, where the kit has it', () => {
    const app = swapped(commented, note, `${note}  esbuild: false\n`);
    const out = swapped(aged(commented), '  lefthook: false\n', '  lefthook: false\n  esbuild: false\n');

    expect(workspace(commented, aged(commented), app)).toStrictEqual({ text: out, notes: [], blocks: [] });
  });

  test('kit-update/AC-81: with only a comment changed by the kit, the new text has the own entries', () => {
    const next = swapped(W, '# Settings of pnpm.', '# Settings of pnpm, second.');
    const entry = (from: string) => swapped(from, '  lefthook: false\n', '  lefthook: false\n  esbuild: false\n');

    expect(workspace(W, next, entry(W))).toStrictEqual({ text: entry(next), notes: [], blocks: [] });
  });
});

describe('own ignored advisories', () => {
  test('kit-update/AC-43: they follow the new lines of the kit, with their comments, unchanged', () => {
    const next = swapped(kp.OSV, 'A reason of the kit.', 'A second reason.');
    const own = `\n# ours\n${ownBlock(ID)}\n# the other one\n${ownBlock('GHSA-gggg-hhhh-iiii')}`;
    const at = { old: base(), next: with_(OSV, next), app: { [OSV]: `${kp.OSV}${own}` } };

    expect(kp.merged(OSV, at)).toStrictEqual({ text: `${next}${own}`, notes: [], blocks: [] });
  });
});

describe('own required checks', () => {
  test('kit-update/AC-44: they follow those of the kit, in the layout that Prettier accepts', async () => {
    const next = kp.ruleset([...kp.KIT_ROWS, kp.checkRow('check:new')]);
    const app = { [RULESET]: kp.ruleset([OWN_ROW, ...kp.KIT_ROWS]) };
    const expected = kp.ruleset([...kp.KIT_ROWS, kp.checkRow('check:new'), OWN_ROW]);
    const settings = z
      .object({ printWidth: z.number(), singleQuote: z.boolean(), trailingComma: z.literal('all') })
      .parse(JSON.parse(readFileSync('.prettierrc.json', 'utf8')));

    const merged = kp.merged(RULESET, { old: base(), next: with_(RULESET, next), app });

    expect(merged).toStrictEqual({ text: expected, notes: [], blocks: [] });
    expect(await check(merged.text ?? '{', { ...settings, filepath: RULESET })).toBe(true);
  });
});

describe('an own entry that the kit now has', () => {
  const W = kp.WORKSPACE;
  const build = (from: string, value: string) =>
    swapped(from, '  lefthook: false\n', `  lefthook: false\n  esbuild: ${value}\n`);
  const listed = (from: string, line: string) => swapped(from, '  - semver@6.3.1\n', `  - semver@6.3.1\n${line}\n`);
  const goes = (file: string, entry: string, lines?: readonly [string, string]) =>
    kp.note(
      file,
      `your own ${entry} goes: the kit has it now.${lines === undefined ? '' : ` You had ${lines[0]}, the kit has ${lines[1]}.`}`,
    );
  const comment = (file: string, line: string) => kp.note(file, `your comment does not come along: ${line}`);
  const advisory = (...of: Parameters<typeof ownBlock>) => ownBlock(...of);
  const quoted = (block: string) => block.trimEnd().split('\n').join(', ');
  const withAdvisory = (block: string) => `${kp.OSV}\n${block}`;
  const otherAdvisory = (name: string, reason: string, until?: string) =>
    [
      name,
      OSV,
      withAdvisory(advisory(ID)),
      withAdvisory(advisory(ID, reason, until)),
      [goes(OSV, ID, [quoted(advisory(ID)), quoted(advisory(ID, reason, until))])],
    ] as const;
  const rows = [
    [
      'allowBuilds with another value',
      WORKSPACE,
      build(W, 'true'),
      build(aged(W), 'false'),
      [goes(WORKSPACE, 'esbuild', ['esbuild: true', 'esbuild: false'])],
    ],
    [
      'allowBuilds with the same line',
      WORKSPACE,
      build(W, 'false'),
      build(aged(W), 'false'),
      [goes(WORKSPACE, 'esbuild')],
    ],
    [
      'a list entry with versions',
      WORKSPACE,
      listed(W, '  - own@1.0.0 || 1.0.1'),
      listed(aged(W), '  - own@1.0.0 || 1.0.1'),
      [goes(WORKSPACE, 'own@1.0.0 || 1.0.1')],
    ],
    [
      'a list entry with a comment behind it',
      WORKSPACE,
      listed(W, '  - own@1.0.0 # why'),
      listed(aged(W), '  - own@1.0.0'),
      [goes(WORKSPACE, 'own@1.0.0', ['- own@1.0.0 # why', '- own@1.0.0'])],
    ],
    otherAdvisory('an advisory with another reason', 'Kit reason.'),
    otherAdvisory('an advisory with another ignoreUntil', 'Own reason.', '2027-06-30T00:00:00Z'),
    [
      'an advisory with the same lines',
      OSV,
      withAdvisory(advisory(ID)),
      withAdvisory(`${advisory(ID)}\n${advisory('GHSA-gggg-hhhh-iiii')}`),
      [goes(OSV, ID)],
    ],
    [
      'a required check with another value',
      RULESET,
      kp.ruleset([...kp.KIT_ROWS, OWN_ROW]),
      kp.ruleset([...kp.KIT_ROWS, kp.checkRow('own:check', 42)]),
      [goes(RULESET, 'own:check', [OWN_ROW, kp.checkRow('own:check', 42)])],
    ],
    [
      'a required check with the same line',
      RULESET,
      kp.ruleset([OWN_ROW, ...kp.KIT_ROWS]),
      kp.ruleset([...kp.KIT_ROWS, OWN_ROW, kp.checkRow('check:new')]),
      [goes(RULESET, 'own:check')],
    ],
    [
      'entries with comments, and a comment above no own entry',
      WORKSPACE,
      swapped(listed(W, '  # one\n  # two\n  - own@1.0.0'), 'allowBuilds:\n', 'allowBuilds:\n  # loose\n'),
      listed(aged(W), '  - own@1.0.0'),
      [
        goes(WORKSPACE, 'own@1.0.0'),
        comment(WORKSPACE, '# one'),
        comment(WORKSPACE, '# two'),
        comment(WORKSPACE, '# loose'),
      ],
    ],
    [
      'a comment above an own empty list',
      WORKSPACE,
      `${W}# ours\nminimumReleaseAgeExclude:\n`,
      aged(W),
      [comment(WORKSPACE, '# ours')],
    ],
    [
      'a comment between the lines of the kit in osv-scanner.toml',
      OSV,
      swapped(kp.OSV, 'ignoreUntil', '# loose\nignoreUntil'),
      swapped(kp.OSV, 'A reason of the kit.', 'A second reason.'),
      [comment(OSV, '# loose')],
    ],
    [
      'an advisory with a comment above it',
      OSV,
      withAdvisory(`# ours\n${advisory(ID)}`),
      withAdvisory(advisory(ID)),
      [goes(OSV, ID), comment(OSV, '# ours')],
    ],
  ] as const;

  test.each(kp.titled(rows))(
    'kit-update/AC-45: %s stands there once, as the kit has it, with its note',
    (_name, [, file, app, next, notes]) => {
      const merged = kp.merged(file, { old: base(), next: with_(file, next), app: { [file]: app } });

      // Where the app already has the very text of the new release, the file may also stay as it is.
      expect({ ...merged, text: merged.text ?? app }).toStrictEqual({
        text: next,
        notes: kp.grouped(notes),
        blocks: [],
      });
    },
  );
});

describe('an own comment inside an own block of osv-scanner.toml', () => {
  test('kit-update/AC-45: the block stays without it, and the comment gets its note', () => {
    const next = swapped(kp.OSV, 'A reason of the kit.', 'A second reason.');
    const app = `${kp.OSV}\n${swapped(ownBlock(ID), 'ignoreUntil', '# inside\nignoreUntil')}`;

    expect(kp.merged(OSV, { old: base(), next: with_(OSV, next), app: { [OSV]: app } })).toStrictEqual({
      text: `${next}\n${ownBlock(ID)}`,
      notes: [kp.note(OSV, 'your comment does not come along: # inside')],
      blocks: [],
    });
  });
});

describe('a line, block or check of the kit that the app changed or removed', () => {
  const W = kp.WORKSPACE;
  const missing = (line: string) => `the line of the kit is missing or in another place: ${line}`;
  const notAllowed =
    'not allowed: minimumReleaseAge: 1. An app adds only entries to allowBuilds, trustPolicyExclude and minimumReleaseAgeExclude, each with an exact version (allowBuilds also without).';
  const next: Record<string, string> = {
    [WORKSPACE]: aged(W),
    [OSV]: swapped(kp.OSV, 'A reason of the kit.', 'A second reason.'),
    [RULESET]: kp.ruleset([...kp.KIT_ROWS, kp.checkRow('check:new')]),
  };
  const cases = [
    ['a changed line', WORKSPACE, swapped(W, '10080', '1'), [missing('minimumReleaseAge: 10080'), notAllowed]],
    [
      'a removed line',
      WORKSPACE,
      swapped(W, 'trustPolicy: no-downgrade\n', ''),
      [missing('trustPolicy: no-downgrade')],
    ],
    [
      'a changed block',
      OSV,
      swapped(kp.OSV, 'A reason of the kit.', 'Mine.'),
      [missing('reason = "A reason of the kit."')],
    ],
    ['a removed block', OSV, '# Exceptions for osv-scanner.\n', [missing('[[IgnoredVulns]]')]],
    [
      'a changed check',
      RULESET,
      kp.ruleset([kp.checkRow('lint', 1), ...kp.KIT_ROWS.slice(1)]),
      [
        'the required check lint of the kit is missing',
        'an own required check has a context and integration_id 15368, nothing else: lint',
      ],
    ],
    ['a removed check', RULESET, kp.ruleset(kp.KIT_ROWS.slice(1)), ['the required check lint of the kit is missing']],
  ] as const;

  test.each(kp.titled2(cases))(
    'kit-update/AC-46: %s in %s is a block and the file is not merged',
    (_name, file, row) => {
      const [, , app, lines] = row;
      const at = kp.scene({ next: with_(file, next[file] ?? ''), app: { [file]: app } });
      const blocks = lines.map((line) => kp.checkKit(file, line));

      expect(kp.seen(at)).toStrictEqual(kp.planned(at, { blocks }));
    },
  );
});

describe('an own package in both sections that the new release brings', () => {
  test.each(
    kp.titled([
      ['an ordinary package', 'own', '1.1.0', '1.2.0', higher('own', '1.2.0', ['1.2.0', '1.1.0'])],
      ['a tied package', 'better-auth', '1.7.30', '1.7.30', tied('better-auth', '1.7.30', '1.6.0')],
    ]),
  )('kit-update/AC-82: %s: the version in dependencies counts', (_name, [, pkg, kits, out, told]) => {
    const had = pkg === 'own' ? '1.2.0' : '1.6.0';
    const old = { ...P, dependencies: fx.without<string>(P.dependencies, pkg) };
    const next = { ...old, dependencies: sorted({ ...old.dependencies, [pkg]: kits }) };
    const app = {
      ...old,
      dependencies: sorted({ ...old.dependencies, [pkg]: had }),
      devDependencies: sorted({ ...old.devDependencies, [pkg]: '1.9.0' }),
    };
    const merged = { ...next, dependencies: sorted({ ...old.dependencies, [pkg]: out }) };

    expect(packages(old, next, app)).toStrictEqual(result(merged, [both(pkg, '1.9.0'), told]));
  });
});

// Any JSON can stand as a version in the package.json of an app.
const odd = { toString: 1 };

test('kit-update/AC-40: a version that is no text is shown as JSON in each note that names it', () => {
  const next = { ...kp.PACKAGE, dependencies: fx.without<string>(kp.PACKAGE.dependencies, 'kit-ten') };
  const app = {
    ...kp.PACKAGE,
    dependencies: { ...kp.PACKAGE.dependencies, 'better-auth': odd, 'kit-ten': odd },
    devDependencies: { ...kp.PACKAGE.devDependencies, zod: odd },
  };

  const { notes } = kp.merged('package.json', {
    old: base(),
    next: { ...base(), 'package.json': shared(fx.plain(next)) },
    app: { 'package.json': fx.plain(app) },
  });

  expect(notes.map((note) => note.line).sort()).toStrictEqual([
    'package.json: better-auth becomes 1.7.30 of the kit. You had {"toString":1}.',
    'package.json: kit-ten {"toString":1} goes: the kit no longer has it. Add it again when your own code uses it.',
    'package.json: zod {"toString":1} in devDependencies goes: it stood in both sections.',
  ]);
});

const withReport = fx.plain({ ...kp.PACKAGE, scripts: { ...kp.PACKAGE.scripts, report: 'node report.mjs' } });

test('kit-update/AC-32: a script that both added with the same command is no block, and nothing changes', () => {
  const next = { ...base(), 'package.json': shared(withReport.replace('"4.6.7"', '"4.7.0"')) };
  const app = { 'package.json': withReport };

  expect(kp.merged('package.json', { old: base(), next, app })).toStrictEqual({
    text: withReport.replace('"4.6.7"', '"4.7.0"'),
    notes: [],
    blocks: [],
  });
});
