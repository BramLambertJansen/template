---
status: approved
namespace: app-landing-floor
---

# An agent in an app cannot land a PR that weakens a protection

Ticket 56 of the plan `framework-refactor` (P3; `docs/plans/backlog/app-updates.md` §4 and §6). Ultra: the landing script is a safeguard. A separate tester writes the tests first; spec and build are one PR, which the owner lands. No new ADR: the design stands in `app-updates.md`, and the one open choice is decided in OV-1.

## Goal

In an app `pnpm pr:merge` refuses a PR that touches a file of the kit, a shared file, the security lists or the roles, or that removes or renames a test, so that the owner lands it.

Words: the **card** is `.kit/owned.json`, the birth card of [app-knows-its-kit](app-knows-its-kit.md). A **kit file** is a key of its `kitFiles`. The **script** is `starter/scripts/kit/pr-merge.mjs`; its **floor** is the list `FLOOR` there. The **tip** is the commit of `main` that the script already reads `CODEOWNERS` from.

## Roles and who sees what

| Who | What |
|---|---|
| Main session in an app | gets one line per reason and leaves the PR to the owner |
| Owner of the app | lands these PRs in the GitHub UI, also an ordinary added row in a security list (OV-1) |

The script stops mistakes and is no boundary (`starter/docs/landing-boundary.md`, "Remaining risk").

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route. The script prints reasons under `No merge:` and exits 1, as now. The new ones, verbatim, with up to five names as `named()` writes them:

| Situation | Reason |
|---|---|
| A kit file | `touches a file of the kit (<names>): the owner lands it` |
| A test removed or renamed | `removes or renames a test (<names>): the owner lands it`, with the old names |
| The card is unusable | `the birth card on main (.kit/owned.json) cannot be read or names no file of the kit: the owner lands it` |

## Integration

n/a — no new service. One more read through the GitHub contents API that the script already uses: `repos/<repo>/contents/.kit/owned.json?ref=<tip>`.

## Copy the shape of

- `scripts/kit/pr-merge.mjs` — `isTestFile()` and `removedTest()`: which names are tests. Here every rename of a test counts, also to another test name.
- `starter/scripts/kit/pr-merge.mjs` — `pathReasons()`: how it reads a file on the tip, reads all pages of the file list and refuses when it cannot.

## Reuse and UX

No screen.

**Kit files.** For each kit file the script makes a pattern with `patternRegex('/' + key)` and tests every path of the PR, also a previous name. So capitals make no difference, exactly as for the floor. The script parses the card itself: it cannot import `kit-card.mjs`, which does not stand next to it in this repository. AC-6 ties the two.

**Floor.** It gains `/.kit/`, `/src/core/`, `/scripts/kit/` (in place of `/scripts/kit/pr-merge.mjs`), `/rails/`, `/db/init/`, `/src/shared/roles.ts`, `/src/shared/account.ts` and `/src/web/lib/account.ts` (these two register the account module, spec account-module), `/test/security/app/` and `/db/tests/app/`. The folders of the kit are there because the card does not name a **new** file in them. The four shared files (`package.json`, `pnpm-workspace.yaml`, `osv-scanner.toml`, `.github/ruleset.json` (example)) are in the floor already; the card does not list them.

**Tests.** A path is a test when its last part holds `.test.` or `.spec.`, or when it is a `.sql` or `.psql` file below `db/tests/`; capitals make no difference. That covers what Vitest (`vitest.config.ts`), Playwright (`playwright.config.ts`, `playwright.smoke.config.ts`) and pg_prove (`compose.yaml`) run, and the row files that pgTAP reads. The script looks at the `status` that GitHub gives per file:

| `status` | Result |
|---|---|
| `removed` | refused when the path is a test |
| `renamed` | refused when the previous name is a test; without a previous name the file list counts as unreadable |
| `added`, `modified`, `changed`, `copied`, `unchanged` | no reason from this rule |
| anything else, or none | the file list counts as unreadable: the existing reason for that |

