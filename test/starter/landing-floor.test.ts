// Spec app-landing-floor: in an app the landing script leaves a PR that can weaken a protection to the owner.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { cardText } from '../../scripts/kit/kit-card.mjs';
import { FLOOR, ownedPatterns, ownerFiles } from '../../starter/scripts/kit/pr-merge.mjs';
import { CODEOWNERS, type FakeOptions, judge, MAIN, REPO, STARTER } from './landing-api.ts';

const CANNOT_READ = 'the files of the PR or CODEOWNERS on main cannot be read: the owner lands it';
const NO_CARD =
  'the birth card on main (.kit/owned.json) cannot be read or names no file of the kit: the owner lands it';
const ownerPath = (names: string) => `touches an owner path (${names}): the owner lands it`;
const kitFile = (names: string) => `touches a file of the kit (${names}): the owner lands it`;
const testGone = (names: string) => `removes or renames a test (${names}): the owner lands it`;

/** A card that names these files as files of the kit. */
const card = (...files: string[]) =>
  JSON.stringify({ kitFiles: Object.fromEntries(files.map((file) => [file, 'sha256:0'])) });
const removed = (filename: string) => ({ filename, status: 'removed' });
const renamed = (from: string, to: string) => ({ filename: to, previous_filename: from, status: 'renamed' });
const reasons = (opts: FakeOptions) => judge(opts).reasons;

describe('files of the kit', () => {
  test('app-landing-floor/AC-1: a kit file that neither the floor nor CODEOWNERS names is the only reason', () => {
    expect(ownerFiles(['eslint.config.js'], { codeowners: CODEOWNERS })).toEqual([]);
    expect(reasons({ files: ['eslint.config.js'] })).toEqual([kitFile('eslint.config.js')]);
  });

  test('app-landing-floor/AC-1: of six kit files the reason names five and counts the rest', () => {
    const files = ['a.cfg', 'b.cfg', 'c.cfg', 'd.cfg', 'e.cfg', 'f.cfg'];
    expect(reasons({ files, card: card(...files) })).toEqual([
      kitFile('a.cfg, b.cfg, c.cfg, d.cfg, e.cfg, and 1 more'),
    ]);
  });

  test('app-landing-floor/AC-2: a kit file that is renamed away is named by its old name', () => {
    const files = [renamed('vitest.config.ts', 'own.config.ts')];
    expect(reasons({ files, card: card('vitest.config.ts') })).toEqual([kitFile('vitest.config.ts')]);
  });

  test.each([
    ['ESLint.config.js', 'eslint.config.js.md'],
    ['e\u017Flint.config.js', 'src/web/features/home.tsx'],
    ['Dockerfile', 'docs/Dockerfile'],
  ])('app-landing-floor/AC-3: %s is refused as a kit file and %s has no reason', (refused, accepted) => {
    const text = JSON.stringify({
      kitFiles: { 'eslint.config.js': 'sha256:0', Dockerfile: 'sha256:0' },
      seedFiles: { 'src/web/features/home.tsx': 'sha256:0' },
    });
    expect(reasons({ files: [refused], card: text })).toEqual([kitFile(refused)]);
    expect(reasons({ files: [accepted], card: text })).toEqual([]);
  });

  test('app-landing-floor/AC-4: the card is asked at the tip of main, as CODEOWNERS is, and at no other ref', () => {
    const calls: string[] = [];
    reasons({ calls });
    expect(calls).toContain(`repos/${REPO}/contents/.github/CODEOWNERS?ref=${MAIN}`);
    expect([...new Set(calls.filter((call) => call.includes('owned.json')))]).toEqual([
      `repos/${REPO}/contents/.kit/owned.json?ref=${MAIN}`,
    ]);
  });
});

const unreadable = (): never => {
  throw new Error('HTTP 404');
};

