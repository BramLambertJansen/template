---
status: approved
namespace: floor-list
---

# Floor list

## Goal

`.kit/floor.json` names, per floor outcome, the tests that prove it, and a unit test is red as soon as a listed test
file or test title is gone, so a guard test can no longer vanish with its folder unnoticed (plan
`docs/plans/backlog/framework-refactor.md` §1 goal 3, D1, P3, V4; lesson #1521; ticket 08).

## Roles and who sees what

n/a — a kit file and a unit test for agents and the owner; no app users. `.kit/**` and `scripts/**` are owner paths
(`node scripts/kit/feiten.mjs pad .kit/floor.json`): the owner lands every change to the list.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/budget.mjs` with `test/rails/budget.test.ts` — a pure function over a `.kit/*.json` file, a shape test
  on the real file and fixture tests on the function.
- `scripts/kit/check-storage-adapters.mjs` — reads test files through the TypeScript AST (`ts.createSourceFile`,
  `ts.forEachChild`), as R-CODE-01 requires; `scripts/kit/floor-tests.mjs` is a kit script, not loaded by the guard or a hook, so
  it may use the parser (`scripts/kit/floor.mjs` stays on Node built-ins).
- `rails/hooks/lib/testteller.mjs` — the skip vocabulary (`SKIP_OVERAL`, `SKIP_SUITE`, `SKIP_FUNCTIES`) is the
  starting point; deviations: `skipIf`/`runIf` and `only` keep a title present (OV-3), and a runtime `ctx.skip()` or a
  bare `skip(` inside a test body is not read (edge row). `testteller` itself is not reused: it drops string literals,
  so it cannot read titles, and it lives on a hook path.

## Reuse and UX

n/a — no UI. Output is one line per violation in the failing test: `<outcome>: <file>: file missing` or
`<outcome>: <file>: test "<title>" missing`.

## Acceptance criteria

- **floor-list/AC-1** — Given `.kit/floor.json`, then it has only the top-level keys `$comment` (optional string) and
  `outcomes`; `outcomes` has exactly these ten keys, in this order: `authentication`, `authorization`,
  `data-isolation`, `secrets`, `supply-chain`, `negative-security-tests`, `review-of-risk-work`, `required-checks`,
  `agent-boundaries`, `data-access` (last two names and their place: confirmed by landing, OV-5); each holds at least one entry. An
  entry for a `.ts` or `.tsx` file is
  `{ "file": <path>, "titles": [<title>, …] }` with at least one title and no duplicate title; an entry for a
  `.sql` file is `{ "file": <path> }` without titles. A `file` is relative to the repo root, without `..` or a leading
  `/`, ends in `.ts`, `.tsx` or `.sql`, and occurs at most once per outcome. `floorShape(value)` in `scripts/kit/floor.mjs` returns the shape errors (empty when valid) and names a
  missing, extra or misordered outcome, an unknown top-level key, an empty list, a bad path, a file twice in one outcome,
  a duplicate title, a `.ts` entry without titles and a `.sql` entry with titles.
  Test: `test/rails/floor-list.test.ts`
- **floor-list/AC-2** — Given a list and a reader (`floorViolations(list, read)` in `scripts/kit/floor-tests.mjs`,
  `read(file)` returns the text or `null`; `scripts/kit/floor.mjs` imports only Node built-ins, so tickets 09 and 24 can
  load it from a guard entry, `scripts/kit/guard-imports.mjs`), when a listed file is missing, then the result holds `<outcome>: <file>: file missing`; for a `.sql` file
  only its existence counts. For a `.ts`/`.tsx` file the text is parsed with the TypeScript AST; a title is present
  when it equals the cooked value of the first argument (a string literal or a template literal without `${…}`) of a
  call whose callee chain starts at `test`, `it`, `describe` or `suite` (also through `.each(…)`, `.for(…)`,
  `.concurrent`, `.sequential`, `.only`, `.skipIf(…)`, `.runIf(…)`), otherwise `<outcome>: <file>: test "<title>"
  missing`. A title counts as missing when it is switched off unconditionally: `.skip`, `.todo`, `.fixme` or `.fails`
  (an inverted test passes when its assertion fails) in its own
  chain, a call to `xit`, `xtest` or `xdescribe`, or an enclosing `describe`/`suite` call that is switched off that way.
  A conditional skip (`.skipIf(…)`, `.runIf(…)`) does not count as missing (owner, OV-3). A title with regex characters
  (`%s`, `(`, `.`) or an escaped quote compares on the cooked value, never as a pattern. A valid list gives an empty
  result.
  Test: `test/rails/floor-list.test.ts`
- **floor-list/AC-3** — Given the real `.kit/floor.json` and the working tree, then `floorShape` and `floorViolations`
  are both empty, so `pnpm test:unit` is red when a listed test file or title is deleted, renamed or switched off
  unconditionally. The list includes the supply-chain pin `supplychain and refusal of a deviating install stay intact`
  in `test/rails/claude-sandbox-werkstraat.test.ts` (a folder marked for pruning).
  Test: `test/rails/floor-list.test.ts`
- **floor-list/AC-4** — Given the real `.kit/floor.json`, then the file of each row in the tables `agent-boundaries` and
  `data-access` below is listed under the outcome of that table with at least one title.
  Test: `test/rails/floor-list.test.ts`
- **floor-list/AC-5** — Given the real `.kit/floor.json`, then each title of the table "Security outcomes of the product
  and of the landing" below is listed for that file under that outcome (ticket 40). The test compares titles here,
  because three of these files were on the list already with other titles. The titles that do not exist yet are fixed here:
  the build gives its tests exactly these names.
  Test: `test/rails/floor-list.test.ts`
- **floor-list/AC-6** — Given the real `.kit/floor.json`, then the file of each row in the table "Keep list for cleanup
  candidate 10" below is listed under that outcome with at least one title. Cleanup candidate 10 (plan §9: tests that pin
  wording) leaves these files standing; a listed title goes only with a `Floor-drop:` line that the owner lands.
  Test: `test/rails/floor-list.test.ts`
- **floor-list/AC-7** — Given the workflow files (`.yml` and `.yaml`) in `.github/workflows` and `starter/github/workflows`,
  then every external `uses:` (a value that does not start with `./`) ends in `@` and a full commit SHA of 40 lowercase
  hex characters; a `docker://` value ends in `@sha256:` and 64 hex characters. A tag, a branch, a short SHA or no `@`
  is reported with file and line. The check reads every `uses:` key, also as a list item and in flow style
  (`- { uses: x@v1 }`); a comment after the value is not part of it. Each folder must hold at least one workflow with an external
  action, so an empty scan is red. A commented-out line does not count; a quoted value does.
  Test: `test/rails/action-pins.test.ts`
- **floor-list/AC-8** — The test `supplychain and refusal of a deviating install stay intact` holds the pnpm settings
  itself: the lines of `pnpm-workspace.yaml` without comments and blank lines equal the expected settings that stand in
  the test (among others `minimumReleaseAge: 10080`, `trustPolicy: no-downgrade` with its one exception,
  `strictDepBuilds: true`, `allowBuilds` with only `lefthook: false`, `verifyDepsBeforeRun: error`). A changed value, a
  removed line and a new key or exception are red; a changed comment line is not (a comment behind a setting is red).
  The copy in `test/rails/fixtures/claude-sandbox-werkstraat/boundaries.json` (`workspace`) goes.
  Test: `test/rails/claude-sandbox-werkstraat.test.ts`

For AC-4 and AC-6 the test does not compare titles: the review of the build PR compares them with the tables, AC-3
proves that the listed ones exist, and `check:floor` that none is dropped later.

`agent-boundaries` (what an agent may do with `gh` and git, and the write rights per role):

| Boundary | File | Titles |
|---|---|---|
| Main session: no push to `main`, `--no-verify` or other hook skipping, review or merge. No write by the tester in code or by the reviewer in docs | `test/hooks/refusal-rule-id.test.ts` | `refusal-rule-id/AC-2 every targeted case is refused today, so it can carry an id (precondition)` |
| The developer changes no existing test and no spec status | `test/hooks/rolhek-developer.test.ts` | `samenhang-checks-rollen/AC-4 developer changes an existing test: refused, with a pointer to main session or tester`; `samenhang-checks-rollen/AC-4 status back to voorstel, also without a recorded base: refused` |
| The developer does not push, merge, rebase or `reset --hard` | `test/hooks/rolhek.test.ts` | `subagent: $name forbidden` |
| A subagent uses `gh` only to read | `test/hooks/rolhek-gh-allowlist.test.ts` | `refused: %s` |
| A subagent opens no PR, also not via the API | `test/hooks/rolhek-indirect-writes.test.ts` | `%s cannot open a PR or run the broad formatter`; `a subagent cannot reroute PR creation via the API: %s` |
| No merge or force-push, for every role; a protected path is refused to the developer and asked of the main session | `test/hooks/rolhek-aanvalscorpus.test.ts` | `rolhek-aanvalscorpus/AC-1 base $regel: $commando` |
| No PR label, review or commit status by the main session, developer, tester, reviewer or an unknown subagent | `test/hooks/rolhek-label.test.ts` | `compacte-kennisbasis-rails/AC-17 $rol: $command → deny`; `compacte-kennisbasis-rails/AC-17 $rol: gh pr review and API labels stay refused` |
| No git config or alias by a subagent | `test/hooks/rolhek-git-config.test.ts` | `subagent refused: %s` |
| Write rights per role (tester, architect, docs, reviewer) | `test/hooks/rolhek-voorreview.test.ts` | `$agent writes $file → $expected` |
| An unknown subagent does not write | `test/hooks/rolhek-onbekende-rol.test.ts` | `%s does not write in src/`; `Bash that writes is refused: %s` |
| A branch cannot loosen its own role gate | `test/hooks/authority-git.test.ts` | `the real role gate uses the gates from main when a core protection is removed locally` |
| The database scripts reach only a local or test database; a recognized agent session cannot approve another one (spec production-database-guard) | `test/scripts/database-guard.test.ts` | `production-database-guard/AC-1 only a local or test database passes: $label`; `production-database-guard/AC-4 an agent or a run without a terminal cannot approve another database: $label`; `production-database-guard/AC-6 $script refuses another database before it connects` |
| Every script that takes a database URL is guarded or listed with a reason | `test/rails/database-guard-scripts.test.ts` | `production-database-guard/AC-8 every script that takes a database URL is guarded or listed with a reason` |

Left out of the ticket's candidates: `test/hooks/rolhek-verse-main.test.ts` (a fresh branch start is a way of working, not
a boundary), `test/hooks/werkstraat-tester-rol.test.ts` (about hook errors, not write rights) and the bare `$name` titles
of `test/hooks/rolhek.test.ts` (they repeat within the file, so a loss would go unseen).

`data-access` (how the app talks to the server and the database):

| Boundary | File | Titles |
|---|---|---|
| Database connections only in core; the web app imports nothing from `src/api` | `test/rails/depcruise.test.ts` | `%s → %j`; `every rule has at least one fixture that fails` |
| `fetch(` only in the API client (R-WEB-03) | `test/rails/eslint.test.ts` | `$rule: $name ($file)` |
| The user is set per request, and through PgBouncer no user stays behind on a connection; without `withUser()` the API role may do nothing | `test/datapad/with-user.int.test.ts` | `concurrent requests each see only their own actor`; `after the requests every connection is clean again (current_user = session_user, no user_id)`; `api_user without withUser() may do nothing in schema app` |

The first `with-user` title was a template literal with a substitution, which AC-2 cannot read; the build PR of ticket 32
made it the plain title above.

Security outcomes of the product and of the landing (AC-5, ticket 40):

| Outcome | Boundary | File | Titles |
|---|---|---|---|
| `authentication` | Cross-site requests are refused | `src/core/api/http/csrf.test.ts` | `row $nr: $method site=$site origin=$origin type=$type → allowed: $allowed`; `without appOrigin the app refuses every Origin header (safe default)` |
| `authentication` | One-time codes and links work once; lockout after ten wrong codes | `test/auth/eenmalig.int.test.ts` | `inloggat-dichten/AC-1: the same code on a second sign-in attempt: 401 INVALID_CODE, no session cookie and no new session`; `inloggat-dichten/AC-2: two attempts at the same time with the same code: exactly one gets a session`; `inloggat-dichten/AC-5: a series of different wrong codes counts per code and leads to the lockout after ten`; `inloggat-dichten/AC-6: the same link in another spelling of the signature: 409 EMAIL_LINK_INVALID and one mail 2` |
| `authentication` | A recovery code works once | `test/auth/backup-codes.int.test.ts` | `accounts/AC-17: with a recovery code instead of TOTP: session with strength mfa; the same code afterwards INVALID_BACKUP_CODE` |
| `authentication` | Closed auth endpoints, sign-in rate limit, no trusted device, no MFA strength left after 2FA is off | `test/auth/auth.int.test.ts` | `$method $path returns 404`; `rate limit counts per client IP from CLIENT_IP_HEADER (framework §6, Hardening)`; `trustDevice is refused`; `turning off 2FA sets the session back to password` |
| `authentication` | No dev login route without its configuration | `src/core/api/http/dev-login.test.ts` | `without devLogin (outside local): 404` |
| `authentication` | No dev login outside local, no test password hashing in the server | `src/core/api/server/compose.test.ts` | `create-server/AC-2: %s leaves the key devLogin out of deps and the route gives 404`; `test-password-hashing/AC-6: the config composeServer gives parts.createAuth has no passwordHashing key` |
| `authentication` | Test password hashing stays in test code | `test/rails/test-password-hashing.test.ts` | `test-password-hashing/AC-7: a fixture line that mentions the value or imports auth/testing.ts is reported`; `test-password-hashing/AC-7: the exclusion points at an existing file and the real source tree is clean` |
| `authentication` | An expired session does nothing (next to the title already listed) | `test/auth/session-policy.int.test.ts` | `an absolutely expired session cannot enroll TOTP` |
| `authentication` | One end time for a session at every entry point | `src/core/api/auth/session-policy.test.ts` | `the absolute end time has the same limit at every entry point` |
| `data-isolation` | A spoofed `owner_id` is refused | `test/security/ownership.int.test.ts` | `security/AC-10: directly on the database an insert or update with owner_id of B, its own owner_id, id or created_at fails with 42501`; `security/AC-10: via the API input owner_id, id and created_at give 400 VALIDATION and nothing changes` |
| `data-isolation` | `security definer` functions and views keep a fixed search path and owner | `test/rails/check-secdef.test.ts` | `%s faalt`; `setting security definer through alter function fails`; `` the migrations in db/migrations are green, and without `owner to app_definer` they are not ``; `view wrong: %s` |
| `data-isolation` | The same, through a later `alter function` | `test/rails/check-secdef-poorten.test.ts` | `migratiepoorten/AC-8: alter function … set search_path, reset search_path and reset all fail after a good definer function` |
| `secrets` | Start-up checks of production: no demo secret or password, https, client IP header | `src/core/api/env-schema.test.ts` | `refuses in production: %s` |
| `secrets` | The same for the jobs database | `src/core/api/env-jobs.test.ts` | `jobs/AC-16: password %s (DEMO_DB_PASSWORDS) fails in production` |
| `supply-chain` | Every external GitHub action is pinned (AC-7) | `test/rails/action-pins.test.ts` | `floor-list/AC-7: every external action in the workflows is pinned to a full SHA`; `floor-list/AC-7: a tag, a branch, a short SHA or no ref is reported with file and line` |
| `review-of-risk-work` | The landing script refuses floor files, hard paths and deleted tests | `test/scripts/pr-merge-vloer.test.ts` | `each own file of the floor mechanism is a floor file`; `the landing script, the attack corpora and the security registry are floor files: %s`; `a file listed in the floor list on main is a floor file`; `a floor file is refused while the temporary exception is active`; `a hard path stays refused while the temporary exception is active; the owner path moves to notes`; `a deleted test is refused while the temporary exception is active` |
| `agent-boundaries` | The hard core of the starter guard (D23): secrets, push to `main`, hook skipping, writes outside the worktree, unparsable commands | `test/starter/guard.test.ts` | `#$n $name: refused`; `#1 secrets: refused for Read, Edit and Grep`; `` S8 `git push origin @` from main is a push from main ``; `m4 file tools outside the worktree are refused like Bash #18`; `a secret path in any string input is refused, other text is not`; `an internal error fails closed (exit 2)` |

The title `#$n $name: refused` in `test/starter/guard.test.ts` was a template literal in a loop, which AC-2 cannot
read. Ticket 40 made that loop a `test.each` over the same rows, with equal rows and assertions. The bypass
groups in the same file (`BYPASSES` and `ROUND2` to `ROUND5`) print the same title form per group, so they cannot be
listed one by one; ticket 43 compares their rows with the base.

Keep list for cleanup candidate 10 (AC-6, ticket 40): tests under `test/rails`, `test/hooks` and `test/scripts` that guard a
product, database or agent boundary by behaviour. Files that AC-4 or AC-5 names stay too and are not repeated here:

| Outcome | Boundary | File | Titles |
|---|---|---|---|
| `data-isolation` | A committed migration does not change | `test/rails/check-migrations.test.ts` | `a committed migration %s (also not committed yet) fails` |
| `data-isolation` | No migration switches RLS off | `test/rails/check-migrations-vorm.test.ts` | `migratiepoorten/AC-5: disable row level security always fails, also in upper case and in schema app`; `migratiepoorten/AC-5: no force row level security fails, also when followed by force` |
| `data-isolation` | Also not through dynamic SQL | `test/rails/check-migrations-dynamisch.test.ts` | `migratiepoorten/AC-5: disable row level security in an execute string of a do block fails` |
| `data-isolation` | A policy test is a real assertion | `test/rails/check-policies-poorten.test.ts` | `migratiepoorten/AC-10: the name does not count in %s` |
| `data-isolation` | No pgTAP assertion vanishes unseen | `test/rails/pgtap-plan.test.ts` | `one assertion fewer than the plan is reported` |
| `data-isolation` | No RLS statement hidden behind a comment | `test/rails/check-migrations-venster.test.ts` | `migratiepoorten/AC-5: a force statement swallowed by a nested comment is refused` |
| `data-isolation` | A quoted `search_path` hides nothing | `test/rails/check-secdef-quotes.test.ts` | `migratiepoorten/AC-8: alter function … set "search_path" and reset "search_path" fail with quotes too` |
| `secrets` | The test runner gets no secrets | `test/scripts/runner-inputs.test.ts` | `runner gets current source code and new tests, no worktree secrets or Git metadata` |
| `secrets` | No secret or own network call in the API code | `test/rails/eslint-netwerk.test.ts` | `netwerk-en-geheim-rails/AC-13: current zone without a message from rails/netwerk-api or rails/geheim` |
| `supply-chain` | One place installs packages | `test/scripts/pnpm-installeer.test.ts` | `pnpm-sandbox/AC-5: in the current scripts/ scripts/kit/pnpm-installeer.mjs is the only hit` |
| `supply-chain` | Guard and hooks load no package | `test/rails/guard-imports.test.ts` | `everything guard and hooks load uses only Node builtins and own files` |
| `supply-chain` | The base image is pinned | `test/scripts/dockerfile.test.ts` | `base image by digest, equal to the runner in compose.yaml` |
| `supply-chain` | The job with rights on the repository runs no code of the PR | `test/scripts/guard-workflow.test.ts` | `runs its script from the checkout of the base SHA`; `does not check out the PR and keeps no credentials`; `installs nothing from the PR`; `the workflow runs only on pull_request_target` |
| `review-of-risk-work` | A helper approves no spec | `test/hooks/rolhek-beslisroute.test.ts` | `%s sets a spec to goedgekeurd itself, without authority: refused` |
| `review-of-risk-work` | No bare close of a review conversation | `test/hooks/rolhek-gesprekken-sluiten.test.ts` | `botgesprekken-sluiten/AC-9: %s: the main session gets a deny with the existing reason` |
| `review-of-risk-work` | A helper approves no spec with an English status either | `test/hooks/expand-security.test.ts` | `english-conversion-expand/AC-4: a developer writing %s to %s is refused as the Dutch pair is`; `english-conversion-expand/AC-6: a new built status line is refused like a new gebouwd line` |
| `review-of-risk-work` | The owner lands a changed spec status | `test/scripts/merge-specstatus.test.ts` | `agent-samenvoegen/AC-12: app, only a spec with +status: goedgekeurd gives exactly the spec reason` |
| `agent-boundaries` | Forged owner decisions | `test/hooks/authority.test.ts` | `local approval without a trusted decision gives no evidence` |
| `agent-boundaries` | The hooks that run come from `main` | `test/hooks/hooks-van-main.test.ts` | `2: an uncommitted change and a change committed on the branch to rails/hooks are ignored`; `A: a local refs/remotes/origin/main with other hooks does not win over the remote`; `C: %s: the loader unpacks again and runs the real version from main` |
| `agent-boundaries` | The role gate reads its rules from the trusted base | `test/hooks/vertrouwde-basis-anker.test.ts` | `A5: a set but $naam anchor: exit 2 and no fallback to the valid gates.json in the worktree`; `A5: a forged gates.json object under the anchor: exit 2` |
| `agent-boundaries` | A branch cannot switch maintenance mode on | `test/hooks/rolhek-onderhoud.test.ts` | `B2: off when the key is only in the worktree gates.json (origin/main does not have it)` |
| `agent-boundaries` | No moving of `origin/main` | `test/hooks/rolhek-vertrouwde-basis.test.ts` | `forbidden: $name` |
| `agent-boundaries` | Also not through the environment | `test/hooks/rolhek-vertrouwde-basis-env.test.ts` | `forbidden for every role: $name` |
| `agent-boundaries` | No write in `.git` | `test/hooks/rolhek-git-map.test.ts` | `role %s: Write on .git/config gives a deny` |
| `agent-boundaries` | No write in self-loading files | `test/hooks/rolhek-zelfladend.test.ts` | `tee .git/config is deny` |
| `agent-boundaries` | A full program path escapes nothing | `test/hooks/rolhek-volledig-pad.test.ts` | `developer: /bin/rm of an existing test → deny` |
| `agent-boundaries` | No move of `main` through `gh api`, no file write through MCP | `test/hooks/rolhek-netwerkvorm.test.ts` | `cloud-netwerkvorm/AC-13 deny with deleting or moving main for every role: %s`; `cloud-netwerkvorm/AC-8 %s: main session ask, subagent deny, with the reason` |
| `agent-boundaries` | No existing test disappears | `test/hooks/rolhek-schrijfgaten.test.ts` | `%s: rm and mv of the test file are deny`; `%s: a Write that removes test cases is deny` |
| `agent-boundaries` | The developer changes no existing test | `test/hooks/rolhek-nieuwe-test.test.ts` | `developer Edit stays a deny with "is an existing test"` |
| `agent-boundaries` | A skipped or commented test counts as removed | `test/hooks/testteller.test.ts` | `testteller: test( to test.skip( is a skip`; `testteller: a case replaced by a comment is a removal` |
| `agent-boundaries` | Configuration of the checks is a gate | `test/hooks/rolhek-railgaten.test.ts` | `%s: developer deny, main session ask` |
| `agent-boundaries` | The reviewer only reads | `test/hooks/rolhek-reviewer-opties.test.ts` | `refused: %s` |
| `agent-boundaries` | A committed migration stays closed | `test/hooks/rolhek-migratie-basis.test.ts` | `developer Edit on a migration of main after checkout --orphan: deny for a committed migration` |
| `agent-boundaries` | The path corpus runs | `test/hooks/rolhek-padcorpus-vooraf.test.ts` | `%s` |
| `agent-boundaries` | No verdict weaker than on `main` | `test/hooks/shell-lezer-differentieel.test.ts` | `rolhek-leerpunten/AC-1: verdict per row, wrapper and role no weaker than on origin/main: $naam` |
| `agent-boundaries` | The role gate is registered and fails closed | `test/hooks/rolhek-script.test.ts` | `forbidden: exit 2 with the reason on stderr`; `broken input: fails closed (exit 2)`; `.claude/settings.json registers the role gate for Edit, Write and Bash` |
| `agent-boundaries` | A crash of the role gate blocks | `test/hooks/rolhek-dicht-settings.test.ts` | `rolhek-dicht/AC-1: the PreToolUse entry of the role gate has onFailure "block" on hooks[0]` |
| `agent-boundaries` | A branch gives itself no runner permission | `test/hooks/runner-authority.test.ts` | `a local autoRunner forgery (%s) gives no permission when main is false` |
| `agent-boundaries` | Deny rules for `gh api` | `test/rails/gh-api-deny.test.ts` | `agent-recepten/AC-9: covered by a deny rule: %s` |
| `agent-boundaries` | Core is closed in an app | `test/rails/check-core.test.ts` | `a commit that changes src/core fails`; `an unreadable template/main fails closed` |
| `agent-boundaries` | No new lint suppression | `test/rails/onderdrukkingen-ratchet.test.ts` | `onderdrukkingen-ratchet/AC-1 a rise in the worktree against origin/main is red` |
| `agent-boundaries` | The cage shields | `test/scripts/kooi.test.ts` | `without bubblewrap nothing runs and the message names the fix`; `truncating and renaming outside the worktree leave every canary file intact`; `no capabilities, no sysctl or /sys, no network, no home directory` |
| `agent-boundaries` | The runner refuses changed host code | `test/scripts/runner-guard.test.ts` | `committed change in scripts/ relative to origin/main: exit 1, docker not reached` |
| `agent-boundaries` | The runner uses the real `main` | `test/scripts/runner-trusted-base.test.ts` | `local origin/main bent to a commit with changed compose.yaml: still refused` |
| `agent-boundaries` | No migration on another database by an agent | `test/scripts/db-migrate.test.ts` | `production-database-guard/AC-7 a refused value never starts dbmate: $label`; `production-database-guard/AC-9 %s on another host is refused without a question` |
| `agent-boundaries` | A branch cannot change the path table of an app | `test/hooks/app-padtabel-anker.test.ts` | `app-padtabel/AC-8: an app file only in the worktree does not count`; `app-padtabel/AC-8: a forged app object in the anchor makes the role gate fail closed (exit 2)` |
| `agent-boundaries` | A planted `.git/commondir` does not redirect the hooks | `test/hooks/laden-commondir.test.ts` | `symlink as .git/commondir fails closed (rolhek and session-start)` |
| `agent-boundaries` | A glob does not hide a protected path | `test/hooks/shell-glob-klasse-bash.test.ts` | `$naam: every raw word that bash matches is deny for the developer` |
| `agent-boundaries` | `docs/template` is closed in an app too | `test/rails/check-core-zones.test.ts` | `templateregime/AC-8 an app change outside both zones is green, and an app change in docs/template fails with the zone in the message` |
| `agent-boundaries` | Core does not go back | `test/rails/check-core-downgrade.test.ts` | `an older trusted template merge may not roll back the installed core` |
| `agent-boundaries` | No bypass of the trusted base of the runner through git settings | `test/scripts/runner-trusted-base-bypass.test.ts` | `1. GIT_CONFIG_COUNT with url.<nep>.insteadOf to a second remote with another main: refused`; `2. GIT_DIR to another repo with its own origin: ignored or failed closed`; `3. git replace <main> <HEAD>: the runner still sees the changed compose.yaml`; `core.sshCommand in $HOME/.gitconfig: the runner does not reach docker` |
| `agent-boundaries` | No host file outside the repository | `test/scripts/runner-host-files.test.ts` | `(b) a host file committed in the base that is a symlink: stops with the literal message` |
| `agent-boundaries` | The snapshot writes nowhere else | `test/scripts/snapshot-symlink.test.ts` | `a symlinked target file: refused, the file behind it stays untouched` |
| `data-access` | The server entry imports no database module | `test/rails/eslint-server-db.test.ts` | `create-server/AC-11: an import of $name fails` |
| `data-access` | The server composition imports no database module | `test/rails/create-server-compose-imports.test.ts` | `create-server/AC-9: src/core/api/server/compose.ts exists and imports no database module` |

Every file in these two tables becomes a floor file: `pnpm pr:merge` leaves each change to it to the owner, also an added
test. In the template the owner already lands every test path; the temporary exception of R-REPO-01 no longer covers these.

A test in those three folders that is not on the floor list is not thereby free to go: candidate 10 still checks each one
under V5.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The same file under two outcomes | allowed; each entry is checked on its own | n/a |
| A title from `test.each` with `%s` or `$name` | listed as the literal template string; it matches literally | n/a |
| `test.skip('<title>'`, `xit('<title>'` or the test inside `describe.skip(…)` | the title counts as missing | n/a |
| `test.skipIf(cond)('<title>'` or `.runIf(…)` | present: a capability skip still runs in CI (OV-3) | n/a |
| A title inside a template literal with `${…}` | not supported: list a plain title instead | n/a |
| A title with an escaped quote (`'it\'s'`) | compared on the cooked value (`it's`) | n/a |
| A row name inside a `test.each` table, not a call title | not a title: list the `test.each` title instead | n/a |
| An integration file (`*.int.test.ts`) | listed like any other file; the guard checks that it and the title exist, not that it passes (that is `pnpm test:db`) | n/a |
| A row is removed from a listed `test.each` table (a `rails/fetch` case, a role in the write-rights table) | not caught here: the title stays. `guard files touched` in the review package shows the drop in rows (spec `guard-shrink`); the judgement is up to the review. For the layer rules `every rule has at least one fixture that fails` reads the fixture folder, not the table: it only proves that each rule still in the config fires, so a removed row or rule is up to the review too | n/a |
| A pgTAP file (`db/tests/*.sql`) | only the file is checked (OV-4); a deleted assertion inside it is not caught here; `guard files touched` shows the drop (spec `guard-shrink`) | n/a |
| `floor-list.test.ts` itself is deleted | not caught by this ticket; `pnpm check:floor` (spec floor-gate) catches it as a drop | n/a |
| A tagged-template `test.each` (`` test.each`…`('<title>' ``) | not read: the title counts as missing (red, never silently green); list another title | n/a |
| `test.skipIf(true)('<title>'` with a literal condition | present, like any conditional skip (OV-3) | n/a |
| `ctx.skip()` or a bare `skip(` at run time inside a listed test | not caught (no static form); the skip reporter makes a skipped test red in CI (`test/setup/skip-reporter.ts`) | n/a |
| The same title twice in one file, or a listed `describe` title whose tests are deleted | not caught: titles count per file. Prefer a unique `test`/`it` title when choosing an entry | n/a |
| A title is renamed (for example by the English conversion) | red until the same PR updates `.kit/floor.json`; the owner lands it | n/a |
| `.kit/floor.json` is deleted | the test is red (read error), not silently green | n/a |

## Also affects

For the outcomes `agent-boundaries` and `data-access` (ticket 32, one build PR): `scripts/kit/floor.mjs`
(`FLOOR_OUTCOMES`), `.kit/floor.json`, `scripts/kit/floor-gate.mjs` (spec floor-gate AC-8), plan
`docs/plans/backlog/framework-refactor.md` §1 goal 3 (names the ten outcomes), the ticket
`docs/plans/backlog/framework-refactor-tickets/32-floor-scope-agents-data-access.md` (first three checkboxes; the
fourth follows with spec production-database-guard, in its own PR with the two rows it adds to AC-4) and a changelog fragment in `docs/template-changelog.d/`. `docs/how-it-works.md` and `docs/vision.md`
name no outcome or number and stay as they are.

For the gaps (ticket 40, one build PR): `.kit/floor.json`, `scripts/kit/floor.mjs` (`VLOER_EIGEN`, spec agent-samenvoegen
AC-14; the budget exemption of floor-gate AC-6 keeps its four files, so growth of the landing script still counts, except the floor paths that moved to `floor.mjs`), the
ticket `docs/plans/backlog/framework-refactor-tickets/40-floor-gaps.md` (checkboxes), the row on the floor list in plan
`docs/plans/backlog/framework-refactor.md` §2, and a changelog fragment in `docs/template-changelog.d/`.

For the list itself (ticket 08): `docs/how-it-works.md` (the Floor row: no longer "not built yet"), the ticket
`docs/plans/backlog/framework-refactor-tickets/08-floor-list.md` (checkboxes). Ticket 09 (`pr:merge` refuses floor
files) and ticket 24 (CI and `pr-merge` check that the list loses no entry) import `scripts/kit/floor.mjs` (and,
when they read titles, `scripts/kit/floor-tests.mjs`). A rename of test titles, for example by the English-conversion
tooling (specs `english-conversion-strings`, `english-conversion-tools`), turns this test red: such a PR updates
`.kit/floor.json` too, and the owner lands it. `pnpm check:budget` counts neither the floor files nor the files the list names (spec floor-gate AC-6, spec budget-per-pr).

## Out of scope

- The CI check and the `pr-merge` check that the floor list loses no entry against `main` (ticket 24); lesson #1521
  closes only with that ticket.
- Refusing a PR that touches a floor file in `pr:merge` (ticket 09).
- The vision page, `check:budget` blocking and the roadmap's Now (rest of stage C, ticket 24).
- Proving that a listed test passes: that stays with `pnpm test:unit`, `pnpm test:db` and CI.
- Agent access to production data outside the database scripts (an own script, a provider login, a dump, a tunnel):
  `agent-boundaries` claims only what spec production-database-guard builds, and that spec names what it does not stop.
- A gap found while choosing the list, with no test today: a dedicated "no self-review" test.
- Comparing the rows inside a listed corpus or table with the base (ticket 43) and showing what shrank (ticket 48).

## Test plan

Fixture tests in `test/rails/floor-list.test.ts` for AC-1 (missing, extra and misordered outcome, unknown top-level key,
`$comment` allowed, empty list, bad path, file twice in one outcome, duplicate title, `.ts` entry without titles, `.sql`
entry with titles, valid list) and AC-2 (missing file, `.sql` file present, missing title, title through `.each`,
`.skip`, `.todo`, `.fixme`, `.fails`, `xit`, enclosing `describe.skip`, `.skipIf` present, regex characters, escaped
quote, a string that is not a call title, valid list); AC-3 runs both functions on the real file and tree. The tester writes the test first (risk work, R-WORK-04); it is red until `scripts/kit/floor.mjs` and
`.kit/floor.json` exist. The PR lists the floor tests per outcome.

For the ten outcomes the tester changes these existing tests (R-TEST-02, reason: AC-1 now has ten outcomes) and adds the
AC-4 test:

- `test/rails/floor-list.test.ts`: the constant `ORDER` gets the two names, and `floor-list/AC-1: the outcome keys are
  the eight outcomes in order` becomes `… the ten outcomes in order`.
- `test/rails/floor-gate.test.ts`: the constant `ORDER` gets the two names (spec floor-gate, Test plan).
- `test/datapad/with-user.int.test.ts`: only the title from AC-4 changes.
- With spec production-database-guard: `AC4_FILES` in `test/rails/floor-list.test.ts` gets its two test files.

For the gaps (ticket 40) the tester adds the AC-5, AC-6 and AC-7 tests and the new cases of agent-samenvoegen/AC-14 first.
The main session changes these existing tests (R-TEST-02, reason: ticket 40): the body of the supply-chain test (AC-8, the
title stays), and the loop over `BASH_ROWS` in `test/starter/guard.test.ts` (only its form).

Unchanged: `test/rails/budget.test.ts` (`floorList`) and `test/rails/budget-lessons.test.ts` (`OUTCOMES`) repeat the eight
names, but feed only `scripts/kit/budget.mjs`, which checks no shape.

None of these titles leaves the floor list of `main` (the supply-chain title stays), so no `Floor-drop:` line is needed.

## Open questions

- **OV-1 ✅ decided** — Route: full, risk work, separate tester, no architect (owner, 2026-12-19).
- **OV-2 ✅ decided** — Granularity: file plus test titles, not only files (owner, 2026-12-19).
- **OV-3 ✅ decided** — A conditional skip (`skipIf`, `runIf`) keeps a floor test present; only an unconditional skip
  counts as missing (owner, 2026-12-19).
- **OV-4 ✅ decided** — pgTAP files: only the file is checked, no titles; titles per assertion can follow later
  (owner, 2026-12-19).
- **OV-5 ✅ decided** — Two more outcomes: agent boundaries (what an agent may do with `gh` and git, and the write rights
  per role) and data access (how the app talks to the server and the database). The owner accepted these two on
  2026-12-22 (ticket 32), named in words. The key names `agent-boundaries` and `data-access` and their place after the
  eight are proposed here; the owner confirms them by landing the PR.
