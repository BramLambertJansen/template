# Template en framework solidificeren: waar agents gokken

## Summary (English)

Review document, dated 2026-12-01 on `main` `55340f9`, on where agents have to guess in the template and the framework;
it is no spec or ADR and gives no mandate. Eight read-only reviewers, each with a separate cross-checker, kept 82 of 84
findings. The code is healthy at its core: the guessing comes mostly from drift between places that repeat the same norm
and from prose that promises a gate that does not (fully) exist, with one real security gap in the database invariants.
It groups the findings into seven themes and 17 work packages with a route and an order. Owner decisions on 2026-12-01:
spec status in an app stays an owner decision, checked by `pr:merge`; a heading that does not apply gets `n.v.t. — reden`;
no separate tester outside risk work; only the agent `reviewer` counts as review; `build` stays in CI only; and DataTable
with `loadMore` becomes the standard list pattern. The appendix lists all findings; the full detail is in
`2026-12-01-solidificeren-bevindingen.md`. The Dutch text below is the original, kept unchanged.

Datum: 1 december 2026. Basis: `main` `55340f9`. Soort: reviewdocument, geen spec of ADR; geeft geen mandaat.
Vraag van de eigenaar: het template en framework solidificeren en stabiliseren, zodat agents zo min mogelijk hoeven te
gokken, zowel in de code als in het agentwerk.

## 1. Methode en nulmeting

- Acht reviewers, elk met een schone context en alleen leesrechten, per dimensie: instructies, werkstraat, hooks, gates,
  core-API, web, database en gouden paden. Per dimensie probeerde een aparte tegenlezer elke bevinding te weerleggen.
  Van de 84 bevindingen bleven er 82 staan: 47 volledig bevestigd, 35 deels. Bij die 35 is de ernst vaak verlaagd.
- `pnpm gate:fast` op de basis is groen (11 gates). 36 tests sloeg hij over, omdat de kooi (bubblewrap) in de
  cloudsandbox niet start. Die tests draaien in CI (ADR 0088).
- De beschermingsniveaus komen uit `node scripts/kit/feiten.mjs pad <pad>`.

Het patroon is duidelijk. De code is in de kern gezond: geen bevinding laat een bestaande gate rood worden. Het gokken
zit bijna geheel in drift tussen de plekken die dezelfde norm herhalen, en in proza die een gate belooft die er niet
(helemaal) is.

## 2. Thema's (grondoorzaken)

**T1. Eén norm op meerdere plekken, uit elkaar gegroeid.** Dit is de grootste bron van gokken.
- AGENTS.md:26, R-WERK-09 en rules/api.md:13 beschrijven `defineRoute({ method, path, input, output, permission, handler })`.
  De echte vorm is `defineRoute(contract, handler[, { prepare }])`, zoals rules/api.md:49 en de code laten zien.
- docs/gouden-pad.md noemt `prepare` "niet beschikbaar" en gebruikt het twee secties later.
- De rolverdeling spreekt zichzelf tegen:
  - Wie zet de securitysuite-declaratie (`test/security/resources.ts`)? AGENTS.md zegt de tester, nieuw-route zegt de hoofdsessie.
  - Wie past een bestaande test aan die fout lijkt? R-TEST-02 zegt de tester, tester.md zegt de hoofdsessie, het rolhek doet weer iets anders.
  - R-ROL-01 en R-WERK-10 verschillen over de developer en gate-paden.
- In docs/nieuwe-app.md §5.1 staat een alinea dubbel, met `git merge template/main` tegenover een `template-v`-tag.
- Kleinere drift:
  - R-CI-01 zegt `ubuntu-24.04`, de workflows draaien op `ubuntu-26.04`.
  - R-ARCH-10 mist mappen.
  - Onder de kop "Besloten, nog niet gebouwd" in `.claude/rules` staat gebouwd werk.
  - De UI-docs zeggen "niet gebouwd" over componenten die er zijn.

R-DOC-06 ("één plek per norm") wordt alleen voor de letterlijke kopie in `.claude/rules` afgedwongen. Herformuleringen in
skills, het gouden pad en de sjablonen lopen ongemerkt achter.

**T2. Eén woord voor twee assen.**
- "Beschermd pad" betekent soms de schrijfgate (`schrijven >= gate`, rolhek) en soms de eigenaarmerge (`besluit != agent`,
  `pr:merge`). Een agent die een permissie toevoegt, leest in nieuw-route:19 "geen gate" en verwacht zelf te mergen. Daarna
  weigert `pr:merge` dat.
- "Goedgekeurde spec": de agent zet die status zelf, terwijl de echte poort de spec-review is.
- "Gedragswijziging" in de lichte route: telt een bugfix mee?

