// The by-path tests of gate:push (docs/template/specs/push-gate-by-path.md, ADR 0118): the few tests that read a changed
// file by its path, which the import graph does not see.
import { existsSync } from 'node:fs';
import path from 'node:path';

const CLASSES = 'test/scripts/starter-classes.test.ts';
const TOOLBOX = 'src/web/features/design-system/toolbox.test.tsx';

/** Rule 4: a file of a component folder that is no test. @param {string} file */
const isComponent = (file) => /^src\/(core\/)?web\/ui\//.test(file) && !file.includes('.test.');

/**
 * Rule 1: an added path chooses the class test. Rule 4: a component chooses the toolbox test.
 * @param {string} root
 * @param {{ changed: readonly string[], added: readonly string[] }} diff
 * @returns {string[]} the tests that exist, sorted and without duplicates
 */
export function byPathTests(root, { changed, added }) {
  const tests = [...(added.length > 0 ? [CLASSES] : []), ...(changed.some(isComponent) ? [TOOLBOX] : [])];
  return tests.filter((file) => existsSync(path.join(root, file))).toSorted();
}