const UNUSABLE: [string, FakeOptions][] = [
  ['cannot be read', { override: { '/contents/.kit/owned.json': unreadable } }],
  ['is empty', { card: '' }],
  ['is no JSON', { card: 'no json\n' }],
  ['is a JSON list', { card: '[{"kitFiles":{"a":"sha256:0"}}]' }],
  ['is a JSON text', { card: '"kitFiles"' }],
  ['is JSON null', { card: 'null' }],
  ['is a JSON number', { card: '3' }],
  ['has no kitFiles', { card: '{"seedFiles":{"a":"sha256:0"}}' }],
  ['has kitFiles null', { card: '{"kitFiles":null}' }],
  ['has a list as kitFiles', { card: '{"kitFiles":["eslint.config.js"]}' }],
  ['has a text as kitFiles', { card: '{"kitFiles":"eslint.config.js"}' }],
  ['has an empty kitFiles', { card: '{"kitFiles":{}}' }],
];

describe('an unusable birth card', () => {
  test.each(UNUSABLE)('app-landing-floor/AC-5: a card that %s gives its own reason', (_name, opts) => {
    expect(reasons(opts)).toEqual([NO_CARD]);
  });

  test.each(UNUSABLE)('app-landing-floor/AC-5: a card that %s stands next to an owner path', (_name, opts) => {
    expect(reasons({ ...opts, files: ['package.json'] })).toEqual([ownerPath('package.json'), NO_CARD]);
  });
});

test('app-landing-floor/AC-6: of a card that cardText() writes only the class kit counts as a file of the kit', () => {
  const classes = new Map<string, 'kit' | 'seed' | 'merged' | 'generated'>([
    ['eslint.config.js', 'kit'],
    ['vitest.config.ts', 'kit'],
    ['Dockerfile', 'kit'],
    ['README.md', 'seed'],
    ['src/web/features/home.tsx', 'seed'],
    ['db/schema.snapshot.sql', 'generated'],
    ['package.json', 'merged'],
    ['pnpm-workspace.yaml', 'merged'],
    ['osv-scanner.toml', 'merged'],
    ['.github/ruleset.json', 'merged'],
  ]);
  const values = new Map([...classes.keys()].map((file) => [file, 'sha256:0']));
  const release = { tag: null, commit: null, starter: 'acme/starter', kit: 'acme/kit' };
  const text = cardText(release, values, classes);
  const results = Object.fromEntries([...classes.keys()].map((file) => [file, reasons({ files: [file], card: text })]));
  expect(results).toEqual({
    'eslint.config.js': [kitFile('eslint.config.js')],
    'vitest.config.ts': [kitFile('vitest.config.ts')],
    Dockerfile: [kitFile('Dockerfile')],
    'README.md': [],
    'src/web/features/home.tsx': [],
    'db/schema.snapshot.sql': [],
    'package.json': [ownerPath('package.json')],
    'pnpm-workspace.yaml': [ownerPath('pnpm-workspace.yaml')],
    'osv-scanner.toml': [ownerPath('osv-scanner.toml')],
    '.github/ruleset.json': [ownerPath('.github/ruleset.json')],
  });
});

const NEW_FLOOR_PATHS = [
  '.kit/new.json',
  'src/core/api/new.ts',
  'src/core/a\nline.ts',
  'scripts/kit/new.mjs',
  'rails/new.mjs',
  'db/init/03-new.sql',
  'src/shared/roles.ts',
  'src/shared/account.ts',
  'src/web/lib/account.ts',
  'test/security/app/resources.ts',
  'test/security/app/new.ts',
  'db/tests/app/security.psql',
  'db/tests/app/new.psql',
];

describe('the floor', () => {
  test.each(NEW_FLOOR_PATHS)('app-landing-floor/AC-7: %j is an owner path without CODEOWNERS and the card', (file) => {
    expect(reasons({ files: [file], codeowners: '# none\n' })).toEqual([ownerPath(file)]);
  });

  test('app-landing-floor/AC-8: the shipped CODEOWNERS matches those paths without the floor', () => {
    const owned = ownedPatterns(CODEOWNERS);
    expect(NEW_FLOOR_PATHS.filter((file) => !owned.some((pattern) => pattern.test(file)))).toEqual([]);
  });
});