**T3. Proza belooft een gate die er niet (helemaal) is.** Dit botst met R-PRINC-01.
- Database. Dit is het enige thema met een echt beveiligingsgat:
  - Tabellen en functies in een nieuw schema ontsnappen aan elke runtime-invariant.
  - check-policies telt een policynaam in commentaar, `pass()` of `skip()` mee.
  - Bij een `-- migrate:down`-sectie leest check-secdef de down-SQL alsof die draait, waardoor de owner-check kan wegvallen.
  - `no force row level security` en R-DB-14 (de FK-actie naar `better_auth."user"`) worden nergens getoetst.
- Het spec-sjabloon zegt dat check-docs het Toets-pad en de AC-naam controleert. Dat doet het niet.
- `gates.mjs` noemt zichzelf de enige gate-tabel, maar CI eist ook `pnpm build`, `check:new-resource`, `image` en `secrets`.
- `pr:merge` zegt dat hij alles toetst, maar controleert geen open reviewgesprekken.

**T4. De instructies kennen de cloudroute niet, en de cloud weigert GraphQL.**
- recepten.md zegt dat `pr:resolve` in de cloud hetzelfde werkt. Het script gebruikt GraphQL.
- opleveren schrijft `gh issue list/view` voor (GraphQL) voor de leerpuntzoektocht en de doelcheck.
- De levenscyclus van branches (start en opruimen) spreekt zichzelf tegen bij een opgelegde `claude/...`-branch.

**T5. Een hook eist iets anders dan de instructie, en de weigertekst wijst niet de toegestane route.**
- Een verse branch vraagt `git fetch ... && git switch ...` in één aanroep, terwijl CLAUDE.md "één commando per aanroep" zegt.
- Een kale `dir/*` wordt voor elke rol geweigerd, met een cryptische melding.
- In settings.json staan allowregels voor `git push origin feat/*` die nooit kunnen gelden.
- `feiten.mjs` met een absoluut pad wordt voor de reviewer geweigerd.
- De tester-stop blokkeert op typecheck- en lintfouten buiten de testpaden.
- Een ad-hoc subagent telt volgens CLAUDE.md als reviewer, maar slaat de stopgate van de reviewer over.

**T6. Valkuilen in de kit die typecheck en unit tests doorlaten.**
- `ctx.audit` is in een GET-handler getypeerd, maar faalt altijd, omdat de transactie read-only is.
- GET- en DELETE-input wordt met `String(v)` geserialiseerd, ook als het contract iets anders dan een string declareert.
- `createApp` accepteert dubbele routes en paden die botsen met core.
- De generator maakt `:id` zonder UUID-vorm: een ongeldige id geeft 500.
- RouteError, NotFound en CenteredCard renderen een tweede `<main>` in de shell.
- ConfirmDialog laat de foutafhandeling aan elke aanroeper over: drie varianten, waarvan twee fout.
- Een mislukte "Meer laden" wist de hele lijst.
- Er zijn twee lijstpatronen, meerdere busy-vormen en geen TextLink-component.

**T7. De gates zijn gevoelig voor de toestand van git.**
- check-docs gebruikt `git ls-files` zonder `-z` en crasht op een unstaged delete of een niet-ASCII-pad.
- Zonder `origin/main` gedraagt elk script zich anders: rood, stil groen, of HEAD vergeleken met HEAD.

## 3. Werkpakketten

Elk pakket is één onderwerp (R-REPO-05). Vrijwel alles raakt een eigenaarpad, dus de eigenaar merget.

