# 0093 — The agent works under the owner's account; the merge script decides on the path table

Status: accepted

Revised: 2026-11-18: gewijzigd door [0098](0098-botgesprekken-sluiten.md) punt 4, 5 en 6, punt 6: het rolhek laat de hoofdsessie ook precies `pnpm pr:resolve <nr>` door (onder dezelfde ankertoets), dat op een PR zonder beschermd pad een beantwoord en verouderd botgesprek sluit, en weigert voor elke rol een reviewopmerking wijzigen, wissen of verbergen via `gh api` (de directe vorm; een omhulsel bij de hoofdsessie, of een interpreter of eigen script bij elke rol, ziet het niet, R-ROLE-10); de regels tegen samenvoegen, goedkeuren, labels en statussen blijven voor elke rol; verruimt en verscherpt
Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-11-24: "het account van de eigenaar" zijn twee accounts van dezelfde eigenaar: BramLambertJansen (privé, eigenaar van de repo) en Jan-Bramsen (werk, collaborator; daaronder werkt de agent in de cloud, proef #941); ze staan op vast GitHub-id in `leerpunt.accounts` van `.claude/gates.json`. Het aanvaarde risico geldt voor die twee en voor geen ander account (eigenaar, 24 november 2026; ADR 0101)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) points 1 and 3, points 2 and 6: the ruleset no longer requires resolved conversations, `pnpm pr:merge` checks the review threads itself, and `pnpm pr:reply` replaces the close script of 0098
Revised: 2026-12-24: by [0129](0129-land-own-skills.md), point 4: the text of nine skills lands without the owner although the path stays an owner path

Changes [0089](0089-templateregime.md) points 2, 5 (only: the content test of `pnpm pr:merge` returns as a path test), 9
and 10 and the Consequences about the App and about merging after point 9, [0069](0069-agent-merge-niet-kritiek.md) points
1, 2 and 3 and the closing sentence of points 4 and 5 (no longer withdrawn with 0089 point 9), [0045](0045-railwerk.md)
point 19, [0039](0039-stack-provider-neutraal-en-toolchain.md) point 8 and [0091](0091-effecttoets-vervalt.md) point 5.
Threshold: A3 (a check is withdrawn: the review of a code owner in the ruleset and the boundary check of the merge script)
and A4. Elaboration: [spec](../specs/agent-samenvoegen.md). Decisions of the owner, 2026-11-18.

## Context

Since ADR 0089 the agent opens PRs as a GitHub App, because GitHub lets no one approve their own PR and the ruleset requires
the review of a code owner. The key of the App is on one machine; the owner makes a token by hand every hour
(`scripts/kit/agent-token.mjs`). On another laptop and in the cloud that does not work, and PRs sit until the owner is
back. For an app the owner must create, install and make tokens for an App of its own; that blocks the trial app (ST-09).
The owner, 18 November 2026: the work is done well, but getting it to `main` is too cumbersome and too slow, and he no
longer wants to run terminal commands.

The hard boundary this was meant to deliver does not exist: the owner's login is still in the agent environment
(templateregime AC-6 was never proven), so an agent can pass every rule the owner can pass. In practice the App only
delivered a different author, so that the owner could approve.

Trial on 18 November 2026, with the ruleset `main` with `--bypass-beheerder`: PR #795 (only a trial file in `docs/`, opened
under the owner's account) could be merged without review with all checks green. PR #794 (touches `docs/roadmap.md`, a
path of a code owner, also under the owner's account) showed the owner an ordinary button to merge, without a checkbox or
warning. With the bypass, GitHub therefore makes no distinction for the owner's account between a free and a protected
path.

GitHub auto-merge was considered and rejected in the spec review: once switched on, GitHub also merges a later push. In the
ordinary CI loop the agent pushes a fix after a red check, often in a test file; in the template that is a protected path
and it would reach `main` without a click by the owner.

## Decision

1. **One identity.** The agent works everywhere under the owner's account: locally with their `gh` login, in the cloud via
   their linked GitHub account. There is no GitHub App, no installation token, no key and no machine account.
   `scripts/kit/agent-token.mjs` is withdrawn.
2. **The ruleset guards what GitHub can guard under one account:** only via a pull request, no delete or force push,
   exactly `requiredChecks` of Actions, resolved conversations, only merge and squash. The review of a code owner leaves
   the ruleset and there is no bypass: the owner does not pass a red mandatory check either. The option
   `--bypass-beheerder` disappears.
3. **The merge script decides who merges, on the path table.** `pnpm pr:merge <nr>` reads the files of the PR and the path
   table on `main`. If the PR touches a protected path, the script stops and the owner merges with the ordinary button on
   GitHub. Otherwise the script merges as soon as the mandatory checks are green, with the tested head SHA as a condition:
   a later push does not slip in unseen. The main session waits for the CI itself; auto-merge stays forbidden (ADR 0069
   point 4).
4. **Protected path, per context.** In the template (the repository from `onderhoud`): every path whose decision in the
   path table is not `agent`, as now. In an app: a path with decision `besluit-pr` or write `voorReview` or higher (auth,
   data isolation, the safeguards, agent instructions and configuration), a migration (`migraties`) and the zones of
   `check-core` (`src/core/**`, `docs/template/**`). Tests, specs, the roadmap and ordinary app code are free in an app.
5. **Without a ruleset** (a private repo without a paid plan) the script works the same: it checks the green checks
   itself. There that is a safety net, not a boundary, and the setup says so. The boundary check of templateregime AC-14
   is withdrawn.
6. **The role gate stays as it is.** The rules against merging, approving and labels outside the merge script stay for
   every role, permanently: ADR 0089 point 9 (the identity rules disappear) is withdrawn for that part.
7. **`CODEOWNERS` stays generated** from the path table, as a readable list and for the day a repo gets a second identity
   again; it is no longer a boundary.

## Alternatives

- **Keep the App and refresh the token automatically** (timer or credential helper): the key must then be on every
  machine and in the cloud, and it is machinery of its own per place.
- **A machine account with a fixed token:** GitHub then hard-enforces the owner's approval on protected paths, provided
  their login is out of the agent environment. Rejected for now: a second account, a token per place and a setting per
  machine, for one owner with one agent. It stays the way for an app with real users and data (see Consequences).
- **Keep the review of a code owner with a bypass for the admin:** the trial shows that GitHub then puts nothing in the way
  of the only account, while the bypass also passes a red check. More rule, less boundary.
- **GitHub auto-merge**, switched off before every push and with a notice afterwards: see Context; more machinery to close
  a gap that merging directly on the head SHA does not have.
- **A CI workflow that opens the PR as the App:** the key is then on GitHub and the agent starts the CI workflow with the
  owner's login; the boundary does not get harder from it.

## Consequences

- Accepted risk: on a protected path GitHub does not stop a merge under the owner's account. What stops the agent is the
  merge script and the role gate: a safety net, not a boundary. An agent that bypasses the safety net is not noticed
  automatically; the change is still in a PR and in the history and can be reverted. What stays is the ruleset: only via
  a PR with green mandatory checks. That is a boundary against a mistake, not against bypassing.
- Accepted risk: the agent has the owner's rights, including admin and `workflow`. It can change or delete the ruleset,
  and push a branch with a CI workflow that runs on that push and reads the repository secrets, even before there is a PR
  or path test. The App did not have those rights, but the owner's login was already in the agent environment, so this
  was already the case. What stops it: the role gate and the sandbox; the review of the diff only makes it visible
  afterwards. Deploy secrets stay out of reach via protected environments (R-SEC-06).
- An app in which a merge to `main` rolls out automatically to real users weighs this again: there a machine account with
  the review of a code owner on the critical paths fits. That can be done per app, with an app ADR of its own.
- The owner does no terminal work for this topic: the main session runs the ruleset script after their approval in the
  question prompt. `.github/**` stays a protected path; the owner merges a CI workflow change.
- If a session ends before the CI is done, the PR stays open until a next session runs `pnpm pr:merge`.
- Withdrawn: templateregime AC-1 (token), AC-6 (identity) and AC-14 (boundary check of the merge script), the part of AC-7
  that drops the content test, the App steps in `docs/nieuwe-app.md` 6.2 and the part of roadmap ST-01 about the App and
  `denyRead` on `~/.config/gh`. R-REPO-01, R-REPO-02, R-CI-07 and R-ROLE-10 follow this ADR. The owner of the repo can
  delete the App `bram-template-agent`.
- ADR 0069 points 4 and 5 stay in force (no other route to merge, the notice with sample rule and following the CI on
  `main`, R-WORK-12), and are no longer withdrawn with ADR 0089 point 9. The first Consequences point of ADR 0089 (after
  point 9 the agent can also merge with `gh pr merge`; the emergency switch `merge: eigenaar` is withdrawn) no longer
  applies: `pnpm pr:merge` stays the only route and the emergency switch stays.
