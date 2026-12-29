// The path names that `check:language` judges (spec english-conversion-names, rule 6 and D3): each file or directory that
// a branch adds, also by a rename, whose own name holds a Dutch word. A name that the base already has is not new.
import { isDutchPathPart } from './check-language-names.mjs';

/** Where a file keeps its name because the name is a record (D3). */
const KEPT_DIRECTORIES = ['docs/template/specs/', 'docs/template/adr/', 'docs/plans/', 'docs/template-changelog.d/'];
const KEPT_FILES = new Set([
  'docs/normen-vervallen.md',
  'docs/operations/privacyregister.md',
  'test/rails/privacyregister.test.ts',
  // Route files: the name is the address a user has in a bookmark.
  'src/web/routes/_app/bestanden.tsx',
  'src/web/routes/_app/email-bevestigen.tsx',
  'src/web/routes/uitnodiging.tsx',
]);
/** The tools, tests and fixtures of the conversion itself (D3). */
const CONVERSION = /^(?:rails|scripts|test)\/.*(?:english|expand-)/;
/** English names that read as Dutch: "input-nul" is about the NUL byte. */
const ENGLISH_PARTS = /^input-nul(?:\.|$)/;

/** @param {string} file */
const kept = (file) =>
  KEPT_FILES.has(file) || CONVERSION.test(file) || KEPT_DIRECTORIES.some((directory) => file.startsWith(directory));

/** Every file and directory of a list of files. @param {readonly string[]} files */
function namesOf(files) {
  const names = new Set(files);
  for (const file of files)
    for (let at = file.indexOf('/'); at !== -1; at = file.indexOf('/', at + 1)) names.add(file.slice(0, at));
  return names;
}

/**
 * The added files with a new Dutch part in their path, in the shape of the other findings.
 * @param {readonly string[]} added @param {readonly string[]} baseFiles
 */
export function dutchPaths(added, baseFiles) {
  const known = namesOf(baseFiles);
  return added
    .filter((file) => !kept(file))
    .flatMap((file) => {
      const parts = file.split('/');
      const fresh = parts.filter(
        (part, i) => !known.has(parts.slice(0, i + 1).join('/')) && !ENGLISH_PARTS.test(part) && isDutchPathPart(part),
      );
      return fresh.length === 0 ? [] : [{ file, fresh: fresh.map((text) => ({ line: 0, text })), gone: 0 }];
    });
}
