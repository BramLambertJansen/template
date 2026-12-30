# Split inventory: starter repo and kit repo

> **Frozen record (18 December 2026).** Evidence and decisions S1–S4 only; the starter is frozen until decision D1 lands
> (D15). The plan, closed on 30 December 2026, is `docs/plans/backlog/framework-refactor.md`.

**16 December 2026 · Checkpoint for step 4 of `framework-refactor-review.md`.** Research only; nothing is moved. Three
read-only research agents classified the repo at `origin/main`; counts come from file names and grep, not full reads,
so treat sizes as estimates.

Buckets:

- **House**: the product and the checks that protect it. Ships to apps.
- **Ecosystem**: what an app's own agents need to keep building (agents, skills, facts, PR helpers). Ships to apps.
- **Factory**: maintaining the template itself. Stays in the kit repo.

## 1. Verdict on "split first, clean up later"

It holds for the product, not for the tooling around it.

- **The product is clean.** `src/` imports nothing from `scripts/` or `rails/`; `test/api`, `test/jobs`,
  `test/outbound`, `test/audit` and `test/isolatie` have no coupling at all. The other product tests touch the
  factory in about ten places, all small (section 3).
- **The tooling is one knot.** `ratchet.mjs` (behind `gate:fast`, pre-push and CI) imports about ten factory modules;
  12 house and ecosystem scripts import the Dutch/English word table `rails/hooks/lib/bilingual.mjs`; five import
  `padtabel.mjs`; the hooks load `rails/hooks/*` from `main` of the same remote (ADR 0045); `gates.json`,
  `settings.json` and `check-core.mjs` carry the template's identity.
- **Consequence:** porting today's ecosystem (role gate, werkstraat, ratchet, check-docs) into the starter means
  untangling that knot first, which is most of the cleanup we wanted to postpone. Recommendation in section 4: the
  starter gets the **new lean ecosystem** of step 2 and 3 (thin guard hook, a few skills), not today's machinery. Then
  only the house checks need cutting loose, and that is mechanical.

## 2. Sizes per bucket (estimates)

