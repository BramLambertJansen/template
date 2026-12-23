// The by-path tests of gate:push (docs/template/specs/push-gate-by-path.md, ADR 0118): the few tests that read a changed
// file by its path, which the import graph does not see. The lists come from the fixtures at push time.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const FIXTURES = 'test/scripts/fixtures/english-conversion';
const STRINGS = `${FIXTURES}/strings`;
const CLASSES = 'test/scripts/starter-classes.test.ts';
const RULEBOOK = 'test/docs/rulebook-english.test.ts';
const TOOLBOX = 'src/web/features/design-system/toolbox.test.tsx';
/** Guarded docs that have no verbatim file. */
const GUARDED = ['docs/roadmap-archief.md', 'CHANGELOG.md'];

const Entries = z.array(z.object({ file: z.string() })).optional();
const Part = z.object({ files: z.array(z.string()), kept: Entries, deferred: Entries, removed: Entries });

/**
 * The file names in a folder of `root` that match; none when the folder is missing.
 * @param {string} root
 * @param {string} folder
 * @param {RegExp} pattern
 * @returns {string[]}
 */
function names(root, folder, pattern) {
  const full = path.join(root, folder);
  return existsSync(full) ? readdirSync(full).filter((name) => pattern.test(name)) : [];
}

/**
 * The paths that a strings fixture names; null when it is missing, no JSON or not of the expected shape.
 * @param {string} file
 * @returns {string[] | null}
 */
function namedPaths(file) {
  let json;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  const { data } = Part.safeParse(json);
  if (data === undefined) return null;
  const { files, kept = [], deferred = [], removed = [] } = data;
  return [...files, ...[...kept, ...deferred, ...removed].map((entry) => entry.file)];
}

/**
 * Rule 2: the strings part tests whose fixture changed or names a changed path.
 * @param {string} root
 * @param {readonly string[]} changed
 * @returns {{ tests: string[], fout: null } | { tests: null, fout: string }}
 */
function stringsTests(root, changed) {
  /** @type {string[]} */
  const tests = [];
  for (const name of names(root, 'test/scripts', /^english-strings-[a-z]\.test\.ts$/)) {
    const letter = name.slice('english-strings-'.length, -'.test.ts'.length);
    const fixture = `${STRINGS}/${letter}.json`;
    const named = namedPaths(path.join(root, fixture));
    if (named === null) return { tests: null, fout: `${fixture} is unreadable` };
    const hit = changed.some(
      (file) => file === fixture || file.startsWith(`${STRINGS}/${letter}-`) || named.includes(file),
    );
    if (hit) tests.push(`test/scripts/${name}`);
  }
  return { tests, fout: null };
}

/**
 * Rule 3: whether a changed path is guarded by the tests of the English docs.
 * @param {string} root
 * @param {string} file
 */
function isGuardedDoc(root, file) {
  return (
    existsSync(path.join(root, FIXTURES, 'rulebook/verbatim', `${file.replaceAll('/', '__')}.json`)) ||
    file.startsWith(`${FIXTURES}/rulebook/`) ||
    file.startsWith(`${FIXTURES}/docs/`) ||
    GUARDED.includes(file)
  );
}

/** Rule 4: a file of a component folder that is no test. @param {string} file */
const isComponent = (file) => /^src\/(core\/)?web\/ui\//.test(file) && !file.includes('.test.');

/**
 * @param {string} root
 * @param {{ changed: readonly string[], added: readonly string[] }} diff
 * @returns {{ tests: string[], fout: null } | { tests: null, fout: string }} `tests` is sorted and without duplicates;
 *   `fout` is the whole reason, `<fixture path> is unreadable`
 */
export function byPathTests(root, { changed, added }) {
  const parts = stringsTests(root, changed);
  if (parts.tests === null) return parts;
  const tests = [...parts.tests];
  if (added.length > 0) tests.push(CLASSES);
  if (changed.some((file) => isGuardedDoc(root, file))) {
    const docs = names(root, 'test/docs', /^english-docs-.*\.test\.ts$/).map((name) => `test/docs/${name}`);
    tests.push(RULEBOOK, ...docs);
  }
  if (changed.some(isComponent)) tests.push(TOOLBOX);
  const existing = tests.filter((file) => existsSync(path.join(root, file)));
  return { tests: [...new Set(existing)].toSorted(), fout: null };
}
