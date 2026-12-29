# 42: Trial build in the starter (canary)

**What to build:** an agent builds one real feature in a freshly assembled starter, from request to green PR, so that the first real app does not find
out what does not work there.

**Blocked by:** nothing any more; 41 and 62 are done: the starter as the first real app gets it (F2)

**Lands:** the owner (what it leads to in `starter/**`)

**Status:** done (run on 29 December 2026, draft PR 17 in `app-starter`, never to be landed). What it left is repaired or lapsed; the word `--rollen` goes with ticket 25, and the proof in a trusted app folder stands in #1959

**Source:** P5, D5, D52 (owner, 23 December 2026: no measurement rounds); review of 22 December 2026

- [x] One run, before the first real app. The feature is that of the ultra brief ("manage customers", `docs/operations/token-baseline.md`), written for an app:
      that brief names the template's rulebook and `pnpm meting:tokens`, and neither ships
- [ ] The run ends green on the ultra route, and the reviewer finds no rule, command or file that an app does not have. The 15 required checks were green.
      Texts did name files that only the template has: #1937 repaired them and added a check, on main since 29 December 2026
- [x] What got stuck becomes a repair in the starter or a lesson, each with its place. Placed: needless questions of the guard (#1934), a server error on unusable
      list input (#1932), nullable fields in the security suite (#1935), names an app does not have (#1937). The rest stands below
- [x] No token target, no starting value and no second run to compare with. The usual retro numbers stand in the PR

## Left from the run

The full text is "What got stuck" in [PR 17 of `app-starter`](https://github.com/BramLambertJansen/app-starter/pull/17); on a difference that text counts. Each
point below became a repair or lapsed by a decision of the owner, except the word `--rollen`, which goes with ticket 25.

Decided by the owner on 29 December 2026: "Lapsed" below means that nobody repairs it, because it comes from the environment, is meant to be so, or a
repair brings too little. The rest came in three PRs: the message without Docker (#1947), the texts of the starter with the file name in `lesson-marker.mjs` (#1949), and the
`*secret*` rule, which stays broad and reopens only `node_modules` (#1950, changed by the owner the same day). The label, the browser test and the comments of `pnpm new:resource` are repaired in #1957.

In the sandbox or the cloud:

- [x] The deny rule `*secret*` in the settings of the starter also hides files of packages, so the unit and integration files of
      the security suite and `playwright --list` do not load. Repaired in the settings; still to prove in an app folder that the user has trusted
- [x] `pnpm lint` stops in `scripts/kit/lesson-marker.mjs` without naming the file it could not read
- [x] `git diff --stat` fails on `.env.example` ("unsupported file type"). Lapsed
- [x] `pnpm test:db` without Docker blames a slow or unreachable registry
- [x] `node scripts/kit/kooi.mjs`: bubblewrap does not start, so its tests are skipped. Lapsed
- [x] `git -C <path> commit` cannot sign, and `gh api` inside a compound command gives 401. Lapsed
- [x] The guard refuses saving a memory. Lapsed
- [x] `check:kit` is red on every feature PR in the starter repository and says to close it. By design, and only there: an app is compared with its release. Lapsed

Texts and steps that contradict each other or lack something:

- [x] `starter/AGENTS.md` says to commit before the review, step 7 of the skill `spec` has the review before the commit
- [x] The pre-push hook runs all unit tests, so red tests that ultra asks for first cannot be pushed. Lapsed
- [x] The skill `security-review` wants an audit action per route, and the example feature has none. The spec decides per action
- [x] The text of the tester names `beginTestDb` and `asUser`, the example tests use real accounts
- [x] The spec had no signatures for the query hooks, so tester and developer had to agree on them afterwards
- [x] The commit trailer names the model of the main session, also for work of another model. Lapsed
- [x] The reviewer and the readers used up their calls and left parts unread: more room for both (#1939)
- [x] The architect took 81 calls where its text says at most 15. The 15 are for the first version of the file, and the text says so now

Generator, tests and code:

- [x] `pnpm new:resource` prints a label that is not in the language of the app, and does not name `e2e/start-screens.spec.ts`, which has to change too
- [ ] `pnpm new:resource` says `--rollen` where the docs say `--roles`. Changes with the file and command names of ticket 25
- [x] The comments of `scripts/kit/new-resource.mjs` and the header of the files migration name what only the template has. A committed migration never changes, so only the comments are repaired
- [x] No helper in `e2e/` for a write that needs an `origin`. Lapsed
- [x] `vitest --silent` still prints the whole DOM when a screen test fails. Lapsed
- [x] No `user-event`, so Enter during a save was not tested. Lapsed
- [x] `.max()` of zod counts code points, the limits count UTF-16 units. The database counts code points too and the cursor has room enough. Left: a
      password of more than 64 emoji passes the schema and Better Auth refuses it, probably with a wrong message. Lapsed
- [x] `CopyButton` always renders an empty `role="alert"`. Lapsed
