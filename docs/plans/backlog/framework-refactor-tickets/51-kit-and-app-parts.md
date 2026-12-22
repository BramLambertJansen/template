# 51: Kit part and app part in shared files

**What to build:** files that both sides fill are split, so an app never edits a kit file and an update never misses its place in an app file.

**Blocked by:** 40, 42, 49

**Lands:** the owner (tests, `starter/**`). Risk work (R-WORK-04): spec first, a separate tester

**Status:** waits

**Source:** `../app-updates.md` §4

- [ ] Every row of the table in §4 has a kit part and an app part, except the entries of the account code, which follow in 53 and 54. Behaviour, texts and
      permissions stay the same. The entries of `/design-system`, such as its permission, belong to the kit part
- [ ] A duplicate key between the two parts is an error; only a text may be overridden
- [ ] The app rows of the pgTAP lists are in `db/tests/app/`, read with `\ir`. First show that this works through `pg_prove`; `check-policies.mjs` reads
      that directory too
- [ ] `pnpm new:resource`, the golden path and the starter skills write to the app part only; a test runs the generator in an assembled app and finds zero
      changed kit files
- [ ] An app component with its own example is green in `check:catalogus` and changes zero kit files
- [ ] `eslint-suppressions.json` in the starter has no entries for factory files
- [ ] A new kit component keeps `check:catalogus` green without a change in an app file
- [ ] One topic per PR: web, `src/shared` with `src/api`, database lists, security suite