| # | Pakket | Dekt (hoog/medium) | Route | Besluit vooraf |
|---|---|---|---|---|
| WP1 | Route-API-proza gelijk aan de code: `defineRoute`, `prepare`, GET read-only (AGENTS, R-WERK-09, rules/api, gouden pad) | defineroute-signatuur-fout, gouden-pad-prepare-* | licht | nee |
| WP3 | Cloudroute bij oplevering: `pr:resolve`, leerpunt-issues via REST, branchlevenscyclus, pending versus rood main | pr-resolve-cloud-graphql, cloud-leerpunt-gh-issue, cloud-branch-lifecycle | licht | nee |
| WP6 | Bouwskills gelijk aan rolverdeling en volgorde: tests vóór handler, wie zet de declaratie, één migratie, migratieskill compleet | tests-na-implementatie-in-pad, declaratie-wie-zet, one-migration-vs-golden-path, migratie-skill-gaps | licht | nee |
| WP4 | Runtime-invarianten in de database: schema-allowlist en FK-actie naar `better_auth."user"` | db-schema-allowlist-missing, fk-delete-action-unchecked | volledig, risicowerk | voorleggen |
| WP5 | Statische migratiegates: alleen de up-sectie, FORCE RLS, check-policies niet te omzeilen, search_path | secdef-down-section-hides-owner, no-force-rls-unchecked, check-policies-substring-bypass | volledig, risicowerk | nee |
| WP2 | Eén term per as: "gate-pad" en "eigenaarpad"; `feiten.mjs pad` toont de merge | beschermd-pad-overloaded, spec-merge-besluit-contradiction, rol01-developer-gates | licht (proza) | ja (B1) |
| WP7 | Generator: UUID-id, anker per lijst, één lijstpatroon (DataTable) | generator-id-geen-uuid | volledig | ja (B6) |
| WP11 | Gate-robuustheid: `ls-files -z`, één gedeelde `basisVan` en één beleid zonder `origin/main` | check-docs-ls-files-not-z, no-origin-main-inconsistent | volledig | nee |
| WP12 | Register van vereiste checks: `build` in het register, DoD met `pr:verify` voor checks die alleen in CI draaien, scriptcheck over alle bindende docs | ci-gates-outside-register | volledig | ja (B5) |
| WP8 | Kitvalkuilen in core: dubbele of gereserveerde routes, GET-input alleen string, geen `audit` in GET | createapp-no-duplicate..., get-input-serialization..., get-route-audit... | volledig | nee |
| WP13 | Spec-sjablonen eenduidig; strikte ac-toets; `_mini.md` genoemd | spec-skeleton-omit-heads, toets-claim-not-enforced | volledig | ja (B2) |
| WP9a | Instructiefrictie in proza: uitzondering voor een verse branch, globregel, ad-hoc reviewer | kale-glob-gh-weigering, adhoc-subagent-rol | licht | ja (B4) |
| WP9b / WP10 | Weigerteksten van het rolhek; de tester-stop blokkeert alleen op eigen bestanden | tester-stop-lus | volledig | besluit-PR (`rails/hooks`) |
| WP16 | Rolregels en reviewproces: wie past een test aan, tester in de lichte route, reviewpakket, voorbehoud | tester-existing-test-contradiction | licht | ja (B3) |
| WP14 | Correctheid van de web-kit: één `<main>`, ConfirmDialog met `error`-prop, AsyncView behoudt data | nested-main-in-shell, confirmdialog..., infinite-list... | volledig (mini-spec) | nee |
| WP15 | UI-idiomen en UI-docs: busy of disabled, TextLink, PasswordInput, verouderde ui-docs | (laag) | licht / volledig | ja (B6) |
| WP17 | Restopruiming: nieuwe-app.md §5.1, R-ARCH-10, kop in rules, env/auth/shutdown, wees-stub `effect.mjs`, dode push-regels | nieuwe-app-dubbele-koppelalinea | licht | `.claude/hooks` en settings: eigenaar |

Voorgestelde volgorde naar waarde voor "minder gokken" en stabiliteit:

1. WP1, omdat AGENTS.md elke sessie geladen wordt en nu fout is.
2. WP3, omdat elke cloud-PR daar vastloopt.
3. WP6.
4. WP4 en WP5, het enige veiligheidsgat.
5. WP2.
6. WP7.
7. WP11 en WP12.
8. WP8.
9. WP13.
10. WP9a en WP16.
11. WP9b en WP10.
12. WP14, WP15 en WP17.

**Meta-gate tegen T1.** Breid de bestaande spiegelingscheck in check-docs uit:
- of een `pnpm <script>` bestaat, in alle bindende docs (nu alleen AGENTS, CLAUDE en `.claude/**`);
- of `bestand:regel`-verwijzingen in de ui-docs en het gouden pad nog kloppen;
- een korte lijst verboden verouderde formuleringen, zoals `defineRoute({`, "geen beschikbare handler-API" en
  `git merge template/main`.

Dat is goedkoper dan elke drift apart te herstellen, en voorkomt dat dezelfde drift terugkomt.

## 4. Beslisvragen voor de eigenaar

- **B1** Blijft de specstatus in een app altijd een eigenaarbesluit? Zo ja, dan krijgt `pr:merge` een check op statusregels.
- **B2** Spec-koppen die niet van toepassing zijn: weglaten, of "n.v.t. — reden"?
- **B3** Volgt de lichte route met een gedragswijziging ADR 0090, dus zonder aparte tester buiten risicowerk?
- **B4** De ad-hoc subagent als reviewer: versmalt R-ROL-05 tot alleen de agent `reviewer`, of krijgt elke subagent de stopgate van de reviewer?
- **B5** Mag `build` in `gate:fast` komen? Pre-push wordt daar trager van.
- **B6** Wordt DataTable met `loadMore` het standaardlijstpatroon, en komt er een TextLink-component?

