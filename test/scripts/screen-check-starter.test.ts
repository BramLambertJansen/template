// The screen check in an assembled starter (docs/template/specs/screen-check.md, factory only).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { assembleApp, removeApps, runInApp, writeInApp } from './helpers/assembled-app.ts';

vi.setConfig({ testTimeout: 120_000 });
const REPO = path.join(import.meta.dirname, '../..');

let app = '';
beforeAll(() => {
  if (inTemplate(REPO)) app = assembleApp();
}, 120_000);
afterAll(removeApps);

function classes(): Record<string, string> {
  return unsafeCast<{ classes: Record<string, string> }>(
    JSON.parse(readFileSync(path.join(app, '.kit/classes.json'), 'utf8')),
    'the classes of the assembled app',
  ).classes;
}

describe('screen-check/AC-33: the assembled starter', () => {
  test.each([
    ['e2e/screens.ts', 'seed'],
    ['e2e/screens.spec.ts', 'kit'],
    ['e2e/support/screen-check.ts', 'kit'],
    ['e2e/support/open-screen.ts', 'kit'],
    ['test/ui/route-without-component.test.ts', 'kit'],
  ])('screen-check/AC-33: %s is there, as %s', (file, cls) => {
    if (!inTemplate(REPO)) return;
    expect(existsSync(path.join(app, file)), file).toBe(true);
    expect(classes()[file]).toBe(cls);
  });

  test('screen-check/AC-33: the planted faults of the factory are not in it', () => {
    if (!inTemplate(REPO)) return;
    expect(existsSync(path.join(app, 'e2e/support'))).toBe(true);
    expect(existsSync(path.join(app, 'e2e/screen-check.spec.ts'))).toBe(false);
  });

  // Last: it changes the assembled app.
  test('screen-check/AC-33: its check:catalog passes, and names a screen once the table lacks it', async () => {
    if (!inTemplate(REPO)) return;
    const check = () => runInApp(app, ['scripts/kit/catalog.mjs']);
    const shipped = await check();
    expect(shipped.status, shipped.output).toBe(0);

    writeInApp(app, 'e2e/screens.ts', 'export const screens = {};\n');
    const empty = await check();
    expect(empty.output).toContain(
      '  - /login: no entry in e2e/screens.ts; add one that opens this screen with data in it\n',
    );
    expect(empty.status).toBe(1);
  });
});
