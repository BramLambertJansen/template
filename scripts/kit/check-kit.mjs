// check:kit (spec check-kit): a PR in an app changes no file of the kit. Runs in `.github/workflows/kit.yml` with the code of `main`;
// the PR is only git data. It proves that the release of the birth card may be trusted and starts the comparison of that
// release (kit-compare.mjs). Only `node:` modules and kit-card.mjs.

if (import.meta.main) throw new Error('not implemented');