Besluiten van de eigenaar op 1 december 2026 (in de sessie; de merge van de werkpakket-PR's is het besluit):

- **B1** Ja: de specstatus in een app blijft een eigenaarbesluit, met een check in `pr:merge` (WP2).
- **B2** "n.v.t. — reden" bij een kop die niet van toepassing is (WP13).
- **B3** Ja, volg ADR 0090: geen aparte tester buiten risicowerk (WP16).
- **B4** Alleen de agent `reviewer` telt als review (WP9a).
- **B5** Nee: `build` blijft alleen in CI; het register en `feiten.mjs gates` noemen expliciet wat alleen in CI draait (WP12).
- **B6** De eigenaar legde de keuze bij de hoofdsessie, met stabiliteit voorop. DataTable met `loadMore` wordt het
  standaardlijstpatroon (WP7, spec [resource-generator](../template/specs/resource-generator.md)). TextLink blijft open voor WP15.
- Dynamische SQL die uit stukken wordt samengevoegd (#1077): nu niet, roadmap-item.
- Volgorde: WP1, WP3, WP4+5, WP6 eerst (#1069, #1071, #1077, #1072); daarna WP2, WP7, WP11+12 en WP9a+WP16.

## Bijlage: alle bevindingen na tegenlezing

Ernst na tegenlezing; "deels" betekent dat de tegenlezer een deel bevestigde. Per bevinding staan maximaal twee plaatsen
genoemd; de volledige onderbouwing (bewijs, gevolg, tegenlezing, fix) staat in
`docs/reviews/2026-12-01-solidificeren-bevindingen.md`.

| Ernst | Dimensie | Soort | Id | Bevinding | Plaats |
|---|---|---|---|---|---|
| high | werkstraat | agentwork | `pr-resolve-cloud-graphql` | The recipe card says pr:resolve works the same in the cloud, but the script uses GraphQL, which the cloud proxy refuses | `docs/operations/recepten.md:32`, `docs/operations/recepten.md:61` |
| high (deels) | database | code | `db-schema-allowlist-missing` | Tables and functions in a new schema skip every runtime DB invariant | `db/tests/invarianten.sql:12`, `db/tests/invarianten.sql:24` |
| high | gouden-pad | agentwork | `defineroute-signatuur-fout` | AGENTS.md, framework R-WERK-09 and rules/api.md describe a defineRoute signature that does not exist | `AGENTS.md:26`, `docs/framework.md:78` |
| medium | instructies | agentwork | `beschermd-pad-overloaded` | "Beschermd pad" means two different things (write gate vs. owner merge), and the texts mix them up | `AGENTS.md:51`, `AGENTS.md:52` |
| medium | instructies | agentwork | `tester-existing-test-contradiction` | Who changes an existing test that looks wrong: R-TEST-02 says the tester, tester.md says the main session, and the rolhek does something else again | `docs/framework.md:92`, `.claude/agents/tester.md:15` |
| medium | instructies | agentwork | `rol01-developer-gates` | R-ROL-01 says the developer may write "alles behalve gates", but R-WERK-10, developer.md and the rolhek allow gate paths with a notice | `docs/framework.md:198`, `docs/framework.md:182` |
| medium (deels) | werkstraat | agentwork | `spec-merge-besluit-contradiction` | The rulebook says the owner's merge is the decision for full-route work and spec status, but pr:merge lets the main session merge such PRs in an app | `docs/framework.md:§8 R-WERK-04`, `docs/framework.md:§8 R-WERK-08` |
| medium (deels) | werkstraat | agentwork | `one-migration-vs-golden-path` | The 'spec with build' route allows at most one new migration, but the golden path and the migratie skill call for a second one | `docs/operations/agent-doorloop.md:321-326`, `docs/gouden-pad.md:46-49` |
| medium | werkstraat | agentwork | `cloud-branch-lifecycle` | Start and cleanup steps contradict each other in a cloud session (new branch, or the imposed branch kept) | `docs/operations/agent-doorloop.md:123-127`, `docs/ENVIRONMENT.md:236-237` |
| medium | werkstraat | agentwork | `spec-skeleton-omit-heads` | The three spec skeletons and the spec skill contradict each other on omitting a heading versus writing 'n.v.t. — reden' | `docs/specs/_template.md:10`, `docs/specs/_template.md:29` |
| medium | werkstraat | agentwork | `cloud-leerpunt-gh-issue` | opleveren prescribes gh issue list/view (GraphQL) for the learning-point search and target check, with no cloud alternative | `.claude/skills/opleveren/SKILL.md:24-27`, `.claude/skills/opleveren/SKILL.md:102-104` |
| medium | hooks | agentwork | `kale-glob-gh-weigering` | Any unquoted bare `*` in the last path component is denied for every role, the message is cryptic, and CLAUDE.md does not describe the rule | `rails/hooks/lib/rolhek.mjs:815-818`, `rails/hooks/lib/rolhek.mjs:830` |
| medium (deels) | hooks | code | `tester-stop-lus` | Tester SubagentStop blocks on whole-project typecheck and lint failures that the tester cannot fix, and ignores `stop_hook_active` | `rails/hooks/lib/werkstraat.mjs:185-201`, `rails/hooks/lib/werkstraat.mjs:135` |
| medium (deels) | hooks | agentwork | `adhoc-subagent-rol` | CLAUDE.md offers an ad-hoc subagent as a substitute for required roles, but the hooks treat it as reviewer for permissions and skip the reviewer's stop gate | `CLAUDE.md:31`, `rails/hooks/lib/rolhek.mjs:359-366` |
| medium | gates | code | `secdef-down-section-hides-owner` | check:secdef treats the `-- migrate:down` section as executed SQL, so a down-drop silently removes the owner check | `scripts/kit/check-secdef.mjs:283-294`, `scripts/kit/check-secdef.mjs:501-527` |
| medium | gates | code | `check-docs-ls-files-not-z` | check-docs lists files with `git ls-files` without -z and reads them unguarded: it crashes on unstaged deletions and on non-ASCII paths | `scripts/kit/check-docs.mjs:127-129`, `scripts/kit/check-docs.mjs:138` |
| medium (deels) | gates | agentwork | `toets-claim-not-enforced` | The spec template promises that check-docs verifies the Toets path and that the test names the AC; it checks neither | `docs/specs/_template.md:57-58`, `scripts/kit/templates/spec.md.tmpl:87-88` |
| medium (deels) | gates | agentwork | `ci-gates-outside-register` | CI enforces checks under required names that are not in the gate register, feiten or local gate:fast (`pnpm build`, check:new-resource, image, secrets) | `.github/workflows/ci.yml:60-61`, `scripts/kit/gates.mjs:1-4` |
| medium (deels) | gates | code | `no-origin-main-inconsistent` | With no origin/main (or a merge-base of HEAD on main), gates disagree: some fail, some pass silently, and on push to main they compare HEAD with itself | `scripts/kit/check-migrations.mjs:180-189`, `scripts/kit/check-migrations.mjs:204` |
| medium | core-api | agentwork | `gouden-pad-prepare-stale` | Golden path says `prepare` does not exist, while the kit implements it and the same file uses it | `docs/gouden-pad.md:96-99`, `docs/gouden-pad.md:129-130` |
| medium | core-api | code | `createapp-no-duplicate-or-reserved-path-check` | createApp silently accepts duplicate routes and app routes that collide with core paths | `src/core/api/http/create-app.ts:211-222`, `src/core/api/http/create-app.ts:271` |
| medium | core-api | code | `get-route-audit-runtime-500` | ctx.audit is typed as available in GET handlers but always fails (read-only transaction) | `src/core/api/route/context.ts:31-42`, `src/core/api/http/create-app.ts:174` |
| medium | web | code | `nested-main-in-shell` | RouteError, NotFound and CenteredCard render a second <main> inside the shell's <main> | `src/core/web/ui/route-error.tsx:18`, `src/core/web/ui/route-error.tsx:50` |
| medium | web | code | `confirmdialog-error-handling-per-caller` | ConfirmDialog leaves error display and reset to each caller: three variants, two buggy | `src/core/web/ui/confirm-dialog.tsx:10`, `src/web/features/files/files-page.tsx:71` |
| medium | web | agentwork | `gouden-pad-prepare-contradiction` | Gouden pad says `prepare` is not an available handler API, then uses it two sections later | `docs/gouden-pad.md:96`, `docs/gouden-pad.md:99` |
| medium | web | code | `get-input-serialization-unchecked` | GET/DELETE input is serialized with String(v), but contracts may declare non-string fields | `src/core/web/lib/api-client.ts:104`, `src/core/web/lib/api-client.ts:109` |
| medium | web | code | `infinite-list-error-wipes-table` | A failed 'Meer laden' or background refetch replaces the whole loaded list with an error | `src/core/web/ui/async-view.tsx:36`, `src/core/web/ui/async-view.tsx:38` |
| medium | database | code | `check-policies-substring-bypass` | check-policies passes on a policy name in a comment, diag, pass or skip | `scripts/kit/check-policies.mjs:13-15`, `scripts/kit/check-policies.mjs:30-32` |
| medium | database | code | `no-force-rls-unchecked` | No gate against `no force`/`disable row level security` in a migration; R-DB-08 is prose only | `.claude/rules/database.md:16`, `.claude/rules/database.md:23` |
| medium (deels) | database | agentwork | `migratie-skill-gaps` | The migratie skill omits rules that test:db/ratchet enforce, so agents only learn them when tests fail | `.claude/skills/migratie/SKILL.md:18-24`, `.claude/rules/database.md:16` |
| medium | database | code | `fk-delete-action-unchecked` | R-DB-14 (FK to better_auth."user" with cascade/set null) has no generic invariant | `.claude/rules/database.md:26`, `db/tests/security.sql:29-44` |
| medium (deels) | gouden-pad | code | `generator-id-geen-uuid` | new:resource generates a path :id without UUID validation; invalid ids reach Postgres and return 500 | `scripts/kit/templates/contract.ts.tmpl:54`, `scripts/kit/templates/contract.ts.tmpl:67` |
| medium | gouden-pad | agentwork | `tests-na-implementatie-in-pad` | nieuw-route skill and gouden-pad 'Stappen' put tests after the handler and leave out the tester, against R-WERK-04 for a new permission | `.claude/skills/nieuw-route/SKILL.md:18-23`, `docs/gouden-pad.md:215-221` |
| medium | gouden-pad | agentwork | `declaratie-wie-zet` | Conflicting instruction on who applies the securitysuite declaration (resources.ts/fixtures.ts): hoofdsessie or tester | `.claude/skills/nieuw-route/SKILL.md:15-17`, `docs/gouden-pad.md:36-48` |
| medium | gouden-pad | agentwork | `nieuwe-app-dubbele-koppelalinea` | nieuwe-app.md 5.1 has a duplicated paragraph with a conflicting update command (`git merge template/main` vs merging a template-v tag) | `docs/nieuwe-app.md:530-531`, `docs/nieuwe-app.md:538-542` |
| low (deels) | instructies | agentwork | `gate-fast-skill-vs-developer` | Build skills require `pnpm gate:fast` as proof; the developer agent and R-CI-03 say not to run the full gate | `.claude/skills/nieuw-route/SKILL.md:23`, `.claude/skills/nieuw-scherm/SKILL.md:27` |
| low (deels) | instructies | agentwork | `dod-run-required-checks-ci-only` | dod.md says to run every required check yourself, but most required checks are CI-only jobs | `docs/dod.md:7`, `.claude/decisions.json:3-14` |
| low (deels) | instructies | agentwork | `light-route-tester-ambiguity` | When a light fix needs a separate tester is stated three different ways, and AGENTS.md reads as "tester only for risky work" | `docs/framework.md:173`, `docs/framework.md:174` |
| low (deels) | instructies | agentwork | `goedgekeurd-precondition-ambiguous` | "Alleen met een goedgekeurde spec" is ambiguous: the agent writes `goedgekeurd` itself, and the real gate (the spec review) is not named | `.claude/skills/nieuw-route/SKILL.md:3`, `.claude/skills/nieuw-route/SKILL.md:9` |
| low (deels) | instructies | agentwork | `mini-spec-unreferenced` | The mini-spec template `docs/specs/_mini.md` is required by R-WERK-18 but is not named in any agent instruction | `docs/framework.md:180`, `docs/framework.md:190` |
| low | instructies | agentwork | `reviewpakket-not-in-instructions` | The required review-package step (`scripts/kit/reviewpakket.mjs`) is missing from the main session's instructions; reviewer.md names it without saying where it is | `.claude/agents/reviewer.md:13`, `docs/operations/agent-doorloop.md:276-280` |
| low (deels) | instructies | agentwork | `spec-name-vs-filename` | "spec <naam>" references use the namespace, not the file name, so two cited specs cannot be found by path | `.claude/agents/developer.md:29`, `.claude/agents/developer.md:30` |
| low | instructies | agentwork | `architect-adr-status-vervallen` | architect.md offers the status `vervallen`/`vervangen door` for ADRs, which check-docs rejects in the template | `.claude/agents/architect.md:16`, `docs/framework.md:239` |
| low | instructies | code | `arch10-map-outdated` | R-ARCH-10 directory layout leaves out existing core and app folders, while R-ARCH-08 says a new layer needs a rule | `docs/framework.md:265`, `docs/framework.md:42` |
| low (deels) | instructies | agentwork | `security-resources-samples-owner` | Who fills the samples in `test/security/resources.ts`: AGENTS.md says the tester, nieuw-route says the main session | `AGENTS.md:47`, `.claude/skills/nieuw-route/SKILL.md:15-17` |
| low (deels) | werkstraat | agentwork | `runnerbewijs-order` | The reviewer must report runner evidence on HEAD before the PR exists, and reviewer.md does not mention the rule | `docs/operations/agent-doorloop.md:282-286`, `docs/operations/agent-doorloop.md:500` |
| low (deels) | werkstraat | agentwork | `rereview-after-nonfix-commits` | Unclear whether a merge-from-main commit or a roadmap-tick commit made after review needs a new reviewer approval before pr:merge | `.claude/skills/opleveren/SKILL.md:19-23`, `.claude/skills/opleveren/SKILL.md:43-46` |
| low (deels) | werkstraat | agentwork | `tester-light-route` | Light route: 'bij gedragswijziging eerst tester' conflicts with 'aparte tester alleen bij risicowerk' | `docs/framework.md:§8 R-WERK-03`, `docs/framework.md:§8 R-WERK-04` |
| low (deels) | werkstraat | code | `pr-merge-threads-unchecked` | pr:merge claims to check everything but does not check unresolved threads, which the ruleset requires | `scripts/kit/pr-merge.mjs:209-228`, `scripts/kit/pr-merge.mjs:280-293` |
| low | werkstraat | agentwork | `fresh-main-vs-one-command` | The required branch-start form needs '&&', while CLAUDE.md and the recipe card forbid chained commands | `CLAUDE.md:Sandbox en rolhek (Eén eenvoudig commando per Bash-aanroep)`, `docs/operations/recepten.md:8` |
| low | werkstraat | code | `reviewer-feiten-absolute-path` | reviewer.md tells the reviewer to run feiten.mjs, but the rolhek accepts only the relative path and the refusal message does not say so | `.claude/agents/reviewer.md:13`, `rails/hooks/lib/rolhek.mjs:1393-1394` |
| low | werkstraat | agentwork | `rwerk12-vs-skill` | R-WERK-12 prescribes different merge and cleanup commands than the opleveren skill and the recipe card | `docs/framework.md:§8 R-WERK-12`, `.claude/skills/opleveren/SKILL.md:19-20` |
| low | werkstraat | code | `pr-merge-main-pending` | pr:merge reports a main that is still running as 'main is niet groen', and the skill tells the agent to stop merging when main is red | `scripts/kit/pr-merge.mjs:109-121`, `.claude/skills/opleveren/SKILL.md:63-64` |
| low (deels) | hooks | agentwork | `verse-main-vs-een-commando` | Rolhek requires a compound `fetch && switch` command, while CLAUDE.md says to run one simple command per Bash call | `rails/hooks/lib/verse-main.mjs:8-10`, `rails/hooks/lib/verse-main.mjs:154-173` |
| low | hooks | agentwork | `dode-push-allow-regels` | settings.json allow rules for `git push origin feat/*` and similar can never take effect: the rolhek's netwerkvorm denies them for every role | `.claude/settings.json:121-126`, `.claude/settings.json:151` |
| low (deels) | hooks | code | `wees-stub-effect` | Orphan stub `.claude/hooks/effect.mjs` points to a removed script, and no check ties stubs to their sources and to settings.json | `.claude/hooks/effect.mjs:1-4`, `.claude/hooks/laden.mjs:294` |
| low (deels) | hooks | code | `node-vloer-hooks` | Hooks run on whichever Node is on PATH, with no version floor; on older Node they fail with misleading reasons | `.claude/hooks/laden.mjs:151-155`, `.claude/hooks/laden.mjs:412` |
| low | hooks | agentwork | `verouderde-hookcommentaren` | Hook entry comments contradict the implementation (gates.json source, post-edit blocking) | `rails/hooks/lib/root.mjs:15-17`, `rails/hooks/lib/rolhek-context.mjs:42-48` |
| low | gates | agentwork | `framework-runner-version` | R-CI-01 prescribes runner `ubuntu-24.04`, but every workflow runs on `ubuntu-26.04` | `docs/framework.md:231`, `.github/workflows/ci.yml:23` |
| low | gates | agentwork | `check-docs-script-scope` | check-docs verifies `pnpm <script>` only in AGENTS.md, CLAUDE.md and .claude/**; the gouden pad, recepten, dod and framework are not covered | `scripts/kit/check-docs.mjs:3-4`, `scripts/kit/check-docs.mjs:592-614` |
| low (deels) | core-api | code | `aftercommit-failure-500-after-commit` | A failing afterCommit effect turns a committed mutation into a 500 INTERNAL_ERROR | `src/core/api/http/route-effects.ts:53-59`, `src/core/api/http/route-effects.test.ts:50-57` |
| low (deels) | core-api | agentwork | `app-jobs-extension-undocumented` | Adding an app background job has no golden-path entry or skill, and the runbook omits core.mail | `src/core/api/server/compose.ts:83-84`, `src/core/api/jobs/runner.ts:10-24` |
| low | core-api | agentwork | `rules-heading-not-built-contains-built` | Path rules put built features under the heading 'Besloten, nog niet gebouwd' | `.claude/rules/api.md:53-55`, `.claude/rules/core.md:31-35` |
| low (deels) | core-api | code | `auth-pool-logs-error-message` | Auth pool idle-error handler logs the raw pg error message, contrary to R-SEC-02 and its own comment | `src/core/api/auth/auth.ts:31-34`, `src/core/api/db/pool.ts:14-21` |
| low | core-api | code | `shutdown-timeout-applied-twice` | SHUTDOWN_TIMEOUT_MS is applied to drain and to resource closing in turn, so worst-case shutdown is 2x | `src/core/api/http/serve.ts:71-79`, `src/core/api/env.ts:9-11` |
| low | core-api | code | `files-service-splice-in-buildapp` | File storage reaches handlers only if the app's buildApp manually splices it into services | `src/core/api/server/compose.ts:81`, `src/core/api/server/compose.ts:220-233` |
| low | core-api | code | `readenv-empty-string-inconsistent` | readEnv for app variables does not treat empty values as unset, unlike the core schema | `src/core/api/env.ts:40-41`, `src/core/api/env.ts:298-307` |
| low (deels) | web | code | `busy-pattern-inconsistent` | The kit documents Button.busy as the focus-preserving busy pattern, but Form, DataTable, the generator and features use native disabled | `docs/ui-kit-basics.md:33`, `src/core/web/ui/form.tsx:92` |
| low | web | agentwork | `two-list-table-patterns` | Two list-page patterns: hand-built Table with a load-more Button versus DataTable.loadMore. The gouden pad and generator point to the first, files to the second | `docs/gouden-pad.md:222`, `docs/gouden-pad.md:224` |
| low | web | code | `no-text-link-component` | No kit component for an inline or standalone text link; features use a bare unstyled router <Link> | `src/web/features/account/email-confirm-page.tsx:45`, `src/web/features/dashboard/dashboard-page.tsx:17` |
| low (deels) | web | agentwork | `nav-permission-not-tied-to-guard` | Menu item permission and route guard permission are written twice and never compared | `src/web/lib/nav.ts:9`, `src/web/lib/nav.ts:11` |
| low | web | code | `hardcoded-dutch-in-core-ui` | Visible Dutch strings hardcoded in core components instead of uiTexts | `src/core/web/ui/data-table.tsx:129`, `src/core/web/ui/dialog.tsx:75` |
| low | web | agentwork | `stale-ui-docs` | UI usage docs contradict the built kit (DataTable/Gallery 'not built', wizard/files 'later', wrong source line) | `docs/ui-collections.md:58`, `docs/ui-ux-patterns.md:41` |
| low | web | code | `password-field-inconsistent` | New-password and change-password forms use plain Input type=password while the kit has PasswordInput | `src/web/features/invitation/invitation-page.tsx:43`, `src/web/features/invitation/invitation-page.tsx:46` |
| low (deels) | database | code | `secdef-search-path-parse` | check-secdef accepts `set search_path = '', public` and does not see `alter function … set search_path` | `scripts/kit/check-secdef.mjs:150-159`, `scripts/kit/check-secdef.mjs:313-317` |
| low | database | code | `secdef-unqualified-comma-using` | check-secdef qualification check misses comma joins and `using` (delete/merge) | `scripts/kit/check-secdef.mjs:191-199`, `scripts/kit/check-secdef.mjs:5-7` |
| low (deels) | database | code | `retention-positional-insert` | Template and existing migrations insert into app.retention by column position | `scripts/kit/templates/migratie.sql.tmpl:33-35`, `db/migrations/20261127120000_files.sql:92-96` |
| low (deels) | database | code | `down-section-unenforced` | "Geen down" (R-DB-07) is not enforced, and check-secdef reads the down section as if it runs | `.claude/rules/database.md:13`, `scripts/kit/check-secdef.mjs:105-116` |
| low (deels) | gouden-pad | code | `generator-anker-laatste-lijst` | new:resource inserts the menu item and copy before the LAST `];` / `} as const;` in the file; after a second shell the item lands in the wrong list | `scripts/kit/new-resource.mjs:249-261`, `scripts/kit/new-resource.mjs:158-164` |
| low (deels) | gouden-pad | agentwork | `kopieer-vorm-alleen-accounts` | The spec template and route template point only to accounts.ts as the pattern for an owner-per-row CRUD resource; the update/delete-on-own-row pattern is only in files.ts | `scripts/kit/templates/spec.md.tmpl:71-75`, `docs/gouden-pad.md:16` |
| low | gouden-pad | agentwork | `nieuw-component-catalogusplek` | The nieuw-component skill sends agents to design-system-page.tsx, but the examples live in vak-panels/*-examples.tsx | `.claude/skills/nieuw-component/SKILL.md:19`, `src/web/features/design-system/design-system-page.tsx:6-10` |
| low (deels) | gouden-pad | code | `app-init-kleine-afwijkingen` | app:init skeleton and hint differ from the rules: roles 'in permissions.ts' and `git commit -am` vs `git add -A` | `scripts/kit/app-init.mjs:130-131`, `scripts/kit/app-init.mjs:259` |