**Order.** Owner path, kit file (or the card), test. The reasons stand next to each other: a file can be in more than one. An unreadable file list or `CODEOWNERS` gives only the existing reason, whatever the card is.

## Acceptance criteria

All in the script are judged through `judgeMerge()` with a fake `api`, for a PR that otherwise meets every condition. "No reason" means an empty list.

- **app-landing-floor/AC-1** — Given a PR that changes `eslint.config.js`, a kit file that neither the floor nor `CODEOWNERS` names, then the only reason is `touches a file of the kit (eslint.config.js): the owner lands it`. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-2** — Given a PR that renames the kit file `vitest.config.ts` to `own.config.ts`, then the reason of a kit file names `vitest.config.ts`. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-3** — Given a kit file in another spelling (`ESLint.config.js`, and `e\u017Flint.config.js` with the long s), then it is refused as a kit file; `eslint.config.js.md`, `docs/Dockerfile` (with `Dockerfile` as a kit file) and a file that only `seedFiles` names have no reason. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-4** — The card is asked at the same commit as `CODEOWNERS`, the tip, and at no other ref. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-5** — Given a card that cannot be read, is empty, is no JSON, is no object, or whose `kitFiles` is missing, `null`, a list, a text or empty, then the reason of the unusable card is given each time, for a PR that touches nothing protected; with an owner path in the PR both reasons are given. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-6** — Given a card written by `cardText()` of `scripts/kit/kit-card.mjs` with files of all four classes, then each file of the class kit outside the floor is refused as a kit file, each one of the class seed or generated outside the floor has no reason, and each shared file (class merged) has only the reason of an owner path. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-7** — Given a `CODEOWNERS` without patterns and a card that does not name them, then `.kit/new.json`, `src/core/api/new.ts` (example), `scripts/kit/new.mjs` (example), `rails/new.mjs` (example), `db/init/03-new.sql` (example), `src/shared/roles.ts`, `src/shared/account.ts`, `src/web/lib/account.ts`, `test/security/app/resources.ts`, `test/security/app/new.ts` (example), `db/tests/app/security.psql` and `db/tests/app/new.psql` (example), and a new file in `src/core/` with a line break in its name, are each refused as an owner path. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-8** — The shipped `CODEOWNERS` matches the paths of AC-7 by itself, without the floor. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-9** — Given a PR that removes `src/api/a.test.ts` (example), `src/api/b.Test.ts` (example), `src/web/a.test.tsx` (example), `test/api/a.int.test.ts` (example), `e2e/a.spec.ts` (example), `e2e/a.smoke.spec.ts` (example), `db/tests/notes.sql` (example), `DB/Tests/notes.SQL`, `db/tests/sub/rows.psql` (example), or a `.sql` file there with a line break in its name, then each is refused with the reason for a test and its name. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-10** — Given a PR that renames `src/api/a.test.ts` (example) to `src/api/b.test.ts` (example), to `src/api/a.ts` (example) or to `test/api/a.test.ts` (example), then each is refused with the reason for a test and the old name. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-11** — No reason for a test that is `added`, `modified`, `changed`, `copied` or `unchanged`, for `src/api/a.ts` (example) when it is removed or renamed, for `src/api/a.ts` (example) renamed to `src/api/a.test.ts` (example), or for a removed file whose name only looks like a test, such as `src/latest.ts` (example) or `src/db/tests/x.sql` (example). Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-12** — Given a file without `status`, with a status that is no text or not in the table, or with `renamed` and no previous name, then the only reason is `the files of the PR or CODEOWNERS on main cannot be read: the owner lands it`. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-13** — Given a PR that touches `package.json` and `eslint.config.js` and removes `src/api/a.test.ts` (example), then the reasons are those of the owner path, the kit file and the test, in that order. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-14** — `starter/docs/landing-boundary.md` has the texts of "Also affects", and its list of the fixed floor names every entry of `FLOOR`, without the leading `/` or `/**/`. Test: `test/starter/landing-floor.test.ts`
- **app-landing-floor/AC-15** — `starter/docs/golden-path.md` has the sentence of "Also affects" about who lands the security lists. Test: `test/starter/landing-floor.test.ts`

