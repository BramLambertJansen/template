# 56: Landing floor of an app

**What to build:** an agent in an app cannot land a PR that weakens a protection.

**Blocked by:** 40, 55

**Lands:** the owner. Risk work: a separate tester

**Status:** waits

**Source:** P3; `../app-updates.md` §6

- [ ] The landing script of the app refuses a PR that touches a kit-owned path or `.kit/`, read from `.kit/owned.json` on `main`
- [ ] It refuses a PR that deletes or renames a test, or removes a row from the app part of the security lists
- [ ] `CODEOWNERS` in the starter names `.kit/`, `db/tests/app/` and the app part of the security suite; adding a row stays possible for `new:resource`, and
      whether the owner lands that is stated in the spec
- [ ] `starter/docs/landing-boundary.md` says what is covered now and which risk remains: the app's own tests are guarded by the landing script only, not in CI
