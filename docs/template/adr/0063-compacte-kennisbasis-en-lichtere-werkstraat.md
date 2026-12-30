# 0063 — Compact knowledge base and a lighter workflow

Status: accepted

Revised: 2026-11-02 (#416): points 3 and 7 follow [0064](0064-leesbudget-per-laag.md)
Revised: 2026-11-02 (#418): point 3 follows [0065](0065-grenzen-als-meting.md)
Revised: 2026-11-05 (#541): point 4 follows [0080](0080-specarchief-en-bouwvorm.md) (the spec archive)
Revised: 2026-11-12 (#692): by ADR 0089 points 2 and 3, in the template partly: point 5, lapses: "every other status transition is refused" for rewriting, deleting and renaming documents with an owner status; stays: never back to `voorgesteld`, only architect and main session write an owner status
Revised: 2026-11-12 (#696): by ADR 0089 points 1, 6 and 7, in point 1 "app ADR 0100+" becomes an app ADR in `docs/adr/`; point 4, `docs/template/` also gets the template ADRs and specs, without an archive (`docs/template/adr/`, `docs/template/specs/`); point 5 and the previous line: as soon as the GitHub App is proven, `check-document-status` disappears and with it the guard check on status transitions, in template and app (ADR 0089 point 5)
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-11-18 (#805): changed by [0095](0095-gebouwd-zonder-pr-nummer.md) points 3 and 7, point 5: `docs:status`
lapses and the developer no longer writes `gebouwd`
Revised: 2026-11-18: changed by [0098](0098-botgesprekken-sluiten.md) points 4, 5 and 6, point 6: the role gate refuses reviews through the API for every role, also the bare mutation `resolveReviewThread`, and now also changing or deleting a review comment through REST (`repos/<repo>/pulls/comments/<id>`) and hiding through `minimizeComment` or `unminimizeComment`, for the direct `gh` form (a wrapper at the main session, or an interpreter or own script at any role, it does not see, R-ROLE-10); the only exceptions are replying in a conversation by the main session and closing an answered and outdated bot conversation through `pnpm pr:resolve <nr>` by the main session, on a PR without a protected path; widens and tightens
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
