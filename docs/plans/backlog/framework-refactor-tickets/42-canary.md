# 42: Trial build in the starter (canary)

**What to build:** an agent builds one real feature in a freshly assembled starter, from request to green PR, so that the first real app does not find
out what does not work there.

**Blocked by:** nothing any more; 41 and 62 are done: the starter as the first real app gets it (F2)

**Lands:** the owner (what it leads to in `starter/**`)

**Status:** the run is done (29 December 2026, draft PR 17 in `app-starter`, never to be landed); open are the repair in #1937 and the points under "Left from the run"

**Source:** P5, D5, D52 (owner, 23 December 2026: no measurement rounds); review of 22 December 2026

- [x] One run, before the first real app. The feature is that of the ultra brief ("manage customers", `docs/operations/token-baseline.md`), written for an app:
      that brief names the template's rulebook and `pnpm meting:tokens`, and neither ships
- [ ] The run ends green on the ultra route, and the reviewer finds no rule, command or file that an app does not have. The 15 required checks were green.
      Texts did name files that only the template has: #1937 repairs them and adds a check
- [ ] What got stuck becomes a repair in the starter or a lesson, each with its place. Placed: needless questions of the guard (#1934), a server error on unusable
      list input (#1932), nullable fields in the security suite (#1935), names an app does not have (#1937). The rest stands below
- [x] No token target, no starting value and no second run to compare with. The usual retro numbers stand in the PR

## Left from the run

From "What got stuck" in PR 17 of `app-starter`, without a place yet. Each becomes a repair or a lesson, or lapses by a decision of the owner.

- [ ] The deny rule `*secret*` in the settings of the starter also hides files of packages, so 14 of the 15 unit files of the security suite, the integration
      files and `playwright --list` do not load in the sandbox
- [ ] `pnpm lint` stops in the sandbox in `scripts/kit/lesson-marker.mjs` without naming the file it could not read
- [ ] `git diff --stat` fails in the sandbox on `.env.example` ("unsupported file type")
- [ ] `starter/AGENTS.md` says to commit before the review, step 7 of the skill `spec` has the review before the commit
- [ ] The pre-push hook runs all unit tests, so red tests that ultra asks for first cannot be pushed
- [ ] The skill `security-review` wants an audit action per route, and the example feature has none
- [ ] No helper in `e2e/` for a write that needs an `origin`
- [ ] `pnpm new:resource` prints a label that is not in the language of the app and does not name `e2e/start-screens.spec.ts`, which has to change too
- [ ] The architect, the reviewer and the readers ran out of their calls and left parts unread
