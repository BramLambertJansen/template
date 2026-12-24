// The files under `.kit/` that the assembly derives for a release (spec starter-release): now the release notes. `plan()` of
// starter-assemble.mjs adds them. It imports no other parser, so the list of assembler files stays short.
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { AssembleError } from './starter-error.mjs';

const CHANGELOG = 'docs/template-changelog.md';
// No release up to this one has a starter.
const LAST_WITHOUT_STARTER = '0.4.0';

/** The sections `## [x.y.z]` above the last release without a starter, verbatim, in the order of the file (newest first). */
function sections(/** @type {string} */ changelog) {
  return changelog.split(/^(?=## )/m).flatMap((part) => {
    const version = /^## \[(\d+\.\d+\.\d+)\]/.exec(part)?.[1];
    const newer = version?.localeCompare(LAST_WITHOUT_STARTER, undefined, { numeric: true }) === 1;
    return newer ? [part.trimEnd()] : [];
  });
}

/** @param {string} repo @returns {{ from: string, to: string, text: string }[]} */
export function releaseFiles(repo) {
  const file = path.join(repo, CHANGELOG);
  const found = lstatSync(file, { throwIfNoEntry: false });
  if (found === undefined) return [];
  // A link would put a file from outside the repository into the release; a dangling one is refused too.
  if (found.isSymbolicLink() || realpathSync(file) !== path.join(realpathSync(repo), CHANGELOG))
    throw new AssembleError(`${CHANGELOG} is a symlink`);
  const text = `${['# Release notes of the kit', ...sections(readFileSync(file, 'utf8'))].join('\n\n')}\n`;
  return [{ from: CHANGELOG, to: '.kit/release-notes.md', text }];
}
