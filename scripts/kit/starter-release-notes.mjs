// The files under `.kit/` that the assembly derives for a release (spec starter-release): now the release notes. `plan()` of
// starter-assemble.mjs adds them. It imports no other parser, so the list of assembler files stays short.
import { closeSync, constants, openSync, readFileSync, realpathSync } from 'node:fs';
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

/** The changelog of the repository, undefined when there is none. @param {string} repo */
function changelog(repo) {
  const file = path.join(repo, CHANGELOG);
  let fd;
  try {
    // A link would put a file from outside the repository into the release; a dangling one is refused too.
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    if (code === 'ENOENT') return undefined;
    if (code === 'ELOOP') throw new AssembleError(`${CHANGELOG} is a symlink`);
    throw error;
  }
  try {
    if (realpathSync(file) !== path.join(realpathSync(repo), CHANGELOG))
      throw new AssembleError(`${CHANGELOG} is a symlink`);
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}

/** @param {string} repo @returns {{ from: string, to: string, text: string }[]} */
export function releaseFiles(repo) {
  const found = changelog(repo);
  if (found === undefined) return [];
  const text = `${['# Release notes of the kit', ...sections(found)].join('\n\n')}\n`;
  return [{ from: CHANGELOG, to: '.kit/release-notes.md', text }];
}
