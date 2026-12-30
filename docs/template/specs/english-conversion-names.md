---
status: approved
namespace: english-conversion-names
---

# English conversion, phase 8: names of files, commands, keys and labels

Route: **ultra** (role gate, hook loading, `.claude/**`, `.github/**`, the update of an app).

## Goal

Every Dutch name of a file, directory, script, command, flag, hook, job, label, environment variable, key and field
becomes English, with everything earlier phases moved to phase 8 (ADR 0116). After this phase a Dutch
word is only left where phase 9 needs it or where D3 says so. At no moment is a protected path unprotected or a hook not
loaded, in a session that started after PR 1 (D5).

Facts, counted on the branch of the phase 7 names (`56d6aad06`); PR 1 counts again at its start:

- 742 files get a new name: 169 of the table in rule 1 and 573 under `test/` (188 of them fixtures). No new name exists already.
  1,276 files name one of them.
- `check:language` still counts 215 Dutch names in code: keys, output fields, names in `.claude/hooks/`, placeholders.
- 110 specs hold 443 old code names from phase 7.
- No required check of this repository has a Dutch name (`.claude/decisions.json`), so its ruleset does not change. An app
  requires `check:catalogus` (`starter/github/ruleset.json`).
- A hook runs from the anchor (`main` of the remote) by its file name. A stub that asks for a name the anchor does not
  have is refused for the role gate; the other hooks, except the status line, first fetch a new anchor. The role gate also
  reads `.claude/gates.json` and the settings from the anchor.
