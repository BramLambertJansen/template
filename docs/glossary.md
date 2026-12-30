# Glossary

Dutch → English terms for the conversion of [ADR 0116](template/adr/0116-english-as-repository-language.md). The list is
permanent: it is the bridge to the Dutch history (issues, PRs, commits, `docs/roadmap-archief.md`). It
only grows; a term never gets a second translation (P4). This file is a fixed exception of the language check.
A Dutch word, key, option or label in code font in a finished spec or ADR stands for the English form in this list; no
script reads the Dutch form any more (spec `english-conversion-contract`).

Spelling: American English, for example *color*, *behavior*, *catalog*; decided 2026-12-08. This also changes the English
of a frozen row where it was spelled British (not a second translation, P4). The PR template heading `Behaviour` stays
until the template switches (issue #1349).

A table may add a third column `Avoid` with rejected translations, comma-separated. The strict channel `glossary` in
`pnpm ratchet` (`scripts/kit/glossary.mjs`) is red when the same Dutch entry (the whole first cell, ignoring case
and backticks) has two translations, and when a line
added against `main` uses an avoid term outside a code span.

## Frozen terms

Decided by the owner (2026-12-02; the rulebook terms from `regelboek` on: 2026-12-05, spec `docs/template/specs/english-conversion-rulebook.md`, D2; the docs terms from marker `(vervallen)` after a path on: confirmed with the merge of spec `docs/template/specs/english-conversion-docs.md`, D9; `trede` in prose: 2026-12-07; `werkmap` as current directory and `uitvoerder`: 2026-12-08; the lesson form, the PR section `## Leerpunt` with its scenario run lines and the template headings: confirmed with the merge of the last part of phase 6).

| Dutch | English |
|---|---|
| eigenaar | owner |
| hoofdsessie | main session |
| werkstraat | workflow (a GitHub Actions file stays "CI workflow") |
| rolhek | role gate |
| kooi (`kooi.mjs`) | cage (`cage.mjs`) |
| leerpunt | lesson |
| besluit-PR | decision PR |
| eigenaarpad | owner path |
| gate-pad | gate path |
| licht / volledig (route) | light / full |
| beperkte fix | limited fix |
| risicowerk | risk work |
| kritiek werk | critical work |
| spec status `voorstel` / `goedgekeurd` / `gebouwd` / `vervallen` | `proposed` / `approved` / `built` / `withdrawn` |
| ADR status `voorgesteld` / `geaccepteerd` / `vervangen door` / `vervallen` | `proposed` / `accepted` / `superseded by` / `withdrawn` |
| `Toets:` / `(nieuw)` / `(voorbeeld)` | `Test:` / `(new)` / `(example)` |
| `n.v.t. — reden` | `n/a — reason` |
| `Herzien:` | `Revised:` |
| roadmap `Nu` / `Volgende` / `Geparkeerd` / `Besluiten` | `Now` / `Next` / `Parked` / `Decisions` |
| `terug als:` | `back when:` |
| `aanleiding:` | `trigger:` |
| schil | shell |
| feiten / recepten / meting / leespad | facts / recipes / metrics / reading-path |
| schaduw, schaduwmodus | shadow, shadow mode |
| onderhoudsmodus | maintenance mode |
| moet / mag / nooit / alleen | must / may / never / only (never "should" for "moet") |
| skill `opleveren` | `/deliver` |
| skills `migratie`, `nieuw-route`, `nieuw-scherm`, `nieuw-component`, `nieuwe-koppeling`, `ontwerp-overnemen` | `/migration`, `/new-route`, `/new-screen`, `/new-component`, `/new-integration`, `/adopt-design` |
| label `leerpunt` | label `lesson` |
| R-id prefixes WERK, PRINC, LAAG, ROL, UIT, OPSL, FASE | WORK, PRIN, LAYER, ROLE, EXC, STOR, PHASE (numbers stay) |
| regelboek | rulebook |
| gouden pad | golden path |
| padregel | path rule |
| werkmap | worktree |
| bewaking | safeguards |
| koppeling | integration |
| leerlus | learning loop |
| akkoord (van de eigenaar) | approval |
| mini-spec | mini spec |
| AC-dekking | AC coverage |
| padtabel | path table |
| beslisroute | decision route |
| uitzondering (limitatief) | exception (closed list) |
| verplicht | mandatory |
| norm words `mag niet` / `uitsluitend` | `may not` / `exclusively` |
| `Hoe (geen norm)` | `How (not a norm)` |
| path-rule heading `Besloten, nog niet gebouwd` | `Decided, not yet built` |
| gate-register | gate registry |
| onderdrukking | suppression |
| spiegeling | mirror |
| herijking | recalibration |
| review findings `Leerpunt: ja` / `nee` | `Lesson: yes` / `no` |
| marker `(vervallen)` after a path | `(withdrawn)` |
| `Vervallen door ADR <n> … Was: …` | `Withdrawn by ADR <n> … Was: …` |
| ADR header `Wijzigt` / `Herziet` / `Vervangt` | `Changes` / `Revises` / `Supersedes` |
| `fase <n>, stuk <n>` (roadmap) | `phase <n>, part <n>` |
| `meting` (in a trigger) | `metrics` |
| `uit fase <n>` (roadmap) | `from phase <n>` |
| `doorlopend` (roadmap) | `ongoing` |
| `stand <datum>` (roadmap) | `as of <date>` |
| stuk (roadmap) | part |
| `Klaar als:` / `Gedaan:` / `Stand:` (roadmap) | `Done when:` / `Done:` / `State:` |
| spec headings `Doel` / `Rollen en wie wat ziet` / `Datawijzigingen (met grants)` / `Routes en foutcodes` / `Koppeling` / `Kopieer de vorm van` / `Hergebruik en UX` / `Acceptatiecriteria` / `Randgevallen` / `Raakt ook` / `Buiten scope` / `Testplan` / `Open vragen` | `Goal` / `Roles and who sees what` / `Data changes (with grants)` / `Routes and error codes` / `Integration` / `Copy the shape of` / `Reuse and UX` / `Acceptance criteria` / `Edge cases` / `Also affects` / `Out of scope` / `Test plan` / `Open questions` |
| spec front-matter key `sjabloon` | `template` |
| marker `(nog niet gebouwd)` | `(not yet built)` |
| marker `(vervallen)` | `(withdrawn)` |
| fragment kinds `toegevoegd`, `gewijzigd`, `opgelost`, `verwijderd`, `documentatie` | `added`, `changed`, `fixed`, `removed`, `documentation` |
| changelog heading `Bij een update` | `When updating` |
| update note `eerst in een eigen PR` | `first in its own PR` |
| recipe card columns `Taak`, `Lokaal`, cell `idem` | `Task`, `Local`, cell `same` |
| README headings `Wat de app is`, `Rollen`, `Provider en host`, `Nieuwe app starten`, `Fundering`, `Eigen commando's en valkuilen` | `What the app is`, `Roles`, `Provider and host`, `Starting a new app`, `Foundation`, `Own commands and pitfalls` |
| vangnet, vertrouwensgrens | safety net, trust boundary |
| afspraak (an unenforced convention) | convention |
| anker, plaatshouder, overdracht | anchor, placeholder, handover |
| partnerstap, beheerrol, bewaarcatalogus | partner step, admin role, retention catalog |
| trede (of the lesson ladder, in prose) | step |
| werkmap (the current directory after a change of directory, not a git worktree) | working directory |
| uitvoerder (of a shadow check) | executor (not "runner": that is the runner of runner checks) |
| PR section `## Leerpunt`, `trede`, `bewijs` | `## Lesson`, `step`, `evidence` |
| `geen test:` / `meting:` / `baseline:` / `geen baseline:` | `no test:` / `metrics:` / `baseline:` / `no baseline:` |
| `Prompt:` / `Beginstand:` / `Criterium:` | `Prompt:` / `Start state:` / `Criterion:` |
| `Onderbouwing`, `achterhaald:` | `Rationale`, `outdated:` |
| issue-form headings `Bron`, `Kosten`, `Generieke reproductie`, `Voorstel voor de plek`, `Template-SHA van de app`, `Eerder` | `Source`, `Cost`, `Generic reproduction`, `Proposed place`, `Template SHA of the app`, `Earlier` |
| lesson kinds `Doorgeglipte fout`, `Herhaald handwerk`, `Onduidelijke instructie`, `Ontbrekend component`, `Wrijving in de werkstraat`, `Valkuil zonder check`, `Efficiëntie van de code`, `Kracht van de coding agent`, `Tokenefficiëntie` | `Missed error`, `Repeated manual work`, `Unclear instruction`, `Missing component`, `Friction in the workflow`, `Pitfall without a check`, `Code efficiency`, `Coding agent strength`, `Token efficiency` |
| lesson places `Schrappen of vereenvoudigen`, `Gouden pad of generator` | `Remove or simplify`, `Golden path or generator` |
| rationale parts `Overname:`, `Terugval:` | `Takeover:`, `Fallback:` |
| PR template headings `In gewone taal`, `Wat en waarom`, `Gedrag`, `Bewijs`, `Majorchecklist` | `In plain words`, `What and why`, `Behaviour`, `Evidence`, `Major checklist` |
| ADR template headings `Besluit`, `Alternatieven`, `Gevolgen` | `Decision`, `Alternatives`, `Consequences` |
| design mapping headings `Componenten`, `Voorgestelde varianten`, `Lettertypen`, `Bewust buiten` | `Components`, `Proposed variants`, `Fonts`, `Deliberately left out` |
| issue-form heading `Soort`, title prefix `Leerpunt: ` | `Kind`, `Lesson: ` |
| scenario run lines `ja` / `nee` | `yes` / `no` |

## Renamed routes

Since [ADR 0126](template/adr/0126-three-work-routes.md) (2026-12-23) the routes have new names. The frozen rows above stay, because
older issues, PRs, ADRs and specs use those words. Read them as:

- light (Dutch: licht) → **lite**
- full (Dutch: volledig), without risk work → **full**
- risk work (Dutch: risicowerk) → **ultra**; "risk work" stays as the name of the list in R-WORK-04
- critical work (Dutch: kritiek werk) → a path of R-WORK-05: it sets who lands the PR; code there is ultra, a small text change or a PR that only moves pins can be lite

## Proposed terms

Proposed in the phase 0 PR and in the PR of each part of phase 2; the merge confirmed them. The conversion is done
(spec `docs/template/specs/english-conversion-contract.md`): the code reads only the English column.

| Dutch | English |
|---|---|
| reviewer report `## Bevindingen`, `Runnerbewijs: … groen op …`, `Omzeiling: geen` | `## Findings`, `Runner evidence: … green on …`, `Circumvention: none` |
| reviewer report `goedgekeurd onder voorbehoud van runnerchecks` | `approved subject to runner checks` |
| environment `KIT_MELDING`, value `uit` | `KIT_NOTIFY`, value `off` |
| environment `GATE_WEINIG_GEHEUGEN`, `METING_DIR`, `METING_GH`, `METING_GH_TIMEOUT_MS` | `GATE_LOW_MEMORY`, `METRICS_DIR`, `METRICS_GH`, `METRICS_GH_TIMEOUT_MS` |
| environment `RAILS_ANKER`, `KIT_MELDING_TITEL`, `KIT_MELDING_TEKST`, `UI_DEEL`, `DEEL` | `RAILS_ANCHOR`, `KIT_NOTIFY_TITLE`, `KIT_NOTIFY_TEXT`, `UI_SHARD`, `SHARD` |
| environment `NIEUWE_APP_WERKMAP`, `NIEUWE_APP_BEZETTE_POORTEN`, `NIEUWE_APP_INOTIFY_WATCHES`, `NIEUWE_APP_OS_RELEASE`, `NIEUWE_APP_PID1_COMM` | `NEW_APP_WORKTREE`, `NEW_APP_BUSY_PORTS`, `NEW_APP_INOTIFY_WATCHES`, `NEW_APP_OS_RELEASE`, `NEW_APP_PID1_COMM` |
| environment in tests `KOOI_GEHEIM`, `KOOI_HOME`, `NEGEER_TERM`, `HOOK_VEROUDER`, `STUB_MIGRATIES`, `STUB_FAALT`, `MISE_FAALT`, `MISE_ONTBREEKT`, `MISE_BLIJFT_ONTBREKEN`, `PNPM_VERSIE` | `CAGE_SECRET`, `CAGE_HOME`, `IGNORE_TERM`, `HOOK_AGE`, `STUB_MIGRATIONS`, `STUB_FAILS`, `MISE_FAILS`, `MISE_MISSING`, `MISE_STAYS_MISSING`, `PNPM_VERSION` |
| facts line `Begin met de feiten` / `Begin met taakrelevante feiten` | `Start with the facts` / `Start with task-relevant facts` |
| status line suffix `gevalideerd: <sha>` | `validated: <sha>` |
| CI job and script `leerpunt-check` | `lesson-check` |
| check keys `docs:ac-toets:…`, `docs:normen:geen-basis`, `onderdrukkingen:geen-basis` | `docs:ac-check:…`, `docs:norms:no-base`, `onderdrukkingen:no-base` |
| labels `leerpunt-onvolledig`, `leerpunt-zonder-bewijs` | `lesson-incomplete`, `lesson-without-evidence` |
| issue title `Toolchain: achterstand of volgende major` | `Toolchain: backlog or next major` |
| `.claude/gates.json` keys `paden`, `onderhoud`, `schrijven`, `besluit`, `altijdVragen`, `voorReview`, `goedkeurders`, `werkmapNegeer`, `leerpunt` | `paths`, `maintenance`, `write`, `decision`, `alwaysAsk`, `beforeReview`, `approvers`, `worktreeIgnore`, `lesson` |
| `pnpm` scripts `meting`, `leespad`, `check:catalogus`, `check:schillen` | `metrics`, `reading-path`, `check:catalog`, `check:shells` |
| flags `--zonder-codeql`, `--datum`, `--alle` | `--without-codeql`, `--date`, `--all` |
| `feiten.mjs pad` / `hoofdstuk` | `facts.mjs path` / `chapter` |
| `werkstraat.mjs toolchain-herstel` | `workflow.mjs toolchain-repair` |
| `bijhalen main` / `volg` / `terug` | `sync main` / `follow` / `back` |
| metric names `eigenaarberichten`, `beurten`, `prompts` | `ownerMessages`, `turns`, `permissionRequests` |
| `me` contract fields `naam`, `rol`, `tweestap`, `apparaat`, `aangemaakt`, `laatstActief`, `huidig` | `name`, `role`, `twoFactor`, `device`, `createdAt`, `lastActiveAt`, `current` |
| account list and invitation fields `naam`, `rol`, `aangemaakt`, `laatstIngelogd`, `gedeactiveerd`, `geblokkeerd`, `uitnodiging` | `name`, `role`, `createdAt`, `lastLoginAt`, `deactivated`, `blocked`, `invitation` |
| account status `actief`, `uitgenodigd`, `geblokkeerd`, `gedeactiveerd` | `active`, `invited`, `blocked`, `deactivated` |
| invitation status `wachtrij`, `verstuurd`, `mislukt` | `queued`, `sent`, `failed` |
| email confirmation path `/me/email/bevestigen`, field `stap`, values `oud`, `nieuw` | `/me/email/confirm`, `step`, `old`, `new` |
| export envelope `formaat`, `gemaakt`, `kern`; lists `sessies` | `format`, `createdAt`, `core`; `sessions` |
| export fields `naam`, `rol`, `aangemaakt`, `laatsteLogin`, `soort`, `tijd`, `actie`, `doeltype`, `doelId` | `name`, `role`, `createdAt`, `lastLoginAt`, `kind`, `at`, `action`, `targetType`, `targetId` |
| export actor values `zelf`, `ander`, `systeem` | `self`, `other`, `system` |
| exporter `bestanden` with `naam`, `type`, `grootte`, `aangemaakt` | `files` with `filename`, `contentType`, `sizeBytes`, `createdAt` |
| dev login field `rol` | `role` |
| sort values `nieuwste`, `oudste`, `naam-az`, `naam-za` | `newest`, `oldest`, `name-asc`, `name-desc` |
| generated list item field `aangemaakt` | `createdAt` |
| test comment `GEWIJZIGD` / `AC-tekst klopt` | `CHANGED` / `AC text holds` |
| changelog fragment key `soort:` | `kind:` |
| normen list target `geschrapt:` | `dropped:` |
| refusal words `weigert`, `weigeren`, `verboden`, `dicht` | `refuses`, `refuse`, `forbidden`, `closed` |
| claim words `zonder prompt`, `rolhek`, separators en, of | `without a prompt`, `role gate`, separators and, or |
| golden-path heading `Een tweede schil` | `A second shell` |
| column `app.roles.beheer`, parameter `p_beheer` | `app.roles.counts_as_admin`, `p_counts_as_admin` |
| functions `has_counted_beheer`, `roles_keep_one_beheer` | `has_counted_admin`, `roles_keep_one_admin` |
| `.claude/gates.json` keys `testpaden`, `gegenereerd`, `migraties`, `mcpLezen`, `schrijfrecht`, `zelfladend` | `testPaths`, `generated`, `migrations`, `mcpReadOnly`, `writeAccess`, `selfLoading` |
| path table values `vrij`, `eigenaar`, `besluit-pr` | `free`, `owner`, `decision-pr` |
| merge value `niet-kritiek` | `non-critical` |
| `hoofdsessie` as a config or record value | `main-session` |
| `.kit/schaduw.json` keys `naam`, `soort`, `eind`, `drempel`, `aangepast`, `aanpassen`, `verwijderen` | `name`, `kind`, `end`, `threshold`, `adjusted`, `adjust`, `remove` |
| shadow kind value `lintregel` | `lint-rule` |
| `feiten.mjs` subcommands `migraties`, `permissies`, `foutcodes`, `koppelingen`, `componenten`, `fase`, `recepten` | `migrations`, `permissions`, `error-codes`, `integrations`, `components`, `phase`, `recipes` |
| `meting` flags `--sessie`, `--pr-tabel` | `--session`, `--pr-table` |
| `leespad`/`reviewpakket` flags `--basis`, `--sinds` | `--base`, `--since` |
| runner flag `--sta-wijzigingen-toe` | `--allow-changes` |
| flags `--schrijf`, `--deel`, `--bewaar`, `--rollen`, `--zonder-werkmap` | `--write`, `--shard`, `--keep`, `--roles`, `--without-worktree` |
| `nieuwe-app.mjs` subcommands `koppel`, `poorten`, `db-bewijs`, `repo-instellingen` | `connect`, `ports`, `db-proof`, `repo-settings` |
| `nieuwe-app.mjs` flags `--zichtbaarheid`, `--beschrijving`, `--controleer` | `--visibility`, `--description`, `--check` |
| `ontwerp-meten.mjs` flags `--naam`, `--uit` | `--name`, `--out` |
| `pnpm-installeer.mjs` flag `--modus`, value `werkmap` | `--mode`, value `worktree` |
| runner suite `gen-volgorde` | `gen-order` |
| `db-generate.sh` flag `--van-pr` | `--from-pr` |
| `kooi.mjs` flags `--werkmap`, `--streng`, `--proef` | `--worktree`, `--strict`, `--trial` |
| owner comments `duplicaat van`, `opgelost:` | `duplicate of`, `resolved:` |
| app facts heading `Begrippen` | `Terms` |
| opleveren (in prose) | ship |
