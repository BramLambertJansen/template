// The files under `.kit/` that the assembly derives for a release (spec starter-release): now the release notes. `plan()` of
// starter-assemble.mjs adds them.

/** @param {string} repo @returns {{ from: string, to: string, text: string }[]} */
export function releaseFiles(repo) {
  return repo === '' ? [] : [];
}
