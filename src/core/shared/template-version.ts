// The template version (spec release-versie, ADR 0049): semver, equal to the newest release heading in
// docs/template-changelog.md (test/scripts/template-version.test.ts). `pnpm template:release` sets it (spec template-release,
// ADR 0094); an app gets a new version with the merge of a `template-v<x.y.z>` tag. GET /api/health shows it,
// `pnpm app:init`, `pnpm template:status` and scripts/check-image.sh read it.
export const TEMPLATE_VERSION = '0.4.0';
