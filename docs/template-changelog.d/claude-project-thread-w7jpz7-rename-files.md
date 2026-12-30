---
kind: changed
---

- Every file, script, flag, configuration key, environment variable and rate limit of the kit has an English name (spec
  `english-conversion-names`). What a user reads on the screen does not change. The table under "When updating" names the
  ones an app can use.
- The scripts of the kit take English flags, subcommands and values. The Dutch ones still work and go in a later release.
- In `.claude/gates.app.json` both the Dutch and the English key names are read. The Dutch ones go in a later release.

### When updating

- Delete these eight old seed files after the update, and take over your own changes in the new ones: the update adds the
  new files but never removes a file of the app.
  `e2e/offline-en-print.spec.ts` is `offline-and-print.spec.ts`;
  in `src/web/copy/`: `eigen-account.test.ts` is `own-account.test.ts`, `woordenlijst.test.ts` is `word-list.test.ts`;
  in `src/web/features/layout/`: `build-info-pad.test.ts` is `build-info-path.test.ts`, `schil-voorbeeld.ts` is
  `shell-example.ts`, `schil-voorbeeld.test.ts` is `shell-example.test.ts`, `twee-schillen.test.tsx` is
  `two-shells.test.tsx`;
  in `src/web/ui/`: `toast-plek.test.tsx` is `toast-place.test.tsx`.
- Import the shell example from `shell-example` in your own layout and design-system route.
- Change `rateLimit` in your contracts and the keys of `RATE_LIMITS`: `lezen` is `read`, `schrijven` is `write`, `duur` is
  `expensive`. The type check fails until then. The counters of a running window start again once.
- Change the imports of renamed test helpers. In `test/security/`: `controles.ts` is `checks.ts`, `hulp.ts` is
  `helpers.ts`, `probe-eigenaar.ts` is `probe-owner.ts`. In `test/setup/`: `vermogen.ts` is `capability.ts`,
  and `vermogen('kooi')` is `capability('cage')`. In
  `e2e/support/`: `app-thema.ts` is `app-theme.ts`, `eigen-account.ts` is `own-account.ts`. The type check fails until then.
- Move your own files from `docs/ontwerp/` to `docs/design/`.
- Replace old names in your own docs, scripts and CI. In `docs/`: `gouden-pad.md` is `golden-path.md`,
  `operations/achtergrondtaken.md` is `operations/background-jobs.md`, `operations/eerste-admin.md` is
  `operations/first-admin.md`, `operations/rollen.md` is `operations/roles.md`. In `scripts/`: `poorten.mjs` is `ports.mjs`.
  In `scripts/kit/`: `basis.mjs` is `base.mjs`, `catalogus.mjs` is `catalog.mjs`, `geheugen.mjs` is `memory.mjs`,
  `kooi.mjs` is `cage.mjs`, `main-achterstand.mjs` is `behind-main.mjs`, `migratie-volgorde.mjs` is `migration-order.mjs`,
  `ontwerp-meten.mjs` is `measure-design.mjs`.
- Use the new `pnpm` scripts: `check:catalogus` is `check:catalog`, `issue:leerpunt` is `issue:lesson`. The update takes the
  old ones out of `package.json`.
- `pnpm new:resource <name> --roles <roles>` takes the roles; `--rollen` still works.
- Replace the names of lint and layer rules, if your own files name them. Rules that start with `rails/`: `elementen` is `elements`, `sql-sessie` is `sql-session`, `sql-instellingen` is `sql-settings`, `axe-uitzondering` is `axe-exception`, `bestandskiezer` is `file-picker`, `klassen-kit` is `classes-kit`, `klassen` is `classes`, `afwezigheid` is `absence`, `ac-sjabloon` is `ac-template`, `negatieve-tabel` is `negative-table`, `kooi` is `cage`, `korte-ref` is `short-ref`, `netwerk-api` is `network-api`, `geheim` is `secret`, `lijstquery` is `list-query`, `web-globaal` is `web-global`.
  Layer rules: `api-alleen-querybouwer` is `api-only-query-builder`, `api-niet-naar-web` is `api-not-to-web`, `core-niet-naar-app` is `core-not-to-app`, `database-alleen-in-core-db` is `database-only-in-core-db`, `db-alleen-via-index` is `db-only-via-index`, `geen-cycles` is `no-cycles`, `koppeling-via-poort` is `integration-via-port`, `niet-oplosbaar` is `not-resolvable`, `poort-zonder-http` is `port-without-http`, `shared-alleen-shared` is `shared-only-shared`, `testing-alleen-in-tests` is `testing-only-in-tests`, `uitgaande-client-alleen-in-core` is `outbound-client-only-in-core`, `web-niet-naar-api` is `web-not-to-api`.
