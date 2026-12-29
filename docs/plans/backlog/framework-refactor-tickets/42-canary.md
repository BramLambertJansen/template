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

The full text is "What got stuck" in [PR 17 of `app-starter`](https://github.com/BramLambertJansen/app-starter/pull/17); on a difference that text counts. What stands
here has no place yet. Each point becomes a repair or a lesson, or lapses by a decision of the owner.

In the sandbox or the cloud:

- [ ] The deny rule `*secret*` in the settings of the starter also hides files of packages, so 14 of the 15 unit files of the security suite, the integration
      files and `playwright --list` do not load
- [ ] `pnpm lint` stops in `scripts/kit/lesson-marker.mjs` without naming the file it could not read
- [ ] `git diff --stat` fails on `.env.example` ("unsupported file type")
- [ ] `pnpm test:db` without Docker blames a slow or unreachable registry
- [ ] `node scripts/kit/kooi.mjs`: bubblewrap does not start, so its tests are skipped
- [ ] `git -C <path> commit` cannot sign, and `gh api` inside a compound command gives 401
- [ ] The guard refuses saving a memory
- [ ] `check:kit` is red on every feature PR in the starter repository and says to close it. By design, and only there: an app is compared with its release

Texts and steps that contradict each other or lack something:

- [ ] `starter/AGENTS.md` says to commit before the review, step 7 of the skill `spec` has the review before the commit
- [ ] The pre-push hook runs all unit tests, so red tests that ultra asks for first cannot be pushed
- [ ] The skill `security-review` wants an audit action per route, and the example feature has none
- [ ] The text of the tester names `beginTestDb` and `asUser`, the example tests use real accounts
- [ ] The spec had no signatures for the query hooks, so tester and developer had to agree on them afterwards
- [ ] The commit trailer names the model of the main session, also for work of another model
- [x] The reviewer and the readers used up their calls and left parts unread: more room for both (#1939)
- [ ] The architect took 81 calls where its text says at most 15

Generator, tests and code:

- [ ] `pnpm new:resource` prints a label that is not in the language of the app, does not name `e2e/start-screens.spec.ts`, which has to change too, and says
      `--rollen` where the docs say `--roles`
- [ ] The comments of `scripts/kit/new-resource.mjs` and the header of the files migration name what only the template has. A committed migration never changes
- [ ] No helper in `e2e/` for a write that needs an `origin`
- [ ] `vitest --silent` still prints the whole DOM when a screen test fails
- [ ] No `user-event`, so Enter during a save was not tested
- [ ] `.max()` of zod counts code points, the limits count UTF-16 units
- [ ] `CopyButton` always renders an empty `role="alert"`
