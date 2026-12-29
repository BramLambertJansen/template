import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// Spec ci-bewijs AC-7: `roodMelding` is new; load it as `unknown` so the test fails on an assertion, not on loading.
// Importing starts no main(): that is behind `import.meta.main`.
const root = path.resolve(import.meta.dirname, '../..');

test('ci-bewijs/AC-7: roodMelding(12) refers to the log command for that PR', async () => {
  const mod: unknown = await import(pathToFileURL(path.join(root, 'scripts/kit/pr-verify.mjs')).href);
  const redMessage: unknown = typeof mod === 'object' && mod !== null ? Reflect.get(mod, 'roodMelding') : undefined;

  expect(typeof redMessage).toBe('function');
  const out: unknown = Reflect.apply(
    unsafeCast<(...args: unknown[]) => unknown>(redMessage, 'checked above'),
    undefined,
    [12],
  );
  expect(out).toBe('CI is red; fix the cause and check the new commit (errors per red job: pnpm pr:log 12)');
});
