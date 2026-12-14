import { afterEach, expect, test } from 'vitest';
import { git } from '../rails/schaduw-kit.ts';
import { cleanUp, commit, makeRepo, rev, runCli } from './invariance-kit.ts';

afterEach(cleanUp);

const file = 'test/example.test.ts';
const upstream = 'shared\nfirst\nsecond\nthird\nupstream\n';

// Reproduce the conflict recipe from lesson #1406, including a change already present upstream.
function restore(result: string) {
  const dir = makeRepo({ [file]: 'original\nfirst\nsecond\nthird\nbase\n' });
  const base = rev(dir);
  git(dir, undefined, 'switch', '-q', '-c', 'upstream');
  commit(dir, { write: { [file]: upstream } });
  git(dir, undefined, 'switch', '-q', '-c', 'feature', base);
  const before = commit(dir, { write: { [file]: 'shared\ntranslated\ntranslated\nbase\n' } });
  git(dir, undefined, 'checkout', 'upstream', '--', file);
  commit(dir, {}, 'Invariance: none');
  git(dir, undefined, 'merge', '--no-ff', '--no-edit', 'upstream');
  commit(dir, { write: { [file]: result } });
  const run = runCli(dir, 'upstream..HEAD');
  expect(run.status, run.output).toBe(0);
  return { before, output: run.output };
}

test('flags a missing copy of a repeated translation after taking the upstream file', () => {
  const { output, before } = restore('shared\ntranslated\nupstream\n');
  expect(output).toContain(`review merge recovery: ${file} at ${before} @@`);
  expect(output).toContain('1 addition(s), 0 deletion(s)');
});

test('flags a forgotten deletion even when all additions survived', () => {
  const { output } = restore('shared\ntranslated\ntranslated\nthird\nupstream\n');
  expect(output).toContain('0 addition(s), 1 deletion(s)');
});

test('accepts a full restoration including changes that upstream already carries', () => {
  expect(restore('shared\ntranslated\ntranslated\nupstream\n').output).not.toContain('review merge recovery');
});
