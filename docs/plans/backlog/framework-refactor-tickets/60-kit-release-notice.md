# 60: Notice of a new kit release

**What to build:** the owner sees in the app that a newer kit is out.

**Blocked by:** 55

**Lands:** the owner (`renovate.json`, `starter/**`)

**Status:** built, the owner lands it. It reaches an app with the first kit release after its landing. The report from a real app is shown in ticket 62

**Source:** `../app-updates.md` §3, §10 and §13

- [x] Renovate in the app opens a PR for a new `template-v*` tag in the starter repository, without a waiting time or weekly schedule. Shown with a dry run of Renovate 45.43.9 on a card
      with an older tag (BramLambertJansen/app-starter#7, closed, never landed): one branch of its own that sets the tag to `template-v0.5.0`, at once
- [x] That PR is red in `check:kit` (check-kit/AC-12) and says not to land it. The exact `pnpm kit:update` command in the message moved to ticket 59, because the command does not exist yet
- [x] Renovate in an app skips kit-owned files and the tied keys in `package.json`; the starter has its own `renovate.json` for this, and a shipped
      test proves that each key still fits the version in its kit file (`test/scripts/tied-versions.test.ts`, `test/scripts/dockerfile.test.ts`, `src/core/api/auth/purge.test.ts`)
- [x] The setup steps of an app name switching Renovate on
