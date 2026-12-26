# 51: Kit part and app part in shared files

**What to build:** files that both sides fill are split, so an app never edits a kit file and an update never misses its place in an app file.

**Blocked by:** 40, 49, 52 (where the kit part lives in core); all done

**Lands:** the owner (tests, `starter/**`). Risk work (R-WORK-04): spec first, a separate tester

**Status:** in progress; on main are rights, error codes, limits and texts (#1733), the database lists (#1737), the security suite (#1766) and the web part (#1776). The last part, 4b (kit tests on theme and home page, end proof), is built and the owner lands it

**Source:** `../app-updates.md` §4; spec `account-module` ("Kit part of the registers") for where the kit part lives in core. It needs `overrideTexts`, the kit
table with grants in `definePermissions` and the two-part error codes and limits from this ticket

- [ ] Every row of the table in §4 has a kit part and an app part, except the entries of the account code, which follow in 53 and 54. Behaviour, texts and
      permissions stay the same. The entries of `/design-system`, such as its permission, belong to the kit part
- [ ] A duplicate key between the two parts is an error; only a text may be overridden. An app row in an exception list that names a kit table or kit
      function is an error too
- [ ] The app rows of the pgTAP lists are in `db/tests/app/`, read with `\ir`. First show that this works through `pg_prove`; `check-policies.mjs` reads
      that directory too
- [ ] `pnpm new:resource`, the golden path and the starter skills write to the app part only; a test runs the generator in an assembled app and finds zero
      changed kit files
- [ ] In an assembled app, each with zero changed kit files: one own job function and one own table with a purge period are green in `test:db`; an own role,
      added by the golden path, is green in the permission tests and the security suite; own texts on kit screens are green in unit and e2e
- [ ] The spec says whether `better_auth_allowlist` in `db/tests/invarianten.sql` gets an app part or goes by a lesson
- [ ] An app component with its own example is green in `check:catalogus` and changes zero kit files
- [ ] `eslint-suppressions.json` in the starter has no entries for factory files
- [ ] A new kit component keeps `check:catalogus` green without a change in an app file
- [ ] A kit test stays green when an app replaces its home page or theme. Ticket 49 counts imports only; `test/ui/` and `e2e/` also read app files or
      expect their content: `semantische-tokens*`, `componenttokens`, `contrast*`, `e2e/app-thema.spec.ts`, `e2e/design-system.spec.ts`,
      `e2e/design-system-coverage.spec.ts`, `e2e/schillen.spec.ts`. `e2e/shell.spec.ts` and
      `e2e/offline-en-print.spec.ts` test the kit's shell through the dashboard and are seed for that reason; the kit gets its own check on `/design-system`
- [ ] One topic per PR: web, `src/shared` with `src/api`, database lists, security suite