- `pnpm kit:update` deletes a `kit` file and a `package.json` script that the new release dropped, and writes the new
  ones. A `seed` file (the app's own from birth) it never deletes: there the old file stays beside the new one.
- All 741 moves the list then had, with their references, tried in a scratch clone: git pairs 734 of them, and every check that compares with
  `main` still works. Rule 6 has the four lines and notes that the PR needs.

Decisions, confirmed by the owner with the merge:

- D1 **Two PRs, both ultra, both before the release that holds phase 7.** PR 1 (doors) makes `main` know both names of
  everything the role gate, the hooks and the lesson workflow act on, and extends the proof. PR 2 (rename) does the rest.
  One PR is not possible: on its branch the anchor would not know the new hook names or the new protected paths. The app
  adapts once, in one release (ADR 0135).
- D2 **No alias for apps.** An alias stays until phase 9 only where a reader outside the commit exists: the anchor against
  a branch, a running session, a lesson of an app on an older release. Rule 5 is the closed list. The required check of an
  app gets no double: the update already prints the owner's steps in the ruleset (`rulesetSteps`).
- D3 **What keeps its name**, because the name is a record, belongs to something else or gains little:
  - file names of `docs/template/specs/`, `docs/template/adr/`, `docs/plans/`, `docs/template-changelog.d/`,
    `docs/normen-vervallen.md` and committed migrations; a spec's name is in its AC ids, in tests and in PRs;
  - ADR text, released changelog sections, rows of `docs/normen-vervallen.md`. Only the target of a link that would break
    changes in an ADR or plan;
  - database names (ADR 0117) and local demo secrets;
  - what a user has in a bookmark or browser: route files whose name is the URL (`_app/bestanden.tsx`,
    `_app/email-bevestigen.tsx`, `uitnodiging.tsx`) with `routeTree.gen.ts`, search parameters and their values (also the
    section ids in the `vak` parameter of the design system) and the storage key `thema`;
  - `docs/operations/privacyregister.md` with its test: each app fills it in, and the generator writes to it;
  - the directories `agent-meting` and `werkstraat` under `.git`: local records would be lost for a word nobody sees;
  - the violation keys in `.kit/baseline.json`, and all tools, tests and fixtures of the conversion itself (`english` or
    `expand-` in the name): phase 9.
- D4 **The rename map holds the file names.** `.kit/rename-map.json` gets one `file` entry per file. Unlike identifiers
  (ADR 0135) a file name cannot be read back from a diff once references change in the same commit.
- D5 **The role gate has no fallback to its old name.** With an anchor from before PR 1 it refuses every call on a branch
  that has PR 2, until another hook has fetched a new anchor or the session starts again. The old gate would not know the
  new protected paths. One case stays: a session that started before PR 1 in another checkout, was never started again and
  works in a worktree on PR 2. It runs the old stubs, so the old gate judges the new paths. Order step 2 prevents it.

## Roles and who sees what

No app role or permission changes. Each role of the agents keeps its rights: AC-5 and AC-6.

## Data changes (with grants)

n/a — no table, migration or grant. Rows of the rate limit hold the bucket name in their key (`duur:<id>`); windows last at
most minutes, so a deploy starts them again and the old rows expire.

## Routes and error codes

n/a — no route or error code. The `rateLimit` value of every contract changes its name, not its limit (rule 4).

## Integration

n/a — no new external service. GitHub labels: see "Order and owner actions".

## Copy the shape of

- `scripts/kit/rename-identifiers.mjs` (withdrawn) — the tool: compute all, judge, then write or print.
- `scripts/kit/invariance.mjs` (withdrawn) — `fileLines` and `pureMappedRename`, which rule 6 extends.
- `rails/hooks/lib/bilingual.mjs` (withdrawn) — how a reader accepts two names.
- `test/hooks/trusted-base-anchor.test.ts` — a stub and loader against a temporary repository with an anchor.

## Reuse and UX

n/a for UI: no component or text on a screen changes. No new dependency. Names follow `docs/glossary.md`; a word without a
row there goes under "Proposed terms" of the PR that uses it.

### Rule 1 — files outside `test/`

The closed table. The extension stays unless shown; `a > b` is within the directory at the start of the line.

```text
/                      START-NIEUWE-APP.md > START-NEW-APP.md
.claude/hooks/         laden > loader, melding > notification, meting > metrics, rolhek > role-gate,
                       statusregel > status-line, werkstraat > workflow
rails/hooks/           melding > notification, meting > metrics, rolhek > role-gate, statusregel > status-line,
                       werkstraat > workflow
rails/hooks/lib/       ac-dekking > ac-coverage, claude-versie > claude-version, melding > notification,
                       meting > metrics, objecten > objects, padtabel > path-table, rolhek-context > role-gate-context,
                       rolhek-lezers > role-gate-readers, rolhek-uitvoer > role-gate-output, rolhek > role-gate,
                       sandbox-plaatshouders > sandbox-placeholders, statusregel > status-line,
                       testteller > test-counter, testvoorwaarde > test-condition,
                       toolchain-herstel > toolchain-repair, verse-main > fresh-main, werkstraat > workflow,
                       zelfladend > self-loading
rails/eslint/          klassen-kit > classes-kit
.github/               ISSUE_TEMPLATE/leerpunt > lesson, workflows/dependency-achterstand > dependency-backlog,
                       workflows/leerpunt > lesson
scripts/               cloud-omgeving.sh > cloud-environment.sh, poorten > ports
scripts/kit/           ac-dekking > ac-coverage, ac-tekst > ac-text, ac-toets > ac-check, basis > base,
                       bewaking > safeguards, bijhalen > sync, catalogus > catalog, catalogus-graph > catalog-graph,
                       catalogus-index > catalog-index, catalogus-source > catalog-source,
                       check-koppelingsvorm > check-integration-form, check-schillen > check-shells,
                       dependency-achterstand > dependency-backlog, draai-proef > run-trial, feiten > facts,
                       feiten-secties > facts-sections, feiten-tekst > facts-text, foutcode-status > error-code-status,
                       frictie > friction, gates-lezen > read-gates, geheugen > memory, issue-leerpunt > issue-lesson,
                       kooi > cage, leerpunt > lesson, leerpunt-check > lesson-check, leesbudget > reading-budget,
                       leespad > reading-path, leespad-feiten > reading-path-facts, main-achterstand > behind-main,
                       mapindeling > folder-layout, meting > metrics, meting-tokens > metrics-tokens,
                       meting-trend > metrics-trend, migratie-volgorde > migration-order, nieuwe-app > new-app,
                       normen > norms, onderdrukkingen > suppressions, ontwerp-meten > measure-design,
                       pnpm-installeer > pnpm-install, proef-kopie > trial-copy-core, recept-rolhek > recipe-role-gate,
                       recepten > recipes, reviewpakket > review-package, ruleset-controle > ruleset-check,
                       samenvatting > summary, snapshot-van-ci > snapshot-from-ci, spec-koppen > spec-headings,
                       veld > field, woordtabel > word-table, zonder-prompt > without-prompt,
                       templates/migratie.sql.tmpl > templates/migration.sql.tmpl
starter/               docs/gouden-pad > docs/golden-path, scripts/kit/kooi > scripts/kit/cage,
                       scripts/kit/ontwerp-meten > scripts/kit/measure-design
docs/                  app-naslag > app-reference, gouden-pad > golden-path, nieuwe-app > new-app,
                       offline-en-print > offline-and-print, ontwerp/_template > design/_template,
                       ui-kit-correctheid > ui-kit-correctness, ui-stappenformulier > ui-step-form,
                       ui-weergave-basis > ui-display-basics
docs/operations/       achtergrondtaken > background-jobs, agent-doorloop > agent-walkthrough,
                       databasefoutlogging > database-error-logging, datumkiezer > date-picker,
                       eerste-admin > first-admin, formulierfocus > form-focus, gedragsbaseline > behavior-baseline,
                       github-rest-meting > github-rest-metrics, leerpunten-voorsorteren > presorting-lessons,
                       loginregistratie > login-registration, opslag-adapter > storage-adapter, recepten > recipes,
                       rollen > roles, runner-invoer > runner-input, sandbox-bewijs > sandbox-evidence,
                       st-09-praktijkproef > st-09-field-trial, testuitvoering > running-tests,
                       transactie-uitkomsten > transaction-outcomes
db/tests/              datapad > data_path, functies > functions, invarianten > invariants,
                       migratiepoorten > migration_gates, rolattributen > role_attributes,
                       schrijfbaarheid > writability
src/web/               account-deel2.test > account-part2.test, account-herstelcodes.test > account-backup-codes.test,
                       copy/eigen-account.test > copy/own-account.test, copy/woordenlijst.test > copy/word-list.test,
                       features/layout/build-info-pad.test > build-info-path.test,
                       features/layout/schil-voorbeeld(.test) > shell-example(.test),
                       features/layout/twee-schillen.test > two-shells.test, ui/toast-plek.test > ui/toast-place.test
src/web/features/design-system/
                       schillen-examples > shell-examples, typografie-examples.test > typography-examples.test,
                       vak-panels > section-panels, vakken > sections
src/core/              api/env-build-sha-vorm.test > env-build-sha-form.test,
                       api/http/web-weigering-headers.test > web-refusal-headers.test,
                       shared/list-search-cursor-keys-grens.test > list-search-cursor-keys-limit.test,
                       web/account/own-account/sessions-typografie.test > sessions-typography.test,
                       web/ui/async-view-meer-laden.test > async-view-load-more.test,
                       web/ui/catalogus-preview.test > catalog-preview.test
e2e/                   app-thema(-template) > app-theme(-template), buiten-de-map.png > outside-the-folder.png,
                       eigen-account(-deel2) > own-account(-part2), lijstpagina(-sort) > list-page(-sort),
                       offline-en-print > offline-and-print, ontwerp-meten > measure-design, ontwerp-ux > design-ux,
                       schillen > shells, semantische-tokens(-beweging) > semantic-tokens(-motion),
                       stappenformulier(-lange-titel) > step-form(-long-title),
                       typografie-en-layout > typography-and-layout, ui-weergave-basis > ui-display-basics,
                       support/app-thema > app-theme, support/eigen-account > own-account
e2e/fixtures/          app-thema-baseline.json > app-theme-baseline.json, ontwerp-binnen.png > design-inside.png,
                       ontwerp-voorbeeld.html > design-example.html, directory app-thema > app-theme with
                       dichtheid > density and semantisch > semantic, directory schillen > shells with
                       schiltokens > shell-tokens and tekst-200 > text-200
```

`trial-copy.mjs` exists, so `proef-kopie` becomes `trial-copy-core`. The five hook entries exist twice after PR 1 (rule 5).

### Rule 2 — files under `test/`

Each part of the path between slashes, up to its first dot, is split at `-` and translated from left to right; at each
place the longest phrase wins, then the single word. A part that is not in the lists stays. The outcome is the 573 `file`
entries that PR 1 puts in the map; the reviewer reads that list.

```text
phrases  aan-het-eind > at-the-end, ac-dekking > ac-coverage, ac-tekst > ac-text, ac-toets > ac-check,
         agent-teksten > agent-texts, db-bewijs > db-proof, draai-proef > run-trial, een-proefkopie > one-trial-copy,
         en-bouw > and-build, gates-lezen > read-gates, gen-diensten > gen-services, gen-volgorde > gen-order,
         hoe-norm > how-norm, hooks-van-main > hooks-from-main, in-delen > in-parts, invoker-uit > invoker-off,
         krimp-op-normen > shrink-on-norms, main-achterstand > behind-main, main-loopt > main-running,
         meer-laden > load-more, meting-stuurt > metrics-steer, ontwerp-meten > measure-design,
         ontwerp-overnemen > adopt-design, per-map > per-folder, pnpm-installeer > pnpm-install,
         proef-kopie > trial-copy-core, recept-rolhek > recipe-role-gate, rls-uit > rls-off,
         rolhek-lezen > role-gate-read, sample-voor > sample-for, snapshot-van-ci > snapshot-from-ci,
         voor-app > for-app, weergave-basis > display-basics
whole    migratiepoorten > migration-gates, secdef-poorten > secdef-gates, check-policies-poorten > check-policies-gates,
parts    check-secdef-poorten > check-secdef-gates (elsewhere poorten > ports)
words    aanhalingstekens quotes, aanroep invocation, aanvalscorpus attack-corpus, accountbeheer accounts,
         achterstand backlog, actorsoorten actor-kinds, afgebroken aborted, afgeleid derived, agentlaag agent-layer,
         agentregels agent-rules, alleen only, andere other, anders different, anker anchor, archief archive,
         attributen attributes, basis base, behoud retention, beslisroute decision-route, bewaking safeguards,
         bewijs evidence, bijhalen sync, bijwerken update, blok block, bouwvorm build-form, buiten outside,
         catalogus catalog, cloudoorzaak cloud-cause, cloudregel cloud-line, cloudroute cloud-route, codeblok code-block,
         commentaar comment, componenttokens component-tokens, controle check, controles checks, datapad data-path,
         deel2 part2, dekking coverage, destructurering destructuring, dicht closed, diep deep,
         differentieel differential, doel target, dood dead, doorgang passage, doorgeef pass-on, dubbele double,
         duplicaat duplicate, dynamisch dynamic, echt real, eenmaal once, eenmalig one-time, eenregelig one-line,
         effecttoets effect-test, eigen own, eigenaar owner, eindigt ends, elders elsewhere, en and,
         eventketen event-chain, externe external, fabriek factory, falende failing, feiten facts, foutcode error-code,
         frictie friction, functie function, gebouwd built, gedeeld shared, gedragsbaseline behavior-baseline, geen no,
         geheim secret, geheugen memory, gelijkwaardig equivalent, genegeerd ignored, genest nested, gesloten closed,
         gesprekken conversations, goed good, haak hook, herexport reexport, hernoemen rename, herstel repair,
         herzien revised, het the, hoofdletters capitals, hulp helpers, ingang entry, instructies instructions,
         integratie integration, isolatie isolation, kaal bare, kennisbasis knowledge-base, kerncijfers key-figures,
         klasse class, klassen classes, komma comma, kooi cage, koppeling integration, koppelingen integrations,
         koppelingsvorm integration-form, koppen headings, korte short, krimp shrink, kritiek critical, laden loader,
         leerlus learning-loop, leerpunt lesson, leesbudget reading-budget, leespad reading-path, lezen read,
         lezer reader, lijst list, lijstvorm list-form, loguittreksel log-excerpt, logscript log-script, loopt runs,
         los loose, losse loose, maillengte mail-length, mapindeling folder-layout, meerdere several,
         meerregelig multi-line, melding notice, met with, metaregel meta-line, meting metrics, migratie migration,
         mijn my, mijnhost my-host, modus mode, na after, naam name, naar to, nep fake, netwerk network,
         netwerkvorm network-form, netwerkvormen network-forms, niet not, nieuwe new, normen norms, nummer number,
         omgeving environment, omvang size, onbekend unknown, onbekende unknown, onbewaakt unguarded,
         onderdrukkingen suppressions, onderhoud maintenance, ongekwalificeerd(e) unqualified, ongetrackt untracked,
         onschuldig innocent, ontbreekt missing, ontwikkelgemakken dev-conveniences, op on, opgelost resolved,
         opleveren deliver, opruimen cleanup, opslag storage, optie option, opties options, oude old, overzicht overview,
         pad path, padcorpus path-corpus, padtabel path-table, plaatshouders placeholders, poort port, poorten ports,
         proef trial, querybouwer query-builder, railgaten rail-gaps, recepten recipes, regelbegin line-start,
         relatief relative, resultaat result, reviewpakket review-package, rijen rows, rol role, rolhek role-gate,
         rollen roles, rood red, runnerbewijs runner-evidence, samen together, samenhang coherence, samenvoegen joining,
         schillen shells, schoon clean, schrijfgaten write-gaps, schrijfrecht write-right, semantiek semantics,
         semantische semantic, sjabloon template, slank slim, sleutel key, sluit closes, sluiten close,
         snapshotscript snapshot-script, soort kind, spatie space, specarchief spec-archive, specstatus spec-status,
         staartcommentaar trailing-comment, startfout start-error, statusregel status-line, steekproef sample,
         streepjes dashes, taakmandaat task-mandate, tabel table, tagblok tag-block, te to, tekst text,
         templateregime template-regime, teruggegeven returned, testakkoord test-approval, testbestand test-file,
         testteller test-counter, thema theme, themas themes, toegestaan allowed, transactie transaction, tussen between,
         tweestap two-factor, typografie typography, uit from, uitgaande outbound, uitnodiging invitation, uitvoer output,
         updaterecht update-right, van from, variabele variable, veld field, venster window, verbergt hides,
         vereist(e) required, vergelijker comparer, verkeerde wrong, vermogen capability, verouderd stale, verse fresh,
         versie version, vertrouwde trusted, vervolg follow-up, vlag flag, vloer floor, volgorde order, volle full,
         volledig full, voor before, vooraf upfront, voorreview before-review, voorvoegsel prefix, voorwaarde condition,
         vorm form, vuil dirty, waarde value, waarschuwing warning, weergave display, weg gone,
         weigerroute refusal-route, werkmap worktree, werkmapnegeer worktree-ignore, werkstraat workflow, woord word,
         woorden words, woordtabel word-table, zelfherstel self-repair, zelfinstallatie self-install,
         zelfladend self-loading, zoekrecept search-recipe, zoekwaarde search-value, zonder without
files    hooks/melding.test.ts > notification.test.ts, hooks/laden-commondir.test.ts > loader-commondir.test.ts,
         scripts/proef-fixture.ts > trial-base-fixture.ts, security/sample-voor.test.ts > sample-for-route.test.ts,
         rails/opleveren-skill.test.ts > deliver-skill-text.test.ts (the plain translation exists already),
         rails/fixtures/depcruise/src/api/geheim.ts > private.ts (`hidden-names` refuses a file named secret)
```

### Rule 3 — commands, flags and environment variables

| Kind | Old > new |
|---|---|
| `pnpm` scripts, template | `meting` > `metrics`, `meting:tokens` > `metrics:tokens`, `leespad` > `reading-path`, `check:catalogus` > `check:catalog`, `check:schillen` > `check:shells`, `issue:leerpunt` > `issue:lesson` |
| `pnpm` scripts, starter | `check:catalogus` > `check:catalog`, `issue:leerpunt` > `issue:lesson` |
| required check of an app | `check:catalogus` > `check:catalog` in `starter/github/ruleset.json` and the CI matrix, in one commit |
| flags, subcommands, flag values | the `both` entries of the map. Every caller, usage text, message and doc uses the English form; the parser keeps the old one until phase 9. `scripts/kit/new-resource.mjs` says `--roles` in all its messages |
| hook event argument | `toolchain-herstel` > `toolchain-repair` |
| workflows and jobs | `leerpunt` > `lesson`, `leerpunt-check` > `lesson-check`, `dependency-achterstand` > `dependency-backlog`, lefthook `main-achterstand` > `behind-main` |
| environment, with alias | `RAILS_ANKER` > `RAILS_ANCHOR`; the pairs of the expand spec |
| environment, without alias | `KIT_MELDING_TITEL` > `KIT_NOTIFY_TITLE`, `KIT_MELDING_TEKST` > `KIT_NOTIFY_TEXT`, `UI_DEEL` > `UI_SHARD`, `DEEL` > `SHARD` (and `matrix.deel` > `matrix.shard`; the job names on GitHub stay the same), `NIEUWE_APP_WERKMAP` > `NEW_APP_WORKTREE`, `NIEUWE_APP_BEZETTE_POORTEN` > `NEW_APP_BUSY_PORTS`, `NIEUWE_APP_INOTIFY_WATCHES`, `_OS_RELEASE`, `_PID1_COMM` > `NEW_APP_…` |
| environment, tests only | `KOOI_GEHEIM` > `CAGE_SECRET`, `KOOI_HOME` > `CAGE_HOME`, `NEGEER_TERM` > `IGNORE_TERM`, `HOOK_VEROUDER` > `HOOK_AGE`, `STUB_MIGRATIES` > `STUB_MIGRATIONS`, `STUB_FAALT` > `STUB_FAILS`, `MISE_FAALT` > `MISE_FAILS`, `MISE_ONTBREEKT` > `MISE_MISSING`, `MISE_BLIJFT_ONTBREKEN` > `MISE_STAYS_MISSING`, `PNPM_VERSIE` > `PNPM_VERSION` |
| local directories and files | `mise-terugval` > `mise-fallback`, `.runner-output/volgorde` > `.runner-output/order`, `.geplant-*` > `.planted-*`, `.compleet` > `.complete`, `.template/nieuwe-app-<sub>.json` > `.template/new-app-<sub>.json`, `stijlen.json` > `styles.json` |
| shell variables and functions in `*.sh` | `CONTROLE` > `CHECK`, `REGEL` > `LINE`, `TERUGVAL` > `FALLBACK`, `ONSTABIEL` > `UNSTABLE`, `PATH_VOOR` > `PATH_BEFORE`, and every lower-case Dutch name by its glossary word. Where that name exists already in the script: another English name |

### Rule 4 — keys, fields and values

| Where | Old > new |
|---|---|
| `.claude/gates.json` | the `both` pairs of the map, with the `$comment` text. The dead key `gateMarker` goes (expand spec, D11) |
| `scripts/tokens.mjs --json` | `klassen` > `classes`, `licht` > `light`, `donker` > `dark`, `bron` > `source`, `laag` > `layer`, `standaard` > `standard`, `componenten` > `components` |
| `styles.json` | `bron` > `source`, `gemeten` > `measured`, `kleuren` > `colors` (`tekst` > `text`, `vlak` > `background`, `rand` > `border`), `lettertypen` > `fonts` (`maten` > `sizes`, `gewichten` > `weights`, `regelhoogtes` > `lineHeights`), `afstanden` > `spacing`, `geblokkeerd` > `blocked`, `waarde` > `value`, `aantal` > `count`, `breedtes` > `widths` |
| result of `new-app` | `commando` > `command`, `tijd` > `time`, `uitslag` > `result`, `stappen` > `steps`, `gegevens` > `data`; values `fout` > `error`, `overgeslagen` > `skipped` |
| `check-toolchain --json` | `achterstand` > `backlog`, `gepind` > `pinned`, `toegestaan` > `permitted`, `sinds` > `since`, `dagen` > `days`, `volgendeMajor` > `nextMajor`, `reden` > `reason`, `fout` > `error` |
| rate-limit buckets | `lezen` > `read`, `schrijven` > `write`, `duur` > `expensive`, in core, contracts, limits, the generator template and docs |
| capability of a trial | `kooi` > `cage`; `goed` > `good`, `start-niet` > `no-start`, `schermt-niet-af` > `no-isolation` |
| copy keys of the design system | `schillen` > `shells`, `schilLabel` > `shellLabel`, `gewoneNavigatie` > `normalNavigation`, `voorbeeld` > `example`; the section ids stay (D3) |
| ratchet channels | `ac-toets` > `ac-check`, `eslint-onderdrukkingen` > `eslint-suppressions`, `pgtap-vorm` > `pgtap-form`, `check-docs (krimp)` > `check-docs (shrink)` |
| ESLint rules | `elementen` > `elements`, `sql-sessie` > `sql-session`, `sql-instellingen` > `sql-settings`, `axe-uitzondering` > `axe-exception`, `bestandskiezer` > `file-picker`, `klassen` > `classes`, `klassen-kit` > `classes-kit`, `afwezigheid` > `absence`, `ac-sjabloon` > `ac-template`, `negatieve-tabel` > `negative-table`, `kooi` > `cage`, `korte-ref` > `short-ref`, `netwerk-api` > `network-api`, `geheim` > `secret`, `lijstquery` > `list-query`, `web-globaal` > `web-global` |
| dependency-cruiser rules, template and starter | `api-alleen-querybouwer` > `api-only-query-builder`, `api-niet-naar-web` > `api-not-to-web`, `core-niet-naar-app` > `core-not-to-app`, `database-alleen-in-core-db` > `database-only-in-core-db`, `db-alleen-via-index` > `db-only-via-index`, `geen-cycles` > `no-cycles`, `koppeling-via-poort` > `integration-via-port`, `niet-oplosbaar` > `not-resolvable`, `poort-zonder-http` > `port-without-http`, `shared-alleen-shared` > `shared-only-shared`, `testing-alleen-in-tests` > `testing-only-in-tests`, `uitgaande-client-alleen-in-core` > `outbound-client-only-in-core`, `web-niet-naar-api` > `web-not-to-api` |
| refusal prefix of the role gate | `rolhek:` > `role gate:` |
| labels | `leerpunt` > `lesson`, `leerpunt-onvolledig` > `lesson-incomplete`, `leerpunt-zonder-bewijs` > `lesson-without-evidence`; the comment markers `leerpunt-check:onvolledig` > `lesson-check:incomplete`, `leerpunt-check:zonder-bewijs` > `lesson-check:without-evidence` |

What is left after this table and is still Dutch in the count of names, or is a whole-string value that only this
repository's code reads (`bestaat-niet`, `zonder-origin`, `buiten-repo`), follows one rule: its glossary word, in the same
commit as all its readers, on a list old → new in the PR body. Sample data in a test may stay, unless `check:language`
counts it. Keys that a parser matches in Dutch text are phase 9.

### Rule 5 — names that work twice until phase 9

The closed list; each is a reader outside the commit (D2).

1. `rails/hooks/`: the five old entry names are doors that only import the new file. An open branch has old stubs.
2. `.claude/hooks/`: the five old stub names stay and ask the loader for the new hook, so the loader itself knows only new
   hook names. A running session and an older `.claude/settings.json` point to the old stubs. `laden.mjs` has no
   stub left but the dead `effect.mjs`; both go in phase 9, with the five old stubs.
3. `RAILS_ANKER` beside `RAILS_ANCHOR`, read by `objecten.mjs`, `toolchain-herstel.mjs` and `check-env.mjs` in
   `rails/hooks/lib/`. One present: that one counts. Both present and different: a set but invalid anchor, never "no
   anchor", so every reader takes its path for an unusable anchor and the role gate exits 2. The new loader writes only the
   new name and removes the old one.
4. The role gate knows both names of every command, script file, hook file and path it allows, refuses or asks about.
5. `.claude/gates.json`: a glob on an old path stays beside the one on the new path, with the same level.
6. `.claude/settings.json`, `excludedCommands`: `pnpm meting *` and `pnpm issue:leerpunt *` stay beside `pnpm metrics *`
   and `pnpm issue:lesson *`. As long as a `pnpm` name is in that list, `package.json` has its script; both names run the
   same file.
7. The label `leerpunt` (with its two companions and the markers) is read beside `lesson`: the lesson workflow and check,
   and every search for signals and duplicates, also the one the role gate and the skills print (GitHub reads
   `label:lesson,leerpunt` as either). Writers use `lesson` only, from PR 2. Apps on an older release keep writing
   `leerpunt`.
8. The refusal prefix: readers of old session logs accept both.
9. The app guard (`starter/hooks/guard.mjs`) still treats `issue:leerpunt` as the lesson command: a session that runs
   during the update has the old settings.
10. Flags, subcommands and keys that are `both` in the map, and the hook event argument `toolchain-herstel`: the loader and
    the hook accept it beside `toolchain-repair` (the hook from PR 1, the loader from PR 2, which first sends the new one).
11. The cage (`scripts/kit/cage.mjs`) also shows `mise-terugval` beside `mise-fallback`: a cloud container that was set up
    earlier still links there.

### Rule 6 — the proof (PR 1)

- **Kind `paths`.** A `paths` commit may move a file only if it is a `file` entry. In a text, every difference must be one
  permitted replacement, in the place of its kind; with exactly those made in the old text, and Prettier where the
  repository formats the file, it equals the new text. A name may stay. The places:
  - a `file` entry: the whole path, a tail of it that starts after a `/`, and a relative import or link, which must
    resolve to the old file before and to the new file after. A bare file name counts only when every entry with that
    name gives the same new name and the files of all of them have moved. A path or tail keeps its name while its old file
    is there and the new one is not. A tail, also a bare name, keeps its name when it is also the end of the path of a
    file without an entry; a text that does mean the renamed file changes by hand, in a `none` commit. In an ADR or plan
    only the target of a link;
  - a `pnpm-script` entry: after `pnpm` or `pnpm run`, as a key of `scripts` in a `package.json`, and a name with a `:`
    also as a whole string or code span;
  - a `token` entry (environment variable): the whole word;
  - an `identifier` entry: a code span of a `.md` file under its `scope`.

  In a file whose old text holds both names of an entry (`identifier` excepted), in any spelling, that entry replaces
  nothing: the doubles of rule 5 change only in a `none` commit. A bare new name that several entries share holds all of
  them. Workflow, job, hook, label and required-check names, keys and values
  are always `none`. In PR 2 `.kit/floor.json` changes only in `paths` commits, and in one test title that names two renamed lint rules.
- **The entries come from the merge-base with `origin/main`**, so an entry added in the same branch excuses nothing. PR 1
  has no `paths` commit; PR 2 starts from a `main` that has PR 1, and changes in the map only `state`.
- **Old code names in specs** are `identifier` entries with scope `docs/template/specs/`, or one file when an old name
  became two. The pairs are the printed lists of `pnpm check:invariance <range> --names` over the phase 7 PRs. ADR 0135
  stands: code renames are still proven from the diff.
- **The tool** `scripts/kit/rename-paths.mjs` (new) moves the files and makes the permitted replacements. Like
  `rename-identifiers.mjs` it computes everything first, writes nothing when the proof is red, and prints edits under
  `.claude/`, `starter/.claude/`, `test/setup/` and in `.env.example` for Edit. It shares no matching code with the check.
  It lists the files with both names, and leaves this spec, the glossary and the files of D3 alone, except for links.
- `check:language` judges the parts of a path as names. `door` and `norm` are English words there.

**Checks that compare with `main`** stay as they are. What the dry run gave:

| Check | With the renames |
|---|---|
| AC coverage, `ac-toets`, spec headings, suppressions, glossary, `check:language` | Follow `git diff -M`. The 7 files git does not pair (5 stubs, 2 small fixtures) have no criterion or suppression. Nothing red |
| `ac-tekst` | Red for 2 `CHANGED` comments that name a moved test or script: they get the existing words "AC text holds" |
| `check:floor` | 62 moved entries count as dropped: one `Floor-drop:` line each in the PR body. The proof shows that `.kit/floor.json` changed only in its paths, and in one title that names two renamed lint rules |
| `check:budget` | One `Factory-growth:` line in the PR body |
| route, docs lane, `early-tests`, `gate:push`, signals | See a move as a delete and an add: ultra, every gate, every moved test runs (from their code, not run) |
| reading budget, document references, old R-ids, changelog, migrations | Nothing |
| `parser-keywords` | Generated again |
| suppressions of a renamed ESLint rule | A rule name that is not in the config on `main` counts as introduced. The PR gives the totals per rule, which stay equal |

### Order and owner actions

1. **PR 1, commits:** tests of the tester; proof and tool; the map (all `file`, `pnpm-script`, `token` and `identifier`
   entries, state `planned`); the doubles of rule 5, points 1, 3 to 8, and the event argument in the hook. The five new
   hook entries are written here (`none`): `role-gate.mjs` has the code, `rolhek.mjs` becomes the door. The loader does not
   change: a running session loads it.
2. **Owner:** lands PR 1, brings the main checkout to `main` and starts every open session again. The branch of PR 2 is
   made after that, by a session that started after it.
3. **PR 2, commits:** the `paths` commits per area (move and references together, so each commit is green); in
   `.claude/hooks/` first `loader.mjs` beside `laden.mjs`, with English names inside (the PR shows the diff with
   `laden.mjs` after the same renames, so that only the changes of rule 5 are left), then the stubs, then
   `.claude/settings.json` (`none`); point 9 of rule 5 before the `paths` commit that touches the app guard; skills,
   agents and rules; keys, values, fields and buckets per row of rule 4; workflows and labels (all `none`); generated
   files with their own command (`codeowners.mjs --write`, `starter-overlays.mjs --write`, the lint suppressions, the
   parser list); docs and the changelog fragment.
4. `.claude/hooks/laden.mjs` (withdrawn) and `.claude/hooks/effect.mjs` (withdrawn), a stub without a hook that no setting names (OV-5), stay in
   PR 2: an agent cannot delete there, and the owner deletes the five old stubs in phase 9 anyway, so it is one step then
   (changed after the code review of PR 2). The new loader has no branch for `effect`. That deletion also needs an old
   loader as a fixture in `test/hooks/hook-doors.test.ts` (withdrawn) or its end, and a new keyword list.
5. **Owner, just before landing PR 2:** in the template repository on GitHub, Issues, Labels, rename `leerpunt` to
   `lesson`, `leerpunt-onvolledig` to `lesson-incomplete`, `leerpunt-zonder-bewijs` to `lesson-without-evidence`. No app has
   these labels. Renaming keeps them on every issue; `main` reads both since PR 1. Not earlier: the lesson script on `main`
   would make the old label again.
6. **Owner:** lands PR 2 while few other PRs are open. An open branch merges `main`; on a conflict in a moved file the
   branch applies its own change to the new file. The main checkout goes to `main` again, or its settings lack the new
   `pnpm` names.
7. The cloud environment keeps its pasted setup script; it names no renamed file. Pasting the new text is optional.

The ruleset, required checks and secrets of this repository do not change.

### What an app does

`pnpm kit:update` moves the `kit` files. The fragment (`### When updating`) tells the app, with the full table of names it
can use:

1. delete the eight old `seed` files after the update and keep its own changes in the new ones: `offline-en-print.spec.ts`
   in `e2e/`; in `src/web/`: `eigen-account.test.ts` and `woordenlijst.test.ts` in `copy/`, `build-info-pad.test.ts`,
   `schil-voorbeeld.ts` with its test and `twee-schillen.test.tsx` in `features/layout/`, `toast-plek.test.tsx` in `ui/`;
2. import the shell example from `shell-example` in its own layout and design-system route;
3. change `rateLimit` in its contracts and the keys of `RATE_LIMITS`: typecheck fails until then;
4. change imports of renamed test helpers (`test/security`, `test/setup`): typecheck fails until then;
5. move its files from `docs/ontwerp/` to `docs/design/`, and replace old names in its own docs, scripts and CI;
6. use the new `pnpm` scripts; the update takes the old ones out. Write the keys and values of `.claude/gates.app.json`, if
   the app has one, in English in the same update: only those are read (english-conversion-contract, "What an app does");
7. the owner of the app follows the ruleset steps that the update prints for a renamed check: the old check out before
   landing the update, the new ruleset after it. Without the first step the PR of the update keeps waiting.

## Acceptance criteria

PR 1:

- **english-conversion-names/AC-1** — Withdrawn by ADR 0116 (the renames are done and the proof is gone; english-conversion-contract, rule 4). Was: Given a `paths` commit that moves mapped files and makes only permitted replacements of rule 6, each kind in each of its places, when `check:invariance` runs, then it is green, also when an old name stays.
- **english-conversion-names/AC-2** — Withdrawn by ADR 0116 (as AC-1). Was: Given a `paths` commit with any difference that is not such a replacement, then it is red and names the file. Examples: a word of prose; a move without an entry; an import that resolves to another file; a bare file name whose entries give different new names; an old code name outside a code span or scope; a removed test; a key, label or parser word that equals a script name; `['leerpunt', 'lesson']` that becomes `['lesson', 'lesson']`; another order of imports; `-x` that becomes `--x`; other spaces inside a string; ADR text outside a link.
- **english-conversion-names/AC-3** — Withdrawn by ADR 0116 (as AC-1). Was: Given a list of entries, when `rename-paths.mjs` runs, then files and references change so that AC-1 holds; edits for protected paths are printed and not written; a file with both names of an entry keeps both and is listed; and with one red file nothing is written.
- **english-conversion-names/AC-4** — Withdrawn by ADR 0116 (as AC-1). Was: Given a `paths` commit that moves a file by an entry that the same branch added, then it is red.
- **english-conversion-names/AC-5** — Withdrawn by ADR 0116 (the role gate refuses an old name: english-conversion-contract/AC-5). Was: Given a frozen list with, for each old name that the role gate itself holds (`issue:leerpunt` and `issue-leerpunt.mjs`; `werkstraat.mjs` in each of its places; `feiten.mjs`, relative and absolute; `pnpm leespad`; `pnpm meting`), at least one allowed row where a form is allowed and one refused row, and the rows of `PATH_CORPUS` with an old name, each alone, in every form of `FORMS` and behind every `STATE_SETTERS` (the commands of rule 5, point 6, also with a second command behind them), when the same row uses the new name, then the role gate gives the same verdict for every role, with the real `.claude/settings.json` and `.claude/gates.json`; a name of the list without a row fails.
- **english-conversion-names/AC-6** — Withdrawn by ADR 0116 (the rename map is gone; the globs of the path table are tested apart). Was: For every `file` entry of the map, the new path has the same write level, decision and owner in `.claude/gates.json` as the old path.
- **english-conversion-names/AC-7** — Withdrawn by ADR 0116 (a stub that asks for an old name is refused or silent: english-conversion-contract/AC-6). Was: Given an anchor with PR 1, when a stub asks for the old or the new name of a hook, also with `toolchain-herstel` or `toolchain-repair`, then the same hook runs with the same exit code and output.
- **english-conversion-names/AC-8** — Withdrawn by ADR 0116 (`RAILS_ANKER` is gone; english-conversion-contract, rule 1). Was: Given only `RAILS_ANKER` or only `RAILS_ANCHOR`, then a hook uses it; given both with a different value, then the role gate exits 2 and the toolchain hook repairs nothing, also with a readable `origin/main`; and neither name reaches the checks that a hook starts.
- **english-conversion-names/AC-9** — Withdrawn by ADR 0116 (the label `leerpunt` is no longer read: english-conversion-contract/AC-8). Was: Given an issue with the label `leerpunt` or `lesson`, then the lesson workflow, the check and the search for signals and duplicates treat it the same; an old companion label or marker is replaced, never doubled.
- **english-conversion-names/AC-10** — Withdrawn by ADR 0116 (the old prefix is no longer read; english-conversion-contract, rule 1). Was: Given a session log with the prefix `rolhek:` or `role gate:`, then the refusal is counted the same.
- **english-conversion-names/AC-11** — Given a PR that adds a file or directory with a Dutch word in its name, then `check:language` is red; the kept names of D3 and `input-nul` are not. Test: `test/scripts/check-language-paths.test.ts`
- **english-conversion-names/AC-12** — Withdrawn by ADR 0116 (the rename map is gone; a Dutch file name is red: english-conversion-contract/AC-10). Was: Every pair of rule 1, frozen as a fixture copied from this spec, is in the map, and every file whose name `check:language` finds Dutch is in the map or in D3.
- **english-conversion-names/AC-13** — Changed by ADR 0116: the second half, that `metrics` and `issue:lesson` run the same file as `meting` and `issue:leerpunt`, went with the old names. Every `pnpm` name in `excludedCommands` has its script in `package.json`. Test: `test/rails/excluded-commands-names.test.ts`

PR 2 (each criterion on the loader was tested through the old and the new stub name; since ADR 0116 phase 9 only through the new one):

- **english-conversion-names/AC-14** — Given an anchor without the new hook names, then the role gate is refused with the existing line on a new session, without a network call or an old entry; and the status line prints nothing on stdout and exits 0, also without a network call. Test: `test/hooks/loader-names.test.ts`
- **english-conversion-names/AC-15** — Given that same anchor and a remote whose `main` has PR 1, then a workflow hook first fetches the new anchor and then runs; without a network it is refused. Test: `test/hooks/loader-names.test.ts`
- **english-conversion-names/AC-22** — Given that the script of the role gate, or of the workflow on `post-edit`, `stop` or `subagent-stop`, ends with another code than 0 or 2, then the loader exits 2. Test: `test/hooks/loader-names.test.ts`
- **english-conversion-names/AC-23** — Given a planted `.git/commondir`, then the role gate and the workflow gates are refused, the notification, session start and toolchain repair report it, and metrics and status line stay silent. Test: `test/hooks/loader-names.test.ts`
- **english-conversion-names/AC-24** — Changed by ADR 0116: the name `toolchain-herstel` is gone (english-conversion-contract/AC-6). Given `toolchain-repair` and an anchor that has the hook, then the loader fetches a new anchor in the cloud only, and turns every failure into one line with exit 0. Test: `test/hooks/loader-names.test.ts`
- **english-conversion-names/AC-25** — Given `session-start`, then the loader fetches the anchor and cleans old versions from its cache. Test: `test/hooks/loader-names.test.ts`
- **english-conversion-names/AC-26** — Changed by ADR 0116: the second half, that an old stub name starts the same hook as the new one, went with the old names (english-conversion-contract/AC-6). Every hook command in `.claude/settings.json` names an existing stub. Test: `test/hooks/loader-names.test.ts`
- **english-conversion-names/AC-16** — Withdrawn by ADR 0116 (the rename map is gone; a Dutch name is red: english-conversion-contract/AC-10). Was: No tracked file has the old path of a `file` entry (whole, or as an import or link that resolves to it), `pnpm` with an old script name, or an old environment name, except the files of D3, the doubles of rule 5, `docs/glossary.md`, the map, `.kit/parser-keywords.json`, `rails/hooks/lib/bilingual.mjs` and the specs of the conversion.
- **english-conversion-names/AC-17** — Changed by ADR 0116: `--rollen` is refused as an unknown flag (english-conversion-contract/AC-7). `new-resource.mjs` names `--roles` and no Dutch flag in its usage and messages. Test: `test/scripts/new-resource-roles-text.test.ts`
- **english-conversion-names/AC-18** — The outputs of rule 4 (`tokens.mjs`, `styles.json`, `new-app`, `check-toolchain`) have only the new fields and values. Test: `test/scripts/output-field-names.test.ts`
- **english-conversion-names/AC-19** — Each bucket `read`, `write` and `expensive` has the limit and window that its Dutch name had. Test: `src/core/shared/rate-limit-names.test.ts`
- **english-conversion-names/AC-20** — Given an app on the release before, when it updates, then no old `kit` file and no old script of `package.json` stays beside its new one, and the notice names each of the eight old `seed` files that stay. Test: `test/scripts/kit-update-renames.test.ts`
- **english-conversion-names/AC-21** — The app guard gives `pnpm issue:lesson` the verdict that `pnpm issue:leerpunt` had in every form it knows; and the old name, or a `package.json` that has a script of either name beside `issue:lesson`, never passes without a question. Test: `test/starter/guard-lesson-names.test.ts`
- **english-conversion-names/AC-27** — Every required check of `starter/github/ruleset.json` is a job of the starter that runs an existing script or workflow; and given an app that requires `check:catalogus`, when it updates, then the text of the update PR names the old check to take out before landing and the new ruleset to write after. Test: `test/starter/required-check-names.test.ts`
- **english-conversion-names/AC-28** — Withdrawn by ADR 0116 (the rename map is gone; the class of a path follows from the globs of the manifest, tested apart). Was: For every `file` entry that ships in an app, the class of the new path in the starter manifest is the class the old path had before PR 2, frozen as a fixture.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A session that started before PR 1 opens a branch with PR 2 | The role gate refuses until another hook fetched the anchor or the session starts again (AC-14); D5 names the one case without a refusal | n/a |
| An app skips the ruleset step | The PR of the update waits for `check:catalogus`; its text names the step (AC-27) | n/a |
| A session on an old branch after PR 2 is on `main` | Old stub, new anchor: the door (AC-7) until phase 9; then refused (english-conversion-contract/AC-6) | n/a |
| PR 2's own branch | The anchor is PR 1 and knows both names; `pnpm issue:lesson` is not trusted until PR 2 is on `main`, so lessons wait | n/a |
| An app on an older release writes a lesson | GitHub makes or uses `leerpunt`; since phase 9 it is no lesson for the template (english-conversion-contract/AC-8) until the app updates | n/a |
| An app changed a renamed `kit` file | The update is blocked for that file, as for any changed `kit` file | n/a |
| An app renames a seed file before the update | The new path is taken and the update stops: delete after the update, never rename before | n/a |
| Git pairs a small moved file wrongly | The check follows the map, not the similarity of git | n/a |
| A new Dutch file lands on `main` between the PRs | `check:language` is red for it since PR 1 (AC-11) | n/a |
| A test uses a Dutch path on purpose, such as one that must be refused | The name in the test text stays when it is no entry of the map | n/a |

## Also affects

- Two rules of ADR 0116's plan that this spec replaced: names, content and file names never in
  one commit with 90 % similarity (now: a move with its references, proven by kind `paths`), and the hook paths in one
  atomic PR without open branches (now: doubles, two PRs). In `docs/framework.md`, `AGENTS.md`, `CLAUDE.md` and
  `docs/operations/**` only names change.
- Existing tests that hold an old name change with the name; no test is removed. `.kit/floor.json`, `.kit/starter.json`,
  `eslint-suppressions.json`, `.github/CODEOWNERS` and `.kit/parser-keywords.json` follow.
- Links on raw.githubusercontent in `START-NIEUWE-APP.md` and `docs/nieuwe-app.md`: they change with the files and work
  once PR 2 is on `main`.
- **Protected files, the owner's yes before the edit** (OV-1):
  - `.claude/`: `settings.json`; `gates.json`; `repo.md`; in `hooks/` the loader, the five stubs and `effect.mjs`; agents
    architect, developer, reviewer, tester; rules api, core, database, web; skills adopt-design, deliver (cleanup, landing,
    lessons, pull-request), migration, new-component, new-integration, new-route, new-screen, security-review,
    skill-sharpen, spec, tdd;
  - `.github/`: CODEOWNERS, the lesson form, the PR template, the workflows ci, dependency-achterstand and leerpunt;
  - `starter/`: `AGENTS.md`, `CLAUDE.kit.md`, `package.json`, `lefthook.yml`, `hooks/guard.mjs`, `github/ruleset.json`,
    `github/workflows/ci.yml`; in `.claude/` `settings.json`, `repo.md`, agents developer, reviewer, tester, skills
    deliver/lessons and spec;
  - the root: `AGENTS.md`, `CLAUDE.md`, `package.json`, `lefthook.yml`, `eslint.config.js`, `.env.example` (one line names a
    renamed script); also `docs/framework.md` and `scripts/kit/pr-merge.mjs`.

  The `allowed-tools` of the skill `spec` names `feiten.mjs`. Auto mode can refuse that edit: then the owner makes it.
- `check:new-resource`, `check-core`, `pnpm test:db` and `pnpm ui:check` run in both PRs. `check:migrations`, permission
  tests: n/a — no migration or permission.

## Out of scope

Phase 9, one PR (spec english-conversion-contract; it does not wait for apps):

- Dutch out of the parsers and the word table, with red fixtures for Dutch input; the canonical name of keys, flags and
  metric values becomes English;
- the doubles of rule 5; the label `leerpunt` only when no app writes it any more;
- the violation keys of the ratchet;
- the map, the conversion tools with their tests and fixtures, `rename-paths.mjs`, and `check:language` strict;
- the update step that runs `g2Copy` in an app, and the trial sessions.

Also out: the database track, the names of D3, and any change of behaviour.

## Test plan

- PR 1: the tester writes AC-1 to AC-13 red before the build, with wrong input for every refusal. The PR shows a dry run
  of `rename-paths.mjs` over the whole map in a scratch clone, with `pnpm ratchet`: no unexplained difference, and no check
  that says something else than the table of rule 6.
- PR 2: the tester writes AC-14 to AC-28 red. The attack corpus and the refusal tests give the same verdicts; their texts
  differ only by names. `pnpm check:invariance <base>..HEAD --require-trailer --one-kind` is green, with its output in
  the PR.
- The reviewer reads the `none` commits line by line and the list of names in the PR body. In PR 1 the reviewer reads the
  map.
- By hand, before landing PR 2: a new session on its branch starts, the role gate refuses `git push origin main`, the
  status line shows, and a session on an older branch still does the same.
- After landing: one lesson is written with `pnpm issue:lesson` and gets the label `lesson`.

## Open questions

The owner said yes to OV-1 and OV-5 on 2026-12-29; the others follow the recommendation, and landing confirms them.

- **OV-1** — May the agents edit the protected files listed under "Also affects", only for names, hook commands and the
  doubles of rule 5? Recommendation: yes, one approval for the whole list; the owner still reads and lands both PRs.
- **OV-2** — Eight example files are the app's own and are not removed by an update. Recommendation: rename them and tell
  apps to delete the old ones (one step in the notes). Keeping them leaves eight Dutch names for good in every new app.
- **OV-3** — What stays Dutch for good (D3): addresses that users see, names of specs and ADRs, the privacy register and
  the local metrics directory. Recommendation: agree. Changing an address breaks links in mail and bookmarks; that is a
  product choice, not part of this conversion.
- **OV-4** — Rename the 573 test and fixture files as well? Recommendation: yes. The tool does it and the proof covers it;
  leaving them out keeps `check:language` from ever being strict.
- **OV-5** — Remove the stub `.claude/hooks/effect.mjs` (withdrawn), which starts nothing and which no setting names? Recommendation:
  yes. Without that yes it stays and gets the new loader name.
