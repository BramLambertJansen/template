# 0063 — Compacte kennisbasis en lichtere werkstraat

Status: geaccepteerd

Herzien: 2026-11-02 (#416): punt 3 en 7 volgen [0064](0064-leesbudget-per-laag.md)
Herzien: 2026-11-02 (#418): punt 3 volgt [0065](0065-grenzen-als-meting.md)
Herzien: 2026-11-05 (#541): punt 4 volgt [0080](0080-specarchief-en-bouwvorm.md) (het specarchief)
Herzien: 2026-11-12 (#692): door ADR 0089 punt 2 en 3, in de template deels: punt 5, vervalt: "elke andere statusovergang wordt geweigerd" voor herschrijven, verwijderen en hernoemen van documenten met eigenaarstatus; blijft: nooit terug naar `voorgesteld`, alleen architect en hoofdsessie schrijven een eigenaarstatus
Herzien: 2026-11-12 (#696): door ADR 0089 punt 1, 6 en 7, in punt 1 wordt "app-ADR 0100+" een app-ADR in `docs/adr/`; punt 4, `docs/template/` krijgt ook de template-ADR's en -specs, zonder archief (`docs/template/adr/`, `docs/template/specs/`); punt 5 en de vorige regel: zodra de GitHub App bewezen is, verdwijnt `check-document-status` en daarmee de guardtoets op statusovergangen, in template en app (ADR 0089 punt 5)
Herzien: 2026-11-16 (#744): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Herzien: 2026-11-18 (#805): gewijzigd door [0095](0095-gebouwd-zonder-pr-nummer.md) punt 3 en 7, punt 5: `docs:status`
vervalt en de developer schrijft geen `gebouwd` meer
Herzien: 2026-11-18: gewijzigd door [0098](0098-botgesprekken-sluiten.md) punt 4, 5 en 6, punt 6: het rolhek weigert reviews via de API voor elke rol, ook de kale mutatie `resolveReviewThread`, en nu ook een reviewopmerking wijzigen of wissen via REST (`repos/<repo>/pulls/comments/<id>`) en verbergen via `minimizeComment` of `unminimizeComment`, voor de directe `gh`-vorm (een omhulsel bij de hoofdsessie, of een interpreter of eigen script bij elke rol, ziet het niet, R-ROLE-10); de enige uitzonderingen zijn antwoorden in een gesprek door de hoofdsessie en het sluiten van een beantwoord en verouderd botgesprek via `pnpm pr:resolve <nr>` door de hoofdsessie, op een PR zonder beschermd pad; verruimt en verscherpt
Herzien: 2026-12-06: reference to the translated heading "Always" updated; no change in decision

Herziet in dezelfde PR [0045](0045-railwerk.md), [0046](0046-werkstraat-en-beslisroute.md),
[0052](0052-accountstatus-en-laatste-login.md), [0053](0053-adr-archief.md), [0056](0056-functionele-ui-in-een-pr.md),
[0057](0057-risicogestuurde-werkstraat.md), [0058](0058-beperkte-fixroute-en-volledige-featurestraat.md) en
[0062](0062-spec-en-bouw-in-een-pr.md): alleen de zinsdelen over taakmandaat en gate-label vallen weg. 0055 vervalt.
Drempel: A3 (mandaat en label vervallen) en A4. Uitwerking rails: [spec](../specs/compacte-kennisbasis-rails.md).

## Context

Agents komen tot ~400 KB docs tegen; de budgetten uit framework §9 dwingt geen check af en app-regels staan deels alleen in
ADR's. Taakmandaat en gate-label kosten machinerie zonder sterkere grens: zolang de eigenaar auteur én goedkeurder is, staat de
diff-guard in `overgang`. Aanleiding (P1): gemeten wrijving en de eigenaarreview "krachtiger, lichter, sneller; niets verloren".

## Besluit

1. **Eén bindend regelboek:** `docs/framework.md`, dat opent met: *"Deze regels gelden altijd. Afwijken alleen na een vraag en
   een expliciet akkoord van de eigenaar. Dat akkoord wordt vastgelegd in de PR (template) of in een app-ADR (app). Vaste
   uitzonderingen staan limitatief in §3."* Elke norm is één regel met een unieke R-id en herkomst (`R-DB-03 … (0042)`). De
   ankers §1–§12 (met §11a) blijven. `.claude/rules/*` bevat de regels letterlijk met dezelfde R-id; `check-docs` toetst dat.
   ADR's leggen alleen het waarom vast en zijn geen verplichte leesstof.
2. **Eerst vastleggen, dan schrappen.** Een norm krijgt een R-id vóór haar bron krimpt of verhuist; tekst over een check gaat
   alleen weg als die check de regel volledig afdwingt. Bekende gaten en geaccepteerde valse positieven blijven als regel staan.
   Inventaris: framework §1–§12, `AGENTS.md`, `.claude/rules/*`, de "Always"-items van `dod.md`, de normen van alle geaccepteerde
   ADR's, `nieuwe-app.md`, `operations/runner-invoer.md` en de open gaten uit §8. De reviewer toetst per item een R-id.
3. **Budget als ratchet** in `check-docs` (1 KB = 1024): `AGENTS.md` ≤ 100 regels en 9 KB; bestaande overschrijdingen staan
   in een baseline die alleen omlaag mag. De rest is een meting (0065).
4. **`docs/template/`** voor documenten die alleen de template betreffen, ook de template-ADR's en -specs, zonder archief (0089
   punt 1). Blijven staan: `docs/operations/runner-invoer.md`, `roadmap.md` en `roadmap-archief.md`.
5. **Taakmandaat vervalt:** `docs:decision`, de mandaatrecords en de mandaattakken in de rolhek-lib, `docs:status`
   (vervallen door 0095) en `check-roadmap` (dat zelf blijft). `.claude/decisions.json` houdt `requiredChecks` en een leeg
   `decisions`. De uitslag per rol, pad en modus blijft gelijk, behalve dat de mandaat-allow en -melding verdwijnen; geen nieuwe
   deny op `src/core`, `src/shared/permissions.ts` of `src/api/app.ts`. Ongewijzigd: alleen architect en hoofdsessie schrijven
   een eigenaarstatus (ook `gebouwd`, 0095 punt 7), de A4-basis uit main, de functionele-UI-melding en het lezen van
   register en vertrouwde basis uit main.
6. **Gate-label vervalt:** `pr:label-gate` en `gateMarker`. Een label vervangt geen eigenaarreview. Het rolhek weigert voor elke rol elke labelwijziging op een PR (`gh pr create`,
   `gh pr edit`, elke schrijfwijze) en labels, reviews en statussen via de API. `gh issue` blijft zoals nu (0059 ongewijzigd).
7. **Gaten in het rolhek dicht:** elke schrijf- of verwijderactie op een beschermd pad wordt herkend, ook via de opties van een
   programma (zoals `find`), via elk redirect-token en via een map, die geldt voor elk beschermd pad eronder. Het rolhek wordt
   verder niet verruimd. Agents lezen en zoeken met de Read-, Grep- en Glob-tools, niet met Bash; die regel komt in `AGENTS.md`.
8. **0055 vervalt** (nooit gebouwd); 0047 punt 1 en 4 gelden zoals ze luiden. Testregisters per resource worden zo nodig een
   roadmap-item met een eigen besluit. De specs `taakmandaat-frameworkwerk` en `taakmandaat-vervolg` vervallen.
9. *(vervallen: uitgevoerd; rechten na de merge: 0046 punt 8)*

Geen besluit: een reset van de releasehistorie vóór v1.0 is een apart besluit (issue #384).

## Alternatieven

- **0045 en 0046 vervangen door een consoliderend ADR:** dubbele tekst; herzien ter plekke toont het verschil in `git diff`.
- **Een vrijstelling voor leescommando's in Bash:** te veel aanvalsvlak; de tools Read, Grep en Glob doen hetzelfde veilig.
- **Een deny op `src/core` in plaats van het mandaat:** breekt het gouden pad en `new:resource`.

## Gevolgen

- **Grens:** de ruleset met verplichte checks, waaronder de RLS-, secdef- en securitychecks, en de review van een
  code-eigenaar (0089 punt 2). **Vangnet:** rolhek, hooks, sandbox, isolatie van tester en reviewer en `pr:verify`. Het label
  weghalen verandert de grens niet.