describe('a test that is removed or renamed', () => {
  test.each([
    'src/api/a.test.ts',
    'src/api/b.Test.ts',
    'src/web/a.test.tsx',
    'test/api/a.int.test.ts',
    'e2e/a.spec.ts',
    'e2e/a.smoke.spec.ts',
    'db/tests/notes.sql',
    'DB/Tests/notes.SQL',
    'db/tests/sub/rows.psql',
    'db/tests/a\nline.sql',
  ])('app-landing-floor/AC-9: removing %j is refused', (file) => {
    expect(reasons({ files: [removed(file)] })).toEqual([testGone(file)]);
  });

  test('app-landing-floor/AC-9: of six removed tests the reason names five and counts the rest', () => {
    const files = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => removed(`${name}.test.ts`));
    expect(reasons({ files })).toEqual([testGone('a.test.ts, b.test.ts, c.test.ts, d.test.ts, e.test.ts, and 1 more')]);
  });

  test.each(['src/api/b.test.ts', 'src/api/a.ts', 'test/api/a.test.ts'])(
    'app-landing-floor/AC-10: renaming a test to %s is refused with the old name',
    (to) => {
      expect(reasons({ files: [renamed('src/api/a.test.ts', to)] })).toEqual([testGone('src/api/a.test.ts')]);
    },
  );

  test.each([
    { filename: 'src/api/a.test.ts', status: 'added' },
    { filename: 'src/api/a.test.ts', status: 'modified' },
    { filename: 'src/api/a.test.ts', status: 'changed' },
    { filename: 'src/api/b.test.ts', previous_filename: 'src/api/a.test.ts', status: 'copied' },
    { filename: 'src/api/a.test.ts', status: 'unchanged' },
    removed('src/api/a.ts'),
    renamed('src/api/a.ts', 'src/api/b.ts'),
    renamed('src/api/a.ts', 'src/api/a.test.ts'),
    // Names that only look like a test.
    removed('src/latest.ts'),
    removed('src/a.test.d/x.ts'),
    removed('test/support/x.ts'),
    removed('db/seed.sql'),
    removed('src/db/tests/x.sql'),
    removed('db/tests/README.md'),
  ])('app-landing-floor/AC-11: %j has no reason', (item) => {
    expect(reasons({ files: [item] })).toEqual([]);
  });

  test.each([
    { filename: 'src/api/a.ts' },
    { filename: 'src/api/a.ts', status: 5 },
    { filename: 'src/api/a.ts', status: null },
    { filename: 'src/api/a.ts', status: '' },
    { filename: 'src/api/a.ts', status: 'deleted' },
    { filename: 'src/api/a.ts', status: 'Removed' },
    { filename: 'src/api/a.ts', status: 'renamed' },
  ])('app-landing-floor/AC-12: %j makes the file list unreadable, the only reason', (item) => {
    expect(reasons({ files: [item] })).toEqual([CANNOT_READ]);
    expect(reasons({ files: [item, 'package.json'], card: 'no json' })).toEqual([CANNOT_READ]);
  });

  test('app-landing-floor/AC-13: owner path, kit file and test give their reasons in that order', () => {
    const files = [removed('src/api/a.test.ts'), 'eslint.config.js', 'package.json'];
    expect(reasons({ files })).toEqual([
      ownerPath('package.json'),
      kitFile('eslint.config.js'),
      testGone('src/api/a.test.ts'),
    ]);
  });

  test('app-landing-floor/AC-13: one file can be in all three', () => {
    const file = 'src/core/shared/money.test.ts';
    expect(reasons({ files: [removed(file)], card: card(file) })).toEqual([
      ownerPath(file),
      kitFile(file),
      testGone(file),
    ]);
  });
});

/** A doc of the starter as one line, so that a re-wrapped paragraph reads the same. */
const doc = (file: string) => readFileSync(path.join(STARTER, 'docs', file), 'utf8').replace(/\s+/g, ' ');

