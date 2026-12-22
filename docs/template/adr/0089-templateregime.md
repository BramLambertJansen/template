# 0089 — GitHub guards who decides; the in-house document safeguards disappear

Status: accepted

Revised: 2026-11-12 (#696): geen templateregime meer; de agent krijgt een GitHub App, `CODEOWNERS` en de ruleset bewaken de
besluiten, de eigen documentbewaking verdwijnt en template-documenten verhuizen naar `docs/template/` (eigenaarbesluiten
2026-11-12)

Revised: 2026-11-12 (#698): het weghalen uit punt 5 wacht niet op het bewijs van de identiteit, en er komt geen tokenscript in de repo (punt 2, 5, 9 en 10; eigenaarbesluiten 2026-11-12)

Revised: 2026-11-12 (#705): punt 9 en 10: de effecttoets wacht niet op de identiteit en is weg; de identiteitsregels en de bypass wachten wel (ADR 0091 punt 5)

Revised: 2026-11-17 (#776): punt 2: een tokenscript zonder ververs-proces staat in de repo (`scripts/kit/agent-token.mjs`, spec agent-token (vervallen)), omdat een script buiten de repo bij een herstart verdween (leerpunt #754); de eigenaar draait het buiten de sandbox vanaf `main`, nooit uit een werkmap van de agent (eigenaarbesluit 2026-11-17)

Revised: 2026-11-18 (#796): gewijzigd door [0093](0093-agent-onder-eigenaaraccount.md) punt 1 tot en met 6: punt 2 vervalt voor de App, het token, de review van een code-eigenaar in de ruleset en de bypass (de agent werkt onder het account van de eigenaar; de ruleset eist een PR en groene checks); punt 5, de inhoudstoets van `pnpm pr:merge` is terug als padtoets; punt 9 en 10, de identiteitsregels van het rolhek blijven; Gevolgen: `pnpm pr:merge` blijft de enige route en de noodschakelaar `merge: eigenaar` blijft, en een app heeft geen App of installatie nodig
Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-11-22: gewijzigd door [0104](0104-gebouwd-uit-ac-dekking.md) punt 1, 2 en 7, punt 8: "`gebouwd` in de bouw-PR" vervalt als afspraak; de test per AC op `main` is de bouw; geldt vanaf de bouw-PR
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-22: by the revision of [0078](0078-leerlus-met-bewijs.md) point 1, in point 4: the job `leerpunt-bewijs` no longer stays

Changes [0039](0039-stack-provider-neutraal-en-toolchain.md) point 8, [0040](0040-template-app-en-grens-core-app.md) points 4, 8,
16 and 17, [0045](0045-railwerk.md) points 10, 16, 17, 18, 19, 20, 21, 22 and 24, [0046](0046-werkstraat-en-beslisroute.md) points
2, 5, 6, 10, 12, 15 and 31, [0053](0053-adr-archief.md) points 1, 2, 3, 4 and 5, [0054](0054-gebouwd-in-de-bouw-pr.md) points 2, 3 and
4, [0057](0057-risicogestuurde-werkstraat.md) points 5 and 6, [0059](0059-leerlus-van-app-naar-template.md) point 2,
[0060](0060-bestandsopslag-als-poort.md) point 1, [0062](0062-spec-en-bouw-in-een-pr.md) points 2, 3 and 5,
[0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md) points 1, 4 and 5, [0068](0068-samenhang-checks-en-rollen.md) points 1
and 3, [0069](0069-agent-merge-niet-kritiek.md) points 1, 2 and 3, [0074](0074-herziene-adr-punten-gemarkeerd.md) points 2 and 4,
[0077](0077-externe-koppelingen-via-poorten.md) point 8, [0078](0078-leerlus-met-bewijs.md) points 1 and 2,
[0079](0079-een-padtabel.md) points 3 and 4, [0080](0080-specarchief-en-bouwvorm.md) points 1, 3, 4 and 5 and
[0081](0081-leerlus-schrappen-en-vereenvoudigen.md) point 3. Threshold: A3 (checks disappear, the owner gets a bypass)
and A4. Worked out in: [spec](../specs/templateregime.md). Decisions of the owner, 2026-11-11 and 2026-11-12.

## Context

The template applies the rules for apps to itself: 46 % of the commits are `docs`, 35 of the 49 valid ADRs are about the
process, a small change to the safeguards costs three PRs (#668, #685, #687; lesson #673). The safeguards have to guess who
decides, because the agent works with the owner's account. Measured on 12 November 2026: the ruleset required seven checks, zero
approvals and no review by code owners; `.claude/decisions.json` names eleven (`document-status`, `check-core`,
`leerpunt-bewijs` and `codeql (javascript-typescript)` are missing on GitHub); `.github/CODEOWNERS` names the protected paths.

Trial on the same day, with review by code owners on (zero approvals, dismissed on a new push): the App
`bram-template-agent` opened #694 (only `docs/proef-app-vrij.md`), mergeable without review as soon as the checks were green, and
#695 (`scripts/proef-app-beschermd.md`), blocked with all checks green, mergeable after the owner's approval, and
blocked again after a new commit by the App. Both closed without merging. Not yet proven: that the owner's token is out of the
agent environment.

## Decision

1. **A place of its own.** Template ADRs live in `docs/template/adr/`, template specs in `docs/template/specs/`, without an archive: git
   is the history. `docs/adr/` and `docs/specs/` belong to the app; in the template only the blank templates live there.
2. **GitHub guards who decides.** The agent pushes and opens PRs as a GitHub App, with an installation token of at most one
   hour that the owner creates by hand with `scripts/kit/agent-token.mjs`, run outside the sandbox from `main` and never
   from a worktree of the agent; there will be no refresh process, timer or credential helper, because that is in-house machinery that
   needs maintenance. The owner's token is still in the agent environment: until it is gone, the identity
   rules of the role gate remain. Permissions of the App: write contents, issues and pull
   requests; read actions, checks, statuses and metadata; no workflows and no administration. The ruleset requires review by a
   code owner with zero required approvals, a new push dismisses an approval, and the mandatory checks are exactly
   `requiredChecks` from `.claude/decisions.json` (the four that are missing now are added). Only once the owner's token is out of
   the agent environment does the admin role get a bypass for pull requests only, so that the owner can merge a PR of their own on a
   protected path without review; the App is not in it. That bypass also passes a red mandatory check. That
   departs from R-REPO-02 ("no bypass") and from R-CI-08 for such a merge. Until then the App opens every PR; a change by the
   owner themselves goes as a commit on a branch of the App, with their approval.
3. **`CODEOWNERS` from the path table.** First everything gets the owner, then every glob with decision `agent` gets no owner (now
   `/src/`, `/docs/` and `/CHANGELOG.md`), then every glob with a decision other than `agent`. The path table gets rows with decision `eigenaar` for `docs/template/**`
   and for what an agent loads or runs by itself: `**/CLAUDE*.md`, `**/AGENTS*.md`, `**/.*`, `**/.*/**`, `**/*.config.*`,
   `**/package.json` and `**/tsconfig*.json`. The path table stays the single source, also for the write access per role.
4. **What stays:** the CI checks on code; `check-core`, with `docs/template` as a second zone next to `src/core`;
   in `check-docs` the links, status words, unique numbers per directory, heading number equal to file number, AC→test and the
   heading checks for specs; the path table; the sandbox.
5. **What disappears**, in template and app, now that the trial succeeded and the ruleset is active: `check-document-status` (A4 with the
   revision route, archive, living spec and AC ids, build evidence, lanes, decision PR), in `check-docs` the revision check
   (`adrHerzienViolations`) and the archive name rule, the diff guard, the job `agent-merge`, the content check of `pnpm pr:merge` and
   `document-status` in `requiredChecks`. This does not depend on the identity: none of these checks added a boundary next to the role gate
   against an agent acting as the owner, and the role gate stays until point 9.
6. **Numbers per directory.** The series 0001–0099 / from 0100 is dropped. A bare number refers to its own directory; template documents
   outside the ADR directories refer to template ADRs. An app document names a template ADR in text, without a link.
7. **Move in its own PR**, after point 5: move documents, delete archives, update links. Precondition: there
   is not yet an app that follows this template (ST-09 is open).
8. **Convention instead of a check:** spec before the build, spec review, `gebouwd` in the build PR, an ADR at A1 up to and including A4, a
   revision line, routes and permissions only via `src/shared/contracts/` and `permissions.ts` (R-WORK-09, checked by the
   reviewer). The decision is the owner's approval on the PR.
9. **Role gate.** The effect check is gone (ADR 0091). Later, in a step of its own, the identity rules of the role gate disappear;
   the role gate then shrinks to the write access per role from the path table. That step and the bypass wait until the
   owner's token is out of the agent environment.
10. **Order:** the decision PR (#696); build of points 2 and 3 and activation (#697); removal of point 5 (#699, #700);
    move (#701); the effect check (ADR 0091); after that the identity, the bypass and the rest of point 9.

## Alternatives

- **Turning the guard off only in the template**, a light regime or a byte comparison: guard logic that GitHub does not enforce.
- **A second account with a fixed token:** rejected; the App gives short-lived tokens.
- **A fallback option if the trial failed:** not needed, the trial succeeded.

## Consequences

- After point 9 the agent can also merge with `gh pr merge`; `pnpm pr:merge` is convenience, not a boundary. Agent merge (0069) becomes: no path
  of a code owner and checks green; size limit, binary file check and review comments on the head are dropped as checks,
  the review remains a working agreement. The emergency switch `merge: eigenaar` is dropped with point 9, because the role gate reads it until
  then; after that the owner sets one required approval if needed. The requirement that the PR contains the head of main is dropped; the ruleset requires no up-to-date branch. Accepted risk: a
  PR that lags behind can turn main red after the merge; the CI on main catches that (R-WORK-12).
- `contents: write` also lets the App push tags; an app with release via tag gets a tag ruleset. Outside Claude Code there is
  no sandbox.
- An app needs: the App on the app repo, the handle from `goedkeurders` in `CODEOWNERS`, an installation with
  `issues: write` on the template repo for lessons, and a ruleset; on a private repo that requires a paid plan.
- Until point 5 has been carried out, the current checks and conventions apply.
