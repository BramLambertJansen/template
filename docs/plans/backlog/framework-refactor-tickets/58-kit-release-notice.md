# 58: Notice of a new kit release

**What to build:** the owner sees in the app that a newer kit is out.

**Blocked by:** 53

**Lands:** the owner (`renovate.json`, `starter/**`)

**Status:** waits

**Source:** `../app-updates.md` §3 and §10

- [ ] Renovate in the app opens a PR for a new `template-v*` tag; shown in a trial repository, without a waiting time or weekly schedule
- [ ] That PR is red in `check:kit`, and the message gives the exact `pnpm kit:update` command
- [ ] Renovate in an app skips kit-owned files; the starter has its own `renovate.json` for this
- [ ] The setup steps of an app name switching Renovate on
