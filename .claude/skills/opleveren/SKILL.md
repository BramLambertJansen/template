---
name: opleveren
description: Een gereviewde branch opleveren (push, PR, CI-lus tot groen) en na de merge opruimen. Alleen de hoofdsessie, pas na de review.
allowed-tools: Bash(node scripts/kit/feiten.mjs *), Bash(pnpm pr:verify *), Bash(gh pr view *), Bash(gh run view *), Bash(pnpm meting --trend), Bash(pnpm meting --pr-tabel --branch *), Bash(pnpm leespad), Bash(pnpm leespad *)
---

# Opleveren

Pas na de reviewer (framework §8 stap 5). Zie ADR 0046 punt 25 en 26.

Toets vóór push of de gekozen route en haar rollen kloppen met framework §8. Geen zelfreview; alle eindchecks blijven.

Feiten nu:

!`node scripts/kit/feiten.mjs gates`

## CI-lus tot groen

1. Push de featurebranch en open de PR. Nooit naar `main`, nooit force-push; conflicten via `git merge --no-commit origin/main`
   en dan `git commit -F <bestand>` (de kale merge kan in de cloud niet ondertekenen). Toont
   `git diff --name-only HEAD...origin/main -- .claude/skills .claude/agents .claude/hooks .claude/settings.json .claude/settings.local.json` iets, dan
   `node scripts/kit/bijhalen.mjs main`, de genoemde paden die de sandbox niet kan schrijven bijwerken met Edit (eigenaarakkoord), `git diff --quiet -- <paden>`
   en pas dan `git commit -F <bestand>`; geen `add -u`/`-A`/`.`/`commit -a` daarvoor (spec bijhalen, leerpunt #789; `docs/operations/recepten.md`).
   Vóór het openen van de PR (ADR 0101 punt 6): zoek de open leerpunten die het werk raakt (zie stap 8 van Opruimen); lost
   de PR er een op, dan krijgt de beschrijving `Closes #<nr>` en de sectie `## Leerpunt` met bewijs, zodat GitHub het bij de
   merge sluit. Alleen in de template zelf: in een app wijst `#<nr>` naar een issue van de app, dus daar nooit een
   sluitwoord; een app-PR lost een templateleerpunt niet op, de uitkomst is `deels` of een comment (stap 8).
   De PR-beschrijving opent met `## In gewone taal`: drie tot zes zinnen zonder jargon over wat er gedaan is, waarom en
   wat het oplevert; ook de oplevermelding aan de eigenaar begint daarmee.
   De bestaande pre-push-hook draait de volledige `pnpm gate:fast`; start die niet nogmaals alleen voor de overdracht.
   Gerichte feedback is geen volledige groene gate. Iedere PR behoudt alle CI-checks; geen oude uitslag hergebruiken.
2. Wacht met `pnpm pr:verify <nr> --watch` (geen kale `gh pr checks --watch`: die toetst SHA, branch en herkomst van de check niet).
   Start pnpm niet of weigert de werkmap ondanks gelijke head-SHA's, volg dan `docs/operations/agent-doorloop.md`,
   "Als pr:verify niet start of de werkmap weigert" (leerpunt #329); dezelfde verificatie blijft vereist. In de cloud, als
   de werkmap aantoonbaar niet naar de PR-head kan, telt `pnpm pr:verify <nr> --zonder-werkmap` als bewijs; vermeld dat in de PR (spec cloud-werkmap-herstel).
   Alleen de uitvoer van `pr:verify` die de hoofdsessie zelf draaide telt als bewijs, niet die van een subagent (ADR 0084 punt 5).
3. Bij rood: `pnpm pr:log <nr>` toont per rode job de regels rond elke fout (ADR 0102). Werkt dat niet: de rode jobs met `gh api --paginate "repos/{owner}/{repo}/actions/runs/<run-id>/jobs" --jq '.jobs[] | select(.conclusion == "failure") | {id, name}'`
   en hun log met `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"`, lokaal en in de cloud (recepten:
   `node scripts/kit/feiten.mjs recepten`; `gh run view <run-id> --log-failed` werkt alleen buiten de sandbox). Dan de
   oorzaak fixen, committen, pushen en opnieuw wachten. Geen vast aantal rondes.
4. Elke review krijgt het pad van `node scripts/kit/reviewpakket.mjs [--sinds <reviewer-sha>]` mee (R-WERK-11). Na fixes bekijkt de reviewer alleen het verschil: `git diff <reviewer-sha>..HEAD` (pakket met `--sinds`), per blokkerende bevinding opgelost of niet (uitzonderingen: `docs/operations/review-checklists.md`, "Werkwijze"). Dat geldt ook na het bijhalen van `main` en na een commit met alleen een roadmapvinkje (stap 1 en 7): eerst die review, met dezelfde uitzonderingen, dan `pr:merge`. Kleine bevindingen gaan niet in de lus: één lijst `## Kleine bevindingen` in de PR-beschrijving. Is na de fixdiff nog iets niet opgelost, dan krijgt een verse developer alleen de open bevindingen, de spec, de AC's en de branch, niet het eerdere gesprek; zijn fix krijgt weer een fixdiff-review. Staat dan nog iets open, stop dan en leg de eigenaar één gebundeld besluit voor (ADR 0105).
5. Stop en vraag de eigenaar bij: (a) een fix die een regel, check, hook of test zou afzwakken; (b) dezelfde fout drie keer achter elkaar (voer dan eerst de leerpuntstap uit Opruimen stap 8 uit);
   (c) een oorzaak buiten de code (runner, GitHub-storing); (d) een gate-pad dat moet wijzigen (framework R-REPO-03).
6. De lus leeft alleen binnen de sessie: geen timer, token of credentialwerk.
7. Bevat de PR de implementatie van een spec: `gebouwd` volgt uit de AC-dekking (de tests noemen de AC-id's), niemand
   schrijft een statusregel (ADR 0104). Bouwt de PR de spec volledig en noemt die een roadmap-item, zet dan het
   roadmapvinkje met een testpad of checknaam in een gewone commit; dat kan vóór het openen van de PR en wacht niet op
   groen. Er is geen aparte status-PR (`docs/operations/agent-doorloop.md`, "PR en statussen afronden").
8. Draai `pnpm meting --trend` en `pnpm leespad`. Zet elke "let op"-regel (de trend: een echte stap omhoog in reviewrondes
   of CI-rood; het leespad: groei tegenover de basis) in de PR-beschrijving en noem hem in de oplevermelding
   aan de eigenaar; de eigenaar beslist (R-DOC-08, ADR 0070). "onbekend" meld je als onbekend. Zet ook de tabel van
   `pnpm meting --pr-tabel --branch <branch>` in de PR-beschrijving (R-PRINC-07).

## Mergen

Een PR die een eigenaarpad raakt (`node scripts/kit/feiten.mjs pad <pad>` toont `merge eigenaar`) of de statusregel van een
spec wijzigt, merget de eigenaar met de knop op GitHub: open de PR onder zijn account, meld hem en wacht. Ander werk
(ADR 0069, ADR 0093) merget de hoofdsessie, alleen zo:

1. De PR raakt geen eigenaarpad en geen statusregel van een spec, en de verplichte checks zijn groen op de head (het script
   toetst alle drie).
2. Een verse reviewer keurde precies de head goed, na elke push opnieuw (afspraak; het script toetst dit niet meer), ook na
   het bijhalen van `main` of een roadmapvinkje (CI-lus stap 4). Keurde hij goed "onder voorbehoud van runnerchecks", dan
   merget de eigenaar, niet `pr:merge` (`docs/operations/agent-doorloop.md`, spec ci-bewijs).
3. Threads zijn opgelost; een externe review is geen voorwaarde. Een verwerkte botbevinding beantwoord je in het gesprek
   (`gh api -X POST "repos/{owner}/{repo}/pulls/<nr>/comments/<id>/replies" -F body=@<bestand>`); na de push met de fix sluit
   `pnpm pr:resolve <nr>` elk beantwoord en verouderd botgesprek (ADR 0098). Elk ander open gesprek sluit de eigenaar.
   In de cloud (`CLAUDE_CODE_REMOTE=true`) werkt `pr:resolve` niet, want GitHub GraphQL is daar geblokkeerd; het script stopt
   met die melding. Daar sluit de eigenaar ook de beantwoorde botgesprekken.
4. `pnpm pr:merge <nr>` toetst modus, paden en verplichte checks via GitHub en noemt wat ontbreekt; een open gesprek weigert
   GitHub zelf bij de merge (ruleset). Nooit `gh pr merge`, `gh api …/merge` of een andere route. Meldt het script "CI op main
   loopt nog", dan is `main` niet rood: wacht tot de run klaar is en probeer opnieuw.
5. Meld PR en SHA aan de eigenaar en volg de CI op `main`; rood: revert-PR. Na revert, rode `main` of
   kritieke merge geen `pr:merge` meer (ADR 0069 punt 5).

## Opruimen

Alleen nadat de PR is gemerged, ook als de eigenaar zelf mergde.

In de cloud (`CLAUDE_CODE_REMOTE=true`) gelden stap 3 tot en met 5 niet: geen `switch --detach` en geen `branch -D`. Een
cloudsessie werkt op de branch die het platform opgaf (`docs/ENVIRONMENT.md`) en zet die na de merge vooruit volgens de
receptrij "Nieuw werk na een merge op dezelfde branch". Gaf de eigenaar toestemming voor een eigen branch per onderwerp, dan
begint de volgende branch zoals lokaal vanaf een vers opgehaalde main; de gemergede branch laat je staan (de container is
tijdelijk). Stap 1, 2, 6, 7 en 8 gelden wel.

1. Trigger: `gh pr view <nr> --json state,mergedAt,mergeCommit,headRefName,headRefOid` met `state` gelijk aan `MERGED`
   (het veld `merged` bestaat niet in `gh`). In de cloud (`gh pr` gaat daar via GraphQL): een gebeurtenis `merged` uit
   `gh api --paginate "repos/{owner}/{repo}/issues/<nr>/events" --jq '.[] | {event, commit_id}'`, met `ref` en `sha` als
   `headRefName` en `headRefOid` uit `gh api "repos/{owner}/{repo}/pulls/<nr>" --jq '{state, closed_at, draft, ref: .head.ref, sha: .head.sha}'`.
   Anders niets opruimen.
2. Stop en meld, forceer niets, als: `git status --porcelain` niet leeg is; de lokale branch niet `headRefName` is; of de lokale branch
   commits heeft die niet in `headRefOid` zitten (ongepusht werk).
3. Eerst `git fetch origin` en de controle uit `docs/operations/agent-doorloop.md`, "Branchwissels in een sandbox",
   vóór de wissel. Raakt de stap een door de runtime beschermd bestand (zoals onder
   `.claude/skills/`), probeer de wissel niet: een aparte schone worktree als dat is toegestaan, anders de eigenaar.
   Daarna `git switch --detach origin/main`, met de controle tegen die doelref: een achterlopende lokale `main` kan
   oude beschermde bestanden bevatten die de sandbox niet terugzet. Lokale `main` bijwerken is geen opruimstap; dat doet de
   eigenaar buiten de sandbox met `git switch main` en `git merge --ff-only origin/main`. Geen rebase: `main` wordt squash-gemerged.
   Faalt de wissel, stop dan; lees HEAD, branch, werkmap en index volgens die procedure vóór herstel of
   een commit. Nooit `reset --hard`; meld wat nog niet is opgeruimd.
4. Een andere worktree van die branch eerst weghalen: `git worktree remove <pad>` zonder `--force` (git weigert anders de branch te verwijderen).
   De worktree waarin je zelf draait ruimt de runtime of de eigenaar op; heeft stap 3 de branch daar losgemaakt, dan lukt stap 5 gewoon.
5. `git branch -D <headRefName>` (`-d` faalt na een squash-merge). Alleen die branch, nooit `main`.
6. Kijk of de remote branch er nog staat: `git ls-remote --heads origin <headRefName>` (een regel: hij staat er nog).
   Lokaal: dan `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<headRefName>"`, als los commando
   (spec cloud-netwerkvorm; `git push origin --delete` weigert het rolhek). Nooit `main`; het rolhek weigert dat ook.
   Lokaal kan deze stap een vraag aan de eigenaar geven. In de cloud (`CLAUDE_CODE_REMOTE=true`) geen DELETE: de
   GitHub-proxy weigert die met 403 en auto mode weigert hem al eerder (spec cloud-netwerkvorm, F13, F14 en OV-13). Daar
   ruimt de repo-instelling `delete_branch_on_merge` de branch bij de merge op; staat hij er toch nog, meld dat in de
   eindmelding, dan verwijdert de eigenaar hem op GitHub.
7. Eindmelding: wat is opgeruimd (lokale branch, remote branch, worktree), welke remote branch is blijven staan, en de SHA van HEAD na stap 3 (in de cloud: na het vooruitzetten).
   Vaste slotregel, ook als het antwoord "niets" is: "Wat moet er in het spec-sjabloon, het gouden pad of een check veranderen
   zodat de volgende feature dit niet opnieuw betaalt?"
8. Leerpunt (ADR 0059): Loop de signaalmomenten van deze sessie af: slotvraag, derde CI-ronde, eigenaarcorrectie (pnpm meting),
   blokkerende reviewbevinding (Leerpunt: ja), tweede mislukte correctiepoging. Per les: Leerpunt? Generiek: dien het in volgens
   het sjabloon leerpunt (gh issue create naar template.repository met --label leerpunt) en meld alleen het issuenummer (#<nr>), niet de tekst. Alleen voor deze app:
   een padregel, spec of ADR (`docs/specs/`, `docs/adr/`) in de app, geen issue. Niets: zeg "geen leerpunt".
   Vóór het indienen eerst afstemmen (ADR 0101 punt 6): zoek de open leerpunten die het werk raakt, met trefwoorden uit
   de geraakte paden en regels: `gh issue list --repo <repo> --label leerpunt --state open --search <trefwoord>`, niet de hele
   lijst. In de cloud werkt `gh issue` niet (GraphQL): in de template gebruik je daar de receptrijen "Leerpunten zoeken" en
   "Issue bekijken" (`gh api`, ook voor de doelcheck hieronder); in een app-cloudsessie wijst `{owner}/{repo}` naar de app,
   dus meld je dat de afstemming niet kon, laat je haar aan de eigenaar en schrijf je niets naar een leerpunt. Dezelfde zoektocht hoort al vóór het openen van de PR (CI-lus stap 1). Per geraakt leerpunt één uitkomst: `opgelost`
   (al afgehandeld in de PR met `Closes #<nr>` en `## Leerpunt`; GitHub sloot het bij de merge; zonder bewijs alleen een
   comment; alleen in de template, in een app is een workaround `deels`), `deels` (comment `deels: <wat gedaan is>; open: <wat nog moet>` met de PR, zo nodig de body
   ingekort tot het resterende) of `zelfde les opnieuw` (comment met de nieuwe reproductie, geen nieuw issue). Slotregel per
   leerpunt de uitkomst, of "geen open leerpunt geraakt".
   Bijwerken en sluiten (ADR 0101): vóór elke schrijfactie de doelcheck `gh issue view <nr> --repo <repo> --json labels,state,url`;
   geen label `leerpunt`, dan stop (issues en PR's delen nummers). Alleen deze vormen, met `--repo` direct na de actie (anders
   een vraag): `gh issue comment --repo <repo> <nr> --body-file <bestand>`, `gh issue edit --repo <repo> <nr> --title <titel>
   --body-file <bestand>` (titel of body) en, bij een duplicaat, eerst `gh issue comment` met `duplicaat van #<nr>` en daarna
   `gh issue close --repo <repo> <nr> --duplicate-of <nr>`. Uitkomst `opgelost op main` (ADR 0109): staat de oplossing al op
   `main` zonder `Closes #<nr>`, dan na de doelcheck eerst `gh issue comment --repo <repo> <nr> --body-file <bestand>` met
   `opgelost: <verwijzingen>`, een door komma's gescheiden lijst van `#<nr>` (PR gemerged naar main), commit-SHA op main of
   `ADR <nnnn>` (geaccepteerd), en daarna `gh issue close --repo <repo> <nr> --reason completed`.
   Elke verwijzing moet geldig zijn; is er één ongeldig of nog niet op main, dan niet sluiten maar `deels`.
   Geen labels via gh (R-ROL-08). Sluiten als not planned, achterhaald verklaren en heropenen doet de eigenaar.
   Vraag ook (ADR 0081): kostte een stap, check, hook of instructie in deze sessie merkbaar tijd, rondes of tokens zonder iets
   te vangen, of las je code die bij gelijk gedrag veel korter of sneller kan? Dan een leerpunt met plek
   `Schrappen of vereenvoudigen` en een `Onderbouwing` met de regels `Meting:`, `Overname:` en `Terugval:`.
   De repo is `template.repository` uit `.claude/gates.json`, in de template en in een app, net als in het rolhek (spec
   template-repo); precies één `--label leerpunt`, geen andere vorm (anders vraagt het rolhek).
   Titel `Leerpunt: <soort>: <één zin>`; body in de volgorde van `.github/ISSUE_TEMPLATE/leerpunt.yml`, zonder appcode, appdata of geheimen:

   ```text
   ### Soort
   <een soort uit het sjabloon>
   ### Bron
   <app-PR-nummer, checknaam of signaalmoment>
   ### Kosten
   <tellingen uit pnpm meting of de PR; onbekend is onbekend>
   ### Generieke reproductie
   <stappen op een verse kopie van de template>
   ### Voorstel voor de plek
   <Schrappen of vereenvoudigen, Type, Check, Gouden pad of generator, Skill, Padregel of AGENTS.md>
   ### Onderbouwing
   <alleen bij Schrappen of vereenvoudigen: Meting:, Overname: en Terugval:, elk op een eigen regel; anders leeg>
   ### Template-SHA van de app
   <git merge-base HEAD template/main; in de template zelf HEAD>
   ### Eerder
   <eerder: #nnn bij een terugkerende fout, anders leeg>
   ```

   Zet de body in een tijdelijk bestand en geef het mee met `--body-file`: backticks of `$(` in het commando zelf geven een vraag.
   Bestaat het label nog niet, dan meld je dat; het label maakt de eigenaar. Triage en oppakken zijn van de eigenaar.
   Cloud, waar `gh` niet kan schrijven (ADR 0078 punt 4, ADR 0101 punt 5): de MCP-tool voor issues (aanmaken, comment, bijwerken),
   alleen naar `template.repository`: aanmaken met label `leerpunt` en dezelfde titel en body, en na de doelcheck dezelfde
   acties als hierboven (comment, titel en body, sluiten met `state_reason` `completed` na de opgelost-comment of `duplicate`)
   plus labels zetten of weghalen, nooit `leerpunt`, `leerpunt-onvolledig` of `leerpunt-zonder-bewijs`; nooit `not_planned`
   en nooit heropenen. Geen andere MCP-schrijfactie. Elke MCP-schrijfactie is een toestemmingsprompt voor de eigenaar:
   zonder meekijker staat deze route stil.
   Sluit een PR een leerpunt (sluitwoord of koppeling), dan krijgt de beschrijving de sectie `## Leerpunt` met per issue
   `- #<nr>: trede <Type|Check|Gouden pad of generator>; bewijs <testpad>`; de job `leerpunt-bewijs` draait die test rood op
   de basis en groen op de head. Bij een integratie- of e2e-test: `bewijs geen test: <reden>`, en dan merget de eigenaar.
   Bij een teksttrede (ADR 0107; recept `docs/operations/gedragsbaseline.md`):
   `- #<nr>: trede <Skill|Padregel|AGENTS.md>; bewijs baseline: zonder <a>/3, met 3/3 (<model>)` met een blok
   `### Scenario #<nr>`, of `- #<nr>: trede <Skill|Padregel|AGENTS.md>; bewijs geen baseline: <reden>`; de eigenaar merget.
   Bij `trede Schrappen of vereenvoudigen`: `bewijs meting: <voor> → <na> (<bron>)` met getallen, het issue heeft die plek,
   de bestaande tests blijven groen en de eigenaar merget.
   Sluit de sessie af met de vaste zin "Werkstraat schoon; begin een nieuwe sessie voor nieuw werk." (eigenaarbesluit 26-11-2026, leerpunt #560)