## Edge cases

| Situation | Behaviour | AC |
|---|---|---|
| The card on `main` is broken | every PR goes to the owner until it is repaired ("When check:kit is broken on main") | 5 |
| A kit release or update PR | touches kit files, so it is the owner's, whatever its branch is called | 1 |
| `pnpm new:resource` prints rows for the security lists, which the tester places | the owner lands it; the same PR has a migration and permissions, so it was already theirs | 7 |
| An app has an older `CODEOWNERS`, which an update does not replace | the floor holds by itself | 7 |
| A test is moved, or renamed together with its feature | refused: the script does not judge why | 10 |
| A test stays but tests less | not seen; the reviewer looks at it, and the page for the owner says so | 14 |

## Also affects

**`starter/scripts/kit/pr-merge.mjs`.** The rules above, and its head comment: the conditions name the kit files of the card and removed or renamed tests. `gh()`, `git()` and `main()` stay as they are.

**`starter/github/CODEOWNERS`.** Lines with `@OWNER` for each new floor entry; `/scripts/kit/` replaces `/scripts/kit/pr-merge.mjs`. The lines below `src/core/` stay, as they name what is there. In the header the sentence about the merge script becomes:

```text
# The merge script reads this file on main and refuses a PR that touches any of these paths, plus a fixed floor
# of its own: FLOOR in scripts/kit/pr-merge.mjs. Every floor entry must also be a line here. It also refuses a PR that
# touches a file of the kit (.kit/owned.json on main) or removes or renames a test.
```

**`starter/docs/landing-boundary.md`.**

- "Owner lands": the paths become `migrations, src/shared/permissions.ts, src/shared/roles.ts, the registration of the account module (src/shared/account.ts, src/web/lib/account.ts), auth, integrations, money paths, the security lists of the app (test/security/app/, db/tests/app/), the style book (docs/design/style-book.md), the folders of the kit (.kit/, src/core/, scripts/kit/, rails/, db/init/),` and then the present list from `package.json` on, which ends in "`docs/app-skills/**` and the ruleset setup". Each path is a code span. After the sentence about Renovate comes: `So does an ordinary added row in a security list, such as one for a new resource.`
- A new item after it: `- **Owner lands too:** every PR that touches another file of the kit, or that removes or renames a test. The merge script sees both.`
- "Remaining risk" gains two items:
  - `6. The tests of the app itself are guarded by the merge script only, not by CI: a red check would stop the owner too. The script sees a test that is removed or renamed, not one that stays and tests less. The reviewer looks at that.`
  - `7. In a public repository where check:kit does not start, the merge script is the only guard on the files of the kit. It does not see an own config that hides one of them, such as an eslint.config.js in a folder: the owner looks for those.` (`check:kit` is a code span)
- "When check:kit does not start", step 3: `Nothing then guards the files of the kit.` becomes `Then only the merge script guards the files of the kit, and nothing sees an own config that hides one of them.`
- "The merge script": the list of the fixed floor names every entry of `FLOOR`; "both scripts" becomes `scripts/kit/` and the ruleset script beside it. The last item of the list becomes the third of these:
  - `a changed file (or the old name of a rename) is a file of the kit: a key of kitFiles in .kit/owned.json on the tip of main. Capitals make no difference;` (`kitFiles`, `.kit/owned.json` and `main` are code spans)
  - `a test is removed or renamed, also to another test name: a name with .test. or .spec., or a .sql or .psql file in db/tests/;` (the names are code spans)
  - `the file list, CODEOWNERS or .kit/owned.json cannot be read, the list is incomplete (GitHub caps it at 3000 files), or .kit/owned.json names no file of the kit.` (`.kit/owned.json` is a code span)
- The line about the tests also names `test/starter/landing-floor.test.ts`.

