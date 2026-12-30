import { expect, test } from 'vitest';
import { knownFlags } from '../../scripts/kit/flags.mjs';

const read = (...argv: string[]) => knownFlags('x.mjs', argv, ['--name', '--ref', '--ref=']);

test('english-conversion-contract/AC-7: known flags and words come back as they were given', () => {
  expect(read('word', '--name', 'a', '--ref=b', '--', '--other')).toStrictEqual([
    'word',
    '--name',
    'a',
    '--ref=b',
    '--',
    '--other',
  ]);
});

test.each([['--other'], ['--other=a'], ['--=a']])(
  'english-conversion-contract/AC-7: %s is an error that names the flag',
  (arg) => {
    expect(() => read(arg)).toThrow(`x.mjs: unknown flag ${arg.replace(/=.*/, '')}`);
  },
);

test('english-conversion-contract/AC-7: a known flag in a form that its script ignores is an error, not a silent default', () => {
  expect(() => read('--name=a')).toThrow('x.mjs: --name does not take "="');
});
