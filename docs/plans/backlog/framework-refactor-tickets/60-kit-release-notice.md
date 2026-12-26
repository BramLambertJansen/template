# 60: Notice of a new kit release

**What to build:** the owner sees in the app that a newer kit is out.

**Blocked by:** 55

**Lands:** the owner (`renovate.json`, `starter/**`)

**Status:** waits. Ticket 55 piece 3 brought the starter's own `renovate.json`, which skips the tied keys; the kit files remain

**Source:** `../app-updates.md` §3, §10 and §13

- [ ] Renovate in the app opens a PR for a new `template-v*` tag in the starter repository; shown in a trial repository, without a waiting time or weekly schedule
- [ ] That PR is red in `check:kit`, and the message gives the exact `pnpm kit:update` command, to run on a new branch from `main`
- [ ] Renovate in an app skips kit-owned files and the tied keys in `package.json`; the starter has its own `renovate.json` for this, and a shipped
      test proves that each key still fits the version in its kit file
- [ ] The setup steps of an app name switching Renovate on
