# 0063 — Compact knowledge base and a lighter workflow

Status: accepted

Revised: 2026-11-02 (#416): punt 3 en 7 volgen [0064](0064-leesbudget-per-laag.md)
Revised: 2026-11-02 (#418): punt 3 volgt [0065](0065-grenzen-als-meting.md)
Revised: 2026-11-05 (#541): punt 4 volgt [0080](0080-specarchief-en-bouwvorm.md) (het specarchief)
Revised: 2026-11-12 (#692): door ADR 0089 punt 2 en 3, in de template deels: punt 5, vervalt: "elke andere statusovergang wordt geweigerd" voor herschrijven, verwijderen en hernoemen van documenten met eigenaarstatus; blijft: nooit terug naar `voorgesteld`, alleen architect en hoofdsessie schrijven een eigenaarstatus
Revised: 2026-11-12 (#696): door ADR 0089 punt 1, 6 en 7, in punt 1 wordt "app-ADR 0100+" een app-ADR in `docs/adr/`; punt 4, `docs/template/` krijgt ook de template-ADR's en -specs, zonder archief (`docs/template/adr/`, `docs/template/specs/`); punt 5 en de vorige regel: zodra de GitHub App bewezen is, verdwijnt `check-document-status` en daarmee de guardtoets op statusovergangen, in template en app (ADR 0089 punt 5)
Revised: 2026-11-16 (#744): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-18 (#805): gewijzigd door [0095](0095-gebouwd-zonder-pr-nummer.md) punt 3 en 7, punt 5: `docs:status`
vervalt en de developer schrijft geen `gebouwd` meer
Revised: 2026-11-18: gewijzigd door [0098](0098-botgesprekken-sluiten.md) punt 4, 5 en 6, punt 6: het rolhek weigert reviews via de API voor elke rol, ook de kale mutatie `resolveReviewThread`, en nu ook een reviewopmerking wijzigen of wissen via REST (`repos/<repo>/pulls/comments/<id>`) en verbergen via `minimizeComment` of `unminimizeComment`, voor de directe `gh`-vorm (een omhulsel bij de hoofdsessie, of een interpreter of eigen script bij elke rol, ziet het niet, R-ROLE-10); de enige uitzonderingen zijn antwoorden in een gesprek door de hoofdsessie en het sluiten van een beantwoord en verouderd botgesprek via `pnpm pr:resolve <nr>` door de hoofdsessie, op een PR zonder beschermd pad; verruimt en verscherpt
Revised: 2026-12-06: reference to the translated heading "Always" updated; no change in decision
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revises in the same PR [0045](0045-railwerk.md), [0046](0046-werkstraat-en-beslisroute.md),
[0052](0052-accountstatus-en-laatste-login.md), [0053](0053-adr-archief.md), [0056](0056-functionele-ui-in-een-pr.md),
[0057](0057-risicogestuurde-werkstraat.md), [0058](0058-beperkte-fixroute-en-volledige-featurestraat.md) and
[0062](0062-spec-en-bouw-in-een-pr.md): only the phrases about the task mandate and the gate label are dropped. 0055 is withdrawn.
Threshold: A3 (mandate and label are dropped) and A4. Elaboration of the rails: [spec](../specs/compacte-kennisbasis-rails.md).

## Context

Agents run into up to ~400 KB of docs; no check enforces the budgets from framework §9, and some app rules live only in
ADRs. The task mandate and the gate label cost machinery without a stronger boundary: as long as the owner is both author and approver, the
diff guard is in `overgang`. Trigger (P1): measured friction and the owner review "stronger, lighter, faster; nothing lost".

## Decision

1. **One binding rulebook:** `docs/framework.md`, which opens with: *"These rules always apply. Deviate only after a question and
   an explicit approval from the owner. The approval is in the PR (template) or in an app ADR (app). Fixed
   exceptions are listed as a closed list in §3."* Every norm is one rule with a unique R-id and origin (`R-DB-03 … (0042)`). The
   reference points §1–§12 (with §11a) stay. `.claude/rules/*` holds the rules literally with the same R-id; `check-docs` checks that.
   ADRs only record the why and are not mandatory reading.
2. **Record first, then remove.** A norm gets an R-id before its source shrinks or moves; text about a check only goes
   away when that check fully enforces the rule. Known gaps and accepted false positives stay as a rule.
   Inventory: framework §1–§12, `AGENTS.md`, `.claude/rules/*`, the "Always" items of `dod.md`, the norms of all accepted
   ADRs, `nieuwe-app.md`, `operations/runner-invoer.md` and the open gaps from §8. The reviewer checks an R-id per item.
3. **Budget as a ratchet** in `check-docs` (1 KB = 1024): `AGENTS.md` ≤ 100 lines and 9 KB; existing overruns are
   in a baseline that may only go down. The rest is metrics (0065).
4. **`docs/template/`** for documents that concern only the template, also the template ADRs and specs, without an archive (0089
   point 1). These stay where they are: `docs/operations/runner-invoer.md`, `roadmap.md` and `roadmap-archief.md`.
5. **The task mandate is withdrawn:** `docs:decision`, the mandate records and the mandate branches in the role gate lib, `docs:status`
   (withdrawn by 0095) and `check-roadmap` (which itself stays). `.claude/decisions.json` keeps `requiredChecks` and an empty
   `decisions`. The outcome per role, path and mode stays the same, except that the mandate allow and its message disappear; no new
   deny on `src/core`, `src/shared/permissions.ts` or `src/api/app.ts`. Unchanged: only the architect and the main session write
   an owner status (also `gebouwd`, 0095 point 7), the A4 base from main, the functional UI message and reading the
   registry and the trusted base from main.
6. **The gate label is withdrawn:** `pr:label-gate` and `gateMarker`. A label does not replace an owner review. For every role the role gate refuses every label change on a PR (`gh pr create`,
   `gh pr edit`, every way of writing it) and labels, reviews and statuses through the API. `gh issue` stays as it is (0059 unchanged).
7. **Gaps in the role gate are plugged:** every write or delete action on a protected path is recognized, also through the options of a
   program (such as `find`), through every redirect token and through a directory, which applies to every protected path below it. The role gate is
   not widened further. Agents read and search with the Read, Grep and Glob tools, not with Bash; that rule goes into `AGENTS.md`.
8. **0055 is withdrawn** (never built); 0047 points 1 and 4 apply as they read. Test registries per resource become a
   roadmap item with its own decision if needed. The specs `taakmandaat-frameworkwerk` and `taakmandaat-vervolg` are withdrawn.
9. *(withdrawn: carried out; permissions after the merge: 0046 point 8)*

Not decided: a reset of the release history before v1.0 is a separate decision (issue #384).

## Alternatives

- **Supersede 0045 and 0046 with a consolidating ADR:** duplicate text; revising in place shows the difference in `git diff`.
- **An exemption for read commands in Bash:** too much attack surface; the Read, Grep and Glob tools do the same safely.
- **A deny on `src/core` instead of the mandate:** breaks the golden path and `new:resource`.

## Consequences

- **Boundary:** the ruleset with mandatory checks, among them the RLS, secdef and security checks, and the review of a
  code owner (0089 point 2). **Backstop:** the role gate, hooks, sandbox, isolation of tester and reviewer and `pr:verify`. Removing the
  label does not change the boundary.
