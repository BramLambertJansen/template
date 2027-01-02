// Spec kit-lesson-marker: the command in an assembled starter.
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, describe, expect, test } from 'vitest';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { git } from '../support/github-route-fixture.ts';
import { assembleApp, removeApps, runInApp, writeInApp } from './helpers/assembled-app.ts';

const REPO = path.join(import.meta.dirname, '../..');
const SCRIPT = 'scripts/kit/lesson-marker.mjs';
const FORM =
  'not a marker in its fixed form. Write "kit-lesson: #<nr>" with the number of the lesson in the kit, or "kit-lesson: to-file" while there is none: small letters, one space, and a space or the end of the line behind it.';
const WRONG = '// kit-lesson:#12';

afterAll(removeApps);

/** The assembled starter as a fresh git repository; the link to the packages stays out. */
function freshApp(): string {
  const app = assembleApp();
  git(app, ['init', '-q', '-b', 'main']);
  writeInApp(app, '.git/info/exclude', 'node_modules\n');
  git(app, ['add', '-A']);
  return app;
}

const tracked = (app: string): string[] =>
  git(app, ['ls-files', '-z'])
    .split('\0')
    .filter((file) => file !== '');

const isText = (app: string, file: string): boolean =>
  lstatSync(path.join(app, file)).isFile() && !readFileSync(path.join(app, file)).subarray(0, 8000).includes(0);

/** Adds the wrong marker as a line of its own at the end; gives `<file>:<line>` of it. */
function addMarker(app: string, file: string): string {
  const before = readFileSync(path.join(app, file), 'utf8');
  const whole = before === '' || before.endsWith('\n') ? before : `${before}\n`;
  writeInApp(app, file, `${whole}${WRONG}\n`);
  return `${file}:${String(whole.split('\n').length)}`;
}

const redOutput = (places: readonly string[]): string =>
  places.map((place) => `lesson-marker: ${place}: ${FORM}\n`).join('');

describe('the assembled starter', () => {
  test('kit-lesson-marker/AC-15: lint starts the script first; it is of the kit and needs no package', () => {
    if (!inTemplate(REPO)) return;
    const app = assembleApp();
    const read = (file: string) => readFileSync(path.join(app, file), 'utf8');

    expect(JSON.parse(read('package.json'))).toHaveProperty(
      'scripts.lint',
      `node ${SCRIPT} && node --max-old-space-size=4096 node_modules/eslint/bin/eslint.js . --max-warnings 0`,
    );
    expect(JSON.parse(read('.kit/classes.json'))).toHaveProperty(['classes', SCRIPT], 'kit');
    const imports = ts.preProcessFile(read(SCRIPT), true, true).importedFiles.map(({ fileName }) => fileName);
    expect(imports).toContain('./kit-card.mjs');
    expect(imports.filter((name) => !name.startsWith('node:'))).toStrictEqual(['./kit-card.mjs']);
  });

  test('kit-lesson-marker/AC-13: green as it is, red with exactly the place of one wrong marker', async () => {
    if (!inTemplate(REPO)) return;
    const app = freshApp();

    const clean = await runInApp(app, [SCRIPT]);
    expect(clean.output).toMatch(/^lesson-marker: 0 markers in [1-9]\d* files, each in its form\.\n$/);
    expect(clean.status).toBe(0);

    const place = addMarker(app, 'src/shared/app.ts');

    expect(await runInApp(app, [SCRIPT])).toStrictEqual({ status: 1, output: redOutput([place]) });
  }, 120_000);

  test('kit-lesson-marker/AC-14: with the marker in every text file, the places are the files of the app', async () => {
    if (!inTemplate(REPO)) return;
    const app = freshApp();
    const { classes } = plan(REPO);
    const texts = tracked(app).filter((file) => file !== '.kit/classes.json' && isText(app, file));
    const places = new Map(texts.map((file) => [file, addMarker(app, file)]));
    const ofTheApp = [...classes]
      .filter(([, fileClass]) => fileClass === 'seed' || fileClass === 'merged')
      .map(([file]) => file);
    const expected = [...ofTheApp, '.kit/owned.json'].filter((file) => !/\.md$/i.test(file) && places.has(file)).sort();
    // No file of the app falls out of the comparison because it is not tracked or not read as text, except the fonts of
    // the sample theme: a marker has no place in them.
    expect(ofTheApp.filter((file) => !/\.md$/i.test(file) && !places.has(file))).toStrictEqual([
      'src/web/styles/fonts/sofia-sans-extra-condensed-latin-wght-normal.woff2',
      'src/web/styles/fonts/sofia-sans-latin-wght-normal.woff2',
    ]);
    // Both lists are read: a class without a text file would leave the comparison empty.
    expect(expected).toContain('package.json');
    expect(expected).toContain('.kit/owned.json');
    expect(expected).toContain('src/shared/app.ts');

    const ran = await runInApp(app, [SCRIPT]);

    expect(ran).toStrictEqual({ status: 1, output: redOutput(expected.map((file) => places.get(file) ?? '')) });
  }, 120_000);
});
