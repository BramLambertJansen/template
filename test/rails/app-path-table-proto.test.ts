import { describe, expect, test } from 'vitest';
import { pathLevel } from '../../rails/hooks/lib/path-table.mjs';
import { loadCombined, pathsOf } from './app-path-table-kit.ts';
import { fresh } from './path-table-kit.ts';

// Spec app-padtabel (AC-1, Absent or forged): an app row may not disappear silently. A glob `__proto__` from JSON.parse
// is an own key; a naive `samen[glob] = rij` sets the prototype instead and drops the row from the table.
const RAW = fresh();
const ROW = { schrijven: 'voorReview', besluit: 'besluit-pr' };
/** Through JSON.parse, so that `__proto__` is an own property and not a prototype setting. */
const app = (): unknown => JSON.parse(`{"paden":{"__proto__":${JSON.stringify(ROW)}}}`);

describe('app-padtabel/AC-1 a glob __proto__ in the app file', () => {
  test('app-padtabel/AC-1: the glob stays an own key in samengevoegd(...).paden', async () => {
    const together = (await loadCombined())(RAW, app());
    const paden = pathsOf(together);

    expect(Object.hasOwn(paden, '__proto__')).toBe(true);
    expect(Object.keys(paden)).toContain('__proto__');
    expect(Object.getOwnPropertyDescriptor(paden, '__proto__')?.value).toEqual(ROW);
  });

  test('app-padtabel/AC-1: the prototype of paden is not set by the app file', async () => {
    const together = (await loadCombined())(RAW, app());

    expect(Object.getPrototypeOf(pathsOf(together))).toBe(Object.prototype);
  });

  test('app-padtabel/AC-1: pathLevel("__proto__") gives the row of the app', async () => {
    const together = (await loadCombined())(RAW, app());

    expect(pathLevel('__proto__', together)).toEqual({
      schrijven: 'voorReview',
      besluit: 'besluit-pr',
      sources: { schrijven: ['__proto__'], besluit: ['__proto__'] },
    });
  });

  test('app-padtabel/AC-1: the template rows stay, and the row is only an addition', async () => {
    const together = (await loadCombined())(RAW, app());

    expect(Object.keys(pathsOf(together))).toEqual([...Object.keys(pathsOf(RAW)), '__proto__']);
  });
});
