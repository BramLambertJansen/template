@AGENTS.md
@docs/app.md

Dit bestand bevat aanvullingen voor Claude Code. De platformneutrale werkstraat en projectregels staan in `AGENTS.md` en `docs/framework.md`; runtime-specifieke hooks, tools en agentconfiguratie gelden alleen in Claude Code.

Wat een gate kan afdwingen, staat hier niet. Groeit dit bestand of `AGENTS.md` over zijn budget (framework §9), dan ontbreekt er een gate.

## Stoppen en vragen

- Een beslissing ontbreekt, de spec spreekt zichzelf tegen, of een regel staat de opdracht in de weg.
- Een check faalt en de fix zou een regel, check, hook of test afzwakken.
- Na twee mislukte correctiepogingen (bij reviewbevindingen telt een fix als poging, een reviewronde niet, ADR 0105): stop, vat samen wat je probeerde, vraag om richting in één gebundeld besluit. Kleine reviewbevindingen gaan niet in de lus. Uitzondering: de CI-lus van de skill `opleveren` (R-WERK-12) loopt door tot groen; daar gelden alleen de stopgronden uit die skill.

## Sandbox en rolhek

- Werk in je eigen werkmap. Nieuwe werkmap: eerst `node scripts/kit/worktree-install.mjs`; zonder toolchain falen `feiten.mjs`, lint, de git-hooks en de Stop-hook. Vóór de eerste commit vertrouwt de eigenaar daar `mise.toml` (`docs/operations/agent-doorloop.md`, "Nieuw werk beginnen").
- Eén eenvoudig commando per Bash-aanroep. Enige uitzondering, want het rolhek eist die vorm: een nieuwe branch start je met `git fetch origin main && git switch --no-track -c <naam> origin/main` in één aanroep.
- Het rolhek weigert een variabele of `$(…)` als commandowoord en het woord `merge` naast `gh` of in de titel of body van een PR. Voor elke rol weigert het ook een woord met een ongequote glob (`*`, `?`, `[…]`) waarvan het laatste padstuk `gh` of `gh.exe` kan zijn (`dir/*`, `g?`), een ongequote brace-expansie (`{a,b}`, `{1..3}`) en een ongequote POSIX-klasse (`[[:alpha:]]`); versmal met een extensie (`dir/*.ts`) of gebruik Glob, Grep of `git ls-files <map>`.
- Tekst voor commit of PR via `-F` of `--body-file`. Een script dat alleen leest of rekent, zetten de hoofdsessie en de developer in `$TMPDIR` en draaien ze met `node`; de reviewer en andere alleen-lezen subagents mogen dat niet.
- De Bash-sandbox kan `.claude/settings.json` (ook settings.local.json), `.claude/hooks/` en `.claude/skills/` niet schrijven: wijzigen alleen met Edit in de hoofdsessie met akkoord van de eigenaar, of de eigenaar doet het zelf (`docs/ENVIRONMENT.md`, "Grens van de sandbox"). Een branchwissel die ze raakt kan halverwege afbreken: vergelijk eerst (`docs/operations/agent-doorloop.md`, "Branchwissels in een sandbox").
- Bij een weigering: lees de reden en kies een toegestane vorm; omzeil niets (R-PRINC-09).

## Zuinig met context

- Lees met de Read-tool en zoek met Grep en Glob als de sessie ze heeft, anders met `git grep -n -F -e '<tekst>'`, dat voor elke rol werkt (R-WERK-21).
- Besteed onderzoek uit als dat zelfstandig nuttig werk oplevert; overdracht volgens R-WERK-14, vraag een compacte conclusie.
- Lees `db/schema.snapshot.sql` in plaats van alle migraties.

Subagents (`.claude/agents/`), skills en hooks staan er (R-WERK-17, R-ROL-01): gebruik voor vereiste rollen de bijbehorende agents. Alleen de agent `reviewer` telt als review (R-ROL-05); een ad-hoc subagent is onderzoek, geen review, en mag alleen lezen (R-ROL-02). Wanneer de eigenaar reviewt, staat in framework §8 (eisen aan de rollen).
