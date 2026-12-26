# 56: Landing floor of an app

**What to build:** an agent in an app cannot land a PR that weakens a protection.

**Blocked by:** 40, 55

**Lands:** the owner. Risk work: a separate tester

**Status:** waits

**Source:** P3; `../app-updates.md` §6

- [ ] The landing script of the app refuses a PR that touches a kit-owned path, a merged file or `.kit/`, read from `.kit/owned.json` on `main`
- [ ] It refuses a PR that deletes or renames a test, or removes a row from the app part of the security lists, or adds or changes one in an exception list
- [ ] `CODEOWNERS` in the starter names `.kit/`, `osv-scanner.toml`, `src/shared/roles.ts`, the app part of the permissions, `test/security/app/`, `docs/app-skills/`, `CLAUDE.app.md` and the exception lists of the app (`docs/app-skills/`, `CLAUDE.app.md` and the other rule files are done, ticket 57; `osv-scanner.toml` is done, ticket 55 piece 3); the fixed floor of the
      landing script has them too. The spec says whether the owner also lands an ordinary added row, such as one from `new:resource`
- [ ] `starter/docs/landing-boundary.md` says what is covered now and which risk remains: the app's own tests are guarded by the landing script only, not in CI