const OWNER_PATHS =
  'migrations, `src/shared/permissions.ts`, `src/shared/roles.ts`, the registration of the account module ' +
  '(`src/shared/account.ts`, `src/web/lib/account.ts`), auth, integrations, money paths, the security lists of the app ' +
  '(`test/security/app/`, `db/tests/app/`), the style book (`docs/design/style-book.md`), ' +
  'the folders of the kit (`.kit/`, `src/core/`, `scripts/kit/`, `rails/`, ' +
  '`db/init/`), `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `osv-scanner.toml`, `.npmrc`, `mise.toml`, ' +
  '`.claude/**`, `.github/**`, `AGENTS.md`, `CLAUDE*.md`, `docs/app-skills/**` and the ruleset setup.';

const BOUNDARY_TEXTS: [string, string][] = [
  ['the owner paths', OWNER_PATHS],
  [
    'the added row',
    'Dependency bumps (Renovate) therefore wait for the owner. So does an ordinary added row in a security list, such as one for a new resource.',
  ],
  [
    'the new item about kit files and tests',
    'such as one for a new resource. - **Owner lands too:** every PR that touches another file of the kit, or that removes or renames a test. The merge script sees both.',
  ],
  [
    'remaining risk 6',
    '6. The tests of the app itself are guarded by the merge script only, not by CI: a red check would stop the owner too. The script sees a test that is removed or renamed, not one that stays and tests less. The reviewer looks at that.',
  ],
  [
    'remaining risk 7',
    '7. In a public repository where `check:kit` does not start, the merge script is the only guard on the files of the kit. It does not see an own config that hides one of them, such as an eslint.config.js in a folder: the owner looks for those.',
  ],
  [
    'step 3 of a check that does not start',
    'Then only the merge script guards the files of the kit, and nothing sees an own config that hides one of them.',
  ],
  [
    'the refusals of the merge script',
    '- a changed file (or the old name of a rename) is a file of the kit: a key of `kitFiles` in `.kit/owned.json` on the tip of `main`. Capitals make no difference; ' +
      '- a test is removed or renamed, also to another test name: a name with `.test.` or `.spec.`, or a `.sql` or `.psql` file in `db/tests/`; ' +
      '- the file list, CODEOWNERS or `.kit/owned.json` cannot be read, the list is incomplete (GitHub caps it at 3000 files), or `.kit/owned.json` names no file of the kit.',
  ],
];

describe('the texts of an app', () => {
  test.each(BOUNDARY_TEXTS)('app-landing-floor/AC-14: the boundary page has %s', (_name, text) => {
    expect(doc('landing-boundary.md')).toContain(text);
  });

  test.each([
    [/the merge script and the ruleset setup/, '`docs/app-skills/**`, the merge script and the ruleset setup.'],
    [/Nothing then guards the files/, 'when it is broken). Nothing then guards the files of the kit.'],
    [/both scripts/, '`.npmrc`, `mise.toml`, both scripts, `.github/`, every `.claude/`'],
  ])('app-landing-floor/AC-14: the boundary page no longer says %s', (old, before) => {
    expectAbsent(doc('landing-boundary.md'), old, {
      recognizes: [before],
      allows: ['the merge script guards the kit'],
    });
  });

  test('app-landing-floor/AC-14: the line about the tests names this file', () => {
    const tests = /Tests: `test\/starter\/landing-boundary\.test\.ts`.*?(?=Later step|$)/.exec(
      doc('landing-boundary.md'),
    )?.[0];
    expect(tests).toContain('`test/starter/landing-floor.test.ts`');
  });

  test('app-landing-floor/AC-14: the list of the fixed floor names every entry of FLOOR', () => {
    const list = /or the fixed floor in the script \((.*?)\)/.exec(doc('landing-boundary.md'))?.[1] ?? '';
    const spans = [...list.matchAll(/`([^`]+)`/g)].map(([, span = '']) => span);
    const entries = FLOOR.map((entry) => entry.replace(/^\/(\*\*\/)?/, ''));
    expect(entries.filter((entry) => !spans.includes(entry))).toEqual([]);
  });

  test('app-landing-floor/AC-15: the golden path says who lands the security lists', () => {
    expect(doc('golden-path.md')).toContain(
      'the kit files in `db/tests` are not edited. The owner lands every change in `db/tests/app/` and `test/security/app/`.',
    );
  });
});