| Area | House | Ecosystem | Factory | Unsure |
|---|---|---|---|---|
| `scripts/` (30.2k lines) | 9.5k (31%) | 4.5k (15%) | 12.8k (42%) | 3.5k (12%) |
| `test/` (235k lines) | ~35k: product suites, ~5–8k of `test/scripts`, ~5–6k of `test/rails` | ~10–15k of `test/scripts` | ~180k: `test/hooks`, `test/docs`, most of `test/scripts` and `test/rails` | – |
| `rails/` (10.2k lines) | 19 product ESLint rules + 7 test-quality rules | role gate, werkstraat, notification, status line | `bilingual`, `document-words`, `meting`, `korte-ref` | – |
| `docs/` (317 files) | `docs/adr`, `docs/specs` (the app's own) | golden path, UI docs, glossary, environment, most of `operations/` | `docs/template/**` (206 files), changelog, roadmap, reviews, English conversion | `framework.md`, `dod.md`: split by section |
| `src/`, `db/`, `e2e/`, `deploy/`, `designs/` | all | – | – | `e2e/ontwerp-meten.spec.ts` (design tooling) |

About 80% of the test lines guard the factory, not the product.

## 3. Coupling to cut (file:line)

Product tests and configs into factory code:

| Where | What | Fix |
|---|---|---|
| ~~`vitest.config.ts:3-4`, `playwright.config.ts:3`~~ | ~~`scripts/kit/geheugen.mjs`, `catalogus-index.ts`~~ | Resolved: `geheugen.mjs` holds the `memoryEnv` pair fixed (`MEMORY_ENV_PAIR`) and imports no factory code, `test/scripts/geheugen-pair.test.ts` keeps it equal to the word table; `catalogus-index.ts` and its chain import only `node:`, typescript and vite. Both configs, `vite.config.ts` (Playwright starts Vite through it) and the chain are on the starter manifest (S4), guarded by `test/scripts/starter-manifest.test.ts` |
| `test/setup/vermogen.ts:2` | `scripts/kit/kooi.mjs` (global setup) | House: stays put for now, on the starter manifest (S4) |
| ~~`test/support/env-pairs.ts:1`, `env-pairs.test.ts:2`~~ | ~~`rails/hooks/lib/bilingual.mjs`~~ | Resolved: fixed pairs in the helper; `test/scripts/env-pairs-table.test.ts` keeps them equal to the table |
| `test/datapad/policies.int.test.ts:3` | `scripts/kit/check-policies.mjs` | House: stays put for now, on the starter manifest with `check-secdef` (S4) |
| ~~`test/integrations/script.int.test.ts:8,142`~~ | ~~`scripts/integration-switch.mjs`~~ | Resolved: the script imports only `node:util` and `pg`, so it is house code; script and test are on the starter manifest (S4), guarded by `test/scripts/starter-manifest.test.ts` |
| ~~`test/auth/roles.int.test.ts:81,110,131,148`~~ | ~~`seed.mjs`, `admin-create.mjs`~~ | Resolved: both scripts import only `pg`, `node:util` and `src/`, so they are house code; scripts and test are on the starter manifest (S4), guarded by `test/scripts/starter-manifest.test.ts` |
| ~~`test/ui/componenttokens-catalogus.test.ts:38`~~ | ~~`scripts/kit/feiten.mjs tokens`~~ | Resolved: the token listing is `scripts/tokens.mjs` (node: imports only); `feiten.mjs tokens` imports it; `test/scripts/tokens-module.test.ts` keeps both views equal |
| ~~`test/security/fixtures.ts:51,558`~~ | ~~`new-resource.mjs` edits a marker in this file; reads `templates/migratie.sql.tmpl`~~ | Resolved: `new-resource.mjs` holds fixed copies of the `specStatus` pairs and the `--rollen`/`--roles` flag (`SPEC_STATUS_PAIRS`, `ROLLEN_FLAG`, `dutchArgs`) and imports no factory code, `test/scripts/new-resource-table.test.ts` keeps them equal to the word table. Generator, its templates, `test/security/fixtures.ts` and the generator's house tests (`test/rails/new-resource*.test.ts`, except `new-resource-spec-vorm`, which reads `check-docs`) are on the starter manifest (S4), guarded by `test/scripts/starter-manifest.test.ts`. Open: `check-new-resource.mjs` still imports `bilingual.mjs` and stays factory |
| `e2e/ontwerp-meten.spec.ts:14` | `scripts/kit/ontwerp-meten.mjs` | Design track (open point O21) |
| ~~`eslint.config.js:7,297,380,444,487`~~ | ~~`rails/eslint/klassen-kit.mjs`, `kooi`, `feiten`, `ac-dekking`~~ | Resolved: `klassen-kit.mjs` imports nothing, and `scripts/kit/kooi.mjs` is already on the manifest, so `eslint.config.js`, `klassen-kit.mjs` and `test/rails/eslint-klassen-kit.test.ts` are on the starter manifest (S4). The `elementen` message no longer names `feiten.mjs`. The `ac-sjabloon` rule (names `ac-dekking`) is a marked KIT-ONLY block in `eslint.config.js` (S2): the starter drops that block and its `ruleNames` entry. Open: the `klassen` message still names `feiten.mjs componenten` because `klassenrail/AC-10` pins it verbatim; rewording needs a spec change. Also still in `eslint.config.js`, matching nothing in the starter: the factory globs (`rails/**/*.mjs`, `.claude/hooks/**/*.mjs`), the `korte-ref` scope (`rails/**`, `scripts/kit/**`, exception `rails/hooks/lib/verse-main.mjs`) and the ignores (`.claude/worktrees/`, `test/rails/fixtures/`); step 3 drops or trims them |
| ~~`lefthook.yml:13,18,27`, `mise.toml:7`~~ | ~~`betterleaks.toml`, `commit-msg.mjs`, `main-achterstand.mjs`~~ | Resolved: both scripts import only `node:` modules, so they are house code; the two scripts, `scripts/kit/betterleaks.toml` and the tests `commit-msg.test.ts` and `main-achterstand.test.ts` are on the starter manifest (S4), guarded by `test/scripts/starter-manifest.test.ts`; `lefthook.yml` and `mise.toml` stay untouched |
| `.dependency-cruiser.mjs:1-2` | `test/rails/depcruise.test.ts`, `ratchet.mjs` | New lean ratchet |
| `.github/workflows/ci.yml:65,69` | `check:docs`, `leespad` | Drop from the starter's CI |
| `.github/workflows/guard.yml:67` | `check-core.mjs` fetches the template | Point at the kit's published core |

Tooling into factory code (only matters if today's ecosystem is ported):

- `ratchet.mjs:16-31` imports `ac-toets`, `blame-ignore-revs`, `check-docs`, `check-language`, `doc-refs`,
  `bilingual-table`, `glossary`, `old-rids`, `parser-keywords`, `rename-map`, `schaduw`.
- `bilingual.mjs` is imported by `gate-fast`, `pr-verify`, `check-new-resource`, `check-schillen`,
  `check-toolchain`, `reviewpakket`, `geheugen`, `bewaking`, `kooi`, `codeowners`, `recepten`, `woordtabel`.
- `padtabel.mjs` by `check-core`, `draai-proef`, `pr-merge`, `pr-verify`.
- (`dev.mjs` → `nieuwe-app.mjs` for the ports: resolved, it imports `scripts/poorten.mjs`; a test keeps that copy equal
  to the one in `nieuwe-app.mjs`, which must stay self-contained.)
- `feiten.mjs:60` → `leespad.mjs`; `feiten-secties.mjs:8` → `check-roadmap.mjs`; `feiten-tekst.mjs:4` →
  `roadmap-words.mjs`. (`check-toolchain.mjs` and `dependency-achterstand.mjs` → `leerpunt.mjs` for `veld`: resolved,
  they import `veld.mjs` directly.)
- `.claude/hooks/*` load `rails/hooks/*` from the remote's `main`; `rolhek.mjs:1609,2180` hard-code script paths;
  `.claude/settings.json:106-112` hard-codes `BramLambertJansen/template`.

## 4. Recommended route

1. **Decouple inside this repo first**, in small PRs, so both sides stay green: move the house checks
   (`check-migrations`, `check-secdef`, `check-policies`, `new-resource` with templates, `kooi`, `geheugen`,
   `catalogus`, product ESLint rules, db and dev scripts) out of `scripts/kit` and `rails/` into a house folder, and cut
   the product-test couplings above. Pure moves plus import paths: well suited to Codex or a Sonnet builder. Revised
   (S4): house code that imports no factory code (`kooi`, `check-policies`, `check-secdef`) is not moved now but listed in
   a starter manifest, with a test that fails when a listed file imports factory code; it moves at step 3.
2. **Build the lean ecosystem for the starter** instead of porting today's: a thin guard hook (~150 lines), the app
   skills (`migratie`, `nieuw-route`, `nieuw-scherm`, `nieuwe-koppeling`, `spec`), builder and reviewer agents, a short
   `CLAUDE.md`, and a ratchet without factory checks.
3. **Create the starter** by copying the house folder, the lean ecosystem and the product tests; prove it with the
   example app built from scratch and the security suite green.
4. **The kit keeps everything else** as it is today and is cleaned up after 1 January without touching any app.

## 5. Owner decisions (16 December 2026)

| # | Topic | Decision |
|---|---|---|
| S1 | Ecosystem in the starter | The new lean one (thin guard hook, app skills, builder and reviewer, short `CLAUDE.md`). Today's role gate, werkstraat and ratchet stay in the kit |
| S2 | "Built" status from AC coverage | Left out of the starter for now; `ac-dekking` and `adr-numbers` stay in the kit. Back in if apps miss it |
| S3 | Lessons from apps | Filed as issues in the kit repo; the factory handles them per release |
| S4 | House code under `scripts/kit/` (`kooi.mjs`, `check-policies.mjs`, `check-secdef.mjs`) | Not moved or split now: they import no factory code (apart from a lazy table import in the `kooi` CLI). They go on the starter manifest (a list of starter files plus a test that fails when one imports factory code); the physical move waits for step 3, creating the starter. Built: `.kit/starter.json`, guarded by `test/scripts/starter-manifest.test.ts` |

Starter manifest gaps (17 December 2026). On the manifest: `scripts/runner.sh`, `db-generate.sh`, `db-introspect.mjs` and `db/schema-source.mjs` (the last two run by the `gen-schema` service in `compose.yaml`; they import only `node:`, `pg`, `prettier`). Open:

- Resolved: `check-migrations.mjs`, `migratie-volgorde.mjs`, `check-snapshot.sh` and their helpers `basis.mjs`, `postgres-tokens.mjs` and the new import-free `gates-lezen.mjs` (reads `onderhoud`/`template` of `.claude/gates.json`; kept equal to padtabel by `test/scripts/gates-lezen.test.ts`) are on the manifest; `check:migrations` and `check:snapshot` are in the starter scripts, CI and ruleset. Without a `.claude/gates.json` an app is one from the starter for the migration check: only a migration on its birth card is exempt (spec `kit-migrations`).
- Resolved: `db-generate.sh --from-pr`/`--van-pr` and the `--van-pr` hint and CI log dump of `check-snapshot.sh` (kit tooling `snapshot-van-ci.mjs`, `agent-doorloop.md`) are cut in the starter copies `starter/scripts/db-generate.sh` and `starter/scripts/check-snapshot.sh`, derived by `scripts/kit/starter-overlays.mjs`; the template scripts are unchanged. The starter has a route of its own, `pnpm schema:from-ci` (`starter/scripts/kit/schema-from-ci.mjs`, spec `kit-schema-from-ci`), with its own markers in `check-snapshot.sh`; the template route stays cut.
- ~~`depcruise.mjs`~~ Resolved: option A. `starter/.dependency-cruiser.mjs` is a derived overlay of `.dependency-cruiser.mjs` (every rule, without the ADR, spec and R-id wording; `scripts/kit/starter-overlays.mjs`), run by `pnpm check:layers` (`depcruise src --config .dependency-cruiser.mjs`, every violation fails, no baseline or ratchet). It is in the starter CI fast matrix and the ruleset; `test/scripts/starter-layers.test.ts` proves it refuses `src/web` → `src/api`, `src/shared` → `src/web`, `src/core` → app code and production code importing a `testing.ts`.
- Resolved: trimmed `starter/docs/specs/_template.md`, `starter/docs/specs/_mini.md` and `starter/docs/adr/_template.md` (no R-ids, ratchet or ADR numbers; AC-id format `<namespace>/AC-n` kept) are starter overlays, guarded by `test/scripts/starter-templates.test.ts`. The `scripts/kit/templates/spec.md.tmpl` skeleton that `pnpm new:resource` writes is now trimmed too: `starter/scripts/kit/templates/spec.md.tmpl` is a derived overlay (no ADR numbers, ratchet, kit spec names, `check-docs` or `feiten.mjs`; English golden-path heading), guarded by `test/scripts/starter-overlays.test.ts` and `test/scripts/starter-assemble.test.ts`.

Leerpunt: `test/scripts/starter-manifest.test.ts` follows only JS imports, not `node <path>` calls inside shell scripts, so a manifest shell script can depend on an unshipped file unseen.

Still open: `check-docs` (does the starter get a small docs check?), `ruleset-controle`, and which sections of `framework.md` and `dod.md` an app keeps, with stable anchors.

## 6. Assembling the starter

Step 3 tool: `node scripts/kit/starter-assemble.mjs <targetDir> [--force]` with `--trial`, or `--tag` and `--commit` for a release. It copies every file of `.kit/starter.json`
into the target (paths kept), then overlays `starter/` last: `starter/github/**` goes to `.github/**`,
`starter/hooks/**` to `.claude/hooks/**`, everything else to the same relative path at the root (so
`starter/docs/gouden-pad.md` replaces `docs/gouden-pad.md`). It refuses a non-empty target without `--force` and a
target inside this repo, copies nothing outside the manifest and `starter/`, and prints the files copied and overridden.
Test: `test/scripts/starter-assemble.test.ts`. The starter's CI (`starter/github/workflows/ci.yml`) has one job per
required check in `starter/github/ruleset.json`, except `osv-scanner`, which is in `osv.yml`; a test compares the ruleset with every
workflow that runs on a PR. The next table names what the template checks and the starter does not.

The manifest has three lists: `files` (single files), `rootFiles` (root config) and `trees` (a directory copied whole
minus its `exclude` globs: `src/`, `db/`, `e2e/`, `deploy/`, `designs/` and the product test folders). A starter file
named `x.overlay` lands as `x` (used for `eslint.config.js`, whose KIT-ONLY block the starter drops). Overlays that
replace a template file: `eslint.config.js`, `scripts/kit/kooi.mjs` (no Dutch flag table), `package.json`,
`lefthook.yml`, `scripts/dev.mjs` (no messages that point to kit scripts). Proof, offline, in a fresh directory: assemble, `git init`, `pnpm install --frozen-lockfile`, then
`pnpm lint`, `pnpm typecheck` and `pnpm test:unit` must be green (state on 17 December 2026: all three green).

The overlays in the list `OVERLAYS` are derived, not hand-kept: `scripts/kit/starter-overlays.mjs --write` regenerates them from the
template files, and `test/scripts/starter-overlays.test.ts` fails when they differ.
`test/security/actorsoorten.test.ts` is excluded from the starter: it reads `.claude/gates.json` (the template's
frozen-copy safeguard), which an app does not have.

**Proof in a repository of its own (23 December 2026, ticket 41).** `BramLambertJansen/app-starter` PR 3 holds a fresh assembly.

- First run: template commit 87c96b9a, head 9b34425a there. No red part in any check that `ruleset.json` then listed: `test:unit` 3955 tests,
  `test:db` 1102 pgTAP and 1000 integration tests with the security suite, `ui:check` 147 e2e tests, the image with its browser smoke, and
  `osv-scanner`. A temporary job also ran `scripts/bootstrap.sh`, saw the commit hook refuse a wrong message and saw `pnpm dev` serve the web
  app and a ready API.
- Second run: template commit b60c98e8, head ee5b9de there, with `format:check`, the osv exceptions file and `dockerfile.test.ts` added:
  green on all 14 checks (`test:unit` 3958 tests, the other counts the same).
- CodeQL was red in that repository before this, because it was private then; the new assembly makes that workflow manual.
- GitHub did not enforce the ruleset there while the repository was private on a free plan (it answered 403). Since ticket 63 it is public and the ruleset is active.

**What stood in `app-starter` since 17 December:** the first assembly on `main`, and two open PRs (an older refresh, and CodeQL off) that PR 3 replaces. `betterleaks git --log-opts=--all` found nothing in the whole
history, and a search for names, addresses and session links found only invented example names in files; the
commit messages do hold links to Claude sessions. The history can stay; the content is replaced as a whole by each assembly.


**Proof with an app on top (25 December 2026, ticket 51).** One temporary commit on PR #1777 (9b259457, run
[51789479240](https://github.com/BramLambertJansen/template/actions/runs/51789479240)) assembled the starter in each slow CI job and built an app
on it: resource `invoices` from the generator, role `auditor`, an own table with a purge period and a job, own texts, an own theme with
another density and font, and the component `Meter` (steps: spec `kit-and-app-parts`, "PR 4: end proof").

- All checks of the app were green: `lint`, `typecheck`, `test:unit` 4565 tests, `check:catalogus`, `test:db` 1144 pgTAP and 1158
  integration tests with the security suite, `ui:check` 141 e2e tests in two halves. `check:policies` ran too, but checked nothing and has
  left the starter since (#1761).
- After them no kit or merged file had changed, in every job, and no file stood under a kit pattern outside `db/migrations/`. One byte
  added to `src/web/ui/kit.ts` was reported.
- Earlier runs found four shipped tests that failed in such an app; they are fixed (the spec's table of changed tests, rows "found by the
  end proof").
- App tests the app had to adapt, as it replaced what they expect: `src/shared/permissions.test.ts`, `src/web/routes.test.tsx`,
  `src/web/copy/errors.test.ts`, `src/api/jobs/index.test.ts`, `e2e/accounts.spec.ts` and `e2e/shell.spec.ts`.
- Not proven: applying a newer kit to this app (tickets 55 and 56), the image and the smoke test, and `check:migrations` and the app's own
  `check:snapshot`, which compare with a `main` that the new repository does not have. The install ran `pnpm install --frozen-lockfile`
  through `scripts/kit/pnpm-installeer.mjs` of the template, not through the app's own `scripts/bootstrap.sh`.

**What stays out of the starter's CI on purpose**

| In the template | Why not in the starter |
|---|---|
| `check:new-resource` | trial copy of the template (`app:init` and the generator); the generator's own tests ship and run in `test:unit` |
| `check-core` (`guard.yml`) | compares with the template; the app gets its own check from the starter tag (D46, ticket 55) |
| `docs-lane`, `early-tests`, the shards of `gate:fast` and `ui:check` | speed only; the starter runs every check on every PR |
| `gate:fast` checks on rails, docs, roadmap, budget and floor | they read factory files that an app does not have |
| `check:schillen`, `check:storage-adapters` | not a choice but a gap: they guard app code. The first imports `rails/hooks/lib/bilingual.mjs`, the second needs its test on the manifest |
| `codeql.yml` | manual only: a private repository without GitHub Advanced Security cannot upload the results |
| `toolchain.yml`, `dependency-achterstand.yml`, `leerpunt.yml`, `upstream.yml` | upkeep of the template; versions reach an app with a kit release |

The security suite (`test/security/*.int.test.ts`) does run in the starter, as part of `test:db`.

The runbooks for operating an app ship: `achtergrondtaken`, `auth-key-rotation`, `eerste-admin`, `mail-outbox` and `rollen` in `docs/operations/` are
`kit`, `incidents` is `seed` because the app fills in its first table. `test/scripts/starter-runbooks.test.ts` guards their links.

The assembled output is not usable under Claude Code until the guard hook lands (PR #1468, `starter/hooks/guard.mjs`):
`starter/.claude/settings.json` registers `.claude/hooks/guard.mjs` with `onFailure: block`, so without the file every tool
call in an assembled app is refused. The assembler refuses symlinks on every manifest path, tree root and `starter/`
root, and with `--force` on any existing path it would write to in the target; the target is compared by real path, so a
link into the repo does not get past the inside-repo check.