**`starter/docs/golden-path.md`,** "New resource" step 2, after "the kit files in `db/tests` are not edited.": `` The owner lands every change in `db/tests/app/` and `test/security/app/`. ``

**No change in the five files that an app loads each session.** "Merging" in `starter/CLAUDE.kit.md` stays true: it says when the main session may land and leaves the paths to `CODEOWNERS`. It does not name kit files outside the floor or removed tests: the four bytes left there do not hold it, and the script says it when it refuses. `starter/.claude/skills/deliver/landing.md` points to the boundary page for what the script refuses.

**Existing tests that change,** because the behaviour does:

| Test | Change | Why |
|---|---|---|
| `test/starter/landing-boundary.test.ts` | the fake `api` serves a card and a `status` per file; the item of the rename gets `status: 'renamed'`, the broken file items get `status: 'modified'`, so that they are still refused for their name | the script now reads both |
| `test/starter/landing-release.test.ts` | the fake `api` serves a card and a `status`; the file of the PR is `src/api/routes/notes.ts` (example) instead of `src/core/shared/money.ts` | that file is now on an owner path |

No expected outcome in them changes. The two tests over `FLOOR` cover the new entries by themselves.

**Living specs and plan.** starter-release/AC-36, check-kit-shared/AC-50 and app-extensions/AC-15 to AC-17 stay true. The main session updates these sentences:

| Place | New text |
|---|---|
| `kit-and-app-parts.md`, "Landing in an app": the whole item after its bold start | `the landing script of the starter refuses every PR on these two files, also an ordinary added row ([app-landing-floor](app-landing-floor.md)). It stops mistakes and is no boundary: an agent can edit its copy.` |
| `kit-and-app-parts.md`, "Ticket 56" | `the landing floor of an app names src/shared/permissions.ts, src/shared/roles.ts and the whole folders db/tests/app/ and test/security/app/.` |
| `starter-release.md`, "the owner lands it" for a release branch | the reason given (a release with only `src/core` touches no owner path) becomes: the floor refuses such a release too since ticket 56; the rule on the branch name gives the clearer reason |
| `check-kit.md`, step 5 | the script there refuses `the owner paths, the files of the kit, a removed or renamed test and a branch release/template-v…` |
| `check-kit-shared.md`, "All shared files" | `The rest of that list is ticket 56.` becomes `The rest of that list is in [app-landing-floor](app-landing-floor.md).` |
| `docs/plans/backlog/app-updates.md` §6 | the item about rows: the script refuses every change in the app part of the security lists, whole files, and reads no rows |
| ticket 56 and its row in the `README.md` there | the boxes, and the status with the PR |

**Changelog.** A fragment of kind `changed`, with a note for an update: add the new lines to your own `.github/CODEOWNERS`, because an update leaves that file alone; the script refuses without them too.

**Checks.** The tests above, `typecheck`, `lint`, `pnpm ratchet`. No migration, `security definer`, policy or permission changes.

## Out of scope

- How the script starts other programs and finds the repository.
- Judging rows in the security lists, or the content of a test.
- A check in CI for the tests of the app: it would stop the owner as well.
- The landing script of this repository, `scripts/kit/pr-merge.mjs`.
- `docs/app-skills/`, `CLAUDE.app.md` and `osv-scanner.toml`: done in tickets 57 and 55.

## Test plan

- The tester writes `test/starter/landing-floor.test.ts` and the changes in the two existing files before the build; the tests of AC-1 to AC-15 fail on their assertion first, except AC-4 on "no other ref" and AC-11, which guard against refusing too much.
- During the build: `pnpm exec vitest run test/starter`, then `typecheck`, `lint` and `pnpm ratchet`.
- After the kit release that brings this, in the starter: the proof under "Setup" in the boundary page, with a PR that removes a test: `pnpm pr:merge` names that reason. Close the PR afterwards.

## Open questions

- **OV-1 ✅ decided** — The owner lands every change in the security lists, also an ordinary added row such as one from `pnpm new:resource` (owner, 26 December 2026). So whole files are owner paths and the script reads no rows.
