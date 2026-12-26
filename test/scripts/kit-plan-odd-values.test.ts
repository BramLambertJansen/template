// Spec kit-update, "The shared files": package.json of an app can hold any JSON as a version. A note shows it, and an
// object with a `toString` of its own does not end the run.
import { expect, test } from 'vitest';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import { base, shared } from './kit-plan-fixture.ts';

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
