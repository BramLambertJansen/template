// english-conversion-names/AC-20: an app on the release before updates. No old `kit` file and no old script of
// package.json stays beside its new one, and the notice names the eight `seed` files that stay. The new release of the
// fixture is built from what the starter of this repository ships, so an old name that stays in it is red here.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { prText } from '../../scripts/kit/kit-pr-text.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

/** Per renamed file that shipped before PR 2: old path, new path, class (english-conversion-names/AC-28). */
const ROWS = z
  .array(z.tuple([z.string(), z.string(), z.enum(['kit', 'seed', 'merged', 'generated'])]))
  .parse(JSON.parse(read('test/rails/fixtures/renamed-path-classes.json')));

/** The eight example files that are the app's own: an update does not remove them (spec, "What an app does", 1). */
const SEEDS = [
  'e2e/offline-en-print.spec.ts',
  'src/web/copy/eigen-account.test.ts',
  'src/web/copy/woordenlijst.test.ts',
  'src/web/features/layout/build-info-pad.test.ts',
  'src/web/features/layout/schil-voorbeeld.test.ts',
  'src/web/features/layout/schil-voorbeeld.ts',
  'src/web/features/layout/twee-schillen.test.tsx',
  'src/web/ui/toast-plek.test.tsx',
];

/** The renamed scripts of the starter of the release before, as it had them. */
const OLD_SCRIPTS = {
  'check:catalogus': 'node scripts/kit/catalogus.mjs',
  'issue:leerpunt': 'node scripts/kit/app-lesson.mjs',
};
const NEW_NAMES = ['check:catalog', 'issue:lesson'];

const SHIPPED: ReadonlyMap<string, string> = inTemplate(ROOT) ? plan(ROOT).classes : new Map();
const SCRIPTS = z
  .object({ scripts: z.record(z.string(), z.string()) })
  .parse(JSON.parse(read('starter/package.json'))).scripts;

const packageJson = (scripts: Record<string, string>) =>
  fx.plain({ ...kp.PACKAGE, scripts: { ...kp.PACKAGE.scripts, ...scripts } });

const fileOf = (cls: 'kit' | 'seed' | 'merged' | 'generated', text: string) => ({ cls, text });

function scene() {
  const old: kp.Files = { ...kp.base(), 'package.json': kp.shared(packageJson(OLD_SCRIPTS)) };
  const names = [...Object.keys(OLD_SCRIPTS), ...NEW_NAMES];
  const shipped = Object.fromEntries(Object.entries(SCRIPTS).filter(([name]) => names.includes(name)));
  const next: kp.Files = { ...kp.base(), 'package.json': kp.shared(packageJson(shipped)) };
  for (const [from, to, cls] of ROWS) {
    old[from] = fileOf(cls, `before ${from}\n`);
    // Whatever the starter ships of the two, under the class it gives: a rename that was not made keeps the old one.
    for (const file of [from, to]) if (SHIPPED.has(file)) next[file] = fileOf(cls, `after ${file}\n`);
  }
  // The app has a script of its own, and changed one of the eight.
  const app = {
    'package.json': packageJson({ ...OLD_SCRIPTS, 'own:job': 'node own.mjs' }),
    'src/web/ui/toast-plek.test.tsx': 'ours\n',
  };
  return { ...kp.scene({ old, next, app }), packageText: app['package.json'] };
}

describe('english-conversion-names/AC-20: the update of an app', () => {
  test('english-conversion-names/AC-20: the starter ships no old file and no old script', () => {
    expect(ROWS.map(([old]) => old).filter((old) => SHIPPED.has(old))).toStrictEqual([]);
    expect(Object.keys(OLD_SCRIPTS).filter((name) => name in SCRIPTS)).toStrictEqual([]);
    expect(NEW_NAMES.filter((name) => !(name in SCRIPTS))).toStrictEqual([]);
  });

  test('english-conversion-names/AC-20: every old kit file goes, the new one comes, and the seed files stay', () => {
    const { plan: update } = scene();
    const done = (what: 'delete' | 'write') =>
      new Set(update.actions.flatMap((action) => (action.do === what ? [action.path] : [])));
    const kit = ROWS.filter(([, , cls]) => cls === 'kit');

    expect(update.blocks).toStrictEqual([]);
    expect(kit.filter(([old]) => !done('delete').has(old)).map(([old]) => old)).toStrictEqual([]);
    expect(kit.filter(([, next]) => !done('write').has(next)).map(([, next]) => next)).toStrictEqual([]);
    expect([...done('delete')].filter((file) => SEEDS.includes(file))).toStrictEqual([]);
    expect([...update.seeds].sort()).toStrictEqual(SEEDS);
  });

  test('english-conversion-names/AC-20: package.json of the app has no old script beside its new one', () => {
    const { plan: update, packageText } = scene();
    // No text action: the update leaves package.json of the app as it is.
    const [text = packageText] = update.actions.flatMap((action) =>
      action.do === 'text' && action.path === 'package.json' ? [action.text] : [],
    );
    const { scripts } = z.object({ scripts: z.record(z.string(), z.string()) }).parse(JSON.parse(text));

    expect(Object.keys(scripts).filter((name) => name in OLD_SCRIPTS)).toStrictEqual([]);
    expect(Object.keys(scripts)).toStrictEqual(expect.arrayContaining([...NEW_NAMES, 'own:job']));
  });
});

// --- the notice ----------------------------------------------------------------------------------------------------

/** The newest release without these renames. */
const BEFORE = '0.9.0';
const UPDATE_PART = /^### (?:When updating|Bij een update)[ \t]*\n([\s\S]*?)(?=^##|$(?![\s\S]))/gm;

const updateParts = (text: string) => [...text.matchAll(UPDATE_PART)].map((match) => (match[1] ?? '').trim());

/** What the release with these renames tells an app: the fragments, and the sections once they are released. */
function notes(): string {
  const released = read('docs/template-changelog.md')
    .split(/^(?=## )/m)
    .filter((section) => {
      const version = /^## \[(\d+\.\d+\.\d+)\]/.exec(section)?.[1];
      return version !== undefined && version.localeCompare(BEFORE, undefined, { numeric: true }) > 0;
    });
  const fragments = readdirSync(path.join(ROOT, 'docs/template-changelog.d'))
    .filter((name) => name !== 'README.md' && name.endsWith('.md'))
    .map((name) => read(`docs/template-changelog.d/${name}`));
  return [...released, ...fragments].flatMap(updateParts).join('\n');
}

describe('english-conversion-names/AC-20: the notice', () => {
  test('english-conversion-names/AC-20: the text of the update PR names each of the eight seed files', () => {
    const pr = prText({
      from: `template-v${BEFORE}`,
      to: 'template-v9.9.9',
      notes: [],
      seeds: [],
      releaseNotes: `## [9.9.9] - 2027-01-01\n\n### When updating\n\n${notes()}\n`,
    });

    expect(SEEDS.map((file) => path.basename(file)).filter((name) => !pr.includes(name))).toStrictEqual([]);
  });
});
